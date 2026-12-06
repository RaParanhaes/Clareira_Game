import test from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { DEFAULT_APPEARANCE } from '../appearance.mjs';
import { parsePaperdollManifest } from './paperdoll-manifest.mjs';
import {
  PAPERDOLL_DEFAULT_PRELOAD, createPaperdollRuntime, mapGameStateToPaperdollInput, readPaperdollFlag,
} from './paperdoll-runtime.mjs';
import { PAPERDOLL_BASE_URL, createDiskImageLoader, createFakeCanvasFactory, readManifestSync } from './test-helpers.mjs';

const manifest = parsePaperdollManifest(readManifestSync());
const storageWith = value => ({ getItem: key => (key === 'clareira.avatar' ? value : null) });
const throwingStorage = { getItem() { throw new Error('bloqueado'); } };

test('ligado por padrão; ?avatar=classic e localStorage classic desligam; a URL vence o armazenamento', () => {
  assert.equal(readPaperdollFlag({}), true);
  assert.equal(readPaperdollFlag({ search: '' }), true);
  assert.equal(readPaperdollFlag({ search: '?avatar=paperdoll' }), true);
  assert.equal(readPaperdollFlag({ search: '?x=1&avatar=classic' }), false);
  assert.equal(readPaperdollFlag({ search: '', storage: storageWith('classic') }), false);
  assert.equal(readPaperdollFlag({ search: '', storage: storageWith('paperdoll') }), true);
  assert.equal(readPaperdollFlag({ search: '?avatar=classic', storage: storageWith('paperdoll') }), false);
  assert.equal(readPaperdollFlag({ search: '?avatar=paperdoll', storage: storageWith('classic') }), true);
});

test('valor desconhecido, sem armazenamento ou armazenamento que lança: fica o padrão (ligado)', () => {
  assert.equal(readPaperdollFlag({ search: '?avatar=outro' }), true);
  assert.equal(readPaperdollFlag({ search: '?avatar=outro', storage: storageWith('classic') }), false);
  assert.equal(readPaperdollFlag({ search: '', storage: throwingStorage }), true);
  assert.equal(readPaperdollFlag({ search: '', storage: null }), true);
});

test('o mapeamento leva o estado do jogo à entrada de selectPaperdollFrame', () => {
  assert.deepEqual(mapGameStateToPaperdollInput({ action: 'walk', facing: 'east', phase: 1.5, moving: true, nowMs: 10 }), {
    action: 'walk', facing: 'east', phase: 1.5, nowMs: 10, moving: true, running: false, reducedMotion: false,
  });
  const run = mapGameStateToPaperdollInput({ action: 'run', moving: true, running: true, reducedMotion: true });
  assert.equal(run.action, 'run');
  assert.equal(run.running, true);
  assert.equal(run.reducedMotion, true);
  assert.equal(mapGameStateToPaperdollInput({ moving: true }).action, undefined);
  const tool = mapGameStateToPaperdollInput({ action: 'idle', tool: { action: 'chop', progress: 0.5 } });
  assert.equal(tool.action, 'chop');
  assert.equal(tool.progress, 0.5);
  assert.equal(mapGameStateToPaperdollInput({ action: 'walk', tool: { action: 'nada' } }).action, 'walk');
});

function setup(options = {}) {
  const calls = [];
  const { createCanvas } = createFakeCanvasFactory();
  const manifestLoads = [];
  const runtime = createPaperdollRuntime({
    enabled: options.enabled ?? true,
    loadManifest: options.loadManifest || (async () => { manifestLoads.push(1); return { manifest, baseUrl: PAPERDOLL_BASE_URL }; }),
    loadImage: createDiskImageLoader({ calls }),
    createCanvas,
    now: () => 1000,
    onError: options.onError || (() => {}),
    onReady: options.onReady,
  });
  const target = createFakeCanvasFactory().createCanvas(160, 160);
  return { runtime, calls, manifestLoads, ctx: target.getContext('2d'), target };
}

test('desligado: não carrega nada nem desenha', async () => {
  const { runtime, calls, manifestLoads, ctx } = setup({ enabled: false });
  assert.equal(runtime.isEnabled(), false);
  assert.equal(runtime.tryDraw(ctx, 80, 120, DEFAULT_APPEARANCE, { action: 'idle', facing: 'south' }), false);
  assert.equal(await runtime.preload(DEFAULT_APPEARANCE), null);
  assert.equal(runtime.state(), 'off');
  assert.deepEqual([calls.length, manifestLoads.length], [0, 0]);
});

