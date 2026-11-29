// Seleção de quadro do personagem em camadas. Pura: não lê relógio nem DOM.
// Ações do jogo -> animações do paper doll. Ação sem arte devolve { supported: false }
// para o chamador usar o renderizador antigo (avatar-sprites).
import { PAPERDOLL_FACINGS, paperdollLayersFor } from './paperdoll-manifest.mjs';

export const PAPERDOLL_ACTIONS = Object.freeze({
  idle: 'parado',
  walk: 'andar',
  run: 'correr',
  wave: 'acenar',
  'walk-wave': 'andar_acenando',
  dance: 'dancar',
  jump: 'pular',
  'sit-ground': 'sentar_chao',
  'sit-chair': 'sentar_cadeira',
  crouch: 'agachar',
  'crouch-walk': 'agachar_andar',
  chop: 'golpear',
  'use-tool': 'golpear',
});

// Ações que o jogo (selectAvatarFrame) pode devolver e que ainda não têm arte no paper doll
// (combinações com aceno no ar ou sentado): continuam no renderizador antigo.
export const PAPERDOLL_UNSUPPORTED_ACTIONS = Object.freeze(['jump-wave', 'sit-ground-wave', 'sit-chair-wave']);

// Como cada animação escolhe o quadro:
//  clock  - laço pelo relógio (ou por `elapsedMs` desde o início do gesto); aceita `frame`, exceto parado
//           (o idle do jogo tem 1 quadro, então o `frame` 0 dele não pode congelar o fôlego do parado).
//  cycle  - ciclo de passada de 8 quadros pela `phase` (rad) do jogo; aceita `frame`.
//  strike - golpe de ferramenta: `progress` 0..1 ou `elapsedMs`; sem laço.
//  jump   - `frame` do jogo, ou transição/altura/velocidade, ou `progress`/`elapsedMs`; sem laço.
//  pose   - entra/sai de uma pose e fica no último quadro (estável): usa `transition` +
//           `transitionProgress`, ou `progress`/`elapsedMs`; sem nada disso, pose final. Ignora `frame`,
//           porque no jogo antigo o quadro 4 era "estável" e aqui o estável é o 7.
const KINDS = Object.freeze({
  parado: 'clock', acenar: 'clock', dancar: 'clock',
  andar: 'cycle', correr: 'cycle', andar_acenando: 'cycle', agachar_andar: 'cycle',
  golpear: 'strike', pular: 'jump',
  sentar_chao: 'pose', sentar_cadeira: 'pose', agachar: 'pose',
});

const ENTER_TRANSITIONS = new Set(['sit-down', 'crouch-down']);
const LEAVE_TRANSITIONS = new Set(['stand-up', 'crouch-up']);
// Mesmo ápice de selectAvatarFrame (velocidade de salto 5,4 e gravidade 14).
const JUMP_APEX = 5.4 * 5.4 / (2 * 14);

const SOURCE_CODES = Object.freeze({ S: 0, SE: 1, L: 2, NE: 3, N: 4, NO: 5, O: 6, SO: 7 });
const TAU = Math.PI * 2;

