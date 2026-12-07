#!/usr/bin/env python3
"""Compose the original music tracks for Clareira.

Every note is synthesised here from sine partials, soft noise and a generated
reverb. No third-party samples or recordings are used, so the output is
original material owned by the project.

Usage:
    python3 scripts/compose-game-music.py --wav-dir <dir> --out-dir game/art/music

WAV masters go to --wav-dir (large, kept out of the repository). MP3 and OGG
encodes and the manifest go to --out-dir.
"""

from __future__ import annotations

import argparse
import json
import math
import subprocess
import wave
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np

SAMPLE_RATE = 48_000
TARGET_RMS_DBFS = -20.0
PEAK_CEILING = 0.89  # about -1 dBFS, keeps headroom for the browser mix


def midi_hz(midi: float) -> float:
    return 440.0 * 2.0 ** ((midi - 69) / 12.0)


def time_axis(duration: float) -> np.ndarray:
    return np.arange(int(round(duration * SAMPLE_RATE))) / SAMPLE_RATE


# ---------------------------------------------------------------- instruments

def bell(freq: float, duration: float, rng: np.random.Generator) -> np.ndarray:
    """Soft inharmonic bell / kalimba-like tone."""
    t = time_axis(duration)
    partials = [(1.0, 1.0, 1.8), (2.0, 0.32, 1.1), (2.76, 0.16, 0.45), (5.4, 0.07, 0.18)]
    wave_ = np.zeros_like(t)
    for ratio, gain, decay in partials:
        detune = 1.0 + rng.uniform(-0.0008, 0.0008)
        wave_ += gain * np.sin(2 * np.pi * freq * ratio * detune * t) * np.exp(-t / decay)
    attack = 1.0 - np.exp(-t / 0.003)
    return wave_ * attack


def pluck(freq: float, duration: float, decay: float = 0.35) -> np.ndarray:
    """Round plucked bass / pizzicato."""
    t = time_axis(duration)
    wave_ = (np.sin(2 * np.pi * freq * t)
             + 0.28 * np.sin(4 * np.pi * freq * t)
             + 0.08 * np.sin(6 * np.pi * freq * t))
    return wave_ * np.exp(-t / decay) * (1.0 - np.exp(-t / 0.004))


def pad(freqs: list[float], duration: float) -> np.ndarray:
    """Slow, detuned warm chord with smooth swell and release."""
    t = time_axis(duration)
    out = np.zeros_like(t)
    for freq in freqs:
        for detune in (1.0, 1.0018, 0.9982):
            f = freq * detune
            out += np.sin(2 * np.pi * f * t) + 0.35 * np.sin(4 * np.pi * f * t)
    swell = np.clip(t / 0.9, 0, 1) ** 1.2
    tail = np.clip((duration - t) / 1.4, 0, 1)
    env = swell * (0.5 - 0.5 * np.cos(np.pi * tail))
    return out * env / max(1, len(freqs))


def bass_sine(freq: float, duration: float) -> np.ndarray:
    t = time_axis(duration)
    env = (1.0 - np.exp(-t / 0.05)) * np.exp(-t / (duration * 0.55))
    return (np.sin(2 * np.pi * freq * t) + 0.12 * np.sin(4 * np.pi * freq * t)) * env


def shaker(rng: np.random.Generator, duration: float = 0.07) -> np.ndarray:
    t = time_axis(duration)
    noise = rng.standard_normal(len(t))
    noise = np.diff(noise, prepend=0.0)  # gentle high-pass
    return noise * np.exp(-t / 0.018)


def thump(duration: float = 0.28) -> np.ndarray:
    t = time_axis(duration)
    freq = 115 * np.exp(-t / 0.05) + 55
    phase = 2 * np.pi * np.cumsum(freq) / SAMPLE_RATE
    return np.sin(phase) * np.exp(-t / 0.075)


def crackle(rng: np.random.Generator, duration: float = 0.02) -> np.ndarray:
    t = time_axis(duration)
    return rng.uniform(-1, 1) * np.exp(-t / 0.002) * np.sin(2 * np.pi * rng.uniform(1500, 4000) * t)


# ------------------------------------------------------------------- mixing

@dataclass
class Score:
    """Stereo buffer where each event lands at a time; loops wrap seamlessly."""
    length_s: float
    wrap: bool
    left: np.ndarray = field(init=False)
    right: np.ndarray = field(init=False)

    def __post_init__(self) -> None:
        n = int(round(self.length_s * SAMPLE_RATE))
        self.left = np.zeros(n)
        self.right = np.zeros(n)

    def add(self, start_s: float, mono: np.ndarray, gain: float, pan: float = 0.0) -> None:
        n = len(self.left)
        start = int(round(start_s * SAMPLE_RATE))
        index = np.arange(len(mono)) + start
        if self.wrap:
            index %= n
        else:
            keep = index < n
            index, mono = index[keep], mono[keep]
        angle = (pan + 1) * math.pi / 4
        self.left[index] += mono * gain * math.cos(angle)
        self.right[index] += mono * gain * math.sin(angle)