test('ligado: false enquanto o manifest e os atlas carregam, depois desenha', async () => {
  const { runtime, ctx, target, manifestLoads } = setup();
  const info = { action: 'idle', facing: 'south' };
  assert.equal(runtime.tryDraw(ctx, 80, 120, DEFAULT_APPEARANCE, info), false, 'manifest ainda carregando');
  assert.equal(runtime.state(), 'loading');
  await runtime.preload(DEFAULT_APPEARANCE);
  assert.equal(runtime.state(), 'ready');
  assert.equal(manifestLoads.length, 1, 'manifest carregado uma só vez');
  assert.equal(runtime.tryDraw(ctx, 80, 120, DEFAULT_APPEARANCE, info), true);
  assert.ok(target.data.some((value, index) => index % 4 === 3 && value > 0), 'pintou pixels');
});

test('o pé fica no pivô: a última linha pintada fica junto da linha do chão (y 118 a 132)', async () => {
  const { runtime, ctx, target } = setup();
  await runtime.preload(DEFAULT_APPEARANCE);
  assert.equal(runtime.tryDraw(ctx, 80, 120, DEFAULT_APPEARANCE, { action: 'idle', facing: 'south' }), true);
  let lowest = -1;
  for (let y = 0; y < 160; y++) for (let x = 0; x < 160; x++) if (target.data[(y * 160 + x) * 4 + 3] > 0) lowest = Math.max(lowest, y);
  assert.ok(lowest >= 118 && lowest <= 132, `última linha pintada em ${lowest}`);
});

test('ação sem arte devolve false para o chamador usar o desenho antigo, sem pedir atlas', async () => {
  const { runtime, ctx, calls } = setup();
  await runtime.preload(DEFAULT_APPEARANCE);
  const before = calls.length;
  for (const action of ['jump-wave', 'sit-ground-wave', 'sit-chair-wave', 'desconhecida']) {
    assert.equal(runtime.tryDraw(ctx, 80, 120, DEFAULT_APPEARANCE, { action, facing: 'south' }), false, action);
  }
  assert.equal(calls.length, before, 'nenhum atlas pedido');
});

test('as animações novas carregam sob demanda: no primeiro quadro seguram o parado, depois desenham a própria arte', async () => {
  const { runtime, ctx, calls, target } = setup();
  await runtime.preload(DEFAULT_APPEARANCE);
  const before = calls.length;
  const cases = [
    ['run', 'correr', { phase: 1 }], ['wave', 'acenar', { frame: 3 }], ['walk-wave', 'andar_acenando', { phase: 2 }],
    ['dance', 'dancar', { frame: 5 }], ['jump', 'pular', { transition: 'jump-takeoff', transitionProgress: 0.5 }],
    ['sit-ground', 'sentar_chao', {}], ['sit-chair', 'sentar_cadeira', {}], ['crouch', 'agachar', {}], ['crouch-walk', 'agachar_andar', { phase: 1 }],
  ];
  for (const [action, anim, extra] of cases) {
    const info = { action, facing: 'southeast', ...extra };
    target.data.fill(0);
    assert.equal(runtime.tryDraw(ctx, 80, 120, DEFAULT_APPEARANCE, info), true, `${action}: segura o parado enquanto os atlas decodificam`);
    assert.equal(runtime.getRenderer().isReady(anim), false, `${action}: ainda sem atlas`);
    assert.ok(target.data.some((value, index) => index % 4 === 3 && value > 0), `${action}: o parado foi pintado`);
    await runtime.preload(DEFAULT_APPEARANCE, { anims: [anim] });
    target.data.fill(0);
    assert.equal(runtime.tryDraw(ctx, 80, 120, DEFAULT_APPEARANCE, info), true, `${action}: pronto`);
    assert.ok(target.data.some((value, index) => index % 4 === 3 && value > 0), `${action}: pintou pixels`);
  }
  assert.ok(calls.length > before);
  assert.ok(runtime.stats().imageBytes <= 54 * 1024 * 1024, 'dentro do limite de atlas');
  assert.ok(runtime.stats().evictedAnimations >= 1, 'nove animações novas não cabem juntas');
});

