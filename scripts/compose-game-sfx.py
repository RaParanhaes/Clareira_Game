#!/usr/bin/env python3
"""Synthesise the original sound effects for Clareira.

Every sound is generated here from noise, filters and simple envelopes.
No recordings or samples from third parties are used.

Levels are set by group, so relative loudness is kept:
  * footsteps share one reference: crouching is quieter than running;
  * most one-shots use a per-effect peak target (capped at ONE_SHOT_CEILING); the impacts,
    the doors and the other new one-shots use an RMS target (RMS_TARGETS), reached through
    a look-ahead peak limiter under the same ceiling;
  * ambient loops share one reference (rain), so "leve" and "forte" differ.

Footstep components have steady energy and flat-band spectra, so the variants of
one terrain and mode keep a similar brightness while staying random in waveform.

Each one-shot has its DC offset removed and a short fade-out to avoid clicks.
Ambient loops are built from periodic noise, so the last sample flows into the
first without a seam.

Usage:
    python3 scripts/compose-game-sfx.py --wav-dir <dir> --out-dir <dir> [--reserve-dir <dir>]
"""

from __future__ import annotations

import argparse
import json
import math
import subprocess
import wave
from pathlib import Path

import numpy as np

SR = 48_000
FOOTSTEP_PEAK = 0.7          # shared reference for all footsteps (about -3 dBFS)
DEFAULT_ONE_SHOT_PEAK = 0.7
# One-shots that need a loudness (RMS) target instead of a peak target. A look-ahead
# limiter keeps the peaks under PEAK_CEILING, so the RMS target is reached without clipping.
RMS_TARGETS = {
    "cortar-arvore": -25.0, "quebrar-pedra": -25.0, "combate-golpe": -25.0, "fabricar": -25.0,
    "cortar-tora": -25.0, "processar": -25.0, "usar-chuveiro": -25.0,
    "cair-no-chao": -25.0, "entrar-na-agua": -25.0,
    "trovao-curto": -21.5,   # at least +6 dB RMS over the normal wind loop (about -28 dBFS)
    # Sons criados na v6 (ver sfx-v6-criacao.md).
    "caieira": -25.0, "fornalha": -25.0, "magia-habilidade": -25.0, "teleporte": -25.0,
    "buff": -25.0, "lavagem": -25.0, "tina": -25.0, "porta-quarto": -25.0, "porta-saida": -25.0,
    "afiar": -25.0, "recolher-lote": -25.0, "beber-pocao": -25.0, "compra-venda": -25.0,
    "oferecer-fruta": -25.0, "aprender-tecnica": -25.0,
    # Sons criados na v7 (ver sfx-v7-criacao.md): mesmo alvo de RMS dos novos da v6, para que
    # os pequenos sons (coleta, equipar) não fiquem mais baixos que a coleta de fruta.
    "esquiva": -25.0, "recolher-lingote": -25.0, "coletar-graveto": -25.0, "coletar-pedra": -25.0,
    "coletar-folhas": -25.0, "coletar-galho": -25.0, "colocar-movel": -25.0, "equipar": -25.0,
    "tutorial-passo": -25.0, "gesto": -25.0, "levantar": -25.0, "chave-entregar": -25.0,
    # Sons criados na v8 (ver sfx-v8-criacao.md).
    "pagamento-moedas": -25.0, "contrato-papel": -25.0,
}
LOOP_REFERENCE = "chuva"     # all loops are scaled by this one's RMS
LOOP_RMS_DBFS = -22.0
PEAK_CEILING = 0.89          # loops only
# One-shots: the decoded MP3 peak must stay below -0.5 dBFS. The check downmixes to mono
# (ffmpeg -ac 1 adds about 3 dB when both channels are equal), and the MP3 encoder adds a
# little more on sharp clicks. 0.8 (-1.9 dBFS) was not enough under that check; 0.65 is.
ONE_SHOT_CEILING = 0.65
LIMITER_LOOKAHEAD_MS = 3.0
VARIANTS = 3
# Footstep terrains that do not exist in the main world yet: generated, but kept in a
# separate reserve folder (see --reserve-dir) and left out of the main output and linkage.
RESERVED_TERRAINS = ("pedra", "madeira", "neve", "folhas")
# One-shots kept in the reserve as well: no game rule uses them yet. mover-movel-pesado
# waits for a weight criterion on the server (furniture has no weight in v7).
RESERVED_ONE_SHOTS = ("mover-movel-pesado",)


# ------------------------------------------------------------------ helpers

def t_axis(duration: float) -> np.ndarray:
    return np.arange(int(round(duration * SR))) / SR


def noise(rng: np.random.Generator, duration: float) -> np.ndarray:
    return rng.standard_normal(int(round(duration * SR)))


def bandpass(x: np.ndarray, lo: float, hi: float) -> np.ndarray:
    """FFT brick-wall band-pass. Periodic input stays periodic."""
    spectrum = np.fft.rfft(x)
    freqs = np.fft.rfftfreq(len(x), 1 / SR)
    spectrum[(freqs < lo) | (freqs > hi)] = 0
    return np.fft.irfft(spectrum, len(x))


def flat_band_noise(rng: np.random.Generator, duration: float, lo: float, hi: float) -> np.ndarray:
    """Band-limited noise with random phases and a flat magnitude in the band.

    Same expected variance as bandpass(noise()), but its spectrum does not wander
    from take to take, so the brightness (centroid) of variants stays close together.
    The waveform is still random: the phases are random.
    """
    n = int(round(duration * SR))
    freqs = np.fft.rfftfreq(n, 1 / SR)
    band = (freqs >= lo) & (freqs <= hi)
    spectrum = np.zeros(len(freqs), dtype=complex)
    spectrum[band] = np.exp(1j * rng.uniform(0, 2 * np.pi, int(band.sum())))
    return np.fft.irfft(spectrum, n) * math.sqrt(n)


def steady_band(rng: np.random.Generator, duration: float, lo: float, hi: float, tau: float,
                attack: float = 0.002) -> np.ndarray:
    """Flat-band noise under an envelope, with its energy fixed to the expected value.

    Random phases still shape each take, but the energy of a take is not left to chance.
    Low or short components have few degrees of freedom, so their energy would otherwise
    move the centroid of the variants.
    """
    n = int(round(duration * SR))
    envelope = env(duration, tau, attack)
    x = flat_band_noise(rng, duration, lo, hi) * envelope
    freqs = np.fft.rfftfreq(n, 1 / SR)
    count = int(np.count_nonzero((freqs >= lo) & (freqs <= hi)))
    expected_rms = math.sqrt(2 * count / n * float(np.mean(envelope ** 2)))
    return x * expected_rms / math.sqrt(float(np.mean(x ** 2)))


def flat_click(rng: np.random.Generator, lo: float, hi: float, duration: float, tau: float,
               gain: float = 1.0) -> np.ndarray:
    """click() with a steady flat-band spectrum (see steady_band)."""
    return steady_band(rng, duration, lo, hi, tau, 0.0005) * gain


def limit_peaks(x: np.ndarray, ceiling: float) -> np.ndarray:
    """Look-ahead gain limiter. Only gain changes: the output never exceeds ceiling.

    The gain is the minimum of the needed gain over a window of +/- L samples, then
    smoothed with a moving average of the same window. Each output gain is then at
    most the needed gain of its own sample, so |y| <= ceiling holds exactly.
    """
    needed = np.minimum(1.0, ceiling / np.maximum(np.abs(x), 1e-12))
    over = np.nonzero(needed < 1.0)[0]
    if len(over) == 0:
        return x.copy()
    half = int(round(LIMITER_LOOKAHEAD_MS * SR / 1000))
    floor = np.ones_like(needed)
    for i in over:
        a, b = max(0, i - half), min(len(x), i + half + 1)
        floor[a:b] = np.minimum(floor[a:b], needed[i])
    smooth = np.convolve(floor, np.ones(2 * half + 1) / (2 * half + 1), mode="same")
    return x * smooth


def fit_rms(x: np.ndarray, target_db: float, ceiling: float = ONE_SHOT_CEILING) -> np.ndarray:
    """Scale x so its RMS, after the peak limiter, equals target_db (bisection on gain)."""
    target = 10 ** (target_db / 20)

    def rms_after(gain: float) -> float:
        y = limit_peaks(x * gain, ceiling)
        return math.sqrt(float(np.mean(y ** 2)))

    low = target / math.sqrt(float(np.mean(x ** 2)))   # limiting only lowers RMS: the answer is >= low
    high = low * 10 ** (12 / 20)
    if rms_after(high) < target:
        raise ValueError(f"RMS {target_db} dBFS not reachable under the peak ceiling")
    for _ in range(40):
        mid = math.sqrt(low * high)
        if rms_after(mid) < target:
            low = mid
        else:
            high = mid
    return limit_peaks(x * low, ceiling)