def make_reverb(seconds: float, seed: int) -> tuple[np.ndarray, np.ndarray]:
    """Synthetic stereo room impulse: decaying, darkened noise with a predelay."""
    rng = np.random.default_rng(seed)
    n = int(seconds * SAMPLE_RATE)
    t = np.arange(n) / SAMPLE_RATE
    out = []
    for _ in range(2):
        noise = rng.standard_normal(n) * np.exp(-t / (seconds / 4.5))
        smoothed = np.zeros(n)
        acc = 0.0
        for i in range(n):  # one-pole low-pass, darkens the tail
            acc += 0.35 * (noise[i] - acc)
            smoothed[i] = acc
        predelay = int(0.024 * SAMPLE_RATE)
        ir = np.concatenate([np.zeros(predelay), smoothed])[:n]
        out.append(ir / np.sqrt(np.sum(ir ** 2)))
    return out[0], out[1]


def circular_convolve(signal: np.ndarray, ir: np.ndarray) -> np.ndarray:
    n = len(signal)
    kernel = np.zeros(n)
    kernel[:min(n, len(ir))] = ir[:n]
    return np.fft.irfft(np.fft.rfft(signal) * np.fft.rfft(kernel), n)


def finalize(score: Score, wet_amount: float, seed: int, fade_out_s: float = 0.0,
             fade_in_s: float = 0.0, reverb_s: float = 2.4,
             rms_dbfs: float = TARGET_RMS_DBFS) -> tuple[np.ndarray, np.ndarray]:
    left, right = score.left.copy(), score.right.copy()
    if score.wrap:
        ir_l, ir_r = make_reverb(reverb_s, seed)
        wet_l = circular_convolve(left, ir_l)
        wet_r = circular_convolve(right, ir_r)
    else:
        # Linear (not circular) convolution: pad so the reverb tail is kept.
        ir_l, ir_r = make_reverb(reverb_s, seed)
        size = len(left) + len(ir_l)
        wet_l = np.fft.irfft(np.fft.rfft(left, size) * np.fft.rfft(ir_l, size), size)[:len(left)]
        wet_r = np.fft.irfft(np.fft.rfft(right, size) * np.fft.rfft(ir_r, size), size)[:len(right)]
    left = left * (1 - wet_amount) + wet_l * wet_amount
    right = right * (1 - wet_amount) + wet_r * wet_amount

    if not score.wrap:
        n = len(left)
        if fade_in_s:
            ramp = np.clip(np.arange(n) / (fade_in_s * SAMPLE_RATE), 0, 1)
            left, right = left * ramp, right * ramp
        if fade_out_s:
            k = int(fade_out_s * SAMPLE_RATE)
            ramp = np.cos(np.linspace(0, math.pi / 2, k)) ** 2
            left[-k:] *= ramp
            right[-k:] *= ramp

    # Loudness: match RMS to the target, then keep peaks under the ceiling.
    rms = math.sqrt(np.mean(np.concatenate([left, right]) ** 2))
    gain = (10 ** (rms_dbfs / 20)) / rms
    left, right = left * gain, right * gain
    peak = max(np.max(np.abs(left)), np.max(np.abs(right)))
    if peak > PEAK_CEILING:
        left, right = left * PEAK_CEILING / peak, right * PEAK_CEILING / peak
    return left, right


def write_wav(path: Path, left: np.ndarray, right: np.ndarray) -> None:
    interleaved = np.empty(len(left) * 2, dtype=np.int16)
    interleaved[0::2] = np.clip(left * 32767, -32768, 32767).astype(np.int16)
    interleaved[1::2] = np.clip(right * 32767, -32768, 32767).astype(np.int16)
    with wave.open(str(path), "wb") as handle:
        handle.setnchannels(2)
        handle.setsampwidth(2)
        handle.setframerate(SAMPLE_RATE)
        handle.writeframes(interleaved.tobytes())


def encode(wav: Path, target: Path, codec_args: list[str]) -> None:
    subprocess.run(["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-i", str(wav),
                    *codec_args, str(target)], check=True)


# ------------------------------------------------------------ track: day

def compose_day(rng: np.random.Generator) -> tuple[Score, float]:
    """Clareira by day: D major, 84 BPM, 16 bars, calm and open."""
    bpm, bars = 84, 16
    beat = 60 / bpm
    bar = 4 * beat
    score = Score(bars * bar, wrap=True)

    chords = {
        "D": [50, 54, 57, 62], "A": [45, 52, 57, 61],
        "Bm": [47, 54, 59, 62], "G": [43, 55, 59, 62],
    }
    progression = ["D", "A", "Bm", "G", "D", "G", "A", "D"] * 2
    roots = {"D": 38, "A": 45, "Bm": 47, "G": 43}
    for i, name in enumerate(progression):
        score.add(i * bar, pad([midi_hz(m) for m in chords[name]], bar + 0.6), 0.075, pan=0.0)
        score.add(i * bar, pluck(midi_hz(roots[name]), 1.3, decay=0.55), 0.24)
        score.add(i * bar + 2 * beat, pluck(midi_hz(roots[name]), 1.1, decay=0.5), 0.18)

    phrase_a = [(0, 69, 1.5), (1.5, 66, 0.5), (2, 64, 1), (3, 62, 1), (4, 66, 2), (6, 69, 1),
                (7, 71, 1), (8, 69, 1.5), (9.5, 66, 0.5), (10, 62, 2), (12, 64, 1), (13, 66, 1),
                (14, 69, 2)]
    phrase_b = [(0, 74, 2), (2, 71, 1), (3, 69, 1), (4, 66, 1.5), (5.5, 67, 0.5), (6, 69, 2),
                (8, 71, 1), (9, 69, 1), (10, 66, 2), (12, 62, 2), (14, 64, 1), (15, 62, 1)]
    for block, phrase in enumerate([phrase_a, phrase_b, phrase_a, phrase_b]):
        origin = block * 4 * bar
        for beat_pos, midi, dur in phrase:
            pan = rng.uniform(-0.25, 0.25)
            score.add(origin + beat_pos * beat, bell(midi_hz(midi), dur * beat + 1.0, rng), 0.17, pan)

    for step in range(2 * bars, 8 * bars):  # soft eighth-note shaker from bar 3
        score.add(step * beat / 2, shaker(rng), 0.035, pan=rng.uniform(-0.6, 0.6))
    return score, 0.3


