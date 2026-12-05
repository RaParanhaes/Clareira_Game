import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { open, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { decodePng, encodePng, readPngHeader } from '../../scripts/png-codec.mjs';
import {
  PAPERDOLL_ANIMATION_NAMES, PAPERDOLL_FACINGS, paperdollAnimationBytes, parsePaperdollManifest, paperdollHandSocket, paperdollLayersFor, validatePaperdollManifest,
} from './paperdoll-manifest.mjs';
import { PAPERDOLL_DIR, cellOf, readManifestSync } from './test-helpers.mjs';

const manifest = readManifestSync();
const DRAW_ORDER = ['ferramenta_tras', 'corpo', 'calca_botas', 'tunica', 'gorro', 'ferramenta_frente'];
// Animações da rodada B1: oito quadros, sem ferramenta. [frameDurationMs, loop, holdFinalFrame]
const NEW_ANIMATIONS = {
  correr: [100, true, false], acenar: [110, true, false], andar_acenando: [100, true, false], dancar: [115, true, false],
  pular: [110, false, false], sentar_chao: [120, false, true], sentar_cadeira: [120, false, true],
  agachar: [110, false, true], agachar_andar: [105, true, false],
};
// SHA-256 dos arquivos aprovados na rodada A7 (parado e golpear), medidos antes de acrescentar a rodada B1.
// Regenerar os atlas com as pastas A7 + B1 precisa devolver exatamente estes bytes (o andar foi refeito na rodada A8, abaixo).
const A7_SHA256 = {
  'atlases/golpear/calca_botas.png': '0d839c4c1522929f0c598165c727443f9e77003582ade54f5383fa558ab95fb8',
  'atlases/golpear/corpo.png': '5b98dcdc7ab441d2ade4ef303971c06527053daf49a086796c9c6b9c903345f1',
  'atlases/golpear/ferramenta_frente.png': '6fe8a4c9d2d8981625965a7ec6402bfd995a981e48832eb398c23604f02969e8',
  'atlases/golpear/ferramenta.png': '48e59e4a35a03ddd789cf22411141bb9fd399f6dd49387a1531bb28a59f9902b',
  'atlases/golpear/ferramenta_tras.png': '50ebf9055571c3379a673aee03e63cab33c9f38117503160d4812916d13ffd49',
  'atlases/golpear/gorro.png': '924bf16a9bbe158af052a591e4c4200987df071c0960979e2590bdb5f93bd437',
  'atlases/golpear/tunica.png': 'a786d7c96859c9a18976dbaf0c7978e67b8f232ba368d3c59927db12584a4fa5',
  'atlases/parado/calca_botas.png': '579cfe3ecf196ffcd0feddc36565a71320548dd8a43347b87de886c0e0873ec6',
  'atlases/parado/corpo.png': 'eac470ee922be4c1fbd08e6f2110aee972948a4d31f48dd4cbd6c8ff6a3e32e0',
  'atlases/parado/gorro.png': 'e3d337ad102f33e7e0314927fe813ad233998b707d8093cec3d4aac9617d00c1',
  'atlases/parado/tunica.png': 'd319d483e690feccef1e53af6a75553e1cf91872ecb599a7b32b1c834278b060',
  'reference/golpear-composta.png': 'ae3bb51a5a06765d00c88cd882dea84e6f5f778f3fbe10f5107527d8bae87309',
  'reference/parado-composta.png': '7a4baee617172ccb3779de24eb7c5403035d936774cbc38df579525a70deeee9',
};
// SHA-256 do andar refeito na rodada A8 (build-blender-andar2.py; passada longa, pé de apoio plantado, sola na linha 83).
// Regenerar com --replace-frames andar=<pasta A8> precisa devolver exatamente estes bytes.
const A8_ANDAR_SHA256 = {
  'atlases/andar/calca_botas.png': '062dc4b692cf174a82b36ef75f736a9aa0fed178b544e7fdcf358f78afcf49f5',
  'atlases/andar/corpo.png': 'e502c4716b191c287fcd5bde62a2d3f35a1d282ce80caa0805f39b808855037e',
  'atlases/andar/gorro.png': '328676ff52e5344c00ef8b1a7ec972552202b37b815630813e0069153eecdd19',
  'atlases/andar/tunica.png': '235504563b0b8cd46d245315b3dd5901212c48f6a3b4406cce38e83ae08226ce',
  'reference/andar-composta.png': 'fc3ed3204a073d14244f4480b0d5c17d1623f64ccfb91385673140441b7872dd',
};

async function ihdr(file) {
  const handle = await open(file, 'r');
  try {
    const header = Buffer.alloc(33);
    await handle.read(header, 0, header.length, 0);
    return readPngHeader(header);
  } finally { await handle.close(); }
}

test('o manifest do paper doll segue o contrato visual do jogo', () => {
  assert.deepEqual(validatePaperdollManifest(manifest), []);
  const parsed = parsePaperdollManifest(manifest);
  assert.equal(parsed.status, 'owner-review-pending');
  assert.deepEqual(parsed.canvas, { width: 96, height: 96 });
  assert.deepEqual(parsed.pivot, { x: 48, y: 84, anchor: 'sole-center' });
  assert.deepEqual(parsed.facings, PAPERDOLL_FACINGS);
  assert.deepEqual(parsed.facings, ['south', 'southeast', 'east', 'northeast', 'north', 'northwest', 'west', 'southwest']);
  assert.equal(parsed.layout, 'direction-rows-frames-horizontal');
  assert.deepEqual(Object.fromEntries(Object.entries(parsed.animations).map(([k, v]) => [k, [v.frameCount, v.frameDurationMs]])),
    { parado: [4, 250], andar: [8, 100], golpear: [8, 90],
      ...Object.fromEntries(Object.entries(NEW_ANIMATIONS).map(([name, [ms]]) => [name, [8, ms]])) });
  assert.deepEqual(Object.keys(parsed.animations), [...PAPERDOLL_ANIMATION_NAMES]);
  assert.deepEqual(parsed.animations.andar.runFrameDurationMs, 70, 'andar mantém o ritmo da corrida antiga');
  assert.equal(Object.isFrozen(parsed), true);
  assert.deepEqual(parsed.source.facingSourceCodes, {
    south: 'S', southeast: 'SE', east: 'L', northeast: 'NE', north: 'N', northwest: 'NO', west: 'O', southwest: 'SO',
  });
  for (const facing of PAPERDOLL_FACINGS) assert.deepEqual(parsed.layerOrder[facing], DRAW_ORDER);
  assert.equal(parsed.verification.compositePixelDifference, 0);
  assert.equal(parsed.verification.framesChecked, 736, '(4 + 8 + 8 + 9 x 8) quadros x 8 direções');
});

test('o validador recusa manifests fora do contrato', () => {
  const clone = () => structuredClone(manifest);
  const cases = [
    ['pivot', m => { m.pivot.y = 90; }],
    ['facings', m => { m.facings.reverse(); }],
    ['atlasSize', m => { m.animations.andar.atlasSize.width = 700; }],
    ['camada desconhecida', m => { m.layerOrder.south.push('capa'); }],
    ['caminho', m => { m.animations.parado.atlases.corpo = '../fora.png'; }],
    ['cor duas rampas', m => { m.recolor.layers.corpo.ramps.cabelo.colors.push('#b07a62'); }],
    ['socket', m => { m.sockets.hand.anchors.golpear.north.pop(); }],
    ['animação', m => { delete m.animations.golpear; }],
  ];
  for (const [name, mutate] of cases) {
    const bad = clone();
    mutate(bad);
    assert.ok(validatePaperdollManifest(bad).length > 0, `deveria recusar: ${name}`);
    assert.throws(() => parsePaperdollManifest(bad), /inválido/);
  }
  assert.ok(validatePaperdollManifest(null).length > 0);
});

test('todo atlas é PNG RGBA de 8 bits com as dimensões do manifest', async () => {
  let count = 0;
  for (const [anim, spec] of Object.entries(manifest.animations)) {
    const expected = [spec.frameCount * 96, 8 * 96];
    assert.deepEqual([spec.atlasSize.width, spec.atlasSize.height], expected);
    for (const rel of [...Object.values(spec.atlases), spec.composite]) {
      const file = path.join(PAPERDOLL_DIR, rel);
      const header = await ihdr(file);
      assert.equal(header.bitDepth, 8, `${rel}: 8 bits por canal`);
      assert.equal(header.colorType, 6, `${rel}: RGBA`);
      assert.equal(header.interlace, 0, `${rel}: sem entrelaçamento`);
      assert.deepEqual([header.width, header.height], expected, `${anim} ${rel}`);
      const { size } = await stat(file);
      assert.ok(size > 500 && size < 200_000, `${rel} com tamanho inesperado (${size})`);
      count++;
    }
    assert.deepEqual(Object.keys(spec.atlases).sort(), Object.keys(manifest.layers).filter(name => !spec.emptyLayers.includes(name)).sort());
  }
  assert.equal(count, 63, '51 atlas + 12 compostas');
  assert.deepEqual(manifest.animations.parado.emptyLayers.sort(), ['ferramenta', 'ferramenta_frente', 'ferramenta_tras']);
  assert.deepEqual(manifest.animations.golpear.emptyLayers, []);
  for (const name of Object.keys(NEW_ANIMATIONS)) {
    assert.deepEqual(manifest.animations[name].emptyLayers.sort(), ['ferramenta', 'ferramenta_frente', 'ferramenta_tras'], `${name} sem ferramenta`);
    assert.deepEqual(Object.keys(manifest.animations[name].atlases), ['corpo', 'calca_botas', 'tunica', 'gorro'], name);
  }
});

test('as nove animações novas têm 8 quadros, layout em linhas por direção, duração, laço e quadro final como combinado', () => {
  const parsed = parsePaperdollManifest(manifest);
  assert.equal(parsed.layout, 'direction-rows-frames-horizontal');
  for (const [name, [ms, loop, hold]] of Object.entries(NEW_ANIMATIONS)) {
    const spec = parsed.animations[name];
    assert.equal(spec.frameCount, 8, name);
    assert.equal(spec.frameDurationMs, ms, name);
    assert.equal(spec.loop, loop, `${name}.loop`);
    assert.equal(spec.holdFinalFrame === true, hold, `${name}.holdFinalFrame`);
    assert.deepEqual(spec.atlasSize, { width: 768, height: 768 }, name);
    assert.equal(spec.runFrameDurationMs, undefined, name);
  }
  assert.deepEqual(
    Object.fromEntries(['parado', 'andar', 'golpear'].map(name => [name, parsed.animations[name].loop])),
    { parado: true, andar: true, golpear: false },
  );
});

test('parado e golpear continuam idênticos byte a byte aos atlas aprovados na rodada A7; o andar é o da rodada A8', async () => {
  for (const [rel, expected] of Object.entries({ ...A7_SHA256, ...A8_ANDAR_SHA256 })) {
    const hash = createHash('sha256').update(await readFile(path.join(PAPERDOLL_DIR, rel))).digest('hex');
    assert.equal(hash, expected, `${rel} mudou`);
  }
});

test('andar (rodada A8): sola de apoio na linha 83 em leste e oeste, cabeça oscila no máximo 2 px, ciclo de 8 quadros nas 8 direções', async () => {
  const { width, data } = decodePng(await readFile(path.join(PAPERDOLL_DIR, 'reference/andar-composta.png')));
  assert.equal(width, 8 * 96);
  const rows = (facingIndex, frame) => {
    let top = 96, bottom = -1;
    for (let y = 0; y < 96; y++) for (let x = 0; x < 96; x++) {
      if (data[(((facingIndex * 96 + y) * width) + frame * 96 + x) * 4 + 3] === 0) continue;
      top = Math.min(top, y); bottom = Math.max(bottom, y);
    }
    return { top, bottom };
  };
  for (const [facing, index] of [['east', 2], ['west', 6]]) {
    for (let frame = 0; frame < 8; frame++) assert.equal(rows(index, frame).bottom, 83, `${facing} quadro ${frame}: a sola do pé de apoio fica na linha 83`);
  }
  PAPERDOLL_FACINGS.forEach((facing, index) => {
    const tops = Array.from({ length: 8 }, (_, frame) => rows(index, frame).top);
    assert.ok(Math.max(...tops) - Math.min(...tops) <= 2, `${facing}: topo da cabeça varia ${tops.join(' ')}`);
  });
});

test('as âncoras da mão das animações novas cobrem 8 direções x 8 quadros (inclui acenar S e SE)', () => {
  for (const name of Object.keys(NEW_ANIMATIONS)) {
    for (const facing of PAPERDOLL_FACINGS) assert.equal(manifest.sockets.hand.anchors[name][facing].length, 8, `${name} ${facing}`);
  }
});

test('memória decodificada por animação: 4,5 MiB o parado, 13,5 MiB o golpear e 9 MiB cada animação nova', () => {
  const MIB = 1024 * 1024;
  assert.equal(paperdollAnimationBytes(manifest, 'parado'), 4.5 * MIB);
  assert.equal(paperdollAnimationBytes(manifest, 'andar'), 9 * MIB);
  assert.equal(paperdollAnimationBytes(manifest, 'golpear'), 13.5 * MIB);
  for (const name of Object.keys(NEW_ANIMATIONS)) assert.equal(paperdollAnimationBytes(manifest, name), 9 * MIB, name);
  assert.equal(paperdollAnimationBytes(manifest, 'inexistente'), 0);
  const total = PAPERDOLL_ANIMATION_NAMES.reduce((sum, name) => sum + paperdollAnimationBytes(manifest, name), 0);
  assert.equal(total, 108 * MIB, 'tudo carregado de uma vez: 108 MiB, por isso os atlas têm LRU');
});

test('o codec PNG faz ida e volta sem perder pixels', () => {
  const data = new Uint8ClampedArray(7 * 5 * 4);
  for (let i = 0; i < data.length; i++) data[i] = (i * 37 + (i >> 3)) & 255;
  const back = decodePng(encodePng({ width: 7, height: 5, data }));
  assert.deepEqual([back.width, back.height], [7, 5]);
  assert.deepEqual([...back.data], [...data]);
  assert.throws(() => decodePng(Buffer.from('não é png')), /PNG/);
});

test('a soma das camadas na ordem do manifest reproduz a composta em todos os quadros (diferença 0)', async () => {
  let frames = 0, difference = 0;
  for (const [anim, spec] of Object.entries(manifest.animations)) {
    const atlases = {};
    for (const [layer, rel] of Object.entries(spec.atlases)) atlases[layer] = decodePng(await readFile(path.join(PAPERDOLL_DIR, rel)));
    const composite = decodePng(await readFile(path.join(PAPERDOLL_DIR, spec.composite)));
    for (let direction = 0; direction < 8; direction++) {
      const order = paperdollLayersFor(manifest, anim, direction);
      assert.deepEqual(order, DRAW_ORDER.filter(name => spec.atlases[name]));
      for (let frame = 0; frame < spec.frameCount; frame++) {
        const sum = new Uint8ClampedArray(96 * 96 * 4);
        for (const layer of order) {
          const cell = cellOf(atlases[layer], direction, frame);
          for (let i = 0; i < cell.length; i += 4) if (cell[i + 3]) sum.set(cell.subarray(i, i + 4), i);
        }
        const expected = cellOf(composite, direction, frame);
        for (let i = 0; i < sum.length; i++) if (sum[i] !== expected[i]) difference++;
        frames++;
      }
    }
  }
  assert.equal(frames, 736);
  assert.equal(difference, 0);
});

test('as cores de cada camada estão todas nas rampas do manifest ou são contorno', async () => {
  const fixed = new Set(Object.values(manifest.recolor.fixedColors));
  for (const [anim, spec] of Object.entries(manifest.animations)) {
    for (const [layer, rel] of Object.entries(spec.atlases)) {
      const known = new Set([...fixed, ...Object.values(manifest.recolor.layers[layer].ramps).flatMap(r => r.colors)]);
      const { data } = decodePng(await readFile(path.join(PAPERDOLL_DIR, rel)));
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] === 0) continue;
        assert.equal(data[i + 3], 255, 'alfa binário');
        const color = `#${[data[i], data[i + 1], data[i + 2]].map(v => v.toString(16).padStart(2, '0')).join('')}`;
        assert.ok(known.has(color), `${anim}/${layer}: cor fora das rampas ${color}`);
      }
    }
  }
});

test('os sockets da mão cobrem todos os quadros de todas as direções', () => {
  for (const [anim, spec] of Object.entries(manifest.animations)) {
    for (let direction = 0; direction < 8; direction++) {
      for (let frame = 0; frame < spec.frameCount; frame++) {
        const socket = paperdollHandSocket(manifest, anim, direction, frame);
        assert.ok(socket, `${anim} ${direction} ${frame}`);
        assert.ok(socket.x > 0 && socket.x < 96 && socket.y > 0 && socket.y < 96, `âncora dentro da célula: ${JSON.stringify(socket)}`);
      }
    }
  }
  assert.equal(paperdollHandSocket(manifest, 'parado', 0, 4), null);
});