def env(duration: float, tau: float, attack: float = 0.002) -> np.ndarray:
    t = t_axis(duration)
    return np.exp(-t / tau) * (1 - np.exp(-t / attack))


def sweep(f0: float, f1: float, duration: float) -> np.ndarray:
    t = t_axis(duration)
    freq = np.linspace(f0, f1, len(t))
    return np.sin(2 * np.pi * np.cumsum(freq) / SR)


def click(rng: np.random.Generator, lo: float, hi: float, duration: float, tau: float,
          gain: float = 1.0) -> np.ndarray:
    return bandpass(noise(rng, duration), lo, hi) * env(duration, tau, 0.0005) * gain


def window(duration: float) -> np.ndarray:
    return np.sin(np.pi * t_axis(duration) / duration)


def rising_noise(rng: np.random.Generator, duration: float, f0: float, f1: float,
                 slices: int = 24) -> np.ndarray:
    """Noise whose band climbs from f0 to f1 (Hz, log-spaced) over the duration.

    A chain of band-limited noise slices, each one weighted by a triangle centred on its
    own time, so consecutive slices overlap and the sum has no seams and no tone.
    Every slice is scaled to unit RMS, so the band does not change the level by itself.
    """
    t = t_axis(duration)
    spacing = duration / (slices - 1)
    out = np.zeros(len(t))
    for fc, tc in zip(np.geomspace(f0, f1, slices), np.linspace(0, duration, slices)):
        band = bandpass(noise(rng, duration), fc / 1.25, fc * 1.25)
        band /= np.sqrt(float(np.mean(band ** 2)))
        out += band * np.clip(1 - np.abs(t - tc) / spacing, 0, 1)
    return out


def place(out: np.ndarray, x: np.ndarray, at: float, gain: float = 1.0) -> None:
    start = int(round(at * SR))
    if start < 0:  # jitter can push an event before zero: keep the audible tail
        x = x[-start:]
        start = 0
    if start >= len(out):
        return
    end = min(len(out), start + len(x))
    out[start:end] += gain * x[:end - start]


def place_wrap(out: np.ndarray, x: np.ndarray, at: float, gain: float = 1.0) -> None:
    """Place in a loop: samples past the end wrap to the start."""
    start = int(round(at * SR))
    index = (np.arange(len(x)) + start) % len(out)
    out[index] += gain * x


def lfo(duration: float, cycles: float, phase: float = 0.0) -> np.ndarray:
    """Periodic 0..1 modulation with an integer number of cycles per loop."""
    return 0.5 + 0.5 * np.sin(2 * np.pi * cycles * t_axis(duration) / duration + phase)


def assemble(duration: float, parts: list[tuple[np.ndarray, float]]) -> np.ndarray:
    out = np.zeros(int(round(duration * SR)))
    for part, at in parts:
        place(out, part, at)
    return out


# ------------------------------------------------------------------ footsteps

TERRAINS = {
    # bp: body band (Hz); dur: body decay length; thump: low body; extra: texture
    # v6: grama mais aguda (1000 a 3500 Hz) e terra mais grave (250 a 900 Hz), para que o
    # centróide do passo andar difira em mais de 15% entre os dois.
    "grama": dict(bp=(1000, 3500), dur=0.12, thump=0.25, thump_f=110, extra=("rustle", 0)),
    "terra": dict(bp=(250, 900), dur=0.10, thump=0.6, thump_f=85, extra=("grit", 3),
                  grit_band=(250, 900)),
    "pedra": dict(bp=(2000, 6000), dur=0.05, thump=0.35, thump_f=160, extra=("ring", 0)),
    "madeira": dict(bp=(400, 2200), dur=0.09, thump=0.8, thump_f=170, extra=("hollow", 0)),
    "neve": dict(bp=(1200, 4500), dur=0.16, thump=0.3, thump_f=70, extra=("crunch", 9)),
    "folhas": dict(bp=(2200, 7000), dur=0.13, thump=0.1, thump_f=100, extra=("crackle", 14)),
    "agua": dict(bp=(900, 4000), dur=0.22, thump=0.1, thump_f=100, extra=("splash", 6)),
}

MODES = {
    "andar": dict(gain=0.55, dur=1.0, thump=1.0, cut=1.0),
    "correr": dict(gain=0.85, dur=0.75, thump=1.5, cut=1.0),
    "agachado": dict(gain=0.28, dur=1.3, thump=0.6, cut=0.45),
    "aterrissar": dict(gain=1.0, dur=1.7, thump=2.0, cut=1.0),
}


# Grave do passo. A banda larga e o nível mais baixo deixam o brilho (centróide) dos
# passos estável entre variantes: um grave estreito e forte pesa demais no sorteio.
THUMP_BAND = (0.3, 2.5)   # faixa do grave, em múltiplos de thump_f
THUMP_TAU = 0.05
THUMP_LEVEL = 0.5

LANDING = {  # aterrissar: terra mais grave e granulada; madeira com corpo oco
    "terra": dict(hi=900, grit=(450, 1300)),
    "madeira": dict(body_gain=1.0),
}


def footstep(rng: np.random.Generator, terrain: str, mode: str) -> np.ndarray:
    t_cfg, m_cfg = TERRAINS[terrain], MODES[mode]
    body_dur = t_cfg["dur"] * m_cfg["dur"]
    total = max(0.3, body_dur * 3)
    out = np.zeros(int(round(total * SR)))
    landing = LANDING.get(terrain, {}) if mode == "aterrissar" else {}

    lo, hi = t_cfg["bp"]
    hi_eff = landing.get("hi", max(lo + 200, hi * m_cfg["cut"]))
    body = steady_band(rng, total, lo, hi_eff, body_dur * 0.45)
    out += body * m_cfg["gain"]

    # Low body of the step: band-limited noise, not a pure tone (a tone reads as a beep).
    tf = t_cfg["thump_f"]
    thump = steady_band(rng, total, tf * THUMP_BAND[0], tf * THUMP_BAND[1], THUMP_TAU) * 0.8 * THUMP_LEVEL
    out += thump * t_cfg["thump"] * m_cfg["thump"] * m_cfg["gain"]

    kind, arg = t_cfg["extra"]
    if kind == "rustle":
        out += steady_band(rng, total, 500, 1500, 0.12) * 0.5 * m_cfg["gain"]
    elif kind == "grit":
        # v6: grão como textura contínua de banda estreita, no mesmo nível do modo. Grãos
        # discretos (10 ms) têm poucos graus de liberdade: o centróide de cada variante
        # oscilava até 23% no agachado. A textura contínua fica abaixo de 5%.
        glo, ghi = landing.get("grit", t_cfg.get("grit_band", (800, 3000)))
        out += steady_band(rng, total, glo, ghi, body_dur * 0.6) * t_cfg.get("grit_gain", 0.5) * m_cfg["gain"]
    elif kind == "ring":
        # Stone: a sharp tap plus a short knock; no sine ring.
        out += flat_click(rng, 2500, 7000, total, 0.01) * 0.6 * m_cfg["gain"]
        out += steady_band(rng, total, 800, 2500, 0.03) * 0.4 * m_cfg["gain"]
    elif kind == "hollow":
        # Wood: resonant band of noise around a board's body, plus a dry knock.
        body_gain = landing.get("body_gain", 0.5)
        out += steady_band(rng, total, 300, 700, 0.08) * body_gain * m_cfg["gain"]
        out += flat_click(rng, 1500, 3000, total, 0.01) * 0.3 * m_cfg["gain"]
    elif kind == "crunch":
        for _ in range(arg):
            place(out, flat_click(rng, 1500, 5000, 0.02, 0.006, 0.5), rng.uniform(0, body_dur * 1.2))
    elif kind == "crackle":
        for _ in range(arg):
            place(out, flat_click(rng, 2200, 7000, 0.02, 0.004, 0.5), rng.uniform(0, body_dur * 2))
    elif kind == "splash":
        for _ in range(arg):  # small water plops, noise-based rather than chirps
            place(out, flat_click(rng, 300, 1200, 0.03, 0.01) * 0.25, rng.uniform(0.02, body_dur * 2))
    return out


# -------------------------------------------------------------------- actions

def jump_effort(rng: np.random.Generator) -> np.ndarray:
    d = 0.5
    out = np.zeros(int(d * SR))
    out += bandpass(noise(rng, d), 300, 2500) * window(d) ** 1.5 * 0.3
    place(out, bandpass(noise(rng, 0.2), 500, 1500) * env(0.2, 0.05) * 0.15, 0.02)
    return out


