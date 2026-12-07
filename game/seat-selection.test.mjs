import test from 'node:test';
import assert from 'node:assert/strict';
import { getFacingFromVector } from './avatar.mjs';
import { MEDIEVAL_FURNITURE } from './medieval-furniture.mjs';
import { collectSeatedFurniture, findNearbySeat, isMedievalCatalogItem, SEAT_KINDS, SEAT_REACH, seatFacing, seatFrontAxis } from './seat-selection.mjs';
import { PLAYER_RADIUS, WORLD_TILE_X, WORLD_TILE_Y, getRoomLayout, stepRoomPlayer } from './world.mjs';
import { roomFurnitureDistance, roomFurnitureDrawLayers } from './furniture.mjs';

const medieval = (id, kind, extra = {}) => ({ id: `${id}-placed`, kind, x: 6, y: 8, rotation: 0,
  properties: { catalogId: `furniture.medieval-${id}`, renderer: '3d-uv-frame-atlas', ...extra.properties }, ...extra });

// Frente local do assento depois de girar `rotation` quartos de volta anti-horários no plano do chão,
// igual ao vertex() de room-fixture-renderer.mjs e ao root.rotation_euler[2] do exportador Blender.
function worldFront(localFront, rotation) {
  const angle = rotation * Math.PI / 2, [fx, fy] = localFront;
  return [Math.round(fx * Math.cos(angle) - fy * Math.sin(angle)), Math.round(fx * Math.sin(angle) + fy * Math.cos(angle))];
}
const facingOf = ([x, y]) => getFacingFromVector(x, y, WORLD_TILE_X, WORLD_TILE_Y);

test('cadeira e banco procedurais mantêm a direção antiga: encosto em -x, frente +x', () => {
  for (const kind of ['chair', 'stool']) {
    const expected = ['southeast', 'southwest', 'northwest', 'northeast'];
    for (let rotation = 0; rotation < 4; rotation++) {
      assert.equal(seatFacing({ kind, rotation }), expected[rotation], `${kind} giro ${rotation}`);
      assert.equal(seatFacing({ kind, rotation }), facingOf(worldFront([1, 0], rotation)), `${kind} segue a projeção`);
    }
  }
});

test('cadeira, trono e banco do catálogo medieval olham para +y no giro 0 (encosto em -y)', () => {
  const expected = ['southwest', 'northwest', 'northeast', 'southeast'];
  for (const kind of ['chair', 'stool', 'sofa']) {
    for (let rotation = 0; rotation < 4; rotation++) {
      const item = medieval('cadeiras-01', kind, { rotation });
      assert.equal(seatFacing(item), expected[rotation], `${kind} medieval giro ${rotation}`);
      assert.equal(seatFacing(item), facingOf(worldFront([0, 1], rotation)), `${kind} medieval segue a projeção`);
    }
  }
});

test('o mesmo giro dá direções 90° diferentes para o desenho procedural e para o atlas medieval', () => {
  assert.equal(seatFacing({ kind: 'chair', rotation: 0 }), 'southeast');
  assert.equal(seatFacing(medieval('cadeiras-01', 'chair', { rotation: 0 })), 'southwest');
  assert.notEqual(seatFrontAxis({ kind: 'chair' }), seatFrontAxis(medieval('cadeiras-01', 'chair')));
});

test('sofá procedural (encosto em v pequeno) olha para +y, como o medieval', () => {
  assert.equal(seatFacing({ kind: 'sofa', rotation: 0 }), 'southwest');
  assert.equal(seatFacing({ kind: 'sofa', rotation: 3 }), 'southeast');
});

test('giro inválido, negativo ou fracionário não quebra a direção', () => {
  assert.equal(seatFacing({ kind: 'chair' }), 'southeast');
  assert.equal(seatFacing({ kind: 'chair', rotation: 4 }), 'southeast');
  assert.equal(seatFacing({ kind: 'chair', rotation: -1 }), 'northeast');
  assert.equal(seatFacing({ kind: 'chair', rotation: 'x' }), 'southeast');
  assert.equal(seatFacing({ kind: 'chair', rotation: 1.9 }), 'southwest');
});

test('catálogo medieval é detectado pelo id ou pelo renderizador', () => {
  assert.equal(isMedievalCatalogItem({ kind: 'chair', catalogId: 'furniture.medieval-tronos-02' }), true);
  assert.equal(isMedievalCatalogItem({ kind: 'chair', properties: { renderer: '3d-uv-frame-atlas' } }), true);
  assert.equal(isMedievalCatalogItem({ kind: 'chair' }), false);
  assert.equal(isMedievalCatalogItem(null), false);
});

