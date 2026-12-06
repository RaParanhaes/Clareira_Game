// Lógica pura do HUD fixo do mundo (sem DOM). O desenho fica em hud.css e a montagem em hud-ui.mjs.

export const VITAL_SEGMENTS = 10;

// Quantos dos dez segmentos da vida ficam acesos. Qualquer vida acima de zero acende ao menos um.
export function vitalSegments(current, max, count = VITAL_SEGMENTS) {
  const total = Math.max(0, Math.floor(Number(count)) || 0);
  const top = Number(max);
  const now = Number(current);
  if (!Number.isFinite(top) || top <= 0 || !Number.isFinite(now) || now <= 0 || total === 0) return 0;
  const ratio = Math.min(1, now / top);
  return Math.min(total, Math.max(1, Math.ceil(ratio * total - 1e-9)));
}

// Estado visual da vida: normal, baixa (âmbar) ou crítica (vermelho). Usa a fração, não o número absoluto.
export function vitalEstado(current, max) {
  const top = Number(max);
  const now = Number(current);
  if (!Number.isFinite(top) || top <= 0 || !Number.isFinite(now)) return 'normal';
  const ratio = Math.max(0, Math.min(1, now / top));
  if (ratio <= 0.15) return 'critica';
  if (ratio <= 0.3) return 'baixa';
  return 'normal';
}

// Ícone do clima no Local: lua na noite, sol no dia. Só muda quando o estado do jogo muda.
export function astroSymbolId(isNight) {
  return isNight ? 'px-lua' : 'px-sol';
}

// Linha de clima do Local: período, céu e vento (e a fase da lua, se houver), separados por " · ".
export function climaLinha(partes) {
  return (Array.isArray(partes) ? partes : [partes])
    .map(parte => String(parte ?? '').trim())
    .filter(Boolean)
    .join(' · ');
}

// Corta um texto em um número de caracteres (pontos de código), com reticências no fim.
export function truncarTexto(texto, max) {
  const chars = Array.from(String(texto ?? '').replace(/\s+/g, ' ').trim());
  const limite = Math.max(1, Math.floor(Number(max)) || 1);
  if (chars.length <= limite) return chars.join('');
  return `${chars.slice(0, Math.max(0, limite - 1)).join('').trimEnd()}…`;
}

// Linha recolhida da conversa: a última mensagem recebida de outra pessoa, ou a dica de primeiro uso.
export function conversaRecolhida(ultima, { max = 72 } = {}) {
  const nome = String(ultima?.name ?? '').trim();
  const texto = String(ultima?.text ?? '').replace(/\s+/g, ' ').trim();
  if (!texto) return { vazia: true, nome: 'Conversa', texto: 'Enter para falar' };
  return { vazia: false, nome: truncarTexto(nome || 'Alguém', 20), texto: truncarTexto(texto, max) };
}

// Folga, em px, que a pilha do HUD precisa acima da barra de toque: do fundo da tela até o topo
// do controle mais alto, mais um respiro. Sem controle visível (desktop), não há folga a reservar.
// Folga da barra de toque: só conta a faixa horizontal encostada embaixo (largura > 50% da tela).
// Coluna lateral (paisagem) não reserva folga; nesse caso vale a base de segurança do CSS.
// rects: retângulos { top, bottom, width, height }. Retorna px ou null.
export function touchStackClearance(rects, viewport, gap = 0) {
  const vw = Number(viewport?.width), vh = Number(viewport?.height);
  if (!(vw > 0) || !(vh > 0) || !Array.isArray(rects)) return null;
  const tops = rects
    .filter(r => r && Number(r.height) > 0 && Number(r.width) > vw * 0.5 && Number(r.bottom) >= vh - 2 && Number.isFinite(Number(r.top)))
    .map(r => Number(r.top));
  if (!tops.length) return null;
  return Math.ceil(vh - Math.min(...tops)) + gap;
}

// Distância, a partir da base da tela, do topo de cada painel de baixo; o aviso fica respiro acima do mais alto.
export function stackClearance(heights, gap = 8) {
  const valid = (Array.isArray(heights) ? heights : []).map(Number).filter(v => Number.isFinite(v) && v > 0);
  return valid.length ? Math.max(...valid) + gap : gap;
}

// Contraste WCAG entre duas cores #rrggbb (razão de luminância, de 1 a 21).
function canal(valor) {
  const c = valor / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}
export function luminancia(hex) {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(String(hex));
  if (!m) throw new Error(`cor inválida: ${hex}`);
  const [r, g, b] = m.slice(1).map(par => parseInt(par, 16));
  return 0.2126 * canal(r) + 0.7152 * canal(g) + 0.0722 * canal(b);
}
export function contrastRatio(a, b) {
  const [claro, escuro] = [luminancia(a), luminancia(b)].sort((x, y) => y - x);
  return (claro + 0.05) / (escuro + 0.05);
}