def chop_tree(rng: np.random.Generator) -> np.ndarray:
    d = 1.8
    out = np.zeros(int(d * SR))
    for at in (0.0, 0.62, 1.25):
        # Axe bite: sharp impact, dull wood knock, a few splinter clicks after it.
        hit = (click(rng, 800, 4000, 0.12, 0.01, 0.8)
               + bandpass(noise(rng, 0.12), 300, 1200) * env(0.12, 0.04) * 0.6)
        place(out, hit, at + rng.uniform(0.0, 0.02))  # jitter stays >= 0: place() cannot start before 0
        for _ in range(3):
            place(out, click(rng, 2000, 6000, 0.01, 0.004, 0.35), at + rng.uniform(0.01, 0.08))
    return out


def tree_fall(rng: np.random.Generator) -> np.ndarray:
    d = 3.0
    out = np.zeros(int(d * SR))
    # Creak: band-limited noise with stick-slip wobble (no siren-like sweep).
    creak_t = t_axis(1.2)
    stick_slip = 0.5 + 0.5 * np.sin(2 * np.pi * 4 * creak_t)
    creak = bandpass(noise(rng, 1.2), 200, 700) * window(1.2) * stick_slip * 0.35
    place(out, creak, 0.0)
    place(out, bandpass(noise(rng, 1.0), 150, 900) * window(1.0) ** 2 * 0.4, 0.7)
    place(out, bandpass(noise(rng, 0.6), 40, 120) * env(0.6, 0.25) * 0.9, 1.4)
    for _ in range(25):
        place(out, click(rng, 2000, 7000, 0.02, 0.004, 0.3), rng.uniform(1.6, 2.8))
    return out


def stone_break(rng: np.random.Generator) -> np.ndarray:
    d = 1.3
    out = np.zeros(int(d * SR))
    for at in (0.0, 0.55):
        # Crack: sharp transient, low rumble of the rock, no ringing tones.
        hit = (click(rng, 2000, 8000, 0.2, 0.01, 1.0)
               + bandpass(noise(rng, 0.2), 150, 600) * env(0.2, 0.06) * 0.6)
        place(out, hit, at)
    for _ in range(12):  # debris: tiny noise clicks scattered after the hits
        place(out, click(rng, 3000, 8000, 0.02, 0.006, 0.25), rng.uniform(0.25, 1.0))
    return out


def gather_grass(rng: np.random.Generator) -> np.ndarray:
    d = 0.9
    out = np.zeros(int(d * SR))
    # Picking: dry grass rustle, then two soft thuds of a bag or cloth.
    place(out, bandpass(noise(rng, 0.5), 800, 3500) * env(0.5, 0.15) * 0.5, 0.0)
    place(out, bandpass(noise(rng, 0.2), 150, 500) * env(0.2, 0.03) * 0.7, 0.1)
    place(out, bandpass(noise(rng, 0.2), 150, 500) * env(0.2, 0.03) * 0.5, 0.4)
    return out


def gather_fruit(rng: np.random.Generator) -> np.ndarray:
    d = 0.8
    out = np.zeros(int(d * SR))
    place(out, bandpass(noise(rng, 0.5), 800, 3000) * env(0.5, 0.15) * 0.4, 0.0)   # leaves
    place(out, click(rng, 1000, 3000, 0.04, 0.01, 0.6), 0.1)                       # fruit pops off
    place(out, bandpass(noise(rng, 0.15), 150, 400) * env(0.15, 0.04) * 0.5, 0.3)  # soft landing
    return out


def door_open(rng: np.random.Generator, gain: float = 1.0) -> np.ndarray:
    d = 1.0
    out = np.zeros(int(d * SR))
    # Wood creak: band-limited noise with stick-slip wobble, no pure tone as the main effect.
    creak_t = t_axis(0.6)
    stick_slip = 0.5 + 0.5 * np.sin(2 * np.pi * 7 * creak_t)
    place(out, bandpass(noise(rng, 0.6), 250, 900) * window(0.6) * stick_slip * 0.3, 0.0)
    place(out, bandpass(noise(rng, 0.6), 400, 1200) * window(0.6) * 0.12, 0.0)
    place(out, click(rng, 2500, 5000, 0.02, 0.005, 0.5), 0.62)
    return out * gain


def door_close(rng: np.random.Generator) -> np.ndarray:
    d = 0.6
    out = np.zeros(int(d * SR))
    place(out, bandpass(noise(rng, 0.3), 60, 130) * env(0.3, 0.07) * 0.9, 0.0)
    place(out, bandpass(noise(rng, 0.2), 300, 900) * env(0.2, 0.1) * 0.15, 0.0)
    place(out, click(rng, 2500, 5000, 0.02, 0.005, 0.5), 0.12)
    return out


def knock_door(rng: np.random.Generator) -> np.ndarray:
    out = np.zeros(int(1.0 * SR))
    for at in (0.0, 0.28, 0.56):
        knock = (bandpass(noise(rng, 0.15), 250, 1200) * env(0.15, 0.03) * 0.8
                 + bandpass(noise(rng, 0.15), 100, 300) * env(0.15, 0.04) * 0.4)
        place(out, knock, at + rng.uniform(0.0, 0.01))
    return out


def enter_building(rng: np.random.Generator) -> np.ndarray:
    chime = sine_tone(1046.5, 1.4) * env(1.4, 0.5) * 0.22 + sine_tone(2093, 1.4) * env(1.4, 0.2) * 0.05
    return assemble(2.4, [(door_open(rng, 0.9), 0.0), (chime, 0.9),
                          (footstep(rng, "madeira", "andar"), 1.0)])


def sine_tone(freq: float, duration: float) -> np.ndarray:
    return np.sin(2 * np.pi * freq * t_axis(duration))


def door_room(rng: np.random.Generator) -> np.ndarray:
    """porta-quarto: porta interna, mais leve e curta, com rangido rápido e um trinco fino."""
    d = 0.6
    out = np.zeros(int(d * SR))
    creak_t = t_axis(0.45)
    stick_slip = 0.5 + 0.5 * np.sin(2 * np.pi * 10 * creak_t)
    place(out, bandpass(noise(rng, 0.45), 400, 1200) * window(0.45) * stick_slip * 0.3, 0.0)
    place(out, click(rng, 2500, 5000, 0.02, 0.005, 0.5), 0.42)                  # latch
    return out


def door_exit(rng: np.random.Generator) -> np.ndarray:
    """porta-saida: porta externa, mais grave e pesada, com batente e trinco metálico."""
    d = 1.0
    out = np.zeros(int(d * SR))
    creak_t = t_axis(0.8)
    stick_slip = 0.5 + 0.5 * np.sin(2 * np.pi * 4 * creak_t)
    place(out, bandpass(noise(rng, 0.8), 120, 500) * window(0.8) * stick_slip * 0.35, 0.0)  # heavy leaf
    place(out, bandpass(noise(rng, 0.6), 300, 900) * window(0.6) * 0.1, 0.0)              # frame
    place(out, bandpass(noise(rng, 0.25), 60, 180) * env(0.25, 0.06) * 0.7, 0.02)         # weight
    place(out, click(rng, 2000, 4000, 0.02, 0.005, 0.6), 0.82)                            # trinco
    place(out, click(rng, 3500, 6000, 0.01, 0.003, 0.25), 0.84)
    return out


def move_furniture(rng: np.random.Generator, heavy: bool = False) -> np.ndarray:
    d = 2.0 if heavy else 1.4
    t = t_axis(d)
    band = (120, 900) if heavy else (250, 1800)
    scrape = bandpass(noise(rng, d), *band) * np.sin(np.pi * t / d) ** 0.5
    stick_slip = 0.5 + 0.5 * np.sin(2 * np.pi * (4 if heavy else 6) * t)
    out = scrape * (0.3 + 0.25 * stick_slip)
    thud_band = (35, 100) if heavy else (60, 140)
    thud_gain = 0.9 if heavy else 0.5
    return assemble(d + 0.4, [(out, 0.0),
                              (bandpass(noise(rng, 0.4), *thud_band) * env(0.4, 0.12) * thud_gain
                               + bandpass(noise(rng, 0.4), 100, 600) * env(0.4, 0.05) * 0.3,
                               d - 0.3)])


def turn(rng: np.random.Generator) -> np.ndarray:
    d = 0.5
    w = window(d) ** 2
    return (bandpass(noise(rng, d), 1500, 4000) * w * 0.25
            + bandpass(noise(rng, d), 400, 1200) * w * 0.1)


def sit_ground(rng: np.random.Generator) -> np.ndarray:
    return assemble(1.0, [(bandpass(noise(rng, 0.3), 45, 110) * env(0.3, 0.12) * 0.8, 0.0),
                          (bandpass(noise(rng, 0.6), 600, 2500) * env(0.6, 0.2) * 0.2, 0.1)])


def fall_down(rng: np.random.Generator) -> np.ndarray:
    d = 1.0
    thud = bandpass(noise(rng, 0.3), 60, 220) * env(0.3, 0.18) * 0.9
    rustle = bandpass(noise(rng, 0.5), 400, 2000) * env(0.5, 0.25) * 0.4
    hit = click(rng, 300, 1200, 0.02, 0.005) * 0.6
    return assemble(d, [(hit, 0.0), (thud, 0.0), (rustle, 0.05)])


