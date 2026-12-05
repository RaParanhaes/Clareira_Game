import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  chunkKeyFor, chunkCenterFor, shouldRedrawMiniMap, shouldFlashMiniMapUpdate,
  miniMapViewFor, miniMapCellFor, miniMapCellKeyFor, miniMapVisibleCells, playerMarkerOffset, miniMapMarkerScreenPosition,
  MINI_MAP_UPDATING_MS, MINI_MAP_SCALE, MINI_MAP_CELL_UNITS, MINI_MAP_MARKER_MARGIN, MINI_MAP_DETAIL_MIN_SCALE, MINI_MAP_ZOOM,
} from './mini-map-refresh.mjs';
import { worldMapDetailBounds, worldMapToScreen, worldMapTransform } from './world-map.mjs';
import { WORLD_SIZE } from './world-scale.mjs';

const CHUNK = 100;
const stay = { prevChunkKey: '1,1', nextChunkKey: '1,1' };

test('chunkKeyFor usa o mesmo tamanho de chunk da exploracao', () => {
  assert.equal(chunkKeyFor({ x: 0, y: 0 }, CHUNK), '0,0');
  assert.equal(chunkKeyFor({ x: 99.9, y: 99.9 }, CHUNK), '0,0');
  assert.equal(chunkKeyFor({ x: 100, y: 0 }, CHUNK), '1,0');
  assert.equal(chunkKeyFor({ x: 250, y: 310 }, CHUNK), '2,3');
});

test('chunkKeyFor recusa posicao ou tamanho invalidos', () => {
  assert.equal(chunkKeyFor(null, CHUNK), null);
  assert.equal(chunkKeyFor({ x: NaN, y: 1 }, CHUNK), null);
  assert.equal(chunkKeyFor({ x: 1, y: 1 }, 0), null);
  assert.equal(chunkKeyFor({ x: 1, y: 1 }, undefined), null);
});

test('mesmo chunk nao redesenha', () => {
  assert.equal(shouldRedrawMiniMap(stay), false);
});

test('chunk novo redesenha', () => {
  assert.equal(shouldRedrawMiniMap({ prevChunkKey: '1,1', nextChunkKey: '2,1' }), true);
});

test('sem posicao nao redesenha por chunk', () => {
  assert.equal(shouldRedrawMiniMap({ prevChunkKey: '1,1', nextChunkKey: null }), false);
});

test('dimensao mudou redesenha', () => {
  assert.equal(shouldRedrawMiniMap({ ...stay, dimensionChanged: true }), true);
});

test('overview mudou redesenha', () => {
  assert.equal(shouldRedrawMiniMap({ ...stay, overviewChanged: true }), true);
});

test('exploracao ganhou chunk redesenha', () => {
  assert.equal(shouldRedrawMiniMap({ ...stay, explorationGainedChunk: true }), true);
});

test('primeiro desenho redesenha', () => {
  assert.equal(shouldRedrawMiniMap({ firstDraw: true }), true);
});

test('dialogo fechou redesenha', () => {
  assert.equal(shouldRedrawMiniMap({ ...stay, dialogJustClosed: true }), true);
});

test('destino ou ver tudo alternado redesenha', () => {
  assert.equal(shouldRedrawMiniMap({ ...stay, selectionChanged: true }), true);
  assert.equal(shouldRedrawMiniMap({ ...stay, revealAllChanged: true }), true);
});

test('flash so ao trocar de chunk na mesma dimensao', () => {
  assert.equal(shouldFlashMiniMapUpdate({ prevChunkKey: '1,1', nextChunkKey: '2,1' }), true);
  assert.equal(shouldFlashMiniMapUpdate({ ...stay }), false);
  assert.equal(shouldFlashMiniMapUpdate({ prevChunkKey: '1,1', nextChunkKey: '2,1', dimensionChanged: true }), false);
  assert.equal(shouldFlashMiniMapUpdate({ prevChunkKey: '1,1', nextChunkKey: '2,1', firstDraw: true }), false);
  assert.equal(shouldFlashMiniMapUpdate({ prevChunkKey: null, nextChunkKey: '2,1' }), false);
  assert.ok(MINI_MAP_UPDATING_MS >= 500 && MINI_MAP_UPDATING_MS <= 700);
});

// --- marcador do jogador ---

const SIZE = { worldSize: 1000, width: 180, height: 132 };

test('chunkCenterFor devolve o centro do chunk', () => {
  assert.deepEqual(chunkCenterFor({ x: 250, y: 10 }, 100), { x: 250, y: 50 });
  assert.equal(chunkCenterFor({ x: 1, y: 1 }, 0), null);
});

test('playerMarkerOffset usa a mesma projecao de drawWorldMap', () => {
  const view = { zoom: 5, panX: 3, panY: -2 };
  const expected = worldMapToScreen({ x: 400, y: 600 }, worldMapTransform({ worldSize: 1000, width: 180, height: 132, ...view }));
  assert.deepEqual(playerMarkerOffset({ x: 400, y: 600 }, view, SIZE), expected);
});