test('animação descartada pelo LRU: quadro já montado desenha do cache; quadro novo pede o atlas de novo', async () => {
  const MIB = 1024 * 1024;
  const calls = [];
  const { createCanvas } = createFakeCanvasFactory();
  const runtime = createPaperdollRuntime({
    enabled: true,
    loadManifest: async () => ({ manifest, baseUrl: PAPERDOLL_BASE_URL }),
    loadImage: createDiskImageLoader({ calls }),
    createCanvas,
    now: () => 1000,
    limits: { maxAtlasBytes: 27 * MIB },
    onError: () => {},
  });
  const ctx = createFakeCanvasFactory().createCanvas(160, 160).getContext('2d');
  await runtime.preload(DEFAULT_APPEARANCE);
  const run = { action: 'run', facing: 'east', phase: 1 };
  const wave = { action: 'wave', facing: 'east', frame: 2 };
  assert.equal(runtime.tryDraw(ctx, 80, 120, DEFAULT_APPEARANCE, run), true, 'segura o parado');
  await runtime.preload(DEFAULT_APPEARANCE, { anims: ['correr'] });
  assert.equal(runtime.tryDraw(ctx, 80, 120, DEFAULT_APPEARANCE, run), true);
  assert.equal(runtime.tryDraw(ctx, 80, 120, DEFAULT_APPEARANCE, wave), true, 'segura o parado');
  await runtime.preload(DEFAULT_APPEARANCE, { anims: ['acenar'] });
  assert.equal(runtime.tryDraw(ctx, 80, 120, DEFAULT_APPEARANCE, wave), true);
  const before = calls.filter(url => url.includes('/correr/')).length;
  assert.equal(runtime.getRenderer().isReady('correr'), false, 'correr saiu para caber acenar');
  assert.equal(runtime.tryDraw(ctx, 80, 120, DEFAULT_APPEARANCE, run), true, 'quadro já montado desenha do cache');
  assert.equal(calls.filter(url => url.includes('/correr/')).length, before, 'sem recarregar o atlas por um quadro já montado');
  const runOther = { ...run, phase: 5 };
  assert.equal(runtime.tryDraw(ctx, 80, 120, DEFAULT_APPEARANCE, runOther), true, 'quadro novo recarrega; enquanto isso segura o parado, sem voltar ao desenho antigo');
  assert.ok(calls.filter(url => url.includes('/correr/')).length > before, 'o quadro novo pediu o atlas');
  assert.equal(runtime.getRenderer().isReady('correr'), false);
  await runtime.preload(DEFAULT_APPEARANCE, { anims: ['correr'] }); // junta-se à carga já em andamento
  assert.equal(calls.filter(url => url.includes('/correr/')).length - before, 4, 'pediu os 4 atlas de novo, uma vez');
  assert.equal(runtime.tryDraw(ctx, 80, 120, DEFAULT_APPEARANCE, runOther), true);
  assert.equal(runtime.getRenderer().isReady('parado') && runtime.getRenderer().isReady('andar'), true);
});

test('o estado do jogo passa quadro, transição, altura e tempo do gesto para a seleção', () => {
  const input = mapGameStateToPaperdollInput({
    action: 'jump', facing: 'north', frame: 3, transition: 'jump-land', transitionProgress: 0.4, z: 0.2, vz: -1, elapsedMs: 250, nowMs: 9,
  });
  assert.deepEqual(input, {
    action: 'jump', facing: 'north', phase: undefined, nowMs: 9, moving: false, running: false, reducedMotion: false,
    frame: 3, transition: 'jump-land', transitionProgress: 0.4, z: 0.2, vz: -1, elapsedMs: 250,
  });
  assert.equal(Object.hasOwn(mapGameStateToPaperdollInput({ action: 'idle' }), 'frame'), false);
});

test('andar segura o parado até os atlas de andar estarem prontos; depois desenha as 8 direções', async () => {
  const { runtime, ctx } = setup();
  await runtime.preload(DEFAULT_APPEARANCE, { anims: ['parado'] });
  const info = { action: 'walk', facing: 'east', phase: 0.5, moving: true };
  assert.equal(runtime.tryDraw(ctx, 80, 120, DEFAULT_APPEARANCE, info), true, 'segura o parado');
  assert.equal(runtime.getRenderer().isReady('andar'), false);
  await runtime.preload(DEFAULT_APPEARANCE, { anims: ['andar'] });
  for (const facing of manifest.facings) assert.equal(runtime.tryDraw(ctx, 80, 120, DEFAULT_APPEARANCE, { ...info, facing }), true, facing);
});