# ------------------------------------------------------------ track: night

def compose_night(rng: np.random.Generator) -> tuple[Score, float]:
    """Night by the campfire: A Dorian, 66 BPM, 12 bars, sparse and warm."""
    bpm, bars = 66, 12
    beat = 60 / bpm
    bar = 4 * beat
    score = Score(bars * bar, wrap=True)

    cycle = [
        ([45, 52, 57, 60], 33), ([50, 53, 57, 62], 38),
        ([53, 57, 60, 65], 41), ([40, 47, 52, 56], 40),
    ]
    for i in range(bars):
        voicing, root = cycle[i % 4]
        score.add(i * bar, pad([midi_hz(m) for m in voicing], bar + 1.0), 0.08)
        score.add(i * bar, bass_sine(midi_hz(root), 3.2), 0.2)

    melody = {
        0: [(0, 69, 3)], 1: [(1, 72, 2), (3.5, 76, 1)], 2: [(0, 74, 2), (2.5, 71, 1.5)],
        3: [(1.5, 69, 2.5)], 4: [(0, 64, 2), (2.5, 67, 1.5)], 5: [(1, 69, 3)],
        6: [(0.5, 76, 1.5), (2.5, 74, 1.5)], 7: [(0, 72, 2.5)], 8: [(1, 71, 2), (3, 69, 1)],
        9: [(0, 67, 2), (2.5, 69, 1.5)], 10: [(1, 72, 2), (3.5, 74, 0.5)], 11: [(0, 69, 4)],
    }
    for bar_index, notes in melody.items():
        for beat_pos, midi, dur in notes:
            score.add(bar_index * bar + beat_pos * beat, bell(midi_hz(midi), dur * beat + 1.5, rng),
                      0.13, pan=rng.uniform(-0.35, 0.35))

    for _ in range(bars * 5):  # fire crackle, unevenly spaced
        score.add(rng.uniform(0, bars * bar), crackle(rng), 0.035, pan=rng.uniform(-0.8, 0.8))
    return score, 0.42


# ------------------------------------------------------------ track: arrival

def compose_arrival(rng: np.random.Generator) -> tuple[Score, float]:
    """One-shot welcome when someone reaches the clearing: rising bells, resolved chord."""
    length = 12.5
    score = Score(length, wrap=False)
    ascent = [62, 69, 74, 78, 81, 78, 74]
    for i, midi in enumerate(ascent):
        score.add(i * 0.2, bell(midi_hz(midi), 2.6, rng), 0.15 + 0.01 * i, pan=-0.3 + 0.1 * i)
    score.add(2.2, pad([midi_hz(m) for m in [50, 54, 57, 62, 66]], 8.0), 0.11)
    for i, midi in enumerate([86, 81, 78]):  # shimmer above the chord
        score.add(2.6 + i * 0.7, bell(midi_hz(midi), 3.0, rng), 0.06, pan=0.4 - 0.4 * i)
    return score, 0.4


# ------------------------------------------------------------ track: trail

def compose_trail(rng: np.random.Generator) -> tuple[Score, float]:
    """Trail and adventure: G major, 104 BPM, 16 bars, light and a little playful."""
    bpm, bars = 104, 16
    beat = 60 / bpm
    bar = 4 * beat
    eighth = beat / 2
    score = Score(bars * bar, wrap=True)

    chords = {
        "G": [55, 59, 62, 67], "Em": [52, 55, 59, 64],
        "C": [48, 55, 60, 64], "D": [50, 54, 57, 62],
    }
    roots = {"G": 43, "Em": 40, "C": 36, "D": 38}
    progression = ["G", "Em", "C", "D"] * 4

    for i, name in enumerate(progression):
        origin = i * bar
        score.add(origin, pad([midi_hz(m) for m in chords[name]], bar + 0.4), 0.05)
        for k in (0, 2, 4, 6):  # pizzicato bass on eighths
            score.add(origin + k * eighth, pluck(midi_hz(roots[name]), 0.5, 0.2),
                      0.2 if k == 0 else 0.13)
        score.add(origin, thump(), 0.09)
        score.add(origin + 2 * beat, thump(), 0.07)

        tones = sorted(m + 12 for m in chords[name])
        pattern = [0, 1, 2, 1, 0, 2, 3, 2] if i < 8 else [2, 1, 0, 1, 2, 3, 2, 1]
        for k, idx in enumerate(pattern):
            score.add(origin + k * eighth, bell(midi_hz(tones[idx]), 0.9, rng), 0.12,
                      pan=(-0.4 if k % 2 else 0.35))

    for step in range(bars * 8):
        if step % 2 == 1:
            score.add(step * eighth, shaker(rng), 0.03, pan=rng.uniform(-0.5, 0.5))
    return score, 0.25


# ------------------------------------------------------------------- main