def slip(rng: np.random.Generator) -> np.ndarray:
    d = 0.8
    t = t_axis(d)
    # Sliding foot: noise whose band drops from high to low over the slide.
    high = bandpass(noise(rng, d), 2000, 3500) * (1 - t / d)
    low = bandpass(noise(rng, d), 800, 1800) * (t / d)
    out = (high + low) * window(d) * 0.5
    place(out, bandpass(noise(rng, 0.2), 150, 400) * env(0.2, 0.04) * 0.6, 0.0)  # stop thud
    return out


def enter_water(rng: np.random.Generator) -> np.ndarray:
    d = 2.0
    out = np.zeros(int(d * SR))
    place(out, bandpass(noise(rng, 0.9), 500, 4000) * env(0.9, 0.35) * 0.8, 0.0)   # splash
    place(out, bandpass(noise(rng, 0.5), 80, 300) * env(0.5, 0.2) * 0.6, 0.0)      # plunge
    for _ in range(14):                                                          # bubbles
        place(out, click(rng, 300, 1200, 0.03, 0.01) * 0.35, rng.uniform(0.2, 1.4))
    return out


def open_chest(rng: np.random.Generator) -> np.ndarray:
    d = 2.0
    out = np.zeros(int(d * SR))
    place(out, bandpass(noise(rng, 0.8), 300, 900) * window(0.8) * 0.4, 0.0)      # lid creak
    place(out, click(rng, 2500, 5000, 0.02, 0.005, 0.5), 0.85)                   # latch
    for _ in range(6):                                                           # coins shaking
        place(out, click(rng, 3000, 7000, 0.02, 0.006) * 0.4, rng.uniform(1.0, 1.6))
    return out


def store_item(rng: np.random.Generator) -> np.ndarray:
    d = 0.7
    out = np.zeros(int(d * SR))
    place(out, bandpass(noise(rng, 0.5), 1200, 4000) * window(0.5) * 0.3, 0.0)   # cloth
    place(out, bandpass(noise(rng, 0.1), 200, 800) * env(0.1, 0.02) * 0.5, 0.45)  # tap
    return out


def dig_soil(rng: np.random.Generator) -> np.ndarray:
    d = 1.2
    out = np.zeros(int(d * SR))
    place(out, bandpass(noise(rng, 0.5), 200, 900) * window(0.5) * 0.5, 0.0)     # spade thrust
    for _ in range(8):                                                           # crumbling soil
        place(out, click(rng, 400, 2000, 0.04, 0.012) * 0.35, rng.uniform(0.2, 0.9))
    return out


def cut_fiber(rng: np.random.Generator) -> np.ndarray:
    d = 0.9
    out = np.zeros(int(d * SR))
    # Knife drawn through the stem: band-limited swish that rises and falls.
    swish_t = t_axis(0.25)
    place(out, bandpass(noise(rng, 0.25), 1500, 5000) * np.sin(np.pi * swish_t / 0.25) ** 2 * 0.4, 0.0)
    for _ in range(4):                                                           # fibres snapping
        place(out, click(rng, 2000, 6000, 0.015, 0.004, 0.4), rng.uniform(0.2, 0.45))
    place(out, bandpass(noise(rng, 0.4), 500, 2000) * env(0.4, 0.1) * 0.35, 0.45)  # vine drops
    return out


def use_furniture(rng: np.random.Generator) -> np.ndarray:
    d = 1.6
    out = np.zeros(int(d * SR))
    place(out, bandpass(noise(rng, 1.0), 800, 2500) * window(1.0) ** 2 * 0.25, 0.0)  # cloth settling
    creak_t = t_axis(0.7)
    creak = bandpass(noise(rng, 0.7), 180, 650) * window(0.7) * (0.5 + 0.5 * np.sin(2 * np.pi * 5 * creak_t))
    place(out, creak * 0.35, 0.3)                                                # wood or spring creak
    place(out, bandpass(noise(rng, 0.3), 60, 180) * env(0.3, 0.08) * 0.6, 0.95)  # weight settling
    return out


def craft_tap(rng: np.random.Generator) -> np.ndarray:
    # v6: fabricar é só batidas de martelo espaçadas, sem raspagem contínua (processar).
    d = 1.8
    out = np.zeros(int(d * SR))
    for at in (0.0, 0.42, 0.84, 1.26):
        tap = (click(rng, 1200, 4000, 0.08, 0.008, 0.8)
               + bandpass(noise(rng, 0.08), 250, 900) * env(0.08, 0.025) * 0.5)
        place(out, tap, at + rng.uniform(0.0, 0.01))
    return out


def combat_hit(rng: np.random.Generator) -> np.ndarray:
    d = 0.7
    out = np.zeros(int(d * SR))
    swing_t = t_axis(0.3)
    high = bandpass(noise(rng, 0.3), 1800, 4000) * (1 - swing_t / 0.3)           # swing: high to low
    low = bandpass(noise(rng, 0.3), 600, 1500) * (swing_t / 0.3)
    place(out, (high + low) * window(0.3) * 0.35, 0.0)
    place(out, click(rng, 1000, 5000, 0.04, 0.008, 0.9), 0.28)                   # impact crack
    place(out, bandpass(noise(rng, 0.25), 80, 260) * env(0.25, 0.06) * 0.7, 0.28)  # body thud
    return out


def light_fire(rng: np.random.Generator) -> np.ndarray:
    # One-shot ignition only. The campfire loop is game/art/audio/campfire-soft-loop.mp3.
    d = 2.0
    out = np.zeros(int(d * SR))
    place(out, bandpass(noise(rng, 0.25), 1500, 6000) * window(0.25) * 0.35, 0.0)  # match scrape
    place(out, click(rng, 2500, 6000, 0.02, 0.005, 0.5), 0.22)                     # head catches
    flame_t = t_axis(1.5)
    swell = (1 - np.exp(-flame_t / 0.25)) * np.exp(-flame_t / 1.0)                 # flame takes hold
    place(out, bandpass(noise(rng, 1.5), 250, 1800) * swell * 0.6, 0.4)
    for _ in range(10):                                                            # small crackles
        place(out, click(rng, 1500, 5000, 0.015, 0.004, 0.3), rng.uniform(0.5, 1.8))
    return out


def cut_log(rng: np.random.Generator) -> np.ndarray:
    d = 1.1
    out = np.zeros(int(d * SR))
    for at in (0.0, 0.42):  # two dry strokes: short, no long thud
        hit = (click(rng, 1000, 4000, 0.05, 0.006, 0.9)
               + bandpass(noise(rng, 0.05), 400, 1200) * env(0.05, 0.012) * 0.4)
        place(out, hit, at + rng.uniform(0.0, 0.01))
    # Final crack: the log splits, a sharp snap and a short splintering tail.
    place(out, click(rng, 1500, 6000, 0.05, 0.02, 1.0), 0.80)
    place(out, bandpass(noise(rng, 0.25), 800, 3000) * env(0.25, 0.05) * 0.5, 0.81)
    for _ in range(4):
        place(out, click(rng, 2000, 6000, 0.01, 0.004, 0.3), rng.uniform(0.82, 0.95))
    return out


def saw_wood(rng: np.random.Generator) -> np.ndarray:
    # v6: processar na bancada é uma raspagem contínua, sem pausas entre os golpes
    # (fabricar, por contraste, são batidas espaçadas).
    d = 1.4
    t = t_axis(d)
    fade = np.minimum(1.0, t / 0.05) * np.minimum(1.0, (d - t) / 0.05)
    rhythm = 0.7 + 0.3 * np.sin(2 * np.pi * 3.0 * t)          # slow back-and-forth swell
    rasp = bandpass(noise(rng, d), 1200, 3500) * rhythm * fade * 0.35
    out = rasp
    for _ in range(40):                                        # tooth ticks spread along the rasp
        place(out, click(rng, 2000, 5000, 0.008, 0.003, 0.25), rng.uniform(0.02, d - 0.05))
    out += bandpass(noise(rng, d), 200, 600) * env(d, 0.4) * 0.12   # wood body
    return out


def unlock_door(rng: np.random.Generator) -> np.ndarray:
    d = 1.0
    out = np.zeros(int(d * SR))
    # Key jingle: short noise bursts in 2 to 4 kHz, no pure tone.
    for at in (0.0, 0.07, 0.14, 0.2, 0.28, 0.35):
        place(out, bandpass(noise(rng, 0.08), 2000, 4000) * env(0.08, 0.012) * rng.uniform(0.5, 1.0),
              at + rng.uniform(0.0, 0.01))
    # Latch click after the key turns.
    place(out, click(rng, 2500, 5000, 0.03, 0.006, 0.8), 0.52)
    place(out, bandpass(noise(rng, 0.06), 1000, 3000) * env(0.06, 0.01) * 0.3, 0.52)
    return out