test('playerMarkerOffset recusa dados invalidos', () => {
  const view = { zoom: 5, panX: 0, panY: 0 };
  assert.equal(playerMarkerOffset({ x: NaN, y: 1 }, view, SIZE), null);
  assert.equal(playerMarkerOffset({ x: 1, y: 1 }, null, SIZE), null);
  assert.equal(playerMarkerOffset({ x: 1, y: 1 }, view, { ...SIZE, width: 0 }), null);
  assert.equal(playerMarkerOffset({ x: 1, y: 1 }, view, { ...SIZE, worldSize: 0 }), null);
});

test('miniMapMarkerScreenPosition converte px do canvas com metricas em cache', () => {
  const metrics = { offsetLeft: 10, offsetTop: 20, clientLeft: 1, clientTop: 2, clientWidth: 360, clientHeight: 264 };
  // Canvas interno 180x132 desenhado; CSS mostra o dobro: o ponto (90,66) cai no centro do conteudo.
  assert.deepEqual(miniMapMarkerScreenPosition({ x: 90, y: 66 }, { width: 180, height: 132 }, metrics), { left: 10 + 1 + 180, top: 20 + 2 + 132 });
  assert.deepEqual(miniMapMarkerScreenPosition({ x: 0, y: 0 }, { width: 180, height: 132 }, metrics), { left: 11, top: 22 });
  assert.equal(miniMapMarkerScreenPosition({ x: 0, y: 0 }, { width: 180, height: 132 }, null), null);
  assert.equal(miniMapMarkerScreenPosition(null, { width: 180, height: 132 }, metrics), null);
  assert.equal(miniMapMarkerScreenPosition({ x: 1, y: 1 }, { width: 0, height: 132 }, metrics), null);
});



// --- rodada 8: escala fixa, recentragem por célula, margem do marcador e borda do mundo ---

// Canvas usados pelo jogo: desktop (~208x129 úteis), celular (~109 px), paisagem (~130x75), e um mínimo de 96 px.
const CANVASES = [
  { name: 'desktop', width: 208, height: 129 },
  { name: 'celular', width: 109, height: 109 },
  { name: 'celular-pequeno', width: 96, height: 96 },
  { name: 'paisagem', width: 130, height: 75 },
];

test('escala fixa de 1,0 px por unidade em todo canvas: o detalhe sempre aparece (acima de 0,7)', () => {
  assert.equal(MINI_MAP_SCALE, 1);
  assert.ok(MINI_MAP_DETAIL_MIN_SCALE >= 0.7, 'nunca abaixo do padrão do Caderno');
  for (const { name, width, height } of CANVASES) {
    const view = miniMapViewFor({ x: 3000, y: 3000 }, { worldSize: WORLD_SIZE, width, height });
    const transform = worldMapTransform({ worldSize: WORLD_SIZE, width, height, ...view });
    assert.ok(Math.abs(transform.scale - MINI_MAP_SCALE) < 1e-9, `${name}: escala real ${transform.scale}`);
    assert.ok(transform.scale >= MINI_MAP_DETAIL_MIN_SCALE, `${name}: detalhe liga`);
  }
});

test('recentragem por célula: a vista fica centrada no centro da célula do jogador', () => {
  const width = 208, height = 129;
  const position = { x: 3000, y: 3000 };
  const cell = miniMapCellFor(position);
  const view = miniMapViewFor(position, { worldSize: WORLD_SIZE, width, height });
  const transform = worldMapTransform({ worldSize: WORLD_SIZE, width, height, ...view });
  const center = worldMapToScreen({ x: (cell.x + 0.5) * MINI_MAP_CELL_UNITS, y: (cell.y + 0.5) * MINI_MAP_CELL_UNITS }, transform);
  assert.ok(Math.abs(center.x - width / 2) < 1e-6 && Math.abs(center.y - height / 2) < 1e-6, `centro ${center.x},${center.y}`);
});

test('marcador sempre dentro da vista, com 8 px de margem, para qualquer posição dentro da célula (todos os canvas)', () => {
  for (const { name, width, height } of CANVASES) {
    const opts = { worldSize: WORLD_SIZE, width, height };
    let worst = Infinity;
    for (const [cx, cy] of [[30, 30], [70, 40], [5, 90], [140, 140]]) {
      const x0 = cx * MINI_MAP_CELL_UNITS, y0 = cy * MINI_MAP_CELL_UNITS;
      // Amostra a célula inteira (inclusive as bordas), incluindo onde o jogador está mais longe do centro.
      for (let i = 0; i <= 8; i++) for (let j = 0; j <= 8; j++) {
        const p = { x: x0 + (i / 8) * (MINI_MAP_CELL_UNITS - 1e-6), y: y0 + (j / 8) * (MINI_MAP_CELL_UNITS - 1e-6) };
        const view = miniMapViewFor(p, opts);
        const q = playerMarkerOffset(p, view, opts);
        const margin = Math.min(q.x, width - q.x, q.y, height - q.y);
        worst = Math.min(worst, margin);
        assert.ok(margin >= MINI_MAP_MARKER_MARGIN, `${name}: margem ${margin.toFixed(1)} em ${p.x.toFixed(1)},${p.y.toFixed(1)}`);
      }
    }
    assert.ok(worst >= MINI_MAP_MARKER_MARGIN, `${name}: pior margem ${worst.toFixed(1)}`);
  }
});