function finite(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

const clampFrame = (frame, count) => Math.min(count - 1, Math.max(0, Math.floor(frame)));

/** Nome do jogo (south...), código do Blender (S, SE, L...) ou índice -> índice 0..7. */
export function paperdollDirection(facing) {
  if (typeof facing === 'string') {
    const byName = PAPERDOLL_FACINGS.indexOf(facing);
    if (byName >= 0) return byName;
    return Object.hasOwn(SOURCE_CODES, facing) ? SOURCE_CODES[facing] : 0;
  }
  const index = finite(facing);
  return index === null ? 0 : ((Math.floor(index) % 8) + 8) % 8;
}

function jumpFrame(input, count, duration) {
  const transition = input.transition;
  const progress = Math.max(0, Math.min(1, finite(input.transitionProgress) ?? 0));
  if (transition === 'jump-takeoff') return clampFrame(Math.min(2, Math.floor(progress * 3)), count);
  if (transition === 'jump-land') return clampFrame(5 + Math.min(2, Math.floor(progress * 3)), count);
  const z = finite(input.z), vz = finite(input.vz);
  if (z !== null || vz !== null) {
    const height = Math.max(0, Math.min(1, (z ?? 0) / JUMP_APEX));
    return clampFrame((vz ?? 0) > 0 ? 2 + Math.round(height * 2) : 4 + Math.round((1 - height) * 2), count);
  }
  const p = finite(input.progress), elapsed = finite(input.elapsedMs);
  if (p !== null) return clampFrame(p * count, count);
  if (elapsed !== null) return clampFrame(elapsed / duration, count);
  return 0;
}

function poseFrame(input, count, duration) {
  const transition = input.transition;
  if (ENTER_TRANSITIONS.has(transition) || LEAVE_TRANSITIONS.has(transition)) {
    const progress = Math.max(0, Math.min(1, finite(input.transitionProgress) ?? 0));
    const forward = clampFrame(progress * count, count);
    return ENTER_TRANSITIONS.has(transition) ? forward : count - 1 - forward;
  }
  const p = finite(input.progress), elapsed = finite(input.elapsedMs);
  if (p !== null) return clampFrame(p * count, count);
  if (elapsed !== null) return clampFrame(elapsed / duration, count);
  return count - 1;
}

/**
 * @param manifest manifest validado
 * @param input {
 *   action, facing,
 *   frame (0..7, quadro já calculado por selectAvatarFrame; ver KINDS para quem o aceita),
 *   phase (rad, ciclo de passada, como avatar-sprites),
 *   nowMs | time (s) (relógio dos laços), elapsedMs | progress (0..1) (golpe, pulo, entrada em pose),
 *   transition ('sit-down' | 'stand-up' | 'crouch-down' | 'crouch-up' | 'jump-takeoff' | 'jump-land') + transitionProgress (0..1),
 *   z, vz (altura e velocidade vertical do pulo),
 *   moving, running (só usados quando `action` não é informada),
 *   reducedMotion }
 * @returns { supported: false, action, reason } ou
 *          { supported: true, action, anim, facing, direction, frame, frameCount, frameDurationMs, loop, layers }
 */
export function selectPaperdollFrame(manifest, input = {}) {
  const requested = typeof input.action === 'string' && input.action
    ? input.action
    : input.moving ? (input.running ? 'run' : 'walk') : 'idle';
  const anim = PAPERDOLL_ACTIONS[requested];
  if (!anim || !manifest?.animations?.[anim]) {
    const known = Object.hasOwn(PAPERDOLL_ACTIONS, requested) || PAPERDOLL_UNSUPPORTED_ACTIONS.includes(requested);
    return { supported: false, action: requested, reason: known ? 'sem-arte' : 'acao-desconhecida' };
  }
  const spec = manifest.animations[anim];
  const count = spec.frameCount;
  const duration = requested === 'run' && spec.runFrameDurationMs ? spec.runFrameDurationMs : spec.frameDurationMs;
  const nowMs = finite(input.nowMs) ?? (finite(input.time) === null ? 0 : finite(input.time) * 1000);
  const clock = Math.max(0, nowMs);
  const reduced = Boolean(input.reducedMotion);
  const direction = paperdollDirection(input.facing);
  const kind = KINDS[anim] || 'clock';
  const suggested = kind === 'cycle' || kind === 'jump' || (kind === 'clock' && anim !== 'parado')
    ? finite(input.frame) : null;

  let frame = 0;
  if (reduced) {
    // Quadro fixo e coerente: poses e pulo ficam no último quadro (de pé/sentado, estável); o resto no 0.
    frame = kind === 'pose' || kind === 'jump' ? count - 1 : 0;
  } else if (kind === 'cycle') {
    const phase = finite(input.phase);
    frame = suggested !== null
      ? clampFrame(suggested, count)
      : phase === null
        ? Math.floor(clock / duration) % count
        : Math.floor((((phase % TAU) + TAU) % TAU) / TAU * count + 1e-9) % count;
  } else if (kind === 'strike') {
    const progress = finite(input.progress);
    const elapsed = finite(input.elapsedMs);
    frame = progress !== null
      ? clampFrame(progress * count, count)
      : elapsed !== null
        ? clampFrame(elapsed / duration, count)
        : Math.floor(clock / duration) % count;
  } else if (kind === 'jump') {
    frame = suggested !== null ? clampFrame(suggested, count) : jumpFrame(input, count, duration);
  } else if (kind === 'pose') {
    frame = poseFrame(input, count, duration);
  } else {
    const elapsed = finite(input.elapsedMs);
    frame = suggested !== null
      ? clampFrame(suggested, count)
      : Math.floor((elapsed !== null && anim !== 'parado' ? Math.max(0, elapsed) : clock) / duration) % count;
  }
  return {
    supported: true,
    action: requested,
    anim,
    facing: PAPERDOLL_FACINGS[direction],
    direction,
    frame,
    frameCount: count,
    frameDurationMs: duration,
    loop: spec.loop !== false,
    layers: paperdollLayersFor(manifest, anim, direction),
  };
}
