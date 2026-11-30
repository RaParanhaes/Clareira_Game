import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { decodePng } from '../../scripts/png-codec.mjs';
import { DEFAULT_APPEARANCE } from '../appearance.mjs';
import { selectPaperdollFrame } from './paperdoll-frames.mjs';
import { PAPERDOLL_ANIMATION_NAMES, loadPaperdollManifest, paperdollAnimationBytes, parsePaperdollManifest } from './paperdoll-manifest.mjs';
import { PAPERDOLL_CACHE_LIMITS, createPaperdollRenderer } from './paperdoll-renderer.mjs';
import { buildMapping, recolorRGBA } from './recolor.mjs';
import * as api from './index.mjs';
import {
  PAPERDOLL_BASE_URL, PAPERDOLL_DIR, cellOf, createDiskImageLoader, createFakeCanvasFactory, fileForUrl, readManifestSync,
} from './test-helpers.mjs';

const manifest = parsePaperdollManifest(readManifestSync());
const select = input => selectPaperdollFrame(manifest, input);
const CORE = ['parado', 'andar', 'golpear'];
const MIB = 1024 * 1024;
const TOOL_ORDER = ['ferramenta_tras', 'corpo', 'calca_botas', 'tunica', 'gorro', 'ferramenta_frente'];

function setup(options = {}) {
  const calls = [];
  const failing = options.failing || new Set();
  const { createCanvas, canvases } = createFakeCanvasFactory();
  const renderer = createPaperdollRenderer({
    manifest, baseUrl: PAPERDOLL_BASE_URL, loadImage: createDiskImageLoader({ calls, failing }), createCanvas, now: options.now, limits: options.limits,
  });
  return { renderer, calls, canvases, createCanvas };
}

const compositeAtlas = {};
async function composite(anim) {
  compositeAtlas[anim] ??= decodePng(await readFile(path.join(PAPERDOLL_DIR, manifest.animations[anim].composite)));
  return compositeAtlas[anim];
}

test('o quadro composto com a aparência padrão é idêntico à composta aprovada', async () => {
  const { renderer } = setup();
  await renderer.preload(DEFAULT_APPEARANCE, { anims: CORE });
  let checked = 0;
  for (const [action, frames] of [['idle', [0, 3]], ['walk', [0, 5]], ['chop', [0, 4, 7]]]) {
    for (const direction of [0, 3, 6]) {
      for (const frame of frames) {
        const selection = { ...select({ action, facing: direction }), frame };
        const canvas = renderer.composeFrame(DEFAULT_APPEARANCE, selection);
        assert.ok(canvas, `${action} ${direction} ${frame}`);
        const expected = cellOf(await composite(selection.anim), direction, frame);
        assert.deepEqual([...canvas.data], [...expected], `${selection.anim} direção ${direction} quadro ${frame}`);
        checked++;
      }
    }
  }
  assert.equal(checked, 21);
});

test('com a aparência padrão, as nove animações novas também reproduzem a composta aprovada (uma por vez, memória limitada)', async () => {
  const { renderer } = setup({ limits: { maxAtlasBytes: 18 * MIB } });
  const actions = {
    correr: 'run', acenar: 'wave', andar_acenando: 'walk-wave', dancar: 'dance', pular: 'jump',
    sentar_chao: 'sit-ground', sentar_cadeira: 'sit-chair', agachar: 'crouch', agachar_andar: 'crouch-walk',
  };
  let checked = 0;
  for (const [anim, action] of Object.entries(actions)) {
    await renderer.preload(DEFAULT_APPEARANCE, { anims: [anim] });
    for (const direction of [0, 5]) {
      for (const frame of [0, 7]) {
        const selection = { ...select({ action, facing: direction }), frame };
        assert.equal(selection.anim, anim);
        const canvas = renderer.composeFrame(DEFAULT_APPEARANCE, selection);
        assert.ok(canvas, `${anim} ${direction} ${frame}`);
        assert.deepEqual([...canvas.data], [...cellOf(await composite(anim), direction, frame)], `${anim} direção ${direction} quadro ${frame}`);
        checked++;
      }
    }
  }
  assert.equal(checked, 36);
  assert.ok(renderer.stats().imageBytes <= 18 * MIB);
});