def shower(rng: np.random.Generator) -> np.ndarray:
    d = 3.0
    t = t_axis(d)
    # Falling water: wide filtered noise with a slow change in flow, plus a low body.
    flow = bandpass(noise(rng, d), 1500, 7000) * (0.75 + 0.25 * np.sin(2 * np.pi * 0.7 * t + 1.1))
    out = flow * 0.35 + bandpass(noise(rng, d), 200, 900) * 0.25
    for _ in range(30):  # short splashes on the tiles
        place(out, click(rng, 2000, 7000, 0.015, 0.004, 0.25), rng.uniform(0.05, d * 0.8))
    # Natural fade: the water eases in and eases off over the last 0.9 s.
    fade_in = np.sin(np.pi / 2 * np.clip(t / 0.08, 0, 1))
    fade_out = np.sin(np.pi / 2 * np.clip((d - t) / 0.9, 0, 1))
    return out * fade_in * fade_out


def weather_change(rng: np.random.Generator) -> np.ndarray:
    d = 1.5
    # One breath of wind, rising and falling.
    return bandpass(noise(rng, d), 90, 900) * window(d) ** 2 + bandpass(noise(rng, d), 900, 2500) * window(d) ** 2 * 0.1


def day_night_change(rng: np.random.Generator) -> np.ndarray:
    d = 2.0
    t = t_axis(d)
    out = np.zeros(int(d * SR))
    # Soft strike: a short filtered-noise touch, no pure tone at the attack.
    place(out, bandpass(noise(rng, 0.1), 1500, 4000) * env(0.1, 0.02, 0.001) * 0.5, 0.0)
    # Low tonal touch that enters after the strike and fades slowly (kept quiet: a tone, not a beep).
    out += np.sin(2 * np.pi * 196 * t) * (1 - np.exp(-t / 0.12)) * np.exp(-t / 0.6) * 0.04
    # Long tail of filtered noise.
    out += bandpass(noise(rng, d), 400, 1600) * env(d, 0.6, 0.05) * 0.25
    return out


# ------------------------------------------------------------- v6 (novos sons)

def charcoal_kiln(rng: np.random.Generator) -> np.ndarray:
    """caieira: forno de carvão, fumaça grave e estalos de lenha; ruído grave com crepitar."""
    d = 3.0
    t = t_axis(d)
    smoke = bandpass(noise(rng, d), 80, 400) * (0.6 + 0.4 * np.sin(2 * np.pi * 0.5 * t)) * window(d) ** 0.5
    bed = bandpass(noise(rng, d), 1000, 3000) * window(d) * 0.08
    out = smoke * 0.6 + bed
    for at in rng.uniform(0.2, 2.8, 9):                       # wood snaps inside the pile
        place(out, click(rng, 800, 4000, 0.015, 0.005, 0.6), at)
    for at in (1.2, 2.1):                                     # a log settling
        place(out, bandpass(noise(rng, 0.3), 60, 180) * env(0.3, 0.08) * 0.5, at)
    return out


def stone_furnace(rng: np.random.Generator) -> np.ndarray:
    """fornalha: rugido de fogo com fole; ruído filtrado com sopro periódico."""
    d = 2.6
    t = t_axis(d)
    roar = bandpass(noise(rng, d), 120, 1000)
    bellows = (0.5 + 0.5 * np.sin(2 * np.pi * 1.4 * t)) ** 2  # one puff per bellows stroke
    out = roar * (0.3 + 0.7 * bellows) * window(d) ** 0.3 * 0.6
    for at in rng.uniform(0.3, 2.4, 6):                       # sparks cracking
        place(out, click(rng, 1500, 5000, 0.015, 0.004, 0.3), at)
    return out


def magic_cast(rng: np.random.Generator) -> np.ndarray:
    """magia-habilidade: centelhas de ruído com varredura rápida para cima (v7).

    Antes era um chiado longo de 1,1 s, com centróide 11,7% acima do buff. Agora é uma
    varredura curta de 1500 a 8000 Hz com centelhas agudas: o brilho médio sobe e o
    caráter (estalos) difere do sopro do buff.
    """
    d = 0.8
    t = t_axis(d)
    sweep = rising_noise(rng, d, 1500, 8000, slices=12) * np.sin(np.pi * t / d) ** 0.5 * 0.2
    out = sweep
    for at in rng.uniform(0.05, 0.7, 14):                     # centelhas
        place(out, click(rng, 3500, 9000, 0.012, 0.004, 0.35), at)
    return out


def teleport(rng: np.random.Generator) -> np.ndarray:
    """teleporte: varredura de ruído crescente e, no fim, um estalo."""
    d = 1.2
    t = t_axis(d)
    sweep_in = rising_noise(rng, d, 300, 5000) * (0.3 + 0.7 * (t / d) ** 2) * 0.25
    out = sweep_in * np.minimum(1.0, t / 0.02) * np.clip((d - t) / 0.05, 0, 1)
    place(out, click(rng, 2500, 7000, 0.08, 0.02, 1.0), 1.08)  # snap at the end
    return out


def buff_breath(rng: np.random.Generator) -> np.ndarray:
    """buff: sopro suave com um pequeno tinido de ruído."""
    d = 0.9
    t = t_axis(d)
    out = bandpass(noise(rng, d), 500, 2000) * np.sin(np.pi * t / d) ** 2 * 0.5
    for at in (0.35, 0.5, 0.62):                              # faint shimmer
        place(out, click(rng, 4000, 8000, 0.03, 0.008, 0.4), at)
    return out


def wash_hands(rng: np.random.Generator) -> np.ndarray:
    """lavagem: esfregar com espuma; ruído de fricção com água, em ritmo de esfregação."""
    d = 2.4
    t = t_axis(d)
    rub = 0.5 + 0.5 * np.sin(2 * np.pi * 3.0 * t)
    friction = bandpass(noise(rng, d), 1000, 4000) * rub * 0.35
    water = bandpass(noise(rng, d), 400, 1500) * (0.6 + 0.4 * rub) * 0.15
    out = (friction + water) * np.minimum(1.0, t / 0.1) * np.clip((d - t) / 0.3, 0, 1)
    for at in rng.uniform(0.1, 2.2, 14):                      # foam bubbles popping
        place(out, click(rng, 1500, 4000, 0.02, 0.005, 0.3), at)
    return out


def bath_tub(rng: np.random.Generator) -> np.ndarray:
    """tina: água enchendo e respingos de banheira."""
    d = 3.0
    t = t_axis(d)
    flow = bandpass(noise(rng, d), 600, 3500) * (0.2 + 0.8 * t / d) * 0.3
    body = bandpass(noise(rng, d), 150, 500) * (0.2 + 0.8 * t / d) * 0.2
    out = (flow + body) * np.clip((d - t) / 0.3, 0, 1)
    for at in rng.uniform(0.4, 2.8, 12):                      # splashes against the tub
        place(out, click(rng, 1000, 5000, 0.02, 0.006) * 0.35, at)
    place(out, bandpass(noise(rng, 0.6), 200, 600) * env(0.6, 0.2) * 0.3, 2.2)  # last gurgle
    return out


def sharpen_blade(rng: np.random.Generator) -> np.ndarray:
    """afiar: pedra de amolar, quatro passadas curtas e agudas."""
    d = 1.6
    out = np.zeros(int(d * SR))
    for i in range(4):
        at = 0.01 + i * 0.36                                  # first stroke at once: no lead-in silence
        stroke_t = t_axis(0.28)
        stroke = bandpass(noise(rng, 0.28), 2000, 6000) * np.sin(np.pi * stroke_t / 0.28) ** 2
        place(out, stroke * 0.35, at)
    for _ in range(10):                                       # fine grit ticks
        place(out, click(rng, 3000, 8000, 0.006, 0.002, 0.25), rng.uniform(0.1, 1.5))
    return out


def gather_batch(rng: np.random.Generator) -> np.ndarray:
    """recolher-lote: juntar a lenha ou o carvão do lote; rumor de pilha e três baques."""
    d = 1.6
    out = bandpass(noise(rng, 1.0), 400, 1800) * window(1.0) ** 2 * 0.3
    out = np.concatenate([np.zeros(int(0.1 * SR)), out, np.zeros(int(d * SR) - int(0.1 * SR) - len(out))])
    for at in (0.3, 0.7, 1.15):
        place(out, bandpass(noise(rng, 0.12), 120, 500) * env(0.12, 0.03) * 0.7, at)
        place(out, click(rng, 1500, 4000, 0.02, 0.005, 0.4), at)
    return out