test('falha ao carregar o manifest: estado failed, avisa uma vez e nunca desenha', async () => {
  const errors = [];
  const { runtime, ctx } = setup({ loadManifest: async () => { throw new Error('HTTP 404'); }, onError: error => errors.push(error.message) });
  assert.equal(runtime.tryDraw(ctx, 80, 120, DEFAULT_APPEARANCE, { action: 'idle' }), false);
  assert.equal(await runtime.preload(DEFAULT_APPEARANCE), null);
  assert.equal(runtime.state(), 'failed');
  assert.deepEqual(errors, ['HTTP 404']);
  assert.equal(runtime.tryDraw(ctx, 80, 120, DEFAULT_APPEARANCE, { action: 'idle' }), false);
  assert.equal(runtime.error().message, 'HTTP 404');
});

test('o preload padrão cobre só parado e andar e avisa o ouvinte', async () => {
  assert.deepEqual([...PAPERDOLL_DEFAULT_PRELOAD], ['parado', 'andar']);
  const ready = [];
  const { runtime, calls } = setup({ onReady: result => ready.push(result) });
  await runtime.preload(DEFAULT_APPEARANCE);
  assert.equal(ready.length, 1);
  assert.equal(ready[0].failed, 0);
  assert.ok(calls.length > 0 && calls.every(url => !url.includes('golpear')), 'golpear não foi carregado');
});

test('só o traje camponês desenha; armadura, manto e aparência legada decidem pelo alias', async () => {
  const { runtime, ctx } = setup();
  await runtime.preload(DEFAULT_APPEARANCE);
  const info = { action: 'idle', facing: 'south' };
  for (const outfitId of ['outfit.commoner', 'outfit.white-base']) {
    assert.equal(runtime.tryDraw(ctx, 80, 120, { ...DEFAULT_APPEARANCE, outfitId }, info), true, outfitId);
  }
  for (const outfitId of ['outfit.dark-armor', 'outfit.light-armor', 'outfit.mage-robe', 'outfit.dimension-coat']) {
    assert.equal(runtime.tryDraw(ctx, 80, 120, { ...DEFAULT_APPEARANCE, outfitId }, info), false, outfitId);
  }
  const { outfitId: _omit, ...legacy } = DEFAULT_APPEARANCE;
  assert.equal(runtime.tryDraw(ctx, 80, 120, { ...legacy, outfit: 'white-base' }, info), true, 'legado camponês');
  assert.equal(runtime.tryDraw(ctx, 80, 120, { ...legacy, outfit: 'dark-armor' }, info), false, 'legado armadura');
  assert.equal(await runtime.preload({ ...DEFAULT_APPEARANCE, outfitId: 'outfit.dark-armor' }), null);
});

test('manifest com falha tenta de novo só depois do intervalo, sem martelar a rede', async () => {
  let clock = 1000;
  let loads = 0;
  const { createCanvas } = createFakeCanvasFactory();
  const runtime = createPaperdollRuntime({
    enabled: true,
    loadManifest: async () => { loads++; if (loads === 1) throw new Error('rede'); return { manifest, baseUrl: PAPERDOLL_BASE_URL }; },
    loadImage: createDiskImageLoader({ calls: [] }),
    createCanvas,
    now: () => clock,
    retryMs: 5000,
    onError: () => {},
  });
  const ctx = createFakeCanvasFactory().createCanvas(160, 160).getContext('2d');
  const info = { action: 'idle', facing: 'south' };
  assert.equal(runtime.tryDraw(ctx, 80, 120, DEFAULT_APPEARANCE, info), false);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(runtime.state(), 'failed');
  for (let i = 0; i < 20; i++) runtime.tryDraw(ctx, 80, 120, DEFAULT_APPEARANCE, info);
  clock += 4999;
  runtime.tryDraw(ctx, 80, 120, DEFAULT_APPEARANCE, info);
  assert.equal(loads, 1, 'sem nova tentativa antes de 5000 ms');
  clock += 1;
  assert.equal(runtime.tryDraw(ctx, 80, 120, DEFAULT_APPEARANCE, info), false);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(loads, 2, 'nova tentativa depois do intervalo');
  await runtime.preload(DEFAULT_APPEARANCE);
  assert.equal(runtime.state(), 'ready');
  assert.equal(runtime.tryDraw(ctx, 80, 120, DEFAULT_APPEARANCE, info), true);
});