test('redraw: uma troca de célula é uma fronteira; andar dentro da célula não redesenha', () => {
  const a = miniMapCellKeyFor({ x: 3000, y: 3000 });
  assert.equal(shouldRedrawMiniMap({ prevChunkKey: a, nextChunkKey: miniMapCellKeyFor({ x: 3015, y: 3019 }) }), false, 'mesma célula');
  assert.equal(shouldRedrawMiniMap({ prevChunkKey: a, nextChunkKey: miniMapCellKeyFor({ x: 3041, y: 3000 }) }), true, 'cruzou a fronteira');
});

test('borda do mundo: a vista nunca mostra o mundo menos a borda, e a área fora dele não ganha cor', () => {
  for (const { width, height } of CANVASES) {
    for (const p of [{ x: 2, y: 2 }, { x: WORLD_SIZE - 3, y: WORLD_SIZE - 3 }, { x: 2, y: WORLD_SIZE - 3 }]) {
      const opts = { worldSize: WORLD_SIZE, width, height };
      const view = miniMapViewFor(p, opts);
      const t = worldMapTransform({ worldSize: WORLD_SIZE, width, height, ...view });
      const originX = t.originX, originY = t.originY;
      // A grade de chunks ocupa 48 x 124 = 5952 unidades, mas o mundo tem 5933: o desenho é recortado no mundo.
      // O retângulo do mundo intersecta o canvas: a vista nunca fica toda fora do mundo.
      assert.ok(originX < width && originX + WORLD_SIZE * t.scale > 0 && originY < height && originY + WORLD_SIZE * t.scale > 0, 'o mundo intersecta o canvas');
      const q = playerMarkerOffset(p, view, opts);
      assert.ok(q.x >= MINI_MAP_MARKER_MARGIN && q.y >= MINI_MAP_MARKER_MARGIN, `${width}: jogador na borda continua visível (${q.x.toFixed(1)},${q.y.toFixed(1)})`);
    }
  }
});

test('miniMapCellFor e miniMapCellKeyFor usam células de 40 unidades e recusam posição inválida', () => {
  assert.deepEqual(miniMapCellFor({ x: 0, y: 39.9 }), { x: 0, y: 0 });
  assert.deepEqual(miniMapCellFor({ x: 40, y: 80 }), { x: 1, y: 2 });
  assert.equal(miniMapCellKeyFor({ x: 40, y: 80 }), '1,2');
  assert.equal(miniMapCellFor(null), null);
  assert.equal(miniMapCellKeyFor({ x: NaN, y: 1 }), null);
  assert.equal(miniMapViewFor(null, { worldSize: WORLD_SIZE, width: 208, height: 129 }), null);
  assert.equal(miniMapViewFor({ x: 1, y: 1 }, { worldSize: WORLD_SIZE, width: 0, height: 129 }), null);
  assert.equal(miniMapViewFor({ x: 1, y: 1 }, { worldSize: 0, width: 208, height: 129 }), null);
});

test('vista e células visíveis: o chunk do jogador e os vizinhos que aparecem ficam em cor', () => {
  const width = 208, height = 129;
  const view = miniMapViewFor({ x: 10 * 124 + 60, y: 10 * 124 + 60 }, { worldSize: WORLD_SIZE, width, height });
  const cells = miniMapVisibleCells(view, { worldSize: WORLD_SIZE, width, height, chunkSize: 124, columns: 48, rows: 48 });
  assert.ok(cells.has(10 * 48 + 10), 'chunk atual');
  assert.ok(cells.has(10 * 48 + 9) || cells.has(10 * 48 + 11), 'algum vizinho horizontal aparece');
  for (const cell of cells) assert.ok(cell >= 0 && cell < 48 * 48);
  assert.equal(miniMapVisibleCells(null, { worldSize: WORLD_SIZE, width, height, chunkSize: 124 }).size, 0);
});

test('detalhe: o limite do minimapa é o do Caderno (0,7); abaixo disso nada de detalhe', () => {
  const bounds = { width: 208, height: 129, worldSize: WORLD_SIZE };
  const transform = worldMapTransform({ worldSize: WORLD_SIZE, width: 208, height: 129, zoom: 1 });
  assert.equal(worldMapDetailBounds({ ...transform, scale: 0.6 }, bounds), null, 'a 0,6 não há detalhe');
  assert.ok(worldMapDetailBounds({ ...transform, scale: 1 }, { ...bounds, minScale: MINI_MAP_DETAIL_MIN_SCALE }) !== null, 'a 1,0 há detalhe');
});
