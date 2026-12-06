// Montagem do HUD fixo no DOM: conversa recolhível, relógio e ícone do clima.
// A regra de cada coisa está em hud.mjs; aqui só se muda o DOM quando o texto ou o estado muda.
import { astroSymbolId, conversaRecolhida, stackClearance, touchStackClearance } from './hud.mjs';

// Conversa recolhida: uma linha com a última mensagem recebida; aberta, o formulário de envio.
// Enter (com o foco no mundo) abre e foca; Esc no campo recolhe e devolve o foco ao mundo.
export function createConversaHud(root, { onFocusWorld } = {}) {
  const recolhida = root?.querySelector('#hud-conversa-recolhida');
  const nome = root?.querySelector('#hud-conversa-nome');
  const texto = root?.querySelector('#hud-conversa-texto');
  const abrir = root?.querySelector('#hud-conversa-abrir');
  const form = root?.querySelector('#chat-form');
  const input = root?.querySelector('#chat-text');
  let ultima = null;
  let key = '';
  let open = false;

  function renderRecolhida() {
    const view = conversaRecolhida(ultima);
    const next = `${view.nome}|${view.texto}`;
    if (next === key) return;
    key = next;
    if (nome) nome.textContent = view.nome;
    if (texto) texto.textContent = view.texto;
  }

  function apply(next) {
    open = next;
    if (root) root.dataset.aberta = String(next);
    if (recolhida) recolhida.hidden = next;
    if (form) form.hidden = !next;
    abrir?.setAttribute('aria-expanded', String(next));
  }

  abrir?.addEventListener('click', () => api.open({ focus: true }));
  // Esc no campo recolhe a conversa e para aqui: o Caderno não abre por este Esc.
  input?.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    api.close();
    onFocusWorld?.();
  });

  const api = {
    get isOpen() { return open; },
    open({ focus = false } = {}) {
      apply(true);
      if (focus) input?.focus({ preventScroll: true });
    },
    close() { apply(false); },
    // Mensagem enviada: a linha recolhida mostra a própria fala e a conversa recolhe.
    sent(message) {
      api.setUltima(message);
      api.close();
    },
    // Última fala (de qualquer pessoa, inclusive a própria): { name, text }.
    setUltima(message) {
      ultima = message ? { name: message.name, text: message.text } : null;
      renderRecolhida();
    },
  };
  apply(false);
  renderRecolhida();
  return api;
}

// Relógio do jogo e ícone de dia ou noite no Local. Sem hora conhecida, o relógio não aparece.
export function createLocalHud(root) {
  const relogio = root?.querySelector('#hud-relogio');
  const astro = root?.querySelector('#hud-astro use');
  let isNight = null;
  let clock = '';
  return {
    setClock(text, { night = false, dateLabel = '' } = {}) {
      if (relogio) {
        const label = text || '';
        if (clock !== label) {
          clock = label;
          relogio.textContent = label;
          relogio.hidden = !label;
        }
        relogio.title = dateLabel || '';
      }
      if (isNight !== night && astro) {
        isNight = night;
        astro.setAttribute('href', `#${astroSymbolId(night)}`);
      }
    },
  };
}

// Pilha do HUD acima da barra de toque: mede os controles reais (Usar, Correr, Ações) e grava a
// folga em --hud-base no :root. Sem controle visível (desktop), remove a folga e vale o padrão do CSS.
export function createTouchStackMeasure(touchBar, { root = document.documentElement, win = window } = {}) {
  let frame = 0;
  // A faixa inteira é o alvo da medição: o topo dela é o topo da pilha do HUD (com 8 px de respiro).
  const controls = () => (touchBar ? [touchBar] : []);
  const update = () => {
    frame = 0;
    const rects = controls().map(el => el.getBoundingClientRect());
    const clearance = touchStackClearance(rects, { width: win.innerWidth, height: win.innerHeight }, 0);
    if (clearance === null) root.style.removeProperty('--hud-base');
    else root.style.setProperty('--hud-base', `${clearance}px`);
  };
  const schedule = () => {
    if (frame) return;
    frame = win.requestAnimationFrame(update);
  };
  if (typeof win.ResizeObserver === 'function' && touchBar) {
    const observer = new win.ResizeObserver(schedule);
    observer.observe(touchBar);
    for (const el of controls()) observer.observe(el);
  }
  win.addEventListener('resize', schedule);
  win.addEventListener('orientationchange', schedule);
  schedule();
  return { update: schedule };
}

// Aviso sempre acima da pilha de baixo: mede o topo do painel mais alto entre o chip, a conversa e a
// barra de itens (só os que estão na metade de baixo da tela) e grava --hud-toast-bottom no mundo.
export function createBottomStackMeasure(elements, { root = document.querySelector('.canvas-wrap'), win = window } = {}) {
  let frame = 0;
  const update = () => {
    frame = 0;
    if (!root) return;
    const viewport = win.innerHeight;
    const heights = elements.filter(Boolean).map(el => el.getBoundingClientRect())
      .filter(rect => rect.height > 0 && rect.bottom > viewport * 0.5)
      .map(rect => viewport - rect.top);
    root.style.setProperty('--hud-toast-bottom', `${stackClearance(heights, 8)}px`);
  };
  const schedule = () => {
    if (frame) return;
    frame = win.requestAnimationFrame(update);
  };
  if (typeof win.ResizeObserver === 'function') {
    const observer = new win.ResizeObserver(schedule);
    for (const el of elements.filter(Boolean)) observer.observe(el);
  }
  win.addEventListener('resize', schedule);
  win.addEventListener('orientationchange', schedule);
  schedule();
  return { update: schedule };
}