test('as camadas são desenhadas na ordem do manifest (ferramenta atrás, ..., ferramenta na frente)', async () => {
  const { renderer } = setup();
  await renderer.preload(DEFAULT_APPEARANCE, { anims: CORE });
  const drawn = selection => renderer.composeFrame(DEFAULT_APPEARANCE, selection).log
    .filter(line => line.startsWith('drawImage')).map(line => path.basename(line.split(' ')[1], '.png'));
  assert.deepEqual(drawn(select({ action: 'chop', facing: 'east', progress: .3 })), TOOL_ORDER);
  assert.deepEqual(drawn(select({ action: 'walk', facing: 'north', phase: 1 })), ['corpo', 'calca_botas', 'tunica', 'gorro']);
  // `omit` tira o gorro sem mudar a ordem das demais.
  const noHat = renderer.composeFrame(DEFAULT_APPEARANCE, select({ action: 'idle' }), { omit: ['gorro'] });
  assert.deepEqual(noHat.log.filter(l => l.startsWith('drawImage')).map(l => path.basename(l.split(' ')[1], '.png')), ['corpo', 'calca_botas', 'tunica']);
});

test('trocar túnica e pele recolore só os pixels dessas rampas e o resto fica como na arte', async () => {
  const { renderer } = setup();
  const appearance = { ...DEFAULT_APPEARANCE, coat: 0, skin: 2 };
  await renderer.preload(appearance, { anims: CORE });
  const selection = { ...select({ action: 'walk', facing: 'southeast' }), frame: 3 };
  const canvas = renderer.composeFrame(appearance, selection);
  const original = renderer.composeFrame(DEFAULT_APPEARANCE, selection);
  const union = {
    ...buildMapping(manifest.recolor.layers.corpo.ramps, appearance),
    ...buildMapping(manifest.recolor.layers.tunica.ramps, appearance),
  };
  const expected = recolorRGBA(cellOf(await composite('andar'), 1, 3), union);
  assert.deepEqual([...canvas.data], [...expected]);
  assert.notDeepEqual([...canvas.data], [...original.data]);
  // alfa nunca muda
  for (let i = 3; i < canvas.data.length; i += 4) assert.equal(canvas.data[i], original.data[i]);
});

test('cache de quadros: segundo pedido igual não recompõe nem recarrega', async () => {
  const { renderer, calls, canvases } = setup();
  await renderer.preload(DEFAULT_APPEARANCE, { anims: ['parado'] });
  assert.equal(calls.length, 4);
  const selection = select({ action: 'idle', nowMs: 260 });
  const first = renderer.composeFrame(DEFAULT_APPEARANCE, selection);
  const made = canvases.length;
  const second = renderer.composeFrame(DEFAULT_APPEARANCE, selection);
  assert.equal(second, first, 'mesmo canvas');
  assert.equal(canvases.length, made, 'nenhum canvas novo');
  assert.deepEqual([renderer.stats().frameHits, renderer.stats().frameMisses], [1, 1]);
  // aparência com o mesmo recolor (índices iguais) usa a mesma chave; outra cor, não.
  assert.equal(renderer.composeFrame({ ...DEFAULT_APPEARANCE }, selection), first);
  await renderer.preload({ ...DEFAULT_APPEARANCE, coat: 1 }, { anims: ['parado'] });
  assert.notEqual(renderer.composeFrame({ ...DEFAULT_APPEARANCE, coat: 1 }, selection), first);
  assert.equal(calls.length, 4, 'atlas carregados uma vez só');
});