test('sofá aciona a pose de sentar e mesas, camas e luminárias não', () => {
  const position = { x: 6, y: 8 };
  assert.deepEqual(SEAT_KINDS, ['stool', 'chair', 'sofa']);
  for (const kind of ['stool', 'chair', 'sofa']) assert.equal(findNearbySeat(position, [{ id: kind, kind, x: 6, y: 8 }])?.id, kind);
  for (const kind of ['table', 'bed', 'lamp', 'desk', 'chest', 'plant']) assert.equal(findNearbySeat(position, [{ id: kind, kind, x: 6, y: 8 }]), null);
});

test('escolhe o assento mais próximo, não o primeiro da lista', () => {
  const far = { id: 'far', kind: 'chair', x: 6.9, y: 8 };
  const near = { id: 'near', kind: 'chair', x: 6.2, y: 8 };
  const stool = { id: 'stool', kind: 'stool', x: 6, y: 8.5 };
  assert.equal(findNearbySeat({ x: 6, y: 8 }, [far, near, stool])?.id, 'near');
  assert.equal(findNearbySeat({ x: 6, y: 8 }, new Map([['far', far], ['near', near]]).values())?.id, 'near', 'aceita iteradores como roomFurniture.values()');
  assert.equal(findNearbySeat({ x: 6, y: 8 }, [{ ...far, id: 'a', x: 6.5 }, { ...far, id: 'b', x: 5.5 }])?.id, 'a', 'empate fica com o primeiro');
});

test('respeita o alcance e ignora entradas sem posição', () => {
  assert.equal(SEAT_REACH, 1.05);
  assert.equal(findNearbySeat({ x: 6, y: 8 }, [{ id: 'edge', kind: 'chair', x: 7.05, y: 8 }])?.id, 'edge');
  assert.equal(findNearbySeat({ x: 6, y: 8 }, [{ id: 'out', kind: 'chair', x: 7.06, y: 8 }]), null);
  assert.equal(findNearbySeat({ x: 6, y: 8 }, [{ id: 'nan', kind: 'chair' }, null, undefined]), null);
  assert.equal(findNearbySeat({ x: 6, y: 8 }, []), null);
  assert.equal(findNearbySeat({ x: 6, y: 8 }, undefined), null);
  assert.equal(findNearbySeat({ x: 6, y: 8 }, [{ id: 'wide', kind: 'chair', x: 7.4, y: 8 }], { reach: 1.5 })?.id, 'wide');
});

test('todo móvel do catálogo medieval com use sit tem um kind aceito pelo seletor de assento', () => {
  const seats = MEDIEVAL_FURNITURE.filter(item => item.use === 'sit');
  assert.equal(seats.length, 40, 'cadeiras, tronos, bancos e sofás');
  for (const item of seats) {
    assert.ok(SEAT_KINDS.includes(item.renderKind), `${item.id} renderKind ${item.renderKind}`);
    const placed = { id: item.id, kind: item.renderKind, x: 6, y: 8, rotation: 0, properties: item };
    assert.equal(findNearbySeat({ x: 6, y: 8 }, [placed])?.id, item.id);
    assert.equal(isMedievalCatalogItem(placed), true);
  }
});

test('cadeira medieval com colisor 0,94 não prende quem levanta: sai por todas as direções livres', () => {
  const layout = getRoomLayout();
  const chair = { id: 'chair-1', kind: 'chair', x: 6, y: 8, width: 0.94, depth: 0.94, height: 2.8, rotation: 0 };
  assert.ok(roomFurnitureDistance({ x: 6, y: 8 }, chair) < -0.4, 'o centro fica bem dentro do colisor');
  const directions = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
  for (const [dx, dy] of directions) {
    let position = { x: 6, y: 8 };
    for (let step = 0; step < 60 && roomFurnitureDistance(position, chair) < PLAYER_RADIUS; step++) {
      position = stepRoomPlayer(position, { x: dx, y: dy }, 0.05, [], [chair], layout);
    }
    assert.ok(roomFurnitureDistance(position, chair) >= PLAYER_RADIUS, `sai da cadeira na direção ${dx},${dy}`);
  }
});

test('cadeira junto de uma mesa: levantar nunca fica preso e o diagonal livre sai dos dois colisores', () => {
  const layout = getRoomLayout();
  const chair = { id: 'chair-1', kind: 'chair', x: 6, y: 8, width: 0.94, depth: 0.94, height: 2.8, rotation: 0 };
  const table = { id: 'table-1', kind: 'table', x: 7, y: 8, width: 1, depth: 1, height: 1.4, rotation: 0 };
  const escapes = [];
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    let position = { x: 6, y: 8 };
    for (let step = 0; step < 60; step++) {
      const next = stepRoomPlayer(position, { x: dx, y: dy }, 0.05, [], [chair, table], layout);
      position = next;
      if (roomFurnitureDistance(position, chair) >= PLAYER_RADIUS && roomFurnitureDistance(position, table) >= PLAYER_RADIUS) { escapes.push([dx, dy]); break; }
    }
  }
  assert.ok(escapes.length >= 4, `pelo menos quatro direções saem dos dois móveis: ${JSON.stringify(escapes)}`);
  assert.ok(escapes.some(([dx, dy]) => dx < 0), 'afastar-se da mesa sempre sai');
});

