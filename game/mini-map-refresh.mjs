// Decisões puras do minimapa calmo. O minimapa desenha a MESMA pintura do mapa do Caderno
// (drawWorldMap, com as camadas de detalhe), num zoom próximo e fixo, centrado na célula do jogador.
// O canvas só é redesenhado quando o jogador cruza uma fronteira de célula (ou quando chega detalhe).
// O ponto do jogador é um marcador DOM que se move sobre a imagem sem redesenhar o canvas.
// O tamanho do chunk vem de worldMapGrid.chunkSize em main.js, o mesmo usado pela exploração.
import { WORLD_MAP_MAX_ZOOM, centerWorldMapOn, screenToWorldMap, worldMapToScreen, worldMapTransform } from './world-map.mjs';

export const MINI_MAP_UPDATING_MS = 600;
export const MINI_MAP_UPDATING_LABEL = 'Atualizando…';
// Zoom de referência antigo (mantido para compatibilidade de importações).
export const MINI_MAP_ZOOM = 5;
// Escala FIXA do minimapa, em px por unidade do mundo. Acima de 0,7 o mapa mostra copas, caminhos e prédios.
// O alvo é 1,0: a área vista é (largura do canvas / 1,0) unidades, independente de quantos chunks cabem.
export const MINI_MAP_SCALE = 1;
// Limite mínimo para as camadas de detalhe: o padrão do Caderno. Nunca abaixo disso.
export const MINI_MAP_DETAIL_MIN_SCALE = 0.7;
// Célula de recentragem, em unidades do mundo. A vista fica centrada no centro da célula do jogador:
// o jogador fica a no máximo CELL/2 do centro, e a margem de MARKER_MARGIN px cabe em canvas de 40 px ou mais.
export const MINI_MAP_CELL_UNITS = 40;
// Margem mínima do marcador até a borda do canvas, em px.
export const MINI_MAP_MARKER_MARGIN = 8;

// Chave do chunk que contém a posição, no mesmo critério de worldMapCellIndex.
// Retorna null quando a posição ou o tamanho do chunk não são válidos.
export function chunkKeyFor(position, chunkSize) {
 const size = Number(chunkSize);
 if (!Number.isFinite(position?.x) || !Number.isFinite(position?.y) || !(size > 0)) return null;
 return `${Math.floor(position.x / size)},${Math.floor(position.y / size)}`;
}

// Centro do chunk que contém a posição, em coordenadas do mundo.
export function chunkCenterFor(position, chunkSize) {
 const size = Number(chunkSize);
 if (!Number.isFinite(position?.x) || !Number.isFinite(position?.y) || !(size > 0)) return null;
 return {
  x: (Math.floor(position.x / size) + 0.5) * size,
  y: (Math.floor(position.y / size) + 0.5) * size,
 };
}

// Célula de recentragem (MINI_MAP_CELL_UNITS) que contém a posição.
export function miniMapCellFor(position) {
 if (!Number.isFinite(position?.x) || !Number.isFinite(position?.y)) return null;
 return { x: Math.floor(position.x / MINI_MAP_CELL_UNITS), y: Math.floor(position.y / MINI_MAP_CELL_UNITS) };
}

// Chave da célula: muda só quando o jogador cruza uma fronteira de célula.
export function miniMapCellKeyFor(position) {
 const cell = miniMapCellFor(position);
 return cell ? `${cell.x},${cell.y}` : null;
}

// Decide se o canvas do minimapa precisa ser redesenhado neste momento.
// Parado ou andando dentro da mesma célula, nada muda.
export function shouldRedrawMiniMap({
 prevChunkKey = null,
 nextChunkKey = null,
 dimensionChanged = false,
 explorationGainedChunk = false,
 dialogJustClosed = false,
 overviewChanged = false,
 firstDraw = false,
 selectionChanged = false,
 revealAllChanged = false,
 detailReady = false,
} = {}) {
 if (firstDraw || dimensionChanged || overviewChanged || explorationGainedChunk || detailReady) return true;
 if (dialogJustClosed || selectionChanged || revealAllChanged) return true;
 if (!nextChunkKey) return false;
 return prevChunkKey !== nextChunkKey;
}