def drink_potion(rng: np.random.Generator) -> np.ndarray:
    """beber-pocao: três goles, um engolir e a garrafa pousada."""
    d = 1.4
    out = np.zeros(int(d * SR))
    for at in (0.01, 0.33, 0.66):                             # first gulp at once: no lead-in silence
        place(out, bandpass(noise(rng, 0.18), 250, 900) * env(0.18, 0.06) * 0.6, at)
    place(out, bandpass(noise(rng, 0.3), 800, 2500) * window(0.3) ** 2 * 0.3, 0.15)  # swallow
    place(out, click(rng, 3000, 6000, 0.03, 0.008, 0.5), 1.1)                          # bottle set down
    return out


def coins_trade(rng: np.random.Generator) -> np.ndarray:
    """compra-venda: moedas batendo e papel; para compra, venda e aluguel."""
    d = 0.9
    out = np.zeros(int(d * SR))
    for at in (0.0, 0.09, 0.17, 0.3, 0.4):
        place(out, click(rng, 3000, 8000, 0.03, 0.008, 0.5), at + rng.uniform(0, 0.005))
    place(out, bandpass(noise(rng, 0.4), 1200, 4000) * env(0.4, 0.1) * 0.2, 0.45)     # paper
    return out


def offer_fruit(rng: np.random.Generator) -> np.ndarray:
    """oferecer-fruta: folhagem, um pop de fruta e a mão que entrega."""
    d = 0.8
    out = np.zeros(int(d * SR))
    place(out, bandpass(noise(rng, 0.35), 800, 3000) * env(0.35, 0.1) * 0.35, 0.0)
    place(out, click(rng, 1000, 3000, 0.03, 0.01, 0.6), 0.3)
    place(out, bandpass(noise(rng, 0.12), 150, 450) * env(0.12, 0.03) * 0.4, 0.5)
    return out


def learn_ability(rng: np.random.Generator) -> np.ndarray:
    """aprender-tecnica: três pequenos tinidos crescentes e um brilho final."""
    d = 1.2
    out = np.zeros(int(d * SR))
    for i, at in enumerate((0.0, 0.25, 0.5)):
        place(out, bandpass(noise(rng, 0.2), 2500 + i * 800, 5000 + i * 800) * env(0.2, 0.06) * 0.35, at)
    place(out, rising_noise(rng, 0.5, 1500, 5000) * window(0.5) * 0.15, 0.7)
    place(out, click(rng, 4000, 8000, 0.05, 0.02, 0.4), 0.8)
    return out


# ------------------------------------------------------------- v7 (novos sons)

def dodge(rng: np.random.Generator) -> np.ndarray:
    """esquiva: sopro curto de ar com tecido; ruído filtrado, sem tom puro."""
    d = 0.5
    t = t_axis(d)
    breath = bandpass(noise(rng, d), 600, 2800) * np.sin(np.pi * t / d) ** 1.5 * 0.5   # sopro de ar
    out = breath
    place(out, bandpass(noise(rng, 0.18), 1500, 4500) * env(0.18, 0.05) * 0.3, 0.05)  # tecido que abre
    return out


def gather_ingots(rng: np.random.Generator) -> np.ndarray:
    """recolher-lingote: lingotes tinindo na pilha (ruído metálico) e um despejo curto."""
    d = 1.5
    out = np.zeros(int(d * SR))
    for at in (0.005, 0.25, 0.42, 0.66):                    # lingotes batendo uns nos outros (sem silêncio inicial)
        place(out, bandpass(noise(rng, 0.25), 3000, 7000) * env(0.25, 0.035, 0.0005) * 0.5,
              at + rng.uniform(0.0, 0.01))
    place(out, bandpass(noise(rng, 0.45), 900, 3500) * env(0.45, 0.12) * 0.35, 0.8)   # despejo curto
    for at in (0.9, 1.05):                                  # dois tinidos finais
        place(out, bandpass(noise(rng, 0.2), 3500, 8000) * env(0.2, 0.03) * 0.3, at)
    return out


def gather_twig(rng: np.random.Generator) -> np.ndarray:
    """coletar-graveto: dois estalos secos e um roçar curto de folhagem."""
    d = 0.5
    out = np.zeros(int(d * SR))
    place(out, click(rng, 2500, 6000, 0.03, 0.008, 0.8), 0.0)                        # estalo seco
    place(out, bandpass(noise(rng, 0.12), 1200, 3500) * env(0.12, 0.03) * 0.3, 0.0)
    place(out, click(rng, 2000, 5000, 0.025, 0.007, 0.6), 0.16)                      # segundo estalo
    place(out, bandpass(noise(rng, 0.25), 1500, 4000) * env(0.25, 0.06) * 0.12, 0.2) # roçar
    return out


def gather_stone(rng: np.random.Generator) -> np.ndarray:
    """coletar-pedra: pedra solta tirada do chão; toque seco de pedra e terra cedendo."""
    d = 0.6
    out = np.zeros(int(d * SR))
    place(out, bandpass(noise(rng, 0.2), 200, 700) * env(0.2, 0.05) * 0.5, 0.0)     # terra cedendo
    place(out, click(rng, 1800, 5500, 0.03, 0.008, 0.9), 0.08)                       # pedra na pedra
    place(out, click(rng, 2500, 6000, 0.02, 0.006, 0.35), 0.2)                       # pedra que rola
    return out


def gather_leaves(rng: np.random.Generator) -> np.ndarray:
    """coletar-folhas: maço de folhas secas farfalhando, estalos finos e o toque da mão."""
    d = 0.9
    out = np.zeros(int(d * SR))
    place(out, bandpass(noise(rng, 0.6), 2000, 6500) * env(0.6, 0.15) * 0.3, 0.0)    # farfalhar
    for _ in range(8):
        place(out, click(rng, 2200, 7000, 0.02, 0.004, 0.3), rng.uniform(0.02, 0.5))
    place(out, bandpass(noise(rng, 0.15), 150, 500) * env(0.15, 0.03) * 0.4, 0.5)    # maço na mão
    return out


def gather_branch(rng: np.random.Generator) -> np.ndarray:
    """coletar-galho: galho forte que se solta, com estalo grave e folhas."""
    d = 0.8
    out = np.zeros(int(d * SR))
    place(out, click(rng, 1000, 4000, 0.05, 0.01, 0.9), 0.0)                         # galho se soltando
    place(out, bandpass(noise(rng, 0.2), 300, 1200) * env(0.2, 0.04) * 0.5, 0.0)     # madeira que cede
    place(out, bandpass(noise(rng, 0.4), 800, 3000) * env(0.4, 0.1) * 0.25, 0.15)    # folhas
    return out


def place_furniture(rng: np.random.Generator) -> np.ndarray:
    """colocar-movel: pousar o móvel no quarto; arrasto curto, batida grave e quina."""
    d = 0.9
    out = np.zeros(int(d * SR))
    t = t_axis(0.3)
    place(out, bandpass(noise(rng, 0.3), 250, 1200) * np.sin(np.pi * t / 0.3) ** 2 * 0.25, 0.0)
    place(out, bandpass(noise(rng, 0.35), 60, 160) * env(0.35, 0.07) * 0.9, 0.32)     # pousa no chão
    place(out, bandpass(noise(rng, 0.1), 400, 1500) * env(0.1, 0.02) * 0.35, 0.33)    # quina
    return out


def equip_gear(rng: np.random.Generator) -> np.ndarray:
    """equipar (e desequipar): tecido roçando e uma fivela; o mesmo som nos dois sentidos."""
    d = 0.7
    out = np.zeros(int(d * SR))
    place(out, bandpass(noise(rng, 0.5), 800, 2500) * window(0.5) ** 2 * 0.3, 0.0)   # tecido
    place(out, bandpass(noise(rng, 0.12), 1200, 3000) * env(0.12, 0.025) * 0.3, 0.3)  # alça
    place(out, click(rng, 2000, 5000, 0.02, 0.005, 0.6), 0.36)                        # fivela
    return out


def tutorial_page(rng: np.random.Generator) -> np.ndarray:
    """tutorial-passo: folha de papel virando e um toque suave (orientação de chegada)."""
    d = 0.5
    out = np.zeros(int(d * SR))
    place(out, bandpass(noise(rng, 0.35), 1500, 5000) * window(0.35) ** 2 * 0.25, 0.0)  # papel virando
    place(out, click(rng, 3000, 6000, 0.02, 0.006, 0.4), 0.3)                            # toque
    return out


def gesture_cloth(rng: np.random.Generator) -> np.ndarray:
    """gesto: acenar ou dançar; farfalhar de roupa, sem batidas.

    v8: 0,6 s (antes 0,4 s, abaixo do piso de 0,5 s para ações). O ajuste é do som, não da regra.
    """
    d = 0.6
    return bandpass(noise(rng, d), 800, 2500) * window(d) ** 2 * 0.25