test('preload padrão carrega parado E andar (sem troca de estilo no primeiro passo)', async () => {
  const { runtime, ctx } = setup();
  await runtime.preload(DEFAULT_APPEARANCE);
  assert.equal(runtime.tryDraw(ctx, 80, 120, DEFAULT_APPEARANCE, { action: 'idle', facing: 'south' }), true);
  for (const facing of manifest.facings) {
    assert.equal(runtime.tryDraw(ctx, 80, 120, DEFAULT_APPEARANCE, { action: 'walk', facing, phase: 0.3, moving: true }), true, `andar ${facing}`);
  }
});

test('se a carga dos atlas da ação falha, não segura o parado: devolve false para o desenho antigo', async () => {
  let clock = 1000;
  const calls = [];
  const failing = new Set();
  const { createCanvas } = createFakeCanvasFactory();
  const runtime = createPaperdollRuntime({
    enabled: true,
    loadManifest: async () => ({ manifest, baseUrl: PAPERDOLL_BASE_URL }),
    loadImage: createDiskImageLoader({ calls, failing }),
    createCanvas,
    now: () => clock,
    prefetch: null,
    onError: () => {},
  });
  const ctx = createFakeCanvasFactory().createCanvas(160, 160).getContext('2d');
  await runtime.preload(DEFAULT_APPEARANCE);
  for (const name of Object.keys(manifest.animations.pular.atlases)) failing.add(`${PAPERDOLL_BASE_URL}atlases/pular/${name}.png`);
  const jump = { action: 'jump', facing: 'east', frame: 2 };
  assert.equal(runtime.tryDraw(ctx, 80, 120, DEFAULT_APPEARANCE, jump), true, 'durante a carga segura o parado');
  await new Promise(resolve => setImmediate(resolve));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(runtime.tryDraw(ctx, 80, 120, DEFAULT_APPEARANCE, jump), false, 'carga falhou: desenho antigo');
  assert.equal(runtime.tryDraw(ctx, 80, 120, DEFAULT_APPEARANCE, { action: 'idle', facing: 'east' }), true, 'o resto segue no paper doll');
});

test('aquece o cache HTTP uma só vez, depois do primeiro desenho, com os atlas das animações não fixas', async () => {
  const batches = [];
  const { createCanvas } = createFakeCanvasFactory();
  const runtime = createPaperdollRuntime({
    enabled: true,
    loadManifest: async () => ({ manifest, baseUrl: PAPERDOLL_BASE_URL }),
    loadImage: createDiskImageLoader({ calls: [] }),
    createCanvas,
    now: () => 1000,
    prefetch: urls => { batches.push(urls); return Promise.resolve(); },
    onError: () => {},
  });
  const ctx = createFakeCanvasFactory().createCanvas(160, 160).getContext('2d');
  const info = { action: 'idle', facing: 'south' };
  assert.equal(runtime.tryDraw(ctx, 80, 120, DEFAULT_APPEARANCE, info), false);
  assert.equal(batches.length, 0, 'nada antes do primeiro desenho');
  await runtime.preload(DEFAULT_APPEARANCE);
  assert.equal(batches.length, 0, 'o preload não aquece');
  for (let i = 0; i < 5; i++) assert.equal(runtime.tryDraw(ctx, 80, 120, DEFAULT_APPEARANCE, info), true);
  assert.equal(batches.length, 1, 'uma só vez');
  const urls = batches[0];
  assert.ok(urls.length > 0 && urls.every(url => url.startsWith(PAPERDOLL_BASE_URL) && url.endsWith('.png')));
  assert.ok(urls.some(url => url.includes('/pular/')) && urls.some(url => url.includes('/golpear/')));
  assert.ok(urls.every(url => !url.includes('/parado/') && !url.includes('/andar/')), 'parado e andar já estão quentes');
});

test('game/main.js entrega ao runtime o quadro, a transição, a altura, a velocidade vertical, a luz e as auras que o jogo já calcula', () => {
  const source = readFileSync(new URL('../main.js', import.meta.url), 'utf8');
  const line = source.split('\n').find(text => text.includes('const paperdollInfo='));
  assert.ok(line, 'main.js monta paperdollInfo');
  for (const piece of ['isPaperdollEnabled()?', 'action:selected.action', 'frame:selected.frame', 'transition:motionState.transition',
    'transitionProgress:motionState.transitionProgress', 'z:position.z', 'vz:position.vz??player.vz', 'surfaceLight,',
    "beforeBody:()=>drawAvatarSprite(ctx,px,py,selected,appearance,{layerRoles:['aura-back']",
    "afterBody:()=>drawAvatarSprite(ctx,px,py,selected,appearance,{layerRoles:['aura-front']", ':null;']) {
    assert.ok(line.includes(piece), `paperdollInfo contém ${piece}`);
  }
});

