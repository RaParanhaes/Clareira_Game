// Assento do avatar sentado: qual móvel e para onde ele olha. Funções puras, sem DOM.

// Tipos de móvel em que o avatar usa a pose sentada (stool, chair e sofa usam `use: 'sit'`).
export const SEAT_KINDS = Object.freeze(['stool', 'chair', 'sofa']);
// Alcance entre o centro do avatar e o centro do assento; o servidor posiciona o avatar no centro.
export const SEAT_REACH = 1.05;

// Direções de arte para os quatro eixos do chão, na ordem em que girar 90° anti-horário os percorre:
// +x, +y, -x, -y. A projeção do jogo manda (x - y) para a tela horizontal e (x + y) para a vertical,
// então +x aponta para sudeste e +y para sudoeste (ver getFacingFromVector em avatar.mjs).
const AXIS_FACINGS = Object.freeze(['southeast', 'southwest', 'northwest', 'northeast']);

const AXIS_PLUS_X = 0;
const AXIS_PLUS_Y = 1;

export function isMedievalCatalogItem(item) {
  const catalogId = item?.properties?.catalogId ?? item?.catalogId ?? '';
  return String(catalogId).startsWith('furniture.medieval-') || item?.properties?.renderer === '3d-uv-frame-atlas';
}

// Eixo local, no giro 0, para onde o assento "olha" (a frente aberta, oposta ao encosto):
//  - cadeira e banco do desenho procedural (e do atlas v3 dele): encosto em u pequeno (-x) -> frente +x;
//  - sofá procedural e todo o catálogo medieval (malha Blender): encosto em v pequeno (-y) -> frente +y.
export function seatFrontAxis(item) {
  if (isMedievalCatalogItem(item) || item?.kind === 'sofa') return AXIS_PLUS_Y;
  return AXIS_PLUS_X;
}

// Direção que o avatar deve ter ao sentar: a frente do móvel depois do giro (0..3).
export function seatFacing(item) {
  const rotation = ((Math.trunc(Number(item?.rotation)) || 0) % 4 + 4) % 4;
  return AXIS_FACINGS[(seatFrontAxis(item) + rotation) % 4];
}

// O assento olha para longe da câmera (nordeste/noroeste): o encosto fica entre a câmera e o avatar sentado.
export function seatFacesAwayFromCamera(item) {
  return seatFacing(item).startsWith('north');
}

// O assento aceito mais próximo do centro do avatar, dentro do alcance; empate fica com o primeiro.
export function findNearbySeat(position, furniture, { reach = SEAT_REACH } = {}) {
  let best = null;
  let bestDistance = Infinity;
  for (const item of furniture || []) {
    if (!SEAT_KINDS.includes(item?.kind)) continue;
    const distance = Math.hypot(position.x - item.x, position.y - item.y);
    if (!Number.isFinite(distance) || distance > reach || distance >= bestDistance) continue;
    best = item;
    bestDistance = distance;
  }
  return best;
}

// Ids dos móveis ocupados neste quadro, pelo MESMO critério do desenho do avatar: jogador sentado e parado
// no quarto, usando o assento mais próximo dentro do alcance. O servidor marca quem senta em cadeira, banco ou
// sofá só com `sitting`, sem `furnitureUse`, então o estado do móvel precisa ser derivado daqui.
// `positionFor(player)` devolve onde o avatar é desenhado; `into` reaproveita um Set entre quadros.
export function collectSeatedFurniture(players, furniture, { positionFor = (player) => player, into = new Set(), reach = SEAT_REACH } = {}) {
  into.clear();
  for (const player of players || []) {
    if (!player?.sitting || player.moving) continue;
    const seat = findNearbySeat(positionFor(player), typeof furniture?.values === 'function' ? furniture.values() : furniture, { reach });
    if (seat) into.add(seat.id);
  }
  return into;
}
