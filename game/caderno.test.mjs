import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  CADERNO_TABS, DEFAULT_CADERNO_TAB, applyCadernoTab, edgeTab, escAction, getLastTab,
  isCadernoTab, nextTab, setLastTab, tabForShortcut,
} from './caderno.mjs';

test('o Caderno tem cinco abas com rótulos em português, nessa ordem', () => {
  assert.deepEqual(CADERNO_TABS.map(tab => tab.id), ['mochila', 'mapa', 'personagem', 'ajuda', 'opcoes']);
  assert.deepEqual(CADERNO_TABS.map(tab => tab.label), ['Mochila', 'Mapa', 'Personagem', 'Ajuda', 'Opções']);
  assert.ok(Object.isFrozen(CADERNO_TABS));
  assert.equal(DEFAULT_CADERNO_TAB, 'mochila');
  assert.equal(isCadernoTab('mapa'), true);
  assert.equal(isCadernoTab('inventario'), false);
});

test('atalhos: I abre a Mochila, N o Mapa e F1 a Ajuda, sem diferenciar maiúsculas em letras', () => {
  assert.equal(tabForShortcut('i'), 'mochila');
  assert.equal(tabForShortcut('I'), 'mochila');
  assert.equal(tabForShortcut('n'), 'mapa');
  assert.equal(tabForShortcut('N'), 'mapa');
  assert.equal(tabForShortcut('F1'), 'ajuda');
  assert.equal(tabForShortcut('e'), null);
  assert.equal(tabForShortcut('Escape'), null);
  assert.equal(tabForShortcut(undefined), null);
});

test('nextTab avança e volta de forma circular nas duas direções', () => {
  assert.equal(nextTab('mochila', 1), 'mapa');
  assert.equal(nextTab('ajuda', 1), 'opcoes');
  assert.equal(nextTab('opcoes', 1), 'mochila', 'avançar a partir da última volta à primeira');
  assert.equal(nextTab('mochila', -1), 'opcoes', 'voltar a partir da primeira vai à última');
  assert.equal(nextTab('mapa', -1), 'mochila');
  assert.equal(nextTab('mochila', 0), 'opcoes', 'direção que não é positiva volta uma aba');
  assert.equal(nextTab('aba-inexistente', 1), 'mapa', 'aba desconhecida começa pela primeira');
});

test('Home e End levam à primeira e à última aba', () => {
  assert.equal(edgeTab('first'), 'mochila');
  assert.equal(edgeTab('last'), 'opcoes');
  assert.equal(edgeTab('qualquer-outro'), 'mochila');
});

test('escAction segue a prioridade: construção, menu, Caderno e depois abrir', () => {
  // Ramo 1: modo de construção do quarto cancela antes de qualquer outra coisa.
  assert.equal(escAction({ buildMode: true }), 'cancel-build');
  assert.equal(escAction({ buildMode: true, menuOpen: true, cadernoOpen: true }), 'cancel-build');
  // Ramo 2: menu ou folha aberta fecha antes do Caderno.
  assert.equal(escAction({ menuOpen: true }), 'close-menu');
  assert.equal(escAction({ menuOpen: true, cadernoOpen: true }), 'close-menu');
  // Ramo 3: Caderno aberto fecha o Caderno inteiro.
  assert.equal(escAction({ cadernoOpen: true }), 'close-caderno');
  // Ramo 4: nada aberto abre o Caderno.
  assert.equal(escAction({}), 'open-caderno');
  assert.equal(escAction(), 'open-caderno');
  assert.equal(escAction({ buildMode: false, menuOpen: false, cadernoOpen: false }), 'open-caderno');
});

test('a última aba fica em memória, começa em Mochila e ignora ids inválidos', () => {
  assert.equal(getLastTab(), 'mochila', 'padrão antes de qualquer escolha');
  assert.equal(setLastTab('mapa'), 'mapa');
  assert.equal(getLastTab(), 'mapa');
  assert.equal(setLastTab('ajuda-errada'), 'mapa', 'id inválido não troca a aba lembrada');
  assert.equal(getLastTab(), 'mapa');
  setLastTab('mochila');
});

function fakeTabs() {
  return CADERNO_TABS.map(({ id }) => ({
    id,
    tab: { attrs: {}, tabIndex: -1, setAttribute(name, value) { this.attrs[name] = value; } },
    panel: { hidden: true },
  }));
}