def stand_up(rng: np.random.Generator) -> np.ndarray:
    """levantar: roupa se movendo e um apoio leve no chão."""
    d = 0.5
    out = np.zeros(int(d * SR))
    place(out, bandpass(noise(rng, 0.4), 600, 2000) * window(0.4) ** 2 * 0.25, 0.0)  # roupa
    place(out, bandpass(noise(rng, 0.15), 80, 250) * env(0.15, 0.04) * 0.5, 0.22)     # apoio
    return out


def key_handover(rng: np.random.Generator) -> np.ndarray:
    """chave-entregar: tinido de chave passado de mão em mão; sem trinco (destrancar-porta tem trinco)."""
    d = 0.8
    out = np.zeros(int(d * SR))
    for at in (0.0, 0.06, 0.12, 0.2):
        place(out, bandpass(noise(rng, 0.08), 2000, 4000) * env(0.08, 0.012) * rng.uniform(0.5, 1.0),
              at + rng.uniform(0.0, 0.01))
    place(out, bandpass(noise(rng, 0.3), 500, 1500) * window(0.3) ** 2 * 0.2, 0.35)  # bolso e mão
    return out


def coin_payment(rng: np.random.Generator) -> np.ndarray:
    """pagamento-moedas (v8): moedas caindo e tilintando numa superfície; recompensa, diária e entrega.

    Só moedas, sem papel, com um tilintar agudo no fim. Diferente de compra-venda (moedas e papel).
    """
    d = 0.8
    out = np.zeros(int(d * SR))
    for at in (0.0, 0.07, 0.13, 0.2, 0.26, 0.42, 0.5):
        place(out, click(rng, 4500, 9000, 0.03, 0.007, 0.5), at + rng.uniform(0, 0.004))
    place(out, bandpass(noise(rng, 0.25), 2500, 6000) * env(0.25, 0.06) * 0.15, 0.45)  # tilintar
    return out


def contract_paper(rng: np.random.Generator) -> np.ndarray:
    """contrato-papel (v8): folha desdobrada e um carimbo seco; aceitar, cancelar ou ajustar contrato."""
    d = 0.7
    out = np.zeros(int(d * SR))
    place(out, bandpass(noise(rng, 0.5), 1200, 4500) * window(0.5) ** 2 * 0.3, 0.0)   # papel desdobrando
    place(out, bandpass(noise(rng, 0.05), 300, 1200) * env(0.05, 0.012) * 0.6, 0.52)  # carimbo
    place(out, click(rng, 1500, 3000, 0.02, 0.006, 0.4), 0.52)                        # pancada do carimbo
    return out


# Sugestões: eventos marcados como "inexistente" no mapeamento. Não entram no catálogo
# nem são gerados; ficam aqui para uso futuro, caso o evento passe a existir.
SUGESTOES = {
    "coletar-capim": gather_grass,
    "escorregar": slip,
    "plantar": dig_soil,
    "porta-fechar": door_close,
    "bater-na-porta": knock_door,
}


# ------------------------------------------------------------------ weather

def periodic_noise(rng: np.random.Generator, duration: float, lo: float, hi: float) -> np.ndarray:
    return bandpass(noise(rng, duration), lo, hi)


def wind(rng: np.random.Generator, duration: float = 30.0, strength: float = 1.0) -> np.ndarray:
    base = periodic_noise(rng, duration, 90, 900)
    gust = 0.45 + 0.35 * lfo(duration, 2) + 0.2 * lfo(duration, 5, 1.3)
    return base * gust * strength


def snow(rng: np.random.Generator, duration: float = 30.0, density: float = 1.0) -> np.ndarray:
    out = periodic_noise(rng, duration, 120, 700) * 0.6
    for _ in range(int(180 * density)):
        place_wrap(out, click(rng, 4000, 9000, 0.03, 0.008, rng.uniform(0.02, 0.05)),
                   rng.uniform(0, duration))
    return out


def rain(rng: np.random.Generator, duration: float = 30.0, heavy: float = 1.0,
         top_hz: float = 9000) -> np.ndarray:
    out = periodic_noise(rng, duration, 1500, top_hz) * 0.5 * heavy
    out += periodic_noise(rng, duration, 150, 700) * 0.3 * (0.8 + 0.2 * lfo(duration, 1))
    for _ in range(int(900 * heavy)):
        # Each drop: a sharp noise tick plus a very short pitch-falling drip, quiet.
        amp = rng.uniform(0.02, 0.07)
        drop = (click(rng, 1000, 4000, 0.03, 0.005, 1.0)
                + sweep(2500, 1200, 0.03) * env(0.03, 0.012) * 0.3)
        place_wrap(out, drop, rng.uniform(0, duration), amp)
    return out


def storm(rng: np.random.Generator, duration: float = 30.0) -> np.ndarray:
    # Band of the rain limited to 6 kHz: the loop seam must not stand out from the steps.
    out = rain(rng, duration, heavy=1.5, top_hz=6000)
    gust = 0.35 + 0.65 * (0.5 + 0.5 * np.sin(2 * np.pi * 2 * t_axis(duration) / duration)) ** 2
    gust = gust + 0.2 * lfo(duration, 7)
    out += periodic_noise(rng, duration, 80, 1200) * 1.2 * gust
    out += periodic_noise(rng, duration, 30, 120) * 0.3 * lfo(duration, 1)
    return out


def thunder_short(rng: np.random.Generator) -> np.ndarray:
    d = 3.0
    t = t_axis(d)
    out = np.zeros(int(d * SR))
    place(out, click(rng, 300, 6000, 0.25, 0.05, 0.6), 0.0)
    out += bandpass(noise(rng, d), 25, 180) * (1 - np.exp(-t / 0.15)) * np.exp(-t / 1.1) * 1.2
    return out


def thunder_long(rng: np.random.Generator) -> np.ndarray:
    # v6: 4,5 s (antes 7 s); a cauda continua decaindo até o fim.
    d = 4.5
    t = t_axis(d)
    rumble = bandpass(noise(rng, d), 25, 200) * (1 - np.exp(-t / 0.4)) * np.exp(-t / 1.4)
    return rumble * (0.7 + 0.3 * np.sin(2 * np.pi * 1.5 * t)) * 1.3


# ------------------------------------------------------------------ catalog

