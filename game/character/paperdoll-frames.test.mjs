import test from 'node:test';
import assert from 'node:assert/strict';
import { PAPERDOLL_ACTIONS, PAPERDOLL_UNSUPPORTED_ACTIONS, paperdollDirection, selectPaperdollFrame } from './paperdoll-frames.mjs';
import { PAPERDOLL_FACINGS } from './paperdoll-manifest.mjs';
import { readManifestSync } from './test-helpers.mjs';

const manifest = readManifestSync();
const select = input => selectPaperdollFrame(manifest, input);
const TOOL_LAYERS = ['ferramenta_tras', 'corpo', 'calca_botas', 'tunica', 'gorro', 'ferramenta_frente'];

test('as direções seguem a ordem do jogo e aceitam nome, código do Blender e índice', () => {
  assert.deepEqual(PAPERDOLL_FACINGS.map(paperdollDirection), [0, 1, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual(['S', 'SE', 'L', 'NE', 'N', 'NO', 'O', 'SO'].map(paperdollDirection), [0, 1, 2, 3, 4, 5, 6, 7]);
  assert.equal(paperdollDirection(9), 1);
  assert.equal(paperdollDirection(-1), 7);
  assert.equal(paperdollDirection('nada'), 0);
  assert.equal(paperdollDirection(undefined), 0);
  assert.equal(select({ action: 'idle', facing: 'west' }).direction, 6);
  assert.equal(select({ action: 'idle', facing: 'northeast' }).facing, 'northeast');
});

test('idle vira parado: 4 quadros de 250 ms, pelo relógio, em laço', () => {
  const at = nowMs => select({ action: 'idle', facing: 'south', nowMs });
  assert.deepEqual([0, 249, 250, 500, 750, 999, 1000, 1250].map(ms => at(ms).frame), [0, 0, 1, 2, 3, 3, 0, 1]);
  const first = at(0);
  assert.deepEqual({ supported: first.supported, anim: first.anim, frameCount: first.frameCount, frameDurationMs: first.frameDurationMs },
    { supported: true, anim: 'parado', frameCount: 4, frameDurationMs: 250 });
  assert.equal(select({ action: 'idle', time: 0.5 }).frame, 2, 'time em segundos');
  assert.deepEqual(first.layers, ['corpo', 'calca_botas', 'tunica', 'gorro'], 'parado não tem ferramenta');
});

test('walk vira andar: 8 quadros por fase, como o avatar antigo', () => {
  const at = phase => select({ action: 'walk', facing: 'east', phase }).frame;
  const tau = Math.PI * 2;
  assert.deepEqual([0, tau / 8, tau / 4, tau * 7 / 8, tau - 1e-6, tau, tau * 1.25, -tau / 8].map(at), [0, 1, 2, 7, 7, 0, 2, 7]);
  assert.equal(select({ action: 'walk', phase: 0 }).anim, 'andar');
  assert.equal(select({ action: 'walk', nowMs: 350 }).frame, 3, 'sem fase usa 100 ms por quadro');
});

test('run vira correr: 8 quadros de 100 ms, por fase como o andar', () => {
  const run = select({ action: 'run', nowMs: 350 });
  assert.equal(run.anim, 'correr');
  assert.equal(run.frameDurationMs, 100);
  assert.equal(run.loop, true);
  assert.equal(run.frame, 3);
  assert.equal(select({ action: 'run', phase: Math.PI }).frame, 4, 'com fase, o ciclo é o mesmo do andar');
  assert.equal(select({ moving: true, running: true }).anim, 'correr');
});

test('chop e use-tool viram golpear, por progresso, tempo decorrido ou relógio', () => {
  for (const action of ['chop', 'use-tool']) {
    const s = select({ action, facing: 'north', progress: 0.5 });
    assert.equal(s.anim, 'golpear');
    assert.equal(s.frame, 4);
    assert.equal(s.direction, 4);
    assert.deepEqual(s.layers, TOOL_LAYERS);
  }
  assert.equal(select({ action: 'chop', progress: 0 }).frame, 0);
  assert.equal(select({ action: 'chop', progress: 1 }).frame, 7, 'não passa do último quadro');
  assert.equal(select({ action: 'chop', progress: 9 }).frame, 7);
  assert.equal(select({ action: 'chop', elapsedMs: 270 }).frame, 3, '90 ms por quadro');
  assert.equal(select({ action: 'chop', elapsedMs: 5000 }).frame, 7, 'golpe não faz laço');
  assert.equal(select({ action: 'chop', nowMs: 90 * 9 }).frame, 1, 'só o relógio, em laço');
});

test('toda ação do jogo tem animação: idle, walk, run, wave, walk-wave, dance, jump, sit-*, crouch*, chop, use-tool', () => {
  assert.deepEqual({ ...PAPERDOLL_ACTIONS }, {
    idle: 'parado', walk: 'andar', run: 'correr', wave: 'acenar', 'walk-wave': 'andar_acenando', dance: 'dancar', jump: 'pular',
    'sit-ground': 'sentar_chao', 'sit-chair': 'sentar_cadeira', crouch: 'agachar', 'crouch-walk': 'agachar_andar',
    chop: 'golpear', 'use-tool': 'golpear',
  });
  for (const [action, anim] of Object.entries(PAPERDOLL_ACTIONS)) {
    const s = select({ action, facing: 'south' });
    assert.equal(s.supported, true, action);
    assert.equal(s.anim, anim, action);
    assert.equal(s.frameCount, manifest.animations[anim].frameCount, action);
    assert.equal(s.loop, manifest.animations[anim].loop, action);
    assert.deepEqual(s.layers, TOOL_LAYERS.filter(layer => manifest.animations[anim].atlases[layer]), action);
  }
});

test('ação sem arte devolve supported:false; ação conhecida cuja animação falta no manifest também', () => {
  for (const action of PAPERDOLL_UNSUPPORTED_ACTIONS) {
    assert.equal(Object.hasOwn(PAPERDOLL_ACTIONS, action), false, action);
    assert.deepEqual(select({ action, facing: 'south' }), { supported: false, action, reason: 'sem-arte' });
  }
  assert.deepEqual([...PAPERDOLL_UNSUPPORTED_ACTIONS], ['jump-wave', 'sit-ground-wave', 'sit-chair-wave']);
  assert.equal(select({ action: 'voar' }).supported, false);
  assert.equal(select({ action: 'voar' }).reason, 'acao-desconhecida');
  const old = structuredClone(manifest);
  delete old.animations.correr;
  delete old.animations.pular;
  assert.deepEqual(selectPaperdollFrame(old, { action: 'run' }), { supported: false, action: 'run', reason: 'sem-arte' });
  assert.deepEqual(selectPaperdollFrame(old, { action: 'jump' }), { supported: false, action: 'jump', reason: 'sem-arte' });
  assert.equal(selectPaperdollFrame(old, { action: 'walk', phase: 0 }).supported, true);
});

test('quadro sugerido pelo jogo (frame 0..7) vale para andar, correr, andar_acenando, agachar_andar, acenar, dancar e pular', () => {
  for (const action of ['walk', 'run', 'walk-wave', 'crouch-walk', 'wave', 'dance', 'jump']) {
    for (let frame = 0; frame < 8; frame++) {
      assert.equal(select({ action, frame, phase: 5, nowMs: 9999 }).frame, frame, `${action} ${frame}`);
    }
    assert.equal(select({ action, frame: 99 }).frame, 7, `${action}: limita ao último quadro`);
    assert.equal(select({ action, frame: -3 }).frame, 0, `${action}: limita ao primeiro quadro`);
    assert.equal(select({ action, frame: 2.9 }).frame, 2, `${action}: parte inteira`);
  }
  assert.equal(select({ action: 'idle', frame: 0, nowMs: 600 }).frame, 2, 'o idle do jogo tem 1 quadro: o parado segue o relógio');
  assert.equal(select({ action: 'chop', frame: 5, progress: 0 }).frame, 0, 'golpe segue progresso, não o quadro do jogo');
});

test('sem quadro sugerido, os ciclos usam a fase e os laços usam o tempo do gesto ou o relógio', () => {
  const tau = Math.PI * 2;
  for (const action of ['walk', 'run', 'walk-wave', 'crouch-walk']) {
    assert.deepEqual([0, tau / 8, tau / 4, tau * 7 / 8, tau].map(phase => select({ action, phase }).frame), [0, 1, 2, 7, 0], action);
    assert.equal(select({ action, nowMs: 5 * select({ action }).frameDurationMs }).frame, 5, `${action}: sem fase, relógio`);
  }
  assert.equal(select({ action: 'wave', nowMs: 110 * 3 }).frame, 3);
  assert.equal(select({ action: 'wave', nowMs: 110 * 9 }).frame, 1, 'laço');
  assert.equal(select({ action: 'wave', nowMs: 99999, elapsedMs: 110 * 5 }).frame, 5, 'tempo desde o início do gesto vence o relógio');
  assert.equal(select({ action: 'dance', nowMs: 115 * 6 }).frame, 6);
  assert.equal(select({ action: 'dance', elapsedMs: 115 * 11 }).frame, 3);
  assert.equal(select({ action: 'dance', elapsedMs: -50 }).frame, 0);
  assert.deepEqual(['wave', 'dance', 'walk-wave', 'crouch-walk', 'run'].map(a => select({ action: a }).frameDurationMs), [110, 115, 100, 105, 100]);
});

test('pular: quadro do jogo, ou transição, ou altura e velocidade, ou progresso; sem laço', () => {
  const jump = input => select({ action: 'jump', ...input });
  assert.equal(jump({ transition: 'jump-takeoff', transitionProgress: 0 }).frame, 0);
  assert.equal(jump({ transition: 'jump-takeoff', transitionProgress: 0.5 }).frame, 1);
  assert.equal(jump({ transition: 'jump-takeoff', transitionProgress: 1 }).frame, 2);
  assert.equal(jump({ transition: 'jump-land', transitionProgress: 0 }).frame, 5);
  assert.equal(jump({ transition: 'jump-land', transitionProgress: 1 }).frame, 7);
  const apex = 5.4 * 5.4 / 28;
  assert.equal(jump({ z: 0.01, vz: 4 }).frame, 2, 'subindo, perto do chão');
  assert.equal(jump({ z: apex, vz: 0.1 }).frame, 4, 'subindo, no ápice');
  assert.equal(jump({ z: apex, vz: -0.1 }).frame, 4, 'descendo, no ápice');
  assert.equal(jump({ z: 0.01, vz: -4 }).frame, 6, 'descendo, perto do chão');
  assert.equal(jump({ progress: 0.5 }).frame, 4);
  assert.equal(jump({ progress: 2 }).frame, 7, 'não passa do último quadro');
  assert.equal(jump({ elapsedMs: 110 * 3 }).frame, 3);
  assert.equal(jump({ elapsedMs: 100000 }).frame, 7, 'pulo não faz laço');
  assert.equal(jump({}).frame, 0);
  assert.equal(jump({}).loop, false);
  assert.equal(jump({ frame: 3, z: apex, vz: -1 }).frame, 3, 'o quadro do jogo vence');
});

test('sentar e agachar: entram pela transição, saem ao contrário e ficam no quadro final estável', () => {
  for (const [action, enter, leave] of [['sit-ground', 'sit-down', 'stand-up'], ['sit-chair', 'sit-down', 'stand-up'], ['crouch', 'crouch-down', 'crouch-up']]) {
    const at = (transition, transitionProgress) => select({ action, transition, transitionProgress }).frame;
    assert.deepEqual([0, 0.2, 0.5, 0.99, 1].map(p => at(enter, p)), [0, 1, 4, 7, 7], `${action} entrando`);
    assert.deepEqual([0, 0.2, 0.5, 0.99, 1].map(p => at(leave, p)), [7, 6, 3, 0, 0], `${action} saindo`);
    assert.equal(at(enter, undefined), 0, `${action}: transição sem progresso começa do 0`);
    const rest = select({ action, nowMs: 123456 });
    assert.equal(rest.frame, 7, `${action} parado fica na pose final`);
    assert.equal(rest.loop, false);
    assert.equal(select({ action, frame: 4 }).frame, 7, `${action}: o 4 do jogo antigo era "estável"; aqui o estável é o 7`);
    assert.equal(select({ action, progress: 0.5 }).frame, 4, `${action} por progresso`);
    assert.equal(select({ action, elapsedMs: 120 * 2 }).frame, 2, `${action} por tempo`);
    assert.equal(select({ action, elapsedMs: 99999 }).frame, 7);
  }
  assert.equal(select({ action: 'crouch', elapsedMs: 110 * 3 }).frame, 3, '110 ms por quadro no agachar');
});

test('reduced motion: quadro fixo coerente (poses e pulo no último quadro, o resto no primeiro)', () => {
  const reduced = action => select({ action, phase: 3, nowMs: 777, frame: 5, progress: 0.4, elapsedMs: 300, transition: 'sit-down', transitionProgress: 0.5, reducedMotion: true });
  for (const action of ['idle', 'walk', 'run', 'wave', 'walk-wave', 'dance', 'crouch-walk', 'chop', 'use-tool']) assert.equal(reduced(action).frame, 0, action);
  for (const action of ['jump', 'sit-ground', 'sit-chair', 'crouch']) assert.equal(reduced(action).frame, 7, action);
  for (const action of Object.keys(PAPERDOLL_ACTIONS)) {
    const a = reduced(action), b = select({ action, nowMs: 5, reducedMotion: true });
    assert.equal(a.frame, b.frame, `${action}: não depende do relógio nem do progresso`);
  }
});

test('sem ação explícita, moving/running escolhem idle, walk ou run', () => {
  assert.equal(select({}).action, 'idle');
  assert.equal(select({ moving: true }).action, 'walk');
  assert.equal(select({ moving: true, running: true }).action, 'run');
  assert.equal(select({ action: 'idle', moving: true }).action, 'idle');
});

test('reducedMotion fixa o quadro 0 e entradas inválidas não quebram', () => {
  assert.equal(select({ action: 'walk', phase: 3, reducedMotion: true }).frame, 0);
  assert.equal(select({ action: 'idle', nowMs: 900, reducedMotion: true }).frame, 0);
  assert.equal(select({ action: 'chop', progress: .9, reducedMotion: true }).frame, 0);
  const odd = select({ action: 'walk', phase: NaN, nowMs: 'x', facing: {} });
  assert.deepEqual([odd.supported, odd.frame, odd.direction], [true, 0, 0]);
  assert.equal(select({ action: 'idle', nowMs: -500 }).frame, 0);
});

test('a seleção só devolve quadros e direções existentes nos atlas', () => {
  for (const action of Object.keys(PAPERDOLL_ACTIONS)) {
    for (let direction = 0; direction < 8; direction++) {
      for (let step = 0; step < 40; step++) {
        const s = select({ action, facing: direction, phase: step * .37, nowMs: step * 61, progress: step / 39, frame: step % 11 - 1, elapsedMs: step * 47, z: step / 10, vz: step % 3 - 1 });
        assert.ok(s.frame >= 0 && s.frame < manifest.animations[s.anim].frameCount);
        assert.ok(s.layers.length >= 4);
        for (const layer of s.layers) assert.ok(manifest.animations[s.anim].atlases[layer], `${s.anim}/${layer}`);
      }
    }
  }
});