# ------------------------------------------------- calm set: introspective

def compose_quiet_stream(rng: np.random.Generator) -> tuple[Score, float]:
    """Riacho ao fim da tarde: E menor, 60 BPM, poucas notas e pads longos."""
    bpm, bars = 60, 16
    beat = 60 / bpm
    bar = 4 * beat
    score = Score(bars * bar, wrap=True)

    chords = {"Em": [52, 55, 59, 62], "C": [48, 52, 55, 59],
              "G": [43, 47, 50, 55], "D": [50, 54, 57, 62]}
    roots = {"Em": 40, "C": 36, "G": 43, "D": 38}
    progression = ["Em", "C", "G", "D"] * 4
    for i, name in enumerate(progression):
        score.add(i * bar, pad([midi_hz(m) for m in chords[name]], bar * 1.5), 0.045)
        if i % 2 == 0:
            score.add(i * bar, bass_sine(midi_hz(roots[name]), bar * 1.8), 0.09)

    # Sparse phrases: long bell tones with silence between them.
    phrases = [
        [(0, 64, 3), (4, 67, 2), (9, 71, 4)],
        [(2, 67, 2), (6, 66, 2), (12, 64, 3)],
        [(1, 71, 3), (8, 69, 2), (13, 67, 2)],
        [(0, 62, 4), (7, 64, 5)],
    ]
    for block in range(4):
        origin = block * 4 * bar
        for beat_pos, midi, dur in phrases[block]:
            score.add(origin + beat_pos * beat, bell(midi_hz(midi), dur * beat + 3.0, rng),
                      0.085, pan=rng.uniform(-0.3, 0.3))
    return score, 0.5