// ---- distância por ciclo da passada (andar do paper doll) ----
const peasant = { ...DEFAULT_APPEARANCE, outfitId: 'outfit.commoner' };
const mage = { ...DEFAULT_APPEARANCE, outfitId: 'outfit.mage-robe' };

test('paper doll ligado + traje camponês: andar usa a distância própria e correr fica igual ao classic', async () => {
  const { PAPERDOLL_CYCLE_DISTANCE, paperdollCycleDistance } = await import('./paperdoll-frames.mjs');
  const { gaitCycleDistance } = await import('./paperdoll-runtime.mjs');
  assert.equal(PAPERDOLL_CYCLE_DISTANCE.andar, 1.8);
  assert.equal(PAPERDOLL_CYCLE_DISTANCE.correr, 1.8);
  assert.equal(Object.isFrozen(PAPERDOLL_CYCLE_DISTANCE), true);
  assert.equal(paperdollCycleDistance('andar', 2.56), 1.8);
  assert.equal(paperdollCycleDistance('outra', 2.56), 2.56);
  assert.equal(gaitCycleDistance(peasant, { running: false }, 2.56, { enabled: true }), 1.8);
  assert.equal(gaitCycleDistance(peasant, { running: true }, 1.8, { enabled: true }), 1.8);
  assert.equal(gaitCycleDistance({ ...DEFAULT_APPEARANCE, outfitId: 'outfit.white-base' }, {}, 2.56, { enabled: true }), 1.8);
  assert.equal(gaitCycleDistance({ ...DEFAULT_APPEARANCE, outfit: 'white-base', outfitId: undefined }, {}, 2.56, { enabled: true }), 1.8);
});

test('distância por ciclo: flag desligada, traje não camponês e runtime em falha ficam no valor do classic', async () => {
  const { gaitCycleDistance } = await import('./paperdoll-runtime.mjs');
  for (const running of [false, true]) {
    const classic = running ? 1.8 : 2.56;
    assert.equal(gaitCycleDistance(peasant, { running }, classic, { enabled: false }), classic);
    assert.equal(gaitCycleDistance(mage, { running }, classic, { enabled: true }), classic);
    assert.equal(gaitCycleDistance(peasant, { running }, classic, { enabled: true, failed: true }), classic);
    assert.equal(gaitCycleDistance(null, { running }, classic, { enabled: true }), classic);
  }
});

test('distância por ciclo: andar agachado e andar acenando (arte antiga) não mudam de cadência', async () => {
  const { gaitCycleDistance } = await import('./paperdoll-runtime.mjs');
  assert.equal(gaitCycleDistance(peasant, { crouching: true }, 2.56, { enabled: true }), 2.56);
  assert.equal(gaitCycleDistance(peasant, { gesture: 'wave' }, 2.56, { enabled: true }), 2.56);
  assert.equal(gaitCycleDistance(peasant, { crouching: true, running: true }, 1.8, { enabled: true }), 1.8);
});

test('o jogo usa a distância por ciclo do runtime em um único ponto (todos os atores)', async () => {
  const main = readFileSync(new URL('../main.js', import.meta.url), 'utf8');
  assert.match(main, /const gaitCycleDistance=paperdollGaitCycleDistance\(appearance,\{running,crouching,gesture:pose\.gesture\},running\?runCycleDistance:walkCycleDistance\);/);
  assert.match(main, /advanceAvatarSpritePhase\(previous\?\.phase\|\|0,[^;]*,reducedMotion,gaitCycleDistance\)/);
  assert.equal((main.match(/advanceAvatarSpritePhase\(/g) || []).length, 1); // único uso: jogador, remotos e NPCs passam por drawAvatar
  const { paperdollGaitCycleDistance } = await import('./paperdoll-runtime.mjs');
  // Em Node não há location/localStorage: o runtime do jogo nasce ligado, então o camponês usa o valor próprio.
  assert.equal(paperdollGaitCycleDistance(peasant, {}, 2.56), 1.8);
  assert.equal(paperdollGaitCycleDistance(mage, {}, 2.56), 2.56);
});