test('cache de camadas recoloridas é por (camada, mapeamento): outra pele reaproveita a túnica', async () => {
  const { renderer } = setup();
  const a = { ...DEFAULT_APPEARANCE, coat: 3, skin: 1 };
  const b = { ...DEFAULT_APPEARANCE, coat: 3, skin: 2 };
  await renderer.preload(a, { anims: ['parado'] });
  const selection = select({ action: 'idle' });
  renderer.composeFrame(a, selection);
  assert.deepEqual([renderer.stats().recolorMisses, renderer.stats().recolorHits], [2, 0], 'corpo e túnica');
  renderer.composeFrame(b, selection);
  assert.deepEqual([renderer.stats().recolorMisses, renderer.stats().recolorHits], [3, 1], 'túnica reaproveitada, corpo novo');
});

test('LRU de quadros: respeita o limite e descarta o menos usado', async () => {
  const { renderer } = setup({ limits: { maxFrames: 3 } });
  await renderer.preload(DEFAULT_APPEARANCE, { anims: ['andar'] });
  const at = frame => renderer.composeFrame(DEFAULT_APPEARANCE, { ...select({ action: 'walk' }), frame });
  const f0 = at(0); at(1); at(2);
  assert.equal(at(0), f0, 'quadro 0 usado de novo (vira o mais recente)');
  at(3); // expulsa o quadro 1
  assert.equal(renderer.stats().frames, 3);
  assert.equal(at(0), f0, 'o 0 sobreviveu');
  const missesBefore = renderer.stats().frameMisses;
  at(1);
  assert.equal(renderer.stats().frameMisses, missesBefore + 1, 'o 1 foi descartado e recomposto');
  for (let frame = 0; frame < 8; frame++) at(frame);
  assert.ok(renderer.stats().frames <= 3);
});

test('LRU de células recoloridas respeita o limite', async () => {
  const { renderer } = setup({ limits: { maxRecoloredCells: 4, maxFrames: 100 } });
  const appearance = { ...DEFAULT_APPEARANCE, coat: 4, skin: 3 };
  await renderer.preload(appearance, { anims: ['andar'] });
  for (let frame = 0; frame < 8; frame++) renderer.composeFrame(appearance, { ...select({ action: 'walk' }), frame });
  assert.equal(renderer.stats().recoloredCells, 4);
  assert.equal(renderer.stats().frames, 8);
});

test('draw: usa o pivô (48, 84) x escala, sem suavização, e devolve true', async () => {
  const { renderer, createCanvas } = setup();
  await renderer.preload(DEFAULT_APPEARANCE, { anims: ['parado'] });
  const target = createCanvas(300, 300);
  const context = target.getContext('2d');
  const selection = select({ action: 'idle', facing: 'south' });
  assert.equal(renderer.draw(context, 150, 200, DEFAULT_APPEARANCE, selection), true);
  assert.equal(context.imageSmoothingEnabled, false);
  assert.deepEqual(target.log.filter(l => /^(save|restore|translate|scale)/.test(l)), ['save', 'translate 150 200', 'scale 1', 'restore']);
  const cell = cellOf(await composite('parado'), 0, 0);
  // o pixel do cartaz (48+dx, 84+dy) cai em (150+dx, 200+dy)
  for (const [x, y] of [[48, 84], [40, 60], [50, 20]]) {
    for (let c = 0; c < 4; c++) assert.equal(target.data[((200 - 84 + y) * 300 + 150 - 48 + x) * 4 + c] ?? 0, cell[(y * 96 + x) * 4 + c]);
  }
  // escala 2: célula 192x192 ancorada em (48*2, 84*2)
  const big = createCanvas(400, 400);
  assert.equal(renderer.draw(big.getContext('2d'), 200, 300, DEFAULT_APPEARANCE, selection, { scale: 2 }), true);
  for (const [x, y] of [[48, 84], [40, 60]]) {
    for (let c = 0; c < 4; c++) assert.equal(big.data[((300 - 168 + y * 2) * 400 + 200 - 96 + x * 2) * 4 + c], cell[(y * 96 + x) * 4 + c]);
  }
  // coordenadas fracionárias arredondam
  const frac = createCanvas(300, 300);
  renderer.draw(frac.getContext('2d'), 150.4, 199.6, DEFAULT_APPEARANCE, selection);
  assert.deepEqual(frac.data, target.data);
});