// Mostra o "Atualizando…" só quando o jogador troca de chunk na mesma dimensão.
export function shouldFlashMiniMapUpdate({
 prevChunkKey = null,
 nextChunkKey = null,
 dimensionChanged = false,
 firstDraw = false,
} = {}) {
 return !firstDraw && !dimensionChanged && Boolean(prevChunkKey) && Boolean(nextChunkKey) && prevChunkKey !== nextChunkKey;
}

// Vista do minimapa: escala MINI_MAP_SCALE, centrada no centro da célula do jogador.
// O zoom sai da escala real (worldMapTransform), então o desenho e o marcador usam a mesma conta.
// Retorna null para posição ou canvas inválidos.
export function miniMapViewFor(position, { worldSize, width, height } = {}) {
 const cell = miniMapCellFor(position);
 if (!cell || !(worldSize > 0) || !(width > 0) || !(height > 0)) return null;
 const center = { x: (cell.x + 0.5) * MINI_MAP_CELL_UNITS, y: (cell.y + 0.5) * MINI_MAP_CELL_UNITS };
 const base = worldMapTransform({ worldSize, width, height, zoom: 1 }).scale;
 const zoom = Math.min(WORLD_MAP_MAX_ZOOM, Math.max(0.65, MINI_MAP_SCALE / base));
 return centerWorldMapOn({ zoom, panX: 0, panY: 0 }, center, { worldSize, width, height });
}

// Chunks que caem dentro do canvas com esta vista. Eles são desenhados em cor, mesmo sem exploração:
// a névoa só cobre o que está fora da área visível.
export function miniMapVisibleCells(view, { worldSize, width, height, chunkSize, columns = 48, rows = 48 } = {}) {
 const cells = new Set();
 const size = Number(chunkSize);
 if (!view || !(size > 0) || !(width > 0) || !(height > 0)) return cells;
 const t = worldMapTransform({ worldSize, width, height, ...view });
 const a = screenToWorldMap({ x: 0, y: 0 }, t), b = screenToWorldMap({ x: width, y: height }, t);
 const x0 = Math.max(0, Math.floor(a.x / size)), x1 = Math.min(columns - 1, Math.floor(b.x / size));
 const y0 = Math.max(0, Math.floor(a.y / size)), y1 = Math.min(rows - 1, Math.floor(b.y / size));
 for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) cells.add(y * columns + x);
 return cells;
}

// Posição de uma coordenada do mundo em px do canvas compacto (0..width, 0..height).
// Usa a mesma projeção de drawWorldMap (worldMapTransform + worldMapToScreen).
// Retorna null quando faltam dados válidos.
export function playerMarkerOffset(position, view, { worldSize, width, height } = {}) {
 if (!Number.isFinite(position?.x) || !Number.isFinite(position?.y)) return null;
 if (!view || !(width > 0) || !(height > 0) || !(worldSize > 0)) return null;
 const transform = worldMapTransform({ worldSize, width, height, ...view });
 return worldMapToScreen(position, transform);
}

// Converte um ponto em px do canvas compacto (0..width, 0..height) para px do elemento
// do marcador, usando métricas de layout já em cache (sem ler layout aqui).
// metrics: { offsetLeft, offsetTop, clientLeft, clientTop, clientWidth, clientHeight }.
export function miniMapMarkerScreenPosition(point, { width, height } = {}, metrics) {
 if (!point || !metrics || !(width > 0) || !(height > 0)) return null;
 const left = metrics.offsetLeft + metrics.clientLeft + (point.x / width) * metrics.clientWidth;
 const top = metrics.offsetTop + metrics.clientTop + (point.y / height) * metrics.clientHeight;
 return Number.isFinite(left) && Number.isFinite(top) ? { left, top } : null;
}