// O servidor marca quem senta em cadeira, banco ou sofá só com `sitting` (furnitureUse fica nulo), então o móvel
// ocupado é derivado da posição do jogador, com o mesmo critério do desenho do avatar.
const chairAt = (id, x, y, extra = {}) => ({ id, kind: 'chair', x, y, rotation: 0, ...extra });
const seatedIds = (players, furniture, options) => [...collectSeatedFurniture(players, furniture, options)];

test('a seated player near a chair marks only that chair as occupied', () => {
  const chair = chairAt('c1', 6, 8);
  const player = { id: 'p1', x: 6, y: 8, sitting: true, moving: false, furnitureUse: null };
  assert.deepEqual(seatedIds([player], [chair]), ['c1']);
});

test('standing, moving or far-away players do not occupy a chair', () => {
  const chair = chairAt('c1', 6, 8);
  assert.deepEqual(seatedIds([{ id: 'a', x: 6, y: 8, sitting: false }], [chair]), [], 'standing next to it');
  assert.deepEqual(seatedIds([{ id: 'b', x: 6, y: 8, sitting: true, moving: true }], [chair]), [], 'sitting flag while moving');
  assert.deepEqual(seatedIds([{ id: 'c', x: 6 + SEAT_REACH + .2, y: 8, sitting: true }], [chair]), [], 'sitting out of reach');
  assert.deepEqual(seatedIds([{ id: 'd', x: 6 + SEAT_REACH - .05, y: 8, sitting: true }], [chair]), ['c1'], 'just inside reach');
});

test('with two seats in reach only the nearest one is occupied', () => {
  const near = chairAt('near', 6.2, 8), far = chairAt('far', 6.9, 8);
  const player = { id: 'p1', x: 6, y: 8, sitting: true };
  assert.deepEqual(seatedIds([player], [far, near]), ['near']);
  assert.deepEqual(seatedIds([player], new Map([[far.id, far], [near.id, near]])), ['near'], 'a Map of furniture works too');
});

test('remote players count, using the position they are drawn at, and tables or lamps never do', () => {
  const stool = { id: 's1', kind: 'stool', x: 4, y: 4, rotation: 0 }, table = { id: 't1', kind: 'table', x: 4, y: 4.2, rotation: 0 };
  const remote = { id: 'remote', x: 0, y: 0, sitting: true };
  const drawnAt = (player) => (player.id === 'remote' ? { x: 4.05, y: 4 } : player);
  assert.deepEqual(seatedIds([remote], [table, stool], { positionFor: drawnAt }), ['s1']);
  assert.deepEqual(seatedIds([remote], [table, stool]), [], 'without the drawn position the snapshot is far away');
});

test('the occupied set is reused between frames and cleared each time', () => {
  const chair = chairAt('c1', 6, 8), into = new Set(['stale']);
  const sitting = { id: 'p1', x: 6, y: 8, sitting: true };
  assert.equal(collectSeatedFurniture([sitting], [chair], { into }), into);
  assert.deepEqual([...into], ['c1']);
  collectSeatedFurniture([{ ...sitting, sitting: false }], [chair], { into });
  assert.equal(into.size, 0, 'a player who stood up frees the chair on the next frame');
});

test('a medieval chair becomes a single layer behind the sitter once the derived occupancy is used', () => {
  const definition = MEDIEVAL_FURNITURE.find((entry) => entry.id === 'furniture.medieval-cadeiras-01');
  const chair = { id: 'catalog-chair', kind: definition.renderKind, x: 6, y: 8, rotation: 0, properties: definition };
  const sitter = { id: 'p1', x: 6, y: 8, sitting: true, moving: false, furnitureUse: null };
  const occupied = collectSeatedFurniture([sitter], [chair]);
  assert.equal(roomFurnitureDrawLayers(chair, { medievalAtlas: true, occupied: occupied.has(chair.id) }).length, 1);
  const standing = collectSeatedFurniture([{ ...sitter, sitting: false }], [chair]);
  assert.equal(roomFurnitureDrawLayers(chair, { medievalAtlas: true, occupied: standing.has(chair.id) }).length, 2);
});