test('draw: postProcess altera só a cópia desenhada (luz) e auras rodam antes e depois do corpo, só quando ele é desenhado', async () => {
  const { renderer, createCanvas } = setup();
  const selection = select({ action: 'idle', facing: 'south' });
  const order = [];
  const hooks = { beforeBody: () => order.push('antes'), afterBody: () => order.push('depois') };
  const target = createCanvas(300, 300);
  assert.equal(renderer.draw(target.getContext('2d'), 150, 200, DEFAULT_APPEARANCE, selection, hooks), false, 'ainda carregando');
  assert.deepEqual(order, [], 'sem corpo, sem aura');
  await renderer.preload(DEFAULT_APPEARANCE, { anims: ['parado'] });
  const before = renderer.composeFrame(DEFAULT_APPEARANCE, selection).data.slice();
  const postProcess = (ctx, width, height) => {
    assert.equal(width, 96); assert.equal(height, 96);
    const image = ctx.getImageData(0, 0, width, height);
    for (let i = 0; i < image.data.length; i += 4) if (image.data[i + 3]) image.data[i] = 255;
    ctx.putImageData(image, 0, 0);
  };
  const lit = createCanvas(300, 300);
  const context = lit.getContext('2d');
  const drawImage = context.drawImage;
  context.drawImage = (...args) => { order.push('corpo'); return drawImage.apply(context, args); };
  assert.equal(renderer.draw(context, 150, 200, DEFAULT_APPEARANCE, selection, { ...hooks, postProcess }), true);
  assert.deepEqual(order, ['antes', 'corpo', 'depois']);
  const cell = cellOf(await composite('parado'), 0, 0);
  const at = ((200 - 84 + 60) * 300 + 150 - 48 + 40) * 4;
  assert.equal(cell[(60 * 96 + 40) * 4 + 3], 255, 'pixel opaco na arte');
  assert.equal(lit.data[at], 255, 'luz aplicada ao desenho');
  assert.equal(lit.data[at + 1], cell[(60 * 96 + 40) * 4 + 1]);
  assert.deepEqual(renderer.composeFrame(DEFAULT_APPEARANCE, selection).data, before, 'o quadro do cache não muda');
  assert.equal(lit.data[(10 * 300 + 10) * 4 + 3], 0, 'margem transparente segue transparente');
});

test('draw devolve false sem desenhar: não suportado, sem contexto ou ainda carregando; e dispara a carga', async () => {
  const { renderer, calls, createCanvas } = setup();
  const target = createCanvas(200, 200);
  const context = target.getContext('2d');
  assert.equal(renderer.draw(context, 100, 100, DEFAULT_APPEARANCE, select({ action: 'jump-wave' })), false);
  assert.equal(renderer.draw(null, 100, 100, DEFAULT_APPEARANCE, select({ action: 'idle' })), false);
  assert.equal(renderer.draw(context, 100, 100, DEFAULT_APPEARANCE, undefined), false);
  assert.equal(calls.length, 0, 'nada pedido para ação sem arte');
  const idle = select({ action: 'idle' });
  assert.equal(renderer.draw(context, 100, 100, DEFAULT_APPEARANCE, idle), false, 'atlas ainda não decodificado');
  assert.equal(target.log.length, 0);
  assert.equal(calls.length, 4, 'a primeira tentativa começou a carga');
  assert.equal(renderer.isReady('parado'), false);
  await renderer.preload(DEFAULT_APPEARANCE, { anims: ['parado'] });
  assert.equal(renderer.isReady('parado'), true);
  assert.equal(renderer.draw(context, 100, 100, DEFAULT_APPEARANCE, idle), true);
  assert.equal(calls.length, 4);
  // índice de quadro fora do atlas nunca desenha
  assert.equal(renderer.draw(context, 100, 100, DEFAULT_APPEARANCE, { ...idle, frame: 4 }), false);
  assert.equal(renderer.draw(context, 100, 100, DEFAULT_APPEARANCE, { ...idle, direction: 8 }), false);
});

