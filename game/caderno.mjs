// Caderno: regras puras das abas, atalhos e Esc. Sem DOM, para teste no Node.
// O diálogo, o foco e o controlador de painéis ficam em main.js.

export const CADERNO_TABS = Object.freeze([
  Object.freeze({ id: 'mochila', label: 'Mochila' }),
  Object.freeze({ id: 'mapa', label: 'Mapa' }),
  Object.freeze({ id: 'personagem', label: 'Personagem' }),
  Object.freeze({ id: 'ajuda', label: 'Ajuda' }),
  Object.freeze({ id: 'opcoes', label: 'Opções' }),
]);

export const DEFAULT_CADERNO_TAB = 'mochila';

// Atalhos que abrem uma aba (com o Caderno aberto, trocam de aba).
const SHORTCUT_TABS = new Map([
  ['i', 'mochila'],
  ['n', 'mapa'],
  ['F1', 'ajuda'],
]);

export function isCadernoTab(id) {
  return CADERNO_TABS.some(tab => tab.id === id);
}

// Tecla física para aba. Letras chegam em maiúscula ou minúscula (I/i, N/n).
export function tabForShortcut(key) {
  if (typeof key !== 'string') return null;
  const normalized = key.length === 1 ? key.toLowerCase() : key;
  return SHORTCUT_TABS.get(normalized) ?? null;
}

// Decisão de I, N e F1 (teclado do mundo e do Caderno). Sem DOM, sem estado do jogo.
// Fechado: abre a aba do atalho, sempre (nunca a última usada).
// Aberto em outra aba: troca para a aba do atalho.
// Aberto na própria aba do atalho: fecha (alterna).
// Tecla repetida (segurar) não faz nada, para não abrir e fechar sem parar.
export function shortcutAction({ key, open = false, visibleTab = null, repeat = false } = {}) {
  const tab = tabForShortcut(key);
  if (!tab || repeat) return { type: 'none', tab: null };
  if (!open) return { type: 'open', tab };
  if (visibleTab === tab) return { type: 'close', tab };
  return { type: 'switch', tab };
}

// Próxima aba com volta circular. Direção positiva avança; qualquer outro valor volta.
export function nextTab(current, direction) {
  const count = CADERNO_TABS.length;
  const index = Math.max(0, CADERNO_TABS.findIndex(tab => tab.id === current));
  const step = direction > 0 ? 1 : -1;
  return CADERNO_TABS[(((index + step) % count) + count) % count].id;
}

// Primeira ou última aba, para Home e End.
export function edgeTab(edge) {
  return edge === 'last' ? CADERNO_TABS.at(-1).id : CADERNO_TABS[0].id;
}

// Decisão da tecla Esc, na ordem de prioridade: construção do quarto, menu ou
// folha aberta, Caderno aberto; só então abre o Caderno.
export function escAction({ buildMode = false, menuOpen = false, cadernoOpen = false } = {}) {
  if (buildMode) return 'cancel-build';
  if (menuOpen) return 'close-menu';
  if (cadernoOpen) return 'close-caderno';
  return 'open-caderno';
}

// Estado da última aba usada, só em memória (não sobrevive a recarregar a página).
let lastTab = DEFAULT_CADERNO_TAB;

export function getLastTab() {
  return lastTab;
}

export function setLastTab(id) {
  if (isCadernoTab(id)) lastTab = id;
  return lastTab;
}

// Aplica a aba ativa aos botões e painéis: aria-selected, tabindex (roving) e hidden.
// `tabs` é uma lista de { id, tab, panel }, onde tab e panel são elementos (ou objetos com a mesma forma).
export function applyCadernoTab(tabs, activeId) {
  for (const { id, tab, panel } of tabs) {
    const selected = id === activeId;
    tab.setAttribute('aria-selected', String(selected));
    tab.tabIndex = selected ? 0 : -1;
    panel.hidden = !selected;
  }
}

// Prévia do personagem (aba Personagem): só gira com o Caderno aberto e a aba visível.
// Devolve o que fazer com o laço de animação: 'start' (ligar), 'stop' (desligar) ou 'keep'.
export function appearancePreviewState({ panelOpen = false, tab = null, running = false } = {}) {
  const visible = panelOpen === true && tab === 'personagem';
  if (visible && !running) return 'start';
  if (!visible && running) return 'stop';
  return 'keep';
}

// Ações do Caderno que pedem confirmação antes de executar (Sair do jogo). Esc cancela a confirmação.
export function confirmationKeyAction({ open = false, key = '' } = {}) {
  if (!open) return 'none';
  if (key === 'Escape') return 'cancel';
  return 'none';
}