def compose_quiet_drift(rng: np.random.Generator) -> tuple[Score, float]:
    """Silêncio sob as copas: D maior com sétimas, 52 BPM, quase sem ritmo."""
    bpm, bars = 52, 12
    beat = 60 / bpm
    bar = 4 * beat
    score = Score(bars * bar, wrap=True)

    chords = [[50, 57, 62, 66], [47, 54, 57, 61], [55, 59, 62, 66], [45, 52, 57, 62]]
    for i in range(bars):
        voicing = chords[(i // 2) % 4]
        score.add(i * bar, pad([midi_hz(m) for m in voicing], bar * 2.0), 0.04)

    # One soft tone every couple of bars, placed off the grid so it drifts.
    tones = [74, 71, 69, 66, 73, 67]
    for k, midi in enumerate(tones):
        score.add((k * 2 + 0.6) * bar, bell(midi_hz(midi), 6.0, rng), 0.06,
                  pan=-0.4 + 0.16 * k)
    return score, 0.6


def compose_quiet_window(rng: np.random.Generator) -> tuple[Score, float]:
    """Noite de janela: A menor, 72 BPM, piano-like tons sozinhos, final em silêncio."""
    bpm, bars = 72, 8
    beat = 60 / bpm
    bar = 4 * beat
    score = Score(bars * bar, wrap=True)

    chords = {"Am": [45, 52, 57, 60], "F": [41, 48, 53, 57],
              "C": [48, 52, 55, 60], "G": [43, 50, 55, 59]}
    roots = {"Am": 33, "F": 29, "C": 36, "G": 31}
    progression = ["Am", "F", "C", "G"] * 2
    for i, name in enumerate(progression):
        score.add(i * bar, pad([midi_hz(m) for m in chords[name]], bar * 1.2), 0.04)
        score.add(i * bar, bass_sine(midi_hz(roots[name]), bar), 0.07)

    melody = [(0, 69, 2), (2.5, 72, 1.5), (5, 76, 2.5), (9, 74, 1.5), (11, 72, 3),
              (16, 67, 2), (18.5, 69, 1.5), (21, 72, 2), (24, 71, 2), (27, 69, 4)]
    for beat_pos, midi, dur in melody:
        score.add(beat_pos * beat, bell(midi_hz(midi), dur * beat + 2.0, rng), 0.09,
                  pan=rng.uniform(-0.25, 0.25))
    return score, 0.5


CALM_TRACKS = [
    {"id": "riacho-fim-de-tarde", "file": "calma-riacho", "compose": compose_quiet_stream,
     "seed": 71, "role": "Riacho ao fim da tarde: loop introspectivo, lento e aberto.",
     "loop": True, "key": "E menor", "bpm": 60, "fade_out_s": 0.0, "fade_in_s": 0.0,
     "rms": -23.0, "reverb_s": 3.5},
    {"id": "silencio-sob-as-copas", "file": "calma-silencio", "compose": compose_quiet_drift,
     "seed": 83, "role": "Silêncio sob as copas: quase sem ritmo, para ficar parado.",
     "loop": True, "key": "D maior", "bpm": 52, "fade_out_s": 0.0, "fade_in_s": 0.0,
     "rms": -24.0, "reverb_s": 4.0},
    {"id": "noite-de-janela", "file": "calma-janela", "compose": compose_quiet_window,
     "seed": 97, "role": "Noite de janela: poucas notas e um final em silêncio.",
     "loop": True, "key": "A menor", "bpm": 72, "fade_out_s": 0.0, "fade_in_s": 0.0,
     "rms": -22.0, "reverb_s": 3.0},
]


# ---------------------------------------------- instrument set: harp, flute, strings

def vibrato_sine(freq: float, t: np.ndarray, depth: float, rate: float) -> np.ndarray:
    """Sine with pitch vibrato: instantaneous frequency is freq * (1 + depth * cos)."""
    return np.sin(2 * np.pi * freq * (t + depth * np.sin(2 * np.pi * rate * t) / (2 * np.pi * rate)))


def flute(freq: float, duration: float, rng: np.random.Generator) -> np.ndarray:
    """Breathy flute: soft fundamental, faint octave and air noise."""
    t = time_axis(duration)
    tone = vibrato_sine(freq, t, 0.005, 5.0) + 0.12 * vibrato_sine(2 * freq, t, 0.005, 5.0)
    breath = np.convolve(np.diff(rng.standard_normal(len(t)), prepend=0.0), np.ones(8) / 8, "same")
    env = (1.0 - np.exp(-t / 0.12)) * np.clip((duration - t) / 0.35, 0, 1)
    return (tone + 0.05 * breath) * env


def strings(freqs: list[float], duration: float, rng: np.random.Generator) -> np.ndarray:
    """Bowed-string pad: detuned sawtooth-like harmonics, slow swell and vibrato."""
    t = time_axis(duration)
    out = np.zeros_like(t)
    for freq in freqs:
        for detune in (0.997, 1.0, 1.003):
            for k in range(1, 6):
                out += vibrato_sine(freq * detune * k, t, 0.003, 5.5) / k ** 1.4
    swell = 1.0 - np.exp(-t / 0.6)
    tail = np.clip((duration - t) / 1.0, 0, 1)
    env = swell * (0.5 - 0.5 * np.cos(np.pi * tail))
    return out * env / (3 * len(freqs))


def cello(freq: float, duration: float) -> np.ndarray:
    t = time_axis(duration)
    tone = sum(vibrato_sine(freq * k, t, 0.003, 4.8) / k ** 1.8 for k in range(1, 7))
    env = (1.0 - np.exp(-t / 0.25)) * np.clip((duration - t) / 0.8, 0, 1)
    return tone * env


def harp(freq: float, duration: float) -> np.ndarray:
    t = time_axis(duration)
    partials = [(1.0, 1.0, 1.4), (2.0, 0.4, 0.8), (3.0, 0.18, 0.45), (4.0, 0.08, 0.25)]
    out = sum(gain * np.sin(2 * np.pi * freq * ratio * t) * np.exp(-t / decay)
              for ratio, gain, decay in partials)
    return out * (1.0 - np.exp(-t / 0.002))


def marimba(freq: float, duration: float) -> np.ndarray:
    t = time_axis(duration)
    partials = [(1.0, 1.0, 0.35), (4.0, 0.25, 0.06), (10.0, 0.05, 0.02)]
    out = sum(gain * np.sin(2 * np.pi * freq * ratio * t) * np.exp(-t / decay)
              for ratio, gain, decay in partials)
    return out * (1.0 - np.exp(-t / 0.002))


def music_box(freq: float, duration: float) -> np.ndarray:
    t = time_axis(duration)
    partials = [(1.0, 1.0, 1.8), (3.0, 0.25, 0.5), (6.0, 0.07, 0.2)]
    out = sum(gain * np.sin(2 * np.pi * freq * ratio * t) * np.exp(-t / decay)
              for ratio, gain, decay in partials)
    return out * (1.0 - np.exp(-t / 0.001))


def compose_harp_flute(rng: np.random.Generator) -> tuple[Score, float]:
    """Harpa e flauta: F maior, 70 BPM, 16 bars. Arpejos suaves e flauta que respira."""
    bpm, bars = 70, 16
    beat = 60 / bpm
    bar = 4 * beat
    score = Score(bars * bar, wrap=True)

    chords = {"F": [53, 57, 60, 65], "Dm": [50, 53, 57, 62],
              "Bb": [46, 50, 53, 58], "C": [48, 52, 55, 60]}
    progression = ["F", "Dm", "Bb", "C"] * 4
    arpeggio = [0, 2, 1, 2]
    for i, name in enumerate(progression):
        origin = i * bar
        score.add(origin, strings([midi_hz(m) for m in chords[name][:3]], bar * 1.4, rng), 0.05)
        tones = sorted(m + 12 for m in chords[name])
        for k, idx in enumerate(arpeggio * 2):
            score.add(origin + k * beat, harp(midi_hz(tones[idx]), 2.2), 0.075,
                      pan=(-0.35 if k % 2 else 0.3))

    phrases = [
        [(0, 72, 3), (3, 70, 1), (4, 69, 2), (7, 67, 1), (8, 65, 4), (13, 67, 3)],
        [(0, 69, 2), (2, 72, 2), (5, 74, 3), (9, 72, 2), (11, 69, 3), (15, 65, 1)],
        [(1, 65, 2), (4, 67, 2), (7, 69, 1), (8, 70, 2), (11, 72, 2), (14, 69, 2)],
        [(0, 67, 4), (4, 65, 2), (6, 69, 2), (9, 72, 2), (12, 70, 2), (15, 69, 1)],
    ]
    for block, phrase in enumerate(phrases):
        origin = block * 4 * bar
        for beat_pos, midi, dur in phrase:
            score.add(origin + beat_pos * beat, flute(midi_hz(midi), dur * beat + 0.8, rng),
                      0.13, pan=rng.uniform(-0.2, 0.2))
    return score, 0.35


def compose_strings_dawn(rng: np.random.Generator) -> tuple[Score, float]:
    """Cordas do amanhecer: Bb maior, 58 BPM, 12 bars. Cordas largas, violoncelo e caixinha."""
    bpm, bars = 58, 12
    beat = 60 / bpm
    bar = 4 * beat
    score = Score(bars * bar, wrap=True)

    chords = [("Bb", [46, 53, 58, 62], 46), ("Gm", [43, 50, 55, 58], 43),
              ("Eb", [51, 55, 58, 63], 39), ("F", [41, 48, 53, 57], 41)]
    for i in range(bars):
        name, voicing, root = chords[i % 4]
        score.add(i * bar, strings([midi_hz(m) for m in voicing[:3]], bar * 1.5, rng), 0.05)
        score.add(i * bar, cello(midi_hz(root), bar * 1.6), 0.13)

    blocks = [
        [(0, 77, 1.5), (3, 79, 1), (6, 82, 2), (10, 79, 1), (12, 77, 3)],
        [(1, 75, 2), (4, 77, 2), (8, 79, 2), (12, 82, 2)],
        [(0, 84, 1), (2, 82, 1), (4, 79, 2), (8, 77, 2), (12, 75, 3)],
    ]
    for block, notes in enumerate(blocks):
        origin = block * 4 * bar
        for beat_pos, midi, dur in notes:
            score.add(origin + beat_pos * beat, music_box(midi_hz(midi), dur * beat + 1.6),
                      0.08, pan=rng.uniform(-0.3, 0.3))
    return score, 0.45


def compose_wooden_box(rng: np.random.Generator) -> tuple[Score, float]:
    """Caixinha de madeira: C maior, 84 BPM, 16 bars. Marimba suave, caixinha e violoncelo."""
    bpm, bars = 84, 16
    beat = 60 / bpm
    bar = 4 * beat
    eighth = beat / 2
    score = Score(bars * bar, wrap=True)

    chords = [("C", [48, 52, 55, 60], 36), ("Am", [45, 52, 57, 60], 45),
              ("F", [41, 48, 53, 57], 41), ("G", [43, 50, 55, 59], 43)]
    pattern = [0, 2, 1, 2, 0, 2, 3, 1]
    for i in range(bars):
        name, voicing, root = chords[i % 4]
        score.add(i * bar, cello(midi_hz(root), bar * 1.2), 0.12)
        tones = sorted(m + 12 for m in voicing)
        for k, idx in enumerate(pattern):
            score.add(i * bar + k * eighth, marimba(midi_hz(tones[idx]), 0.9), 0.06,
                      pan=(-0.35 if k % 2 else 0.3))
        if i % 2 == 0:
            score.add(i * bar + 3 * beat, shaker(rng), 0.025, pan=rng.uniform(-0.5, 0.5))

    blocks = [
        [(0, 79, 1), (2, 76, 1), (3, 72, 1), (6, 74, 2), (10, 76, 2), (13, 72, 1)],
        [(0, 77, 2), (3, 74, 1), (5, 72, 1), (8, 71, 1), (9, 72, 3)],
        [(1, 76, 1), (2, 79, 1), (4, 84, 1), (7, 79, 1), (9, 76, 2), (12, 72, 2)],
        [(0, 71, 2), (4, 72, 2), (7, 74, 1), (9, 76, 1), (11, 79, 3)],
    ]
    for block, notes in enumerate(blocks):
        origin = block * 4 * bar
        for beat_pos, midi, dur in notes:
            score.add(origin + beat_pos * beat, music_box(midi_hz(midi), dur * beat + 1.2),
                      0.07, pan=rng.uniform(-0.3, 0.3))
    return score, 0.3


INSTRUMENT_TRACKS = [
    {"id": "harpa-e-flauta", "file": "instr-harpa-flauta", "compose": compose_harp_flute,
     "seed": 101, "role": "Harpa e flauta: arpejos suaves e uma melodia que respira.",
     "loop": True, "key": "F maior", "bpm": 70, "fade_out_s": 0.0, "fade_in_s": 0.0,
     "rms": -22.0, "reverb_s": 3.0},
    {"id": "cordas-do-amanhecer", "file": "instr-cordas-amanhecer", "compose": compose_strings_dawn,
     "seed": 113, "role": "Cordas do amanhecer: cordas largas, violoncelo e caixinha de música.",
     "loop": True, "key": "Si bemol maior", "bpm": 58, "fade_out_s": 0.0, "fade_in_s": 0.0,
     "rms": -23.0, "reverb_s": 3.5},
    {"id": "caixinha-de-madeira", "file": "instr-caixinha-madeira", "compose": compose_wooden_box,
     "seed": 127, "role": "Caixinha de madeira: marimba leve, caixinha e violoncelo.",
     "loop": True, "key": "Dó maior", "bpm": 84, "fade_out_s": 0.0, "fade_in_s": 0.0,
     "rms": -22.0, "reverb_s": 2.4},
]


# ------------------------------------------------ c418-inspired set: sparse piano

def piano_note(freq: float, duration: float, rng: np.random.Generator) -> np.ndarray:
    """Soft felt-piano tone: slightly inharmonic partials, hammer click, long decay."""
    t = time_axis(duration)
    inharmonic = 0.0004
    partials = [(1, 1.0, 3.0), (2, 0.45, 1.8), (3, 0.22, 1.0), (4, 0.12, 0.6), (5, 0.06, 0.35)]
    tone = sum(gain * np.sin(2 * np.pi * freq * n * math.sqrt(1 + inharmonic * n * n) * t
                             + rng.uniform(0, 2 * math.pi)) * np.exp(-t / decay)
               for n, gain, decay in partials)
    hammer = np.diff(rng.standard_normal(len(t)), prepend=0.0) * np.exp(-t / 0.004) * 0.05
    attack = 1.0 - np.exp(-t / 0.002)
    release = np.clip((duration - t) / 0.3, 0, 1)
    return (tone + hammer) * attack * release


def compose_passos_bosque(rng: np.random.Generator) -> tuple[Score, float]:
    """Passos no bosque: C maior com sétimas, 70 BPM, 16 bars, piano esparso e reverb longo."""
    bpm, bars = 70, 16
    beat = 60 / bpm
    bar = 4 * beat
    score = Score(bars * bar, wrap=True)

    chords = {"Cmaj7": [48, 55, 59, 64], "Am7": [45, 52, 55, 59],
              "Fmaj7": [41, 48, 52, 57], "G": [43, 50, 55, 59]}
    progression = ["Cmaj7", "Am7", "Fmaj7", "G"] * 4
    for i, name in enumerate(progression):
        score.add(i * bar, pad([midi_hz(m) for m in chords[name]], bar * 1.6), 0.04)

    phrases = [
        [(0.5, 72, 2), (3, 67, 1), (6, 69, 2.5), (10, 64, 2)],
        [(1, 67, 2), (4, 71, 2), (7.5, 72, 1.5), (11, 69, 3)],
        [(0, 64, 2.5), (4, 62, 1), (6, 67, 2), (10, 71, 2.5)],
        [(2, 74, 2), (5, 72, 1), (8, 69, 2), (12, 67, 3)],
    ]
    for block, phrase in enumerate(phrases):
        origin = block * 4 * bar
        for beat_pos, midi, dur in phrase:
            jitter = rng.uniform(-0.03, 0.03)
            score.add(origin + beat_pos * beat + jitter,
                      piano_note(midi_hz(midi), dur * beat + 3.5, rng), 0.12,
                      pan=rng.uniform(-0.2, 0.2))
    return score, 0.6


def compose_sala_vazia(rng: np.random.Generator) -> tuple[Score, float]:
    """Sala vazia: D menor, 62 BPM, 12 bars, quase nenhuma nota e muito silêncio."""
    bpm, bars = 62, 12
    beat = 60 / bpm
    bar = 4 * beat
    score = Score(bars * bar, wrap=True)

    chords = [[50, 57, 60, 64], [46, 53, 57, 62], [48, 55, 58, 64], [43, 50, 55, 58]]
    for i in range(bars):
        voicing = chords[i % 4]
        score.add(i * bar, pad([midi_hz(m) for m in voicing], bar * 1.8), 0.035)

    single_notes = [(0, 62, 4), (2.5, 65, 3), (6, 60, 4), (9, 57, 5), (13, 62, 3), (15, 58, 4),
                    (19, 65, 3), (22, 62, 6)]
    for beat_pos, midi, dur in single_notes:
        score.add(beat_pos * bar / 4 + rng.uniform(-0.05, 0.05),
                  piano_note(midi_hz(midi), dur * beat + 3.0, rng), 0.1,
                  pan=rng.uniform(-0.15, 0.15))
    return score, 0.65


def compose_lago_sem_nome(rng: np.random.Generator) -> tuple[Score, float]:
    """Lago sem nome: G maior com quarta aumentada, 66 BPM, 16 bars, piano e caixinha ao longe."""
    bpm, bars = 66, 16
    beat = 60 / bpm
    bar = 4 * beat
    score = Score(bars * bar, wrap=True)

    chords = {"G6add4": [43, 50, 55, 61], "Em7": [40, 47, 52, 55],
              "Cmaj7": [48, 55, 59, 64], "D": [50, 54, 57, 62]}
    progression = ["G6add4", "Em7", "Cmaj7", "D"] * 4
    for i, name in enumerate(progression):
        score.add(i * bar, pad([midi_hz(m) for m in chords[name]], bar * 1.5), 0.04)

    phrases = [
        [(0, 67, 3), (4, 73, 1.5), (6.5, 71, 2), (10, 69, 2.5)],
        [(1, 74, 2), (3.5, 71, 1), (5, 67, 3), (10, 66, 2)],
        [(0, 71, 2), (3, 69, 2), (6, 67, 1), (8, 62, 4)],
        [(2, 67, 2), (5, 71, 2), (8, 74, 2), (11, 76, 3)],
    ]
    for block, phrase in enumerate(phrases):
        origin = block * 4 * bar
        for beat_pos, midi, dur in phrase:
            score.add(origin + beat_pos * beat + rng.uniform(-0.03, 0.03),
                      piano_note(midi_hz(midi), dur * beat + 3.0, rng), 0.11,
                      pan=rng.uniform(-0.2, 0.2))
    # Distant music-box echoes: quiet, far to one side, a few per phrase.
    for block in range(4):
        for k in range(2):
            score.add(block * 4 * bar + (1.5 + 6 * k) * beat,
                      music_box(midi_hz(79 - 2 * k), 4.0), 0.03, pan=0.55)
    return score, 0.65


C418_TRACKS = [
    {"id": "passos-no-bosque", "file": "c418-passos-bosque", "compose": compose_passos_bosque,
     "seed": 139, "role": "Passos no bosque: piano esparso e reverb longo, para andar devagar.",
     "loop": True, "key": "Dó maior", "bpm": 70, "fade_out_s": 0.0, "fade_in_s": 0.0,
     "rms": -23.0, "reverb_s": 4.5},
    {"id": "sala-vazia", "file": "c418-sala-vazia", "compose": compose_sala_vazia,
     "seed": 149, "role": "Sala vazia: quase nenhuma nota, para momentos de solidão.",
     "loop": True, "key": "Ré menor", "bpm": 62, "fade_out_s": 0.0, "fade_in_s": 0.0,
     "rms": -24.0, "reverb_s": 4.5},
    {"id": "lago-sem-nome", "file": "c418-lago-sem-nome", "compose": compose_lago_sem_nome,
     "seed": 157, "role": "Lago sem nome: piano com ecos distantes de caixinha.",
     "loop": True, "key": "Sol maior", "bpm": 66, "fade_out_s": 0.0, "fade_in_s": 0.0,
     "rms": -23.0, "reverb_s": 4.0},
]


TRACKS = [
    {"id": "clareira-dia", "file": "clareira-dia", "compose": compose_day, "seed": 11,
     "role": "Bosque e clareira de dia: loop de exploração calma.",
     "loop": True, "key": "D maior", "bpm": 84, "fade_out_s": 0.0, "fade_in_s": 0.0},
    {"id": "clareira-noite", "file": "clareira-noite", "compose": compose_night, "seed": 23,
     "role": "Noite perto da fogueira: loop de aconchego, com estalos do fogo.",
     "loop": True, "key": "A dórico", "bpm": 66, "fade_out_s": 0.0, "fade_in_s": 0.0},
    {"id": "chegada", "file": "chegada", "compose": compose_arrival, "seed": 37,
     "role": "Chegada à clareira: fanfarra curta, toca uma vez ao entrar.",
     "loop": False, "key": "D maior", "bpm": None, "fade_out_s": 2.5, "fade_in_s": 0.0},
    {"id": "trilha", "file": "trilha", "compose": compose_trail, "seed": 53,
     "role": "Trilha e aventura: loop leve para caminhar e explorar.",
     "loop": True, "key": "G maior", "bpm": 104, "fade_out_s": 0.0, "fade_in_s": 0.0},
]


def measure(left: np.ndarray, right: np.ndarray, loop: bool) -> dict:
    both = np.concatenate([left, right])
    peak = float(np.max(np.abs(both)))
    rms = float(np.sqrt(np.mean(both ** 2)))
    seam_step = float(max(abs(left[0] - left[-1]), abs(right[0] - right[-1]))) if loop else None
    typical_step = float(np.percentile(np.abs(np.diff(left)), 95))
    return {
        "duration_seconds": round(len(left) / SAMPLE_RATE, 3),
        "peak_dbfs": round(20 * math.log10(max(peak, 1e-9)), 2),
        "rms_dbfs": round(20 * math.log10(max(rms, 1e-9)), 2),
        "clipped_samples": int(np.sum(np.abs(both) >= 0.999)),
        "loop_seam_step": None if seam_step is None else round(seam_step, 6),
        "p95_sample_step": round(typical_step, 6),
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--wav-dir", type=Path, required=True)
    parser.add_argument("--out-dir", type=Path, required=True)
    parser.add_argument("--set", choices=["principal", "calma", "instrumentos", "c418"], default="principal",
                        help="principal: faixas de jogo; calma: introspectivas; instrumentos: harpa, cordas, caixinha; c418: piano esparso")
    args = parser.parse_args()
    args.wav_dir.mkdir(parents=True, exist_ok=True)
    args.out_dir.mkdir(parents=True, exist_ok=True)

    tracks = {"calma": CALM_TRACKS, "instrumentos": INSTRUMENT_TRACKS, "c418": C418_TRACKS}.get(args.set, TRACKS)
    manifest = {"schema_version": 1, "origin": "Composição original para o projeto, gerada por "
                "scripts/compose-game-music.py. Sem samples, gravações ou melodias de terceiros.",
                "set": args.set, "sample_rate": SAMPLE_RATE, "tracks": []}
    for track in tracks:
        rng = np.random.default_rng(track["seed"])
        score, wet = track["compose"](rng)
        left, right = finalize(score, wet_amount=wet, seed=track["seed"],
                               fade_out_s=track["fade_out_s"], fade_in_s=track["fade_in_s"],
                               reverb_s=track.get("reverb_s", 2.4),
                               rms_dbfs=track.get("rms", TARGET_RMS_DBFS))
        wav = args.wav_dir / f"{track['file']}.wav"
        write_wav(wav, left, right)
        mp3 = args.out_dir / f"{track['file']}.mp3"
        ogg = args.out_dir / f"{track['file']}.ogg"
        encode(wav, mp3, ["-c:a", "libmp3lame", "-b:a", "160k", "-ac", "2"])
        encode(wav, ogg, ["-c:a", "libvorbis", "-q:a", "5", "-ac", "2"])
        stats = measure(left, right, track["loop"])
        manifest["tracks"].append({
            "id": track["id"], "role": track["role"], "loop": track["loop"],
            "key": track["key"], "bpm": track["bpm"],
            "files": {"mp3": f"game/art/music/{mp3.name}", "ogg": f"game/art/music/{ogg.name}"},
            **stats,
        })
        print(f"{track['id']}: {stats}")

    (args.out_dir / "music-manifest.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