test('preload carrega cada atlas desenhável uma vez e relata falhas, com nova tentativa depois do prazo', async () => {
  let clock = 1000;
  const failUrl = `${PAPERDOLL_BASE_URL}atlases/andar/gorro.png`;
  const failing = new Set([failUrl]);
  const { renderer, calls } = setup({ failing, now: () => clock });
  const result = await renderer.preload(DEFAULT_APPEARANCE, { anims: CORE });
  assert.deepEqual(result, { loaded: 13, failed: 1 }, '4 + 4 + 6 desenháveis; a ferramenta inteira não é desenhada');
  assert.equal(calls.filter(url => url.endsWith('ferramenta.png')).length, 0);
  await renderer.preload(DEFAULT_APPEARANCE, { anims: CORE });
  assert.equal(calls.length, 14, 'sem nova tentativa antes do prazo');
  assert.equal(renderer.isReady('andar'), false);
  assert.equal(renderer.draw(createFakeCanvasFactory().createCanvas(99, 99).getContext('2d'), 50, 50, DEFAULT_APPEARANCE, select({ action: 'walk' })), false);
  failing.clear();
  clock += 5001;
  assert.deepEqual(await renderer.preload(DEFAULT_APPEARANCE, { anims: CORE }), { loaded: 14, failed: 0 });
  assert.equal(calls.length, 15);
  assert.equal(renderer.isReady('andar'), true);
});

test('stats informa o consumo estimado e clear() esvazia os caches', async () => {
  const { renderer } = setup();
  await renderer.preload(DEFAULT_APPEARANCE, { anims: CORE });
  const stats = renderer.stats();
  assert.equal(stats.loadedImages, 14);
  assert.equal(stats.imageBytes, (4 * 384 * 768 + 4 * 768 * 768 + 6 * 768 * 768) * 4);
  assert.ok(stats.imageBytes < 28 * 1024 * 1024, 'orçamento de atlas decodificados');
  renderer.composeFrame(DEFAULT_APPEARANCE, select({ action: 'idle' }));
  assert.equal(renderer.stats().frames, 1);
  renderer.clear();
  assert.deepEqual([renderer.stats().frames, renderer.stats().recoloredCells], [0, 0]);
});

const ready = (renderer, anims) => Object.fromEntries(anims.map(anim => [anim, renderer.isReady(anim)]));

test('atlas em grupos por animação: LRU descarta a animação ociosa há mais tempo e nunca as fixadas', async () => {
  // parado + andar (13,5 MiB) fixos; cabem mais quatro animações de 9 MiB (36 MiB) dentro de 54 MiB.
  const { renderer } = setup({ limits: { maxAtlasBytes: 54 * MIB } });
  await renderer.preload(DEFAULT_APPEARANCE);
  assert.deepEqual(ready(renderer, ['parado', 'andar']), { parado: true, andar: true }, 'o padrão do preload são as fixadas');
  for (const anim of ['correr', 'acenar', 'dancar', 'pular']) await renderer.preload(DEFAULT_APPEARANCE, { anims: [anim] });
  assert.deepEqual(ready(renderer, ['correr', 'acenar', 'dancar', 'pular']), { correr: true, acenar: true, dancar: true, pular: true });
  assert.equal(renderer.stats().imageBytes, 49.5 * MIB);
  assert.equal(renderer.stats().evictedAnimations, 0);
  // usar `correr` (desenho) a torna a mais recente; `acenar` fica sendo a ociosa há mais tempo.
  const target = createFakeCanvasFactory().createCanvas(200, 200);
  assert.equal(renderer.draw(target.getContext('2d'), 100, 100, DEFAULT_APPEARANCE, select({ action: 'run', phase: 1 })), true);
  await renderer.preload(DEFAULT_APPEARANCE, { anims: ['sentar_chao'] });
  assert.deepEqual(ready(renderer, ['parado', 'andar', 'correr', 'acenar', 'dancar', 'pular', 'sentar_chao']),
    { parado: true, andar: true, correr: true, acenar: false, dancar: true, pular: true, sentar_chao: true });
  assert.equal(renderer.stats().evictedAnimations, 1);
  assert.equal(renderer.stats().imageBytes, 49.5 * MIB, 'volta a 13,5 + 4 x 9 MiB: dentro do limite');
  assert.deepEqual(renderer.warmAnimations().map(item => item.anim), ['sentar_chao', 'correr', 'pular', 'dancar', 'andar', 'parado']);
});