def build_catalog() -> list[dict]:
    """Each item: id, category, group ('passo', 'oneshot' or 'loop'), render(rng)."""
    catalog: list[dict] = []
    for terrain in TERRAINS:
        for mode in MODES:
            for variant in range(1, VARIANTS + 1):
                catalog.append({"id": f"passo-{terrain}-{mode}-{variant}", "category": "passos",
                                "group": "passo",
                                "render": lambda r, t=terrain, m=mode: footstep(r, t, m)})

    one_shots = [
        ("pular", "acoes", jump_effort, 0.7),
        ("cortar-arvore", "acoes", chop_tree, 0.7),
        ("arvore-cai", "acoes", tree_fall, 0.7),
        ("quebrar-pedra", "acoes", stone_break, 0.7),
        ("coletar-fruta", "acoes", gather_fruit, 0.6),
        ("coletar-cipo", "acoes", cut_fiber, 0.6),
        ("mover-movel-leve", "acoes", lambda r: move_furniture(r, heavy=False), 0.6),
        ("mover-movel-pesado", "acoes", lambda r: move_furniture(r, heavy=True), 0.7),
        ("usar-movel", "acoes", use_furniture, 0.6),
        ("fabricar", "acoes", craft_tap, 0.6),
        ("combate-golpe", "acoes", combat_hit, 0.7),
        ("acender-fogueira", "acoes", light_fire, 0.6),
        ("girar", "acoes", turn, 0.35),
        ("sentar-no-chao", "acoes", sit_ground, 0.5),
        ("cair-no-chao", "acoes", fall_down, 0.7),
        ("entrar-na-agua", "acoes", enter_water, 0.7),
        ("guardar-item", "acoes", store_item, 0.4),
        ("abrir-bau", "acoes", open_chest, 0.6),
        ("porta-abrir", "portas", lambda r: door_open(r), 0.6),
        ("entrar-estabelecimento", "portas", enter_building, 0.7),
        # v6: as duas portas têm som próprio (antes compartilhavam porta-abrir). Os nomes
        # novos ocupam as posições antigas, então as sementes dos demais sons não mudam.
        ("porta-saida", "portas", door_exit, 0.7),
        ("porta-quarto", "portas", door_room, 0.5),
        ("trovao-curto", "clima", thunder_short, 0.8),
        ("trovao-longo", "clima", thunder_long, 0.8),
    ]
    # Sons criados na v5 entram no fim do catálogo: as sementes dos sons anteriores
    # (incluindo os loops) continuam iguais, e só mudam os que foram corrigidos.
    later_one_shots = [
        ("cortar-tora", "acoes", cut_log, 0.7),
        ("processar", "acoes", saw_wood, 0.6),
        ("usar-chuveiro", "acoes", shower, 0.6),
        ("destrancar-porta", "portas", unlock_door, 0.6),
        ("transicao-clima", "clima", weather_change, 0.6),
        ("transicao-dia-noite", "clima", day_night_change, 0.6),
        # v6: sons novos, no fim do catálogo.
        ("caieira", "acoes", charcoal_kiln, 0.6),
        ("fornalha", "acoes", stone_furnace, 0.6),
        ("magia-habilidade", "acoes", magic_cast, 0.6),
        ("teleporte", "acoes", teleport, 0.6),
        ("buff", "acoes", buff_breath, 0.6),
        ("lavagem", "acoes", wash_hands, 0.6),
        ("tina", "acoes", bath_tub, 0.6),
        ("afiar", "acoes", sharpen_blade, 0.6),
        ("recolher-lote", "acoes", gather_batch, 0.6),
        ("beber-pocao", "acoes", drink_potion, 0.6),
        ("compra-venda", "acoes", coins_trade, 0.6),
        ("oferecer-fruta", "acoes", offer_fruit, 0.6),
        ("aprender-tecnica", "acoes", learn_ability, 0.6),
        # v7: sons novos, no fim do catálogo (as sementes dos anteriores não mudam).
        ("esquiva", "acoes", dodge, 0.5),
        ("recolher-lingote", "acoes", gather_ingots, 0.6),
        ("coletar-graveto", "acoes", gather_twig, 0.6),
        ("coletar-pedra", "acoes", gather_stone, 0.6),
        ("coletar-folhas", "acoes", gather_leaves, 0.6),
        ("coletar-galho", "acoes", gather_branch, 0.6),
        ("colocar-movel", "acoes", place_furniture, 0.6),
        ("equipar", "acoes", equip_gear, 0.5),
        ("tutorial-passo", "acoes", tutorial_page, 0.5),
        ("gesto", "acoes", gesture_cloth, 0.4),
        ("levantar", "acoes", stand_up, 0.5),
        ("chave-entregar", "portas", key_handover, 0.5),
        # v8: sons novos, no fim do catálogo (as sementes dos anteriores não mudam).
        ("pagamento-moedas", "acoes", coin_payment, 0.6),
        ("contrato-papel", "acoes", contract_paper, 0.6),
    ]
    for name, category, fn, peak in one_shots:
        catalog.append({"id": name, "category": category, "group": "oneshot", "peak": peak,
                        "render": fn})

    loops = [
        ("vento-fraco", lambda r: wind(r, strength=0.5)),
        ("vento", lambda r: wind(r, strength=1.0)),
        ("vento-forte", lambda r: wind(r, strength=1.4)),
        ("neve-leve", lambda r: snow(r, density=0.5)),
        ("neve-caindo", lambda r: snow(r, density=1.0)),
        ("neve-forte", lambda r: snow(r, density=1.8)),
        ("chuva-leve", lambda r: rain(r, heavy=0.5)),
        ("chuva", lambda r: rain(r, heavy=1.0)),
        ("chuva-forte", lambda r: rain(r, heavy=1.5)),
        ("tempestade", storm),
    ]
    for name, fn in loops:
        catalog.append({"id": name, "category": "clima", "group": "loop", "render": fn})
    for name, category, fn, peak in later_one_shots:
        catalog.append({"id": name, "category": category, "group": "oneshot", "peak": peak,
                        "render": fn})
    return catalog


def remove_dc_and_fade(x: np.ndarray, fade_out: bool = True) -> np.ndarray:
    x = x - np.mean(x)
    if fade_out:  # loops must not fade: their end has to meet their start
        fade = min(len(x), int(0.005 * SR))
        x[-fade:] *= np.linspace(1, 0, fade)
    return x


def write_wav(path: Path, mono: np.ndarray) -> None:
    samples = np.clip(mono * 32767, -32768, 32767).astype(np.int16)
    stereo = np.empty(len(samples) * 2, dtype=np.int16)
    stereo[0::2] = samples
    stereo[1::2] = samples
    with wave.open(str(path), "wb") as handle:
        handle.setnchannels(2)
        handle.setsampwidth(2)
        handle.setframerate(SR)
        handle.writeframes(stereo.tobytes())


def level_all(catalog: list[dict], raws: dict[str, np.ndarray]) -> dict[str, np.ndarray]:
    out: dict[str, np.ndarray] = {}
    footsteps = [i["id"] for i in catalog if i["group"] == "passo"]
    step_peak = max(np.max(np.abs(raws[k])) for k in footsteps)
    loops = [i["id"] for i in catalog if i["group"] == "loop"]
    reference = raws[LOOP_REFERENCE]
    loop_gain = (10 ** (LOOP_RMS_DBFS / 20)) / math.sqrt(np.mean(reference ** 2))
    loop_peak = max(np.max(np.abs(raws[k])) for k in loops) * loop_gain
    loop_scale = min(1.0, PEAK_CEILING / loop_peak)

    for item in catalog:
        key = item["id"]
        x = remove_dc_and_fade(raws[key].copy(), fade_out=item["group"] != "loop")
        if item["group"] == "passo":
            out[key] = x * FOOTSTEP_PEAK / step_peak
        elif item["group"] == "oneshot" and key in RMS_TARGETS:
            out[key] = fit_rms(x, RMS_TARGETS[key])
        elif item["group"] == "oneshot":
            peak = min(item.get("peak", DEFAULT_ONE_SHOT_PEAK), ONE_SHOT_CEILING)
            out[key] = x * peak / np.max(np.abs(x))
        else:
            out[key] = x * loop_gain * loop_scale
    return out


def is_reserved(item_id: str) -> bool:
    return item_id in RESERVED_ONE_SHOTS or any(
        item_id.startswith(f"passo-{terrain}-") for terrain in RESERVED_TERRAINS)


def new_manifest() -> dict:
    return {"schema_version": 2,
            "origin": "Efeitos sonoros originais gerados por scripts/compose-game-sfx.py "
                      "a partir de ruído e envelopes. Sem gravações ou samples de terceiros.",
            "sample_rate": SR, "effects": []}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--wav-dir", type=Path, required=True)
    parser.add_argument("--out-dir", type=Path, required=True)
    parser.add_argument("--reserve-dir", type=Path, default=None,
                        help="pasta separada para os passos de terrenos ainda sem chão no mundo "
                             "(RESERVED_TERRAINS) e para os sons sem regra no servidor "
                             "(RESERVED_ONE_SHOTS). Sem esta opção, eles não são gerados.")
    args = parser.parse_args()
    args.wav_dir.mkdir(parents=True, exist_ok=True)
    args.out_dir.mkdir(parents=True, exist_ok=True)
    if args.reserve_dir:
        args.reserve_dir.mkdir(parents=True, exist_ok=True)

    catalog = build_catalog()
    raws: dict[str, np.ndarray] = {}
    for index, item in enumerate(catalog):
        raws[item["id"]] = item["render"](np.random.default_rng(1000 + index))
    # Normalização por grupo sobre o catálogo inteiro, reservados incluídos: o nível de
    # cada passo não muda por causa da separação das pastas.
    leveled = level_all(catalog, raws)

    manifests = {"main": new_manifest(), "reserve": new_manifest()}
    for item in catalog:
        reserved = is_reserved(item["id"])
        if reserved and args.reserve_dir is None:
            continue
        target = args.reserve_dir if reserved else args.out_dir
        manifest = manifests["reserve" if reserved else "main"]
        mono = leveled[item["id"]]
        wav = (args.reserve_dir if reserved else args.wav_dir) / f"{item['id']}.wav"
        mp3 = target / f"{item['id']}.mp3"
        write_wav(wav, mono)
        subprocess.run(["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-i", str(wav),
                        "-c:a", "libmp3lame", "-b:a", "160k", "-ac", "2", str(mp3)], check=True)
        peak = float(np.max(np.abs(mono)))
        rms = float(np.sqrt(np.mean(mono ** 2)))
        manifest["effects"].append({
            "id": item["id"], "category": item["category"], "group": item["group"],
            "duration_seconds": round(len(mono) / SR, 3),
            "peak_dbfs": round(20 * math.log10(max(peak, 1e-9)), 2),
            "rms_dbfs": round(20 * math.log10(max(rms, 1e-9)), 2),
            "file": mp3.name,
        })
        print(f"{'[reserva] ' if reserved else ''}{item['id']}: {len(mono) / SR:.2f}s "
              f"peak {20 * math.log10(max(peak, 1e-9)):.1f} "
              f"rms {20 * math.log10(max(rms, 1e-9)):.1f}")

    (args.out_dir / "sfx-manifest.json").write_text(
        json.dumps(manifests["main"], ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    if args.reserve_dir:
        (args.reserve_dir / "sfx-manifest.json").write_text(
            json.dumps(manifests["reserve"], ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