test('applyCadernoTab marca só a aba ativa, com roving tabindex e painel visível', () => {
  const tabs = fakeTabs();
  applyCadernoTab(tabs, 'personagem');
  for (const { id, tab, panel } of tabs) {
    const selected = id === 'personagem';
    assert.equal(tab.attrs['aria-selected'], String(selected), id);
    assert.equal(tab.tabIndex, selected ? 0 : -1, id);
    assert.equal(panel.hidden, !selected, id);
  }
  applyCadernoTab(tabs, 'mochila');
  assert.equal(tabs[0].tab.tabIndex, 0);
  assert.equal(tabs[0].panel.hidden, false);
  assert.equal(tabs[2].panel.hidden, true);
});

test('caderno.mjs não toca no DOM nem em requestAnimationFrame', async () => {
  const source = await readFile(new URL('./caderno.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /document\.|window\.|requestAnimationFrame|setTimeout|setInterval/u);
});

// Teste estático: confere a casca no index.html e no CSS sem abrir navegador.
const [indexHtml, cadernoCss] = await Promise.all([
  readFile(new URL('./index.html', import.meta.url), 'utf8'),
  readFile(new URL('./caderno.css', import.meta.url), 'utf8'),
]);
const dialogMatch = indexHtml.match(/<dialog id="caderno-dialog"[\s\S]*?<\/dialog>/u);

test('index.html declara o diálogo do Caderno com cabeçalho, moedas e fechar', () => {
  assert.ok(dialogMatch, 'o diálogo caderno-dialog existe');
  const dialog = dialogMatch[0];
  assert.match(dialog, /<dialog id="caderno-dialog" class="caderno" aria-labelledby="caderno-title">/u);
  assert.match(dialog, /id="caderno-title"[^>]*>Caderno</u);
  assert.match(dialog, /id="caderno-player-line"/u);
  for (const coin of ['gold', 'silver', 'bronze']) {
    assert.match(dialog, new RegExp(`id="caderno-${coin}-count"`, 'u'));
  }
  assert.match(dialog, /id="caderno-close"[^>]*aria-label="Fechar o Caderno"/u);
  assert.match(dialog, /data-panel-body/u, 'o corpo rola pelo controlador comum');
  assert.match(dialog, /data-panel-heading/u);
});

test('o tablist do Caderno tem cinco abas, cinco painéis e aria-controls batendo', () => {
  const dialog = dialogMatch[0];
  assert.equal(dialog.match(/role="tablist"/gu)?.length, 1, 'um único tablist');
  const tabs = [...dialog.matchAll(/<button [^>]*role="tab"[^>]*>/gu)].map(match => match[0]);
  const panels = [...dialog.matchAll(/<section [^>]*role="tabpanel"[^>]*>/gu)].map(match => match[0]);
  assert.equal(tabs.length, 5, 'cinco abas');
  assert.equal(panels.length, 5, 'cinco painéis');
  const panelIds = panels.map(panel => panel.match(/ id="([^"]+)"/u)[1]);
  const controls = tabs.map(tab => tab.match(/aria-controls="([^"]+)"/u)[1]);
  assert.deepEqual(controls, panelIds, 'cada aba aponta para o seu painel, na mesma ordem');
  for (const panel of panels) {
    assert.match(panel, /aria-labelledby="caderno-tab-[a-z]+"/u, 'painel rotulado pela aba');
  }
  for (const tab of tabs) {
    const id = tab.match(/ id="([^"]+)"/u)[1];
    assert.match(dialog, new RegExp(`aria-labelledby="${id}"`, 'u'), `${id} é rotulada pelo painel`);
  }
  const selected = tabs.filter(tab => /aria-selected="true"/u.test(tab));
  assert.equal(selected.length, 1, 'exatamente uma aba selecionada no HTML');
  assert.equal(tabs.filter(tab => /tabindex="0"/u.test(tab)).length, 1, 'roving tabindex começa em uma aba');
  assert.equal(panels.filter(panel => /\shidden(\s|>)/u.test(panel)).length, 4, 'só o primeiro painel começa visível');
  assert.deepEqual(CADERNO_TABS.map(tab => tab.id), panelIds.map(id => id.replace('caderno-panel-', '')));
});

test('o HTML do Caderno não repete ids nem usa style=', () => {
  const ids = [...indexHtml.matchAll(/\sid="([^"]+)"/gu)].map(match => match[1]);
  const duplicates = ids.filter((id, index) => ids.indexOf(id) !== index);
  assert.deepEqual([...new Set(duplicates)], [], 'nenhum id duplicado em index.html');
  assert.doesNotMatch(dialogMatch[0], /\sstyle\s*=/u, 'o diálogo do Caderno não tem style=');
  const markup = indexHtml.replace(/<style id="loading-critical-css">[\s\S]*?<\/style>/u, '');
  assert.doesNotMatch(markup, /\sstyle\s*=/u, 'index.html sem style= fora do bloco de carregamento');
});

test('o botão temporário Caderno abre o diálogo e liga aria-controls a ele', () => {
  const toggle = indexHtml.match(/<button id="caderno-toggle"[^>]*>/u)?.[0];
  assert.ok(toggle, 'o botão caderno-toggle existe');
  assert.match(toggle, /aria-controls="caderno-dialog"/u);
  assert.match(toggle, /aria-haspopup="dialog"/u);
  assert.match(indexHtml, /<link rel="stylesheet" href="\/dev\/caderno.css">/u, 'o CSS do Caderno é carregado');
  for (const symbol of ['i-caderno', 'i-fechar']) {
    assert.match(indexHtml, new RegExp(`<symbol id="${symbol}"`, 'u'), `símbolo ${symbol} no sprite`);
  }
});

test('o CSS do Caderno usa o fundo do jogo com desfoque, sem imagem de fundo', () => {
  assert.match(cadernoCss, /\.caderno::backdrop\s*\{[^}]*backdrop-filter:\s*blur\(6px\)/u);
  assert.doesNotMatch(cadernoCss, /scene-clean|mist\.png|vagalume|firefl/iu, 'sem cena de fundo ou vagalumes');
  assert.doesNotMatch(cadernoCss, /dialog\.caderno::backdrop\s*\{[^}]*url\(/u, 'o backdrop não usa imagem');
  assert.match(cadernoCss, /@media \(max-width: 740px\)[\s\S]*backdrop-filter:\s*none/u, 'no celular não há blur');
  assert.match(cadernoCss, /url\("\/dev\/art\/caderno\/papel-miolo\.webp"\)/u, 'papiro vem da arte nova');
  assert.match(cadernoCss, /prefers-reduced-motion/u);
});

// Bloco de regra CSS a partir de um marcador, com as chaves balanceadas.
function cssBlockAt(css, marker) {
  const start = css.indexOf(marker);
  if (start < 0) return '';
  const open = css.indexOf('{', start);
  let depth = 0;
  for (let index = open; index < css.length; index += 1) {
    if (css[index] === '{') depth += 1;
    if (css[index] === '}') {
      depth -= 1;
      if (depth === 0) return css.slice(start, index + 1);
    }
  }
  return css.slice(start);
}

const mainJs = await readFile(new URL('./main.js', import.meta.url), 'utf8');

test('o Esc usa escAction em main.js, na ordem do design, com o Caderno abrindo só com o mundo pronto', () => {
  assert.match(mainJs, /import \{[^}]*\bescAction\b[^}]*\} from '\.\/caderno\.mjs'/u, 'escAction é importado do módulo');
  const handler = mainJs.match(/function handleEscapeKey\(event\) \{[\s\S]*?\n\}\n/u)?.[0];
  assert.ok(handler, 'handleEscapeKey existe');
  assert.match(handler, /escAction\(\{\s*buildMode:\s*Boolean\(roomBuildMode\)\s*&&\s*worldReady,\s*menuOpen,\s*cadernoOpen:\s*false\s*\}\)/u);
  assert.match(handler, /action === 'cancel-build'[\s\S]*?return;/u, 'cancelar construção vem primeiro e encerra');
  assert.match(handler, /action === 'open-caderno' && worldReady/u, 'abrir só com o mundo pronto');
  assert.match(handler, /arrivalTutorialRunning/u, 'tutorial de chegada fica de fora');
  assert.match(mainJs, /document\.addEventListener\('keydown', event => \{\s*if \(event\.key === 'Escape'\) handleEscapeKey\(event\);/u);
  assert.doesNotMatch(mainJs, /key==='Escape'&&roomBuildMode/u, 'a checagem antiga de construção saiu da janela');
});

test('o atalho do mundo passa por botões focados, e Enter, Espaço e Tab continuam com o controle', () => {
  assert.match(mainJs, /interactive && controlOwnsKey\(event\)/u, 'a guarda de controle usa controlOwnsKey');
  assert.doesNotMatch(mainJs, /\?\s*!canHandleMovementKey\(event\)\s*:\s*interactive\)/u, 'a guarda antiga por alvo foi removida');
});

test('no celular até 360 px o cabeçalho põe o título numa linha e as moedas numa segunda', () => {
  const block = cssBlockAt(cadernoCss, '@media (max-width: 360px)');
  assert.match(block, /grid-template-areas:\s*"folha txt fechar"\s*"moedas moedas moedas"/u);
  assert.match(block, /\.caderno-moedas\s*\{[^}]*grid-area:\s*moedas/u);
  assert.match(block, /\.caderno-fechar\s*\{[^}]*grid-area:\s*fechar/u);
  assert.match(block, /\.caderno-titulo\s*\{[^}]*text-overflow:\s*ellipsis/u, 'título com reticências em vez de sumir');
});

test('no celular todas as abas mostram rótulo, em fita rolável com snap e alvo de 44 px', () => {
  const block = cssBlockAt(cadernoCss, '@media (max-width: 740px)');
  assert.match(block, /\.caderno-abas\s*\{[^}]*overflow-x:\s*auto/u);
  assert.match(block, /\.caderno-abas\s*\{[^}]*scroll-snap-type:\s*x mandatory/u);
  assert.match(block, /\.caderno-aba\s*\{[^}]*scroll-snap-align:\s*start/u);
  const minWidth = Number(block.match(/\.caderno-aba\s*\{[^}]*min-width:\s*(\d+)px/u)?.[1]);
  assert.ok(minWidth >= 84, `rótulo "Personagem" cabe na aba (min-width ${minWidth}px)`);
  const height = Number(block.match(/\.caderno-aba\s*\{[^}]*height:\s*(\d+)px/u)?.[1]);
  assert.ok(height >= 44, 'altura de toque da aba');
  assert.match(block, /\.caderno-aba > span\s*\{\s*display:\s*inline-block/u, 'o rótulo da aba é exibido');
  const hidingRules = [...cadernoCss.matchAll(/([^{}]+)\{([^{}]*)\}/gu)]
    .filter(([, selector, body]) => /\.caderno-aba\b/u.test(selector) && /display:\s*none/u.test(body));
  assert.deepEqual(hidingRules.map(([, selector]) => selector.trim()), [], 'nenhuma regra esconde o rótulo da aba');
});

test('o botão Caderno do HUD tem pelo menos 44 px de altura no desktop', () => {
  assert.match(cadernoCss, /#caderno-toggle\s*\{[^}]*min-height:\s*44px/u);
});

test('o Caderno guarda a Mochila e o Mapa: #inventory-grid e #world-map-canvas ficam dentro das abas certas', () => {
  const dialog = dialogMatch[0];
  const at = id => dialog.indexOf(`id="${id}"`);
  assert.ok(at('caderno-panel-mochila') > 0, 'aba Mochila existe');
  assert.ok(at('inventory-grid') > at('caderno-panel-mochila') && at('inventory-grid') < at('caderno-panel-mapa'), '#inventory-grid dentro da Mochila');
  assert.ok(at('world-map-canvas') > at('caderno-panel-mapa') && at('world-map-canvas') < at('caderno-panel-personagem'), '#world-map-canvas dentro do Mapa');
  assert.match(dialog, /id="caderno-mapa-aviso"[^>]*hidden/u, 'aviso do mapa fora da clareira começa escondido');
  assert.ok(at('dimension-destinations') > at('caderno-panel-mapa') && at('dimension-destinations') < at('caderno-panel-personagem'), 'viagens entre dimensões dentro do Mapa');
});

test('os diálogos antigos do Inventário e do Mapa saíram do HTML e do controlador de painéis', () => {
  assert.doesNotMatch(indexHtml, /id="inventory-dialog"|id="world-map-dialog"|id="inventory-close"|id="world-map-close"/u);
  assert.doesNotMatch(mainJs, /inventoryDialog|mapUi\.dialog|panels\.(?:open|register)\('(?:inventory|world-map)'/u);
  assert.doesNotMatch(indexHtml, /id="bag-(?:gold|silver|bronze)-count"/u, 'moedas só no cabeçalho do Caderno');
});

test('I, N e os botões de Inventário e Mapa abrem o Caderno na aba certa', () => {
  assert.match(indexHtml, /<button id="inventory-toggle"[^>]*aria-controls="caderno-dialog"/u);
  assert.match(indexHtml, /<button id="world-map-toggle"[^>]*aria-controls="caderno-dialog"/u);
  assert.match(indexHtml, /<button id="mini-map-toggle"[^>]*aria-controls="caderno-dialog"/u);
  assert.match(mainJs, /function openInventory\(\) \{[\s\S]*?openCaderno\('mochila'\);\s*\}/u);
  assert.match(mainJs, /openCaderno\('mapa',\s*\{\s*localDetail\s*\}\)/u);
  assert.match(mainJs, /if \(key === 'i' \|\| key === 'I'\) \{ openInventory\(\); return; \}/u);
});

test('Mochila e Mapa só preparam conteúdo com a própria aba visível', () => {
  assert.match(mainJs, /function cadernoTabVisible\(id\) \{\s*return panels\.isOpen && panels\.current === 'caderno' && getLastTab\(\) === id;/u);
  assert.match(mainJs, /function showCadernoTabContent\(id, mapOptions\) \{[\s\S]*?renderInventory\(true\)[\s\S]*?showWorldMapTab\(mapOptions\)/u);
  assert.match(mainJs, /function drawWorldMapPanel\(\)\{\s*if\(!cadernoTabVisible\('mapa'\)/u);
  assert.match(mainJs, /new ResizeObserver\(requestWorldMapRedraw\)\.observe\(mapUi\.canvas\)/u);
  assert.match(mainJs, /cadernoDialog\.addEventListener\('close', \(\) => \{ miniMapDialogWasOpen = true; requestMiniMapRedraw\(\); \}\)/u);
  assert.match(mainJs, /pendingWorldMapOpen=\{key,options:\{localDetail\}\}/u, 'abertura adiada enquanto o mapa não está em cache');
});

test('N e o mapa abrem o Caderno na aba Mapa sem esperar o cache; sem cache, a aba mostra "Preparando mapa…"', () => {
  const body = mainJs.match(/function openWorldMap\(\{localDetail=false\}=\{\}\)\{[\s\S]*?\n\}/u)?.[0];
  assert.ok(body, 'openWorldMap existe');
  assert.match(body, /openCaderno\('mapa',\{localDetail\}\)/u, 'abre o Caderno na aba Mapa');
  assert.doesNotMatch(body, /getCachedWorldMapOverview|pendingWorldMapOpen/u, 'não espera o cache antes de abrir');
  assert.match(mainJs, /setMapState\('preparando'\)/u, 'estado preparando enquanto o cache não existe');
  assert.match(mainJs, /mapUi\.aviso\.textContent='Preparando mapa…'/u);
  assert.match(mainJs, /pendingWorldMapOpen=\{key,options:\{localDetail\}\}/u, 'o pedido pendente guarda só o desenho');
  assert.doesNotMatch(mainJs, /openWorldMap\(pending\.options\)/u, 'o pedido pendente não reabre nada');
  assert.match(indexHtml, /id="caderno-mapa-aviso"[^>]*role="status"/u, 'o aviso é anunciado');
});

test('no celular o canvas do mapa tem altura própria de pelo menos 220 px e o corpo rola', () => {
  const mobile = [...cadernoCss.matchAll(/@media \(max-width: 740px\) \{([\s\S]*?)\n\}\n/gu)]
    .map(match => match[1]).find(block => block.includes('#caderno-panel-mapa'));
  assert.ok(mobile, 'bloco de celular do mapa existe');
  assert.match(mobile, /#caderno-panel-mapa \.world-map-canvas-wrap \{[^}]*height: clamp\(220px, 46dvh, 440px\)/u);
  assert.match(mobile, /#caderno-panel-mapa \.world-map-canvas-wrap \{[^}]*min-height: 220px/u);
  assert.match(mobile, /#caderno-panel-mapa \.world-map-layout \{[^}]*flex: none/u, 'lista e cartão descem com a rolagem do corpo');
  assert.match(cadernoCss, /#caderno-panel-mapa \.world-map-canvas-wrap \{ min-height: 220px; \}/u, 'mínimo também no desktop');
  assert.match(cadernoCss, /#caderno-panel-mapa \.world-map-layout \{ flex: 1 0 auto; min-height: 260px; \}/u);
});

test('o campo de busca do mapa tem placeholder curto, que cabe em 320 px', () => {
  const placeholder = indexHtml.match(/id="world-map-search"[^>]*placeholder="([^"]+)"/u)?.[1];
  assert.ok(placeholder, 'placeholder existe');
  assert.ok(placeholder.length <= 16, `placeholder "${placeholder}" cabe no campo de 320 px`);
});

test('os destinos de viagem ficam na lateral rolável do mapa, e não sobre o mapa', () => {
  const sidebar = indexHtml.indexOf('<aside class="world-map-sidebar"');
  const destinations = indexHtml.indexOf('id="dimension-destinations"');
  const status = indexHtml.indexOf('id="world-map-status"');
  assert.ok(sidebar > 0 && destinations > sidebar && destinations < status, 'dentro da aside do mapa');
});