test('uma animação descartada volta a carregar no próximo desenho (e o chamador usa o desenho antigo enquanto isso)', async () => {
  const { renderer, calls } = setup({ limits: { maxAtlasBytes: 27 * MIB } }); // fixas 13,5 + uma de 9
  await renderer.preload(DEFAULT_APPEARANCE);
  const context = createFakeCanvasFactory().createCanvas(200, 200).getContext('2d');
  await renderer.preload(DEFAULT_APPEARANCE, { anims: ['correr'] });
  await renderer.preload(DEFAULT_APPEARANCE, { anims: ['acenar'] });
  assert.deepEqual(ready(renderer, ['correr', 'acenar']), { correr: false, acenar: true });
  const before = calls.length;
  assert.equal(renderer.draw(context, 100, 100, DEFAULT_APPEARANCE, select({ action: 'run', phase: 0 })), false, 'recarregando');
  assert.equal(calls.length - before, 4, 'pediu de novo os 4 atlas de correr');
  await renderer.preload(DEFAULT_APPEARANCE, { anims: ['correr'] });
  assert.equal(renderer.draw(context, 100, 100, DEFAULT_APPEARANCE, select({ action: 'run', phase: 0 })), true);
  assert.deepEqual(ready(renderer, ['correr', 'acenar']), { correr: true, acenar: false });
  assert.equal(ready(renderer, ['parado']).parado && ready(renderer, ['andar']).andar, true, 'fixadas intactas');
});

test('descartar o atlas de uma animação mantém os quadros já montados (desenham sem recarregar); quadro novo pede o atlas', async () => {
  const { renderer, calls } = setup({ limits: { maxAtlasBytes: 27 * MIB } });
  const appearance = { ...DEFAULT_APPEARANCE, coat: 0, skin: 2 };
  await renderer.preload(appearance);
  await renderer.preload(appearance, { anims: ['dancar'] });
  const dance = select({ action: 'dance', facing: 'east', frame: 2 });
  const composed = renderer.composeFrame(appearance, dance);
  assert.ok(composed);
  const walk = select({ action: 'walk', facing: 'east', phase: 1 });
  assert.ok(renderer.composeFrame(appearance, walk));
  assert.equal(renderer.stats().frames, 2);
  await renderer.preload(appearance, { anims: ['pular'] });
  assert.equal(renderer.isReady('dancar'), false, 'o atlas de dançar saiu');
  assert.equal(renderer.stats().frames, 2, 'os quadros montados ficaram');
  const loadsBefore = calls.length;
  assert.equal(renderer.composeFrame(appearance, dance), composed, 'quadro já montado volta do cache, sem atlas');
  assert.equal(calls.length, loadsBefore, 'sem recarregar o atlas');
  assert.equal(renderer.composeFrame(appearance, { ...dance, frame: 5 }), null, 'quadro nunca montado precisa do atlas');
  assert.ok(renderer.composeFrame(appearance, walk), 'andar (fixa) continua desenhando');
});

test('pedir todas as animações de uma vez fica dentro do limite padrão e mantém parado e andar', async () => {
  const { renderer } = setup();
  assert.equal(PAPERDOLL_CACHE_LIMITS.maxAtlasBytes, 54 * MIB);
  assert.deepEqual([...PAPERDOLL_CACHE_LIMITS.pinnedAnims], ['parado', 'andar']);
  await renderer.preload(DEFAULT_APPEARANCE, { anims: ['parado', 'andar', ...PAPERDOLL_ANIMATION_NAMES.slice(2)] });
  const stats = renderer.stats();
  assert.ok(stats.imageBytes <= 54 * MIB, `atlas decodificados: ${stats.imageBytes / MIB} MiB`);
  assert.ok(stats.evictedAnimations >= 5, 'sem o limite seriam 108 MiB');
  assert.deepEqual(ready(renderer, ['parado', 'andar']), { parado: true, andar: true });
  assert.equal(stats.warmAnimations, renderer.warmAnimations().length);
});

test('warmAnimations informa a memória decodificada de cada animação quente, igual ao manifest', async () => {
  const { renderer } = setup();
  await renderer.preload(DEFAULT_APPEARANCE, { anims: ['parado', 'andar', 'golpear', 'sentar_chao'] });
  const bytes = Object.fromEntries(renderer.warmAnimations().map(item => [item.anim, item.bytes]));
  assert.deepEqual(bytes, {
    parado: 4.5 * MIB, andar: 9 * MIB, golpear: 13.5 * MIB, sentar_chao: 9 * MIB,
  });
  for (const [anim, size] of Object.entries(bytes)) assert.equal(size, paperdollAnimationBytes(manifest, anim), anim);
  assert.deepEqual(renderer.warmAnimations().filter(item => item.pinned).map(item => item.anim).sort(), ['andar', 'parado']);
});

test('as fixadas nunca saem, mesmo acima do limite; limite e fixadas são configuráveis', async () => {
  const { renderer } = setup({ limits: { maxAtlasBytes: 1 * MIB, pinnedAnims: ['parado'] } });
  await renderer.preload(DEFAULT_APPEARANCE, { anims: ['parado'] });
  assert.equal(renderer.isReady('parado'), true, 'acima do limite e fixada: fica');
  await renderer.preload(DEFAULT_APPEARANCE, { anims: ['andar'] });
  assert.equal(renderer.isReady('andar'), true, 'a animação que acabou de chegar não se descarta sozinha');
  await renderer.preload(DEFAULT_APPEARANCE, { anims: ['correr'] });
  assert.deepEqual(ready(renderer, ['parado', 'andar', 'correr']), { parado: true, andar: false, correr: true });
  assert.deepEqual(renderer.stats().limits.pinnedAnims, ['parado']);
});

test('o renderizador exige manifest, loadImage e createCanvas', () => {
  assert.throws(() => createPaperdollRenderer({}), /manifest/);
  assert.throws(() => createPaperdollRenderer({ manifest, baseUrl: 'file:///x/' }), /loadImage/);
});

test('loadPaperdollManifest valida o JSON carregado por fetchJson injetado', async () => {
  const urls = [];
  const loaded = await loadPaperdollManifest({
    baseUrl: PAPERDOLL_BASE_URL.slice(0, -1),
    fetchJson: async url => { urls.push(url); return JSON.parse(await readFile(fileForUrl(url), 'utf8')); },
  });
  assert.deepEqual(urls, [`${PAPERDOLL_BASE_URL}manifest.json`]);
  assert.equal(loaded.baseUrl, PAPERDOLL_BASE_URL);
  assert.equal(loaded.manifest.name, 'character-paperdoll-v1');
  await assert.rejects(loadPaperdollManifest({ fetchJson: async () => ({ schemaVersion: 2 }) }), /inválido/);
});

test('index.mjs exporta a API pública', () => {
  for (const name of ['createPaperdollRenderer', 'selectPaperdollFrame', 'loadPaperdollManifest', 'parsePaperdollManifest',
    'validatePaperdollManifest', 'buildMapping', 'recolorRGBA', 'paperdollHandSocket', 'PAPERDOLL_FACINGS']) {
    assert.ok(api[name], name);
  }
});
