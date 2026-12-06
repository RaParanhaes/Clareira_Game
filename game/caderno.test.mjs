import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  CADERNO_TABS, DEFAULT_CADERNO_TAB, applyCadernoTab, edgeTab, escAction, getLastTab,
  isCadernoTab, nextTab, setLastTab, shortcutAction, tabForShortcut,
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

test('shortcutAction: fechado, cada atalho abre a própria aba, mesmo com outra aba lembrada', () => {
  const closed = visibleTab => ({ open: false, visibleTab });
  assert.deepEqual(shortcutAction({ key: 'i', ...closed('ajuda') }), { type: 'open', tab: 'mochila' });
  assert.deepEqual(shortcutAction({ key: 'I', ...closed('mapa') }), { type: 'open', tab: 'mochila' });
  assert.deepEqual(shortcutAction({ key: 'n', ...closed('mochila') }), { type: 'open', tab: 'mapa' });
  assert.deepEqual(shortcutAction({ key: 'N', ...closed('ajuda') }), { type: 'open', tab: 'mapa' });
  assert.deepEqual(shortcutAction({ key: 'F1', ...closed('mapa') }), { type: 'open', tab: 'ajuda' });
  assert.deepEqual(shortcutAction({ key: 'F1' }), { type: 'open', tab: 'ajuda' });
});

test('shortcutAction: Caderno aberto em outra aba troca para a aba do atalho', () => {
  assert.deepEqual(shortcutAction({ key: 'i', open: true, visibleTab: 'ajuda' }), { type: 'switch', tab: 'mochila' });
  assert.deepEqual(shortcutAction({ key: 'n', open: true, visibleTab: 'mochila' }), { type: 'switch', tab: 'mapa' });
  assert.deepEqual(shortcutAction({ key: 'F1', open: true, visibleTab: 'mapa' }), { type: 'switch', tab: 'ajuda' });
  assert.deepEqual(shortcutAction({ key: 'i', open: true, visibleTab: 'mapa' }), { type: 'switch', tab: 'mochila' });
});

test('shortcutAction: com a aba do atalho já visível, a mesma tecla fecha o Caderno', () => {
  assert.deepEqual(shortcutAction({ key: 'i', open: true, visibleTab: 'mochila' }), { type: 'close', tab: 'mochila' });
  assert.deepEqual(shortcutAction({ key: 'N', open: true, visibleTab: 'mapa' }), { type: 'close', tab: 'mapa' });
  assert.deepEqual(shortcutAction({ key: 'F1', open: true, visibleTab: 'ajuda' }), { type: 'close', tab: 'ajuda' });
});

test('shortcutAction: teclas que não são atalho, e tecla repetida, não fazem nada', () => {
  assert.deepEqual(shortcutAction({ key: 'e', open: true, visibleTab: 'mochila' }), { type: 'none', tab: null });
  assert.deepEqual(shortcutAction({ key: 'Escape', open: true, visibleTab: 'mochila' }), { type: 'none', tab: null });
  assert.deepEqual(shortcutAction({ key: 'i', open: false }), { type: 'open', tab: 'mochila' });
  assert.deepEqual(shortcutAction({ key: 'i', open: true, visibleTab: 'ajuda', repeat: true }), { type: 'none', tab: null });
  assert.deepEqual(shortcutAction({ key: 'n', open: false, repeat: true }), { type: 'none', tab: null });
  assert.deepEqual(shortcutAction(), { type: 'none', tab: null });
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
  assert.doesNotMatch(cadernoCss, /url\(/u, 'nenhuma imagem de fundo ou textura no CSS (legibilidade primeiro)');
  assert.doesNotMatch(cadernoCss, /papel-miolo|papiro/iu, 'o papiro saiu: a página é vidro escuro');
  assert.match(cadernoCss, /prefers-reduced-motion/u);
});

test('tokens --cdn-* do Caderno estão definidos no diálogo, com a paleta do mockup', () => {
  const root = cssBlockAt(cadernoCss, 'dialog.caderno {');
  for (const token of ['--cdn-vidro-base', '--cdn-cartao', '--cdn-latao', '--cdn-latao-linha', '--cdn-ambar', '--cdn-ambar-linha', '--cdn-texto', '--cdn-texto-2', '--cdn-campo', '--cdn-cham', '--cdn-cham-p']) {
    assert.match(root, new RegExp(`${token}:`, 'u'), `token ${token} definido`);
  }
  assert.match(root, /--cdn-latao:\s*#c9a25a/u, 'latão do mockup');
  assert.match(root, /--cdn-ambar:\s*#f2c877/u, 'âmbar do mockup');
});

// Tamanhos de fonte por media query: nada abaixo de 14 px no CSS do Caderno, e nada abaixo
// de 15 px dentro do bloco de celular (exceto o que está fora da tela).
function fontSizesIn(css) {
  const sizes = [...css.matchAll(/font-size:\s*(\d+)px/gu)].map(match => Number(match[1]));
  for (const match of css.matchAll(/\bfont:\s*([^;]+);/gu)) {
    const px = match[1].match(/(\d+)px/u);
    if (px) sizes.push(Number(px[1]));
  }
  return sizes;
}

test('nenhum texto do Caderno fica abaixo de 14 px, e no celular nenhum abaixo de 15 px', () => {
  const all = fontSizesIn(cadernoCss.replace(/\/\*[\s\S]*?\*\//gu, ''));
  assert.ok(all.length > 10, 'há regras de fonte para conferir');
  assert.deepEqual(all.filter(size => size < 14), [], 'piso de 14 px no CSS inteiro');
  const mobile = cssBlockAt(cadernoCss, '@media (max-width: 740px)');
  assert.deepEqual(fontSizesIn(mobile).filter(size => size < 15), [], 'piso de 15 px no bloco de celular');
  assert.match(cadernoCss, /\.caderno-selo[^}]*font:\s*800 14px/u, 'selo do Caderno existe (14 px no desktop)');
});

test('a moldura tem borda dupla, cantoneiras em pixel com rebite e nada de imagem', () => {
  assert.match(cadernoCss, /\.caderno-painel\s*\{[^}]*border:\s*2px solid var\(--cdn-latao\)/u, 'borda de latão');
  assert.match(cadernoCss, /\.caderno-painel::before\s*\{[^}]*border:\s*1px solid var\(--cdn-ambar-linha\)/u, 'linha âmbar translúcida por dentro');
  const corners = cssBlockAt(cadernoCss, '.caderno-painel::after');
  assert.equal((corners.match(/linear-gradient/gu) ?? []).length, 12, '8 barras das cantoneiras e 4 rebites');
  assert.match(cadernoCss, /\.caderno-painel\s*\{[^}]*clip-path:\s*var\(--cdn-cham\)/u, 'cantos chanfrados');
});

test('as cinco abas usam ícones pixel do sprite, e os símbolos existem no index.html', () => {
  const dialog = dialogMatch[0];
  const iconsByTab = { mochila: 'px-mochila', mapa: 'px-mapa', personagem: 'px-pessoa', ajuda: 'px-ajuda', opcoes: 'px-engrenagem' };
  for (const [tab, icon] of Object.entries(iconsByTab)) {
    assert.match(dialog, new RegExp(`id="caderno-tab-${tab}"[\\s\\S]*?<use href="#${icon}"/>`, 'u'), `aba ${tab} usa ${icon}`);
    assert.match(indexHtml, new RegExp(`<symbol id="${icon}" viewBox=`, 'u'), `${icon} está no sprite`);
  }
  for (const symbol of ['px-livro', 'px-folha', 'px-cipo-ponta', 'px-faca', 'px-escudo', 'px-cesto']) {
    assert.match(indexHtml, new RegExp(`<symbol id="${symbol}" viewBox=`, 'u'), `${symbol} no sprite`);
  }
  assert.doesNotMatch(dialog, /class="ico"[^>]*><use href="#i-(bag|map|player|help|gear)"/u, 'abas sem os ícones antigos de contorno');
  assert.doesNotMatch(dialog, /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u, 'sem emoji no Caderno');
});

test('o reduced-motion desliga todas as animações e fagulhas do Caderno', () => {
  const reduced = cssBlockAt(cadernoCss, '@media (prefers-reduced-motion: reduce)');
  assert.match(reduced, /dialog\.caderno[^{]*\{[^}]*animation:\s*none\s*!important/u, 'animações do diálogo desligadas');
  assert.match(reduced, /transition:\s*none\s*!important/u);
  const fagulhas = cssBlockAt(cadernoCss, '@media (prefers-reduced-motion: no-preference)');
  assert.match(fagulhas, /dialog\.caderno::before[\s\S]*animation:\s*caderno-fagulha/u, 'fagulhas só com movimento permitido');
  const base = cssBlockAt(cadernoCss, 'dialog.caderno::before {');
  assert.doesNotMatch(base, /background/u, 'a regra base não desenha fagulha: ela só existe com movimento permitido');
});

test('o mapa usa canvas absoluto na caixa, para o desenho não empurrar o diálogo', () => {
  assert.match(cadernoCss, /#caderno-panel-mapa \.world-map-canvas-wrap canvas \{[^}]*position:\s*absolute/u);
  assert.match(cadernoCss, /#caderno-panel-mapa \.world-map-layout \{[^}]*grid-template-rows:\s*minmax\(0,\s*1fr\)/u);
  assert.match(cadernoCss, /#caderno-panel-mapa:not\(\[hidden\]\)\s*\{[^}]*min-height:\s*0/u, 'a aba do mapa tem altura de caixa');
});

test('o estado vazio da Mochila aparece só com a mochila sem itens, e sem style=', () => {
  assert.match(dialogMatch[0], /<p class="caderno-vazio"[^>]*><svg[^>]*><use href="#px-cesto"\/><\/svg><span>Sua mochila está leve\. A clareira tem o que carregar\.<\/span><\/p>/u);
  assert.match(cadernoCss, /\.bag-section:not\(:has\(\.filled\)\) \.caderno-vazio\s*\{\s*display:\s*flex/u);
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
  assert.match(block, /grid-template-areas:\s*"livro txt fechar"\s*"moedas moedas moedas"/u);
  assert.match(block, /\.caderno-moedas\s*\{[^}]*grid-area:\s*moedas/u);
  assert.match(block, /\.caderno-fechar\s*\{[^}]*grid-area:\s*fechar/u);
  assert.match(block, /\.caderno-titulo\s*\{[^}]*text-overflow:\s*ellipsis/u, 'título com reticências em vez de sumir');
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

test('I, N e o botão Caderno abrem o Caderno na aba certa; o Mapa do mundo fica só no Caderno', () => {
  assert.match(indexHtml, /<button id="caderno-toggle" class="hud-caderno"[^>]*aria-controls="caderno-dialog"/u);
  assert.doesNotMatch(indexHtml, /id="(?:inventory-toggle|world-map-toggle)"/u, 'os botões do topo saíram');
  assert.match(indexHtml, /<button id="mini-map-toggle"[^>]*aria-controls="caderno-dialog"/u);
  assert.match(mainJs, /function openInventory\(\) \{[\s\S]*?openCaderno\('mochila'\);\s*\}/u);
  assert.match(mainJs, /openCaderno\('mapa',\s*\{\s*localDetail\s*\}\)/u);
  assert.match(mainJs, /else if \(tab === 'mochila'\) openInventory\(\);/u, 'I fechado abre a Mochila pela mesma função do botão');
  assert.doesNotMatch(mainJs, /if \(key === 'i' \|\| key === 'I'\)/u, 'não há segundo caminho para o I');
});

test('Mochila e Mapa só preparam conteúdo com a própria aba visível', () => {
  assert.match(mainJs, /function cadernoTabVisible\(id\) \{\s*return panels\.isOpen && panels\.current === 'caderno' && getLastTab\(\) === id;/u);
  assert.match(mainJs, /function showCadernoTabContent\(id, mapOptions\) \{[\s\S]*?renderInventory\(true\)[\s\S]*?showWorldMapTab\(mapOptions\)/u);
  assert.match(mainJs, /function drawWorldMapPanel\(\)\{\s*if\(!cadernoTabVisible\('mapa'\)/u);
  assert.match(mainJs, /new ResizeObserver\(requestWorldMapRedraw\)\.observe\(mapUi\.canvas\)/u);
  assert.match(mainJs, /cadernoDialog\.addEventListener\('close', \(\) => \{ miniMapDialogWasOpen = true; requestMiniMapRedraw\(\); syncAppearancePreview\(\); \}\)/u);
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
  assert.match(cadernoCss, /#caderno-panel-mapa \.world-map-canvas-wrap \{[^}]*min-height: 220px;/u, 'mínimo também no desktop');
  assert.match(cadernoCss, /#caderno-panel-mapa \.world-map-layout \{[^}]*flex: 1 1 auto;[^}]*min-height: 260px;/u, 'o mapa ocupa a aba, sem passar do diálogo');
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

// ---------- Rodada 2 (verificação no jogo real, 24/11): composição, rolagem, contraste ----------

test('celular: o corpo tem safe-area embaixo, para o botão de Guardar/Levar alcançar o fim da rolagem', () => {
  const mobile = cssBlockAt(cadernoCss, '@media (max-width: 740px)');
  const corpo = mobile.match(/\.caderno-corpo\s*\{[^}]*\}/u)?.[0] ?? '';
  assert.match(corpo, /padding:[^;]*env\(safe-area-inset-bottom/u, 'padding-bottom com safe-area no corpo');
  assert.match(mobile, /\.caderno-corpo::after \{[^}]*height:\s*calc\(16px \+ env\(safe-area-inset-bottom/u, 'espaço final na rolagem');
  assert.match(mobile, /\.caderno-painel \{[^}]*env\(safe-area-inset-bottom/u, 'a borda inferior do painel também');
});

test('foco de teclado nas abas é anel de 2 px com offset interno e sublinhado, sem caixa grossa', () => {
  assert.match(cadernoCss, /dialog\.caderno \.caderno-abas \.caderno-aba:focus-visible \{ outline: 2px solid var\(--cdn-ambar\); outline-offset: -4px; \}/u);
  assert.match(cadernoCss, /dialog\.caderno \.caderno-abas \.caderno-aba:focus-visible::after \{ background: var\(--cdn-ambar\); \}/u);
});

test('cantoneiras: o chanfro é de 4 px e as cantoneiras ficam recuadas 3 px, sem corte', () => {
  const root = cssBlockAt(cadernoCss, 'dialog.caderno {');
  assert.match(root, /--cdn-cham:\s*polygon\(4px 0/u, 'chanfro de 4 px');
  assert.match(cadernoCss, /\.caderno-painel::after \{[\s\S]*?left 3px top 3px \/ 14px 2px/u, 'cantoneira recuada 3 px');
  assert.match(cadernoCss, /\.caderno-painel::after \{[\s\S]*?right 5px top 5px \/ 2px 2px/u, 'rebite recuado 5 px');
});

// Contraste WCAG calculado com os tokens reais do CSS. O pior fundo é um verde claro sob o
// véu escuro do ::backdrop; cada superfície de texto é composta por cima dele.
function parseColor(value) {
  const hex = value.match(/^#([0-9a-f]{6})$/iu);
  if (hex) {
    const n = parseInt(hex[1], 16);
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255, a: 1 };
  }
  const rgba = value.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/u);
  assert.ok(rgba, `cor reconhecida: ${value}`);
  return { r: Number(rgba[1]), g: Number(rgba[2]), b: Number(rgba[3]), a: rgba[4] === undefined ? 1 : Number(rgba[4]) };
}
function over(top, bottom) {
  const a = top.a;
  return { r: top.r * a + bottom.r * (1 - a), g: top.g * a + bottom.g * (1 - a), b: top.b * a + bottom.b * (1 - a), a: 1 };
}
function luminance({ r, g, b }) {
  const lin = c => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}
function contrastRatio(fg, bg) {
  const [hi, lo] = [luminance(fg), luminance(bg)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
function cdnTokens() {
  const root = cssBlockAt(cadernoCss, 'dialog.caderno {');
  return Object.fromEntries([...root.matchAll(/--(cdn-[a-z0-9-]+):\s*([^;]+);/gu)].map(match => [match[1], match[2].trim()]));
}

test('contraste WCAG >= 7:1 para todo texto do Caderno sobre as superfícies, com os tokens do CSS', () => {
  const tokens = cdnTokens();
  const veil = parseColor(cadernoCss.match(/dialog\.caderno::backdrop\s*\{\s*background:\s*([^;]+);/u)[1].trim());
  const worstGame = { r: 155, g: 189, b: 127, a: 1 };
  const scene = over(veil, worstGame);
  const surfaces = {
    'vidro-base': parseColor(tokens['cdn-vidro-base']),
    'vidro-topo': parseColor(tokens['cdn-vidro-topo']),
    cartao: parseColor(tokens['cdn-cartao']),
    campo: parseColor(tokens['cdn-campo']),
  };
  const texts = { texto: 'cdn-texto', 'texto-2': 'cdn-texto-2', ambar: 'cdn-ambar', folha: 'cdn-folha' };
  const report = [];
  for (const [surfaceName, surface] of Object.entries(surfaces)) {
    const under = over(surface, scene);
    for (const [textName, token] of Object.entries(texts)) {
      const ratio = contrastRatio(parseColor(tokens[token]), under);
      report.push(`${textName} sobre ${surfaceName}: ${ratio.toFixed(2)}`);
      assert.ok(ratio >= 7, `${textName} sobre ${surfaceName} = ${ratio.toFixed(2)}:1 (meta 7:1)`);
    }
  }
  // Texto escuro sobre o âmbar dos botões primários.
  const ambarButton = parseColor(tokens['cdn-ambar']);
  const onAmber = contrastRatio(parseColor(tokens['cdn-sobre-ambar']), ambarButton);
  assert.ok(onAmber >= 7, `sobre-âmbar sobre âmbar = ${onAmber.toFixed(2)}:1`);
  assert.ok(report.length === 16, 'as 16 combinações foram calculadas');
});

test('o Caderno não tem superfície translúcida atrás de texto abaixo de 0,9 de opacidade', () => {
  const tokens = cdnTokens();
  for (const name of ['cdn-vidro-base', 'cdn-vidro-topo', 'cdn-cartao']) {
    assert.ok(parseColor(tokens[name]).a >= 0.9, `${name} quase opaca (a = ${parseColor(tokens[name]).a})`);
  }
});

test('o contraste calculado acusa o problema antigo: dourado 14 px sobre marrom abaixo de 7:1', () => {
  const brown = { r: 0x5a, g: 0x3b, b: 0x1e, a: 1 };
  assert.ok(contrastRatio(parseColor('#f2c877'), brown) < 7, 'a conta reprova o marrom anterior');
});

// ---------- Rodada 3 (verificação n2b, 24/11): altura, chips, faixas, abas, ordem, toque, fontes ----------

function escapeRe(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}
function orderOf(selector) {
  return Number(cadernoCss.match(new RegExp(`${escapeRe(selector)}\\s*\\{[^}]*order:\\s*(\\d+)`, 'u'))?.[1]);
}

test('o diálogo tem altura máxima de 780 px e não passa de 100 dvh menos 64 px', () => {
  const root = cssBlockAt(cadernoCss, 'dialog.caderno {');
  assert.match(root, /height:\s*min\(780px,\s*calc\(100vh - 64px\)\)/u);
  assert.match(root, /height:\s*min\(780px,\s*calc\(100dvh - 64px\)\)/u);
});

test('os títulos de seção da Mochila são faixas de vidro escuro com borda âmbar, e o contraste passa de 7:1', () => {
  const head = cssBlockAt(cadernoCss, '#caderno-panel-mochila .inventory-section-head {');
  assert.match(head, /background:\s*var\(--cdn-campo\)/u, 'faixa de vidro escuro, não marrom');
  assert.match(head, /border-bottom:\s*1px solid var\(--cdn-ambar-linha\)/u, 'borda âmbar');
  assert.doesNotMatch(head, /linear-gradient|#(?:5b3|6b4|8b6|704)/iu, 'sem marrom na faixa');
  const tokens = cdnTokens();
  const campo = parseColor(tokens['cdn-campo']);
  const veil = parseColor(cadernoCss.match(/dialog\.caderno::backdrop\s*\{\s*background:\s*([^;]+);/u)[1].trim());
  const under = over(campo, over(veil, { r: 155, g: 189, b: 127, a: 1 }));
  for (const token of ['cdn-ambar', 'cdn-texto-2']) {
    const ratio = contrastRatio(parseColor(tokens[token]), under);
    assert.ok(ratio >= 7, `${token} sobre a faixa de título = ${ratio.toFixed(2)}:1`);
  }
});

test('celular: a ordem é Acesso rápido, Bolsa, Detalhes do item, Equipado, Próximo passo', () => {
  assert.match(cadernoCss, /#caderno-panel-mochila \.inventory-stacks \{ display: contents; \}/u, 'as seções saem do bloco de estoque no celular');
  const sequence = [
    '#caderno-panel-mochila section[aria-labelledby="inventory-quick-title"]',
    '#caderno-panel-mochila .bag-section',
    '#caderno-panel-mochila .inventory-inspector',
    '#caderno-panel-mochila [aria-labelledby="inventory-equipment-title"]',
    '#caderno-panel-mochila #crafting-guide',
  ].map(orderOf);
  assert.ok(sequence.every(Number.isFinite), `todas as posições têm order: ${sequence}`);
  for (let index = 1; index < sequence.length; index += 1) {
    assert.ok(sequence[index] > sequence[index - 1], `posição ${index} depois da anterior: ${sequence}`);
  }
});

test('celular: Acesso rápido e Bolsa em grade de 5 colunas, com slots de pelo menos 44 x 44 px', () => {
  const mobile = cssBlockAt(cadernoCss, '@media (max-width: 740px)');
  assert.match(mobile, /#caderno-panel-mochila \.inventory-grid \{ grid-template-columns: repeat\(5, minmax\(0, 1fr\)\)/u);
  const slot = mobile.match(/#caderno-panel-mochila \.inventory-grid \.inventory-slot \{[^}]*\}/u)?.[0] ?? '';
  assert.match(slot, /min-width:\s*44px/u, 'largura mínima de 44 px');
  assert.match(slot, /min-height:\s*44px/u, 'altura mínima de 44 px');
});

test('celular: o corpo da aba Mapa rola e nada é cortado: canvas no fluxo, controles em grade de 2 colunas', () => {
  const mobile = cssBlockAt(cadernoCss, '@media (max-width: 740px)');
  assert.match(mobile, /\.caderno-corpo\s*\{[^}]*overflow-y:\s*auto/u, 'o corpo rola');
  assert.match(mobile, /#caderno-panel-mapa:not\(\[hidden\]\)\s*\{[^}]*overflow:\s*visible/u, 'a aba do mapa não esconde o que passa');
  const mapaMobile = mobile.match(/#caderno-panel-mapa:not\(\[hidden\]\)\s*\{[^}]*\}/u)?.[0] ?? '';
  assert.doesNotMatch(mapaMobile, /overflow:\s*hidden/u);
  assert.match(mobile, /#caderno-panel-mapa \.world-map-canvas-wrap \{[^}]*height: clamp\(220px, 46dvh, 440px\)/u, 'canvas com altura clamp, no fluxo');
  assert.match(mobile, /#caderno-panel-mapa \.map-view-tools \{ display: grid; grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/u, 'controles em 2 colunas');
  assert.match(mobile, /#caderno-panel-mapa \.map-view-tools button \{[^}]*min-height: 44px[^}]*white-space: normal/u, 'botões de 44 px com texto que quebra');
  assert.match(mobile, /#caderno-panel-mapa \.world-map-toolbar form \{ min-width: 0; width: 100%; \}/u, 'busca em linha cheia');
  assert.match(mobile, /#caderno-panel-mapa \.map-zoom-strip input\[type="range"\] \{ grid-column: 1 \/ -1;/u, 'zoom em linha cheia');
  assert.match(cadernoCss, /#caderno-panel-mapa \.map-detail-legend span \{[^}]*white-space: normal/u, 'legenda "Rochas e troncos" quebra linha');
});

test('celular: a barra de controles não estoura: nenhum botão do mapa tem largura mínima fixa', () => {
  const mobile = cssBlockAt(cadernoCss, '@media (max-width: 740px)');
  const buttons = mobile.match(/#caderno-panel-mapa \.map-view-tools button \{[^}]*\}/u)?.[0] ?? '';
  assert.match(buttons, /min-width:\s*0/u);
});

test('celular: cinco abas de largura igual, sem rolagem, ícone sobre rótulo e altura de 44 px ou mais', () => {
  const mobile = cssBlockAt(cadernoCss, '@media (max-width: 740px)');
  const strip = mobile.match(/\.caderno-abas\s*\{[^}]*\}/u)?.[0] ?? '';
  assert.match(strip, /grid-template-columns:\s*repeat\(5, minmax\(0, 1fr\)\)/u);
  assert.doesNotMatch(strip, /overflow-x:\s*auto/u, 'sem rolagem horizontal');
  assert.doesNotMatch(mobile, /scroll-snap/u, 'sem fita com snap');
  const tab = mobile.match(/\.caderno-aba\s*\{[^}]*\}/u)?.[0] ?? '';
  assert.match(tab, /flex-direction:\s*column/u, 'ícone sobre o rótulo');
  assert.ok(Number(tab.match(/height:\s*(\d+)px/u)?.[1]) >= 44, 'altura de toque');
  assert.match(tab, /min-width:\s*0/u);
});

test('abas: rótulo completo e curto em cada aba, e o nome acessível é sempre o completo', () => {
  const tabs = [...indexHtml.matchAll(/<button id="caderno-tab-([a-z]+)"[^>]*role="tab"[^>]*aria-label="([^"]+)"[^>]*>([\s\S]*?)<\/button>/gu)];
  assert.equal(tabs.length, 5, 'cinco abas com aria-label');
  for (const [, , label, inner] of tabs) {
    const full = inner.match(/<span class="tab-full">([^<]+)<\/span>/u)?.[1];
    const short = inner.match(/<span class="tab-short">([^<]+)<\/span>/u)?.[1];
    assert.equal(full, label, 'o aria-label é o rótulo completo');
    assert.ok(short && short.length <= 8, `rótulo curto cabe em 320 px: "${short}"`);
  }
  assert.match(cadernoCss, /@media \(max-width: 520px\) \{\s*\.caderno-aba \.tab-full \{ display: none; \}\s*\.caderno-aba \.tab-short \{ display: inline-block; \}/u, 'rótulo curto até 520 px');
});

test('a dica do arraste é uma linha curta e sem caixa', () => {
  const hint = indexHtml.match(/<p class="inventory-hint">([^<]+)<\/p>/u)?.[1] ?? '';
  assert.ok(hint.length > 0 && hint.length <= 72, `dica com ${hint.length} caracteres`);
  assert.match(cadernoCss, /#caderno-panel-mochila \.inventory-hint \{[^}]*border:\s*0;[^}]*background:\s*none/u);
});

test('o rótulo "NÍVEL" (eyebrow da Mochila) é linha fina: sem margem e 14 px', () => {
  assert.match(cadernoCss, /#caderno-panel-mochila \.inventory-eyebrow \{[^}]*margin:\s*0;[^}]*font:\s*800 14px/u);
});

// ---------- Rodada 4 (verificação n2c, 24/11): chips, mapa 2 colunas, especificidade, IDs do style.css ----------

// Especificidade aproximada [ids, classes, tipos]. :is/:not/:has contam o argumento mais específico.
function compareSpec(a, b) {
  for (let index = 0; index < 3; index += 1) if (a[index] !== b[index]) return a[index] - b[index];
  return 0;
}
function specificity(selector) {
  let ids = 0;
  let classes = 0;
  let types = 0;
  let rest = selector.trim();
  for (let guard = 0; guard < 8 && /:(?:is|not|has)\(/u.test(rest); guard += 1) {
    rest = rest.replace(/:(is|not|has)\(([^()]*)\)/gu, (_, _name, args) => {
      const best = args.split(',').map(part => specificity(part)).reduce((max, spec) => (compareSpec(spec, max) > 0 ? spec : max), [0, 0, 0]);
      ids += best[0];
      classes += best[1];
      types += best[2];
      return ' ';
    });
  }
  ids += (rest.match(/#[\w-]+/gu) ?? []).length;
  classes += (rest.match(/\.[\w-]+|\[[^\]]*\]|:(?!:)[\w-]+/gu) ?? []).length;
  types += (rest.match(/(?:^|[\s>+~])[a-z][\w-]*/giu) ?? []).length;
  return [ids, classes, types];
}
function stripMediaAndKeyframes(css) {
  let out = css;
  for (let guard = 0; guard < 20; guard += 1) {
    const at = out.search(/@(media|keyframes)\b/u);
    if (at < 0) break;
    const block = cssBlockAt(out, out.slice(at).split('{')[0]);
    out = out.slice(0, at) + out.slice(at + block.length);
  }
  return out;
}

const UNIVERSAL_SCOPES = [
  { scope: '#caderno-panel-mochila', spec: [2, 0, 0] },
  { scope: '#caderno-panel-mapa', spec: [2, 0, 0] },
  { scope: '#caderno-panel-personagem', spec: [2, 0, 0] },
  { scope: '#caderno-panel-ajuda', spec: [2, 0, 0] },
  { scope: '#caderno-panel-opcoes', spec: [2, 0, 0] },
  { scope: '#caderno-tabs', spec: [1, 1, 0] },
  { scope: '.caderno-cab', spec: [1, 1, 0] },
];

test('celular: o piso universal de 15 px tem especificidade maior que os seletores de componente das seções', () => {
  const mobile = cssBlockAt(cadernoCss, '@media (max-width: 740px)');
  for (const { scope, spec } of UNIVERSAL_SCOPES) {
    const escaped = escapeRe(scope);
    assert.match(mobile, new RegExp(`#caderno-dialog ${escaped}[^{]*\\*[^{]*\\{ font-size: 15px; \\}`, 'u'), `piso em ${scope}`);
    assert.ok(compareSpec(specificity(`#caderno-dialog ${scope} *`), spec) >= 0, `${scope}: especificidade do piso ${specificity(`#caderno-dialog ${scope} *`)}`);
  }
});

test('estilos por id do style.css que atingem elementos do Caderno são redeclarados com seletor do Caderno', async () => {
  const styleCss = await readFile(new URL('./style.css', import.meta.url), 'utf8');
  const dialog = indexHtml.match(/<dialog id="caderno-dialog"[\s\S]*?<\/dialog>/u)[0];
  const ids = [...new Set([...dialog.matchAll(/\sid="([^"]+)"/gu)].map(match => match[1]))];
  const own = stripMediaAndKeyframes(cadernoCss.replace(/\/\*[\s\S]*?\*\//gu, ''));
  const mediaCss = cadernoCss;
  const missing = [];
  for (const [, selectorText, body] of styleCss.matchAll(/([^{}]+)\{([^{}]*)\}/gu)) {
    const selectors = selectorText.split(',').map(item => item.trim());
    for (const id of ids) {
      if (!selectors.some(item => new RegExp(`#${escapeRe(id)}(?![\\w-])`, 'u').test(item))) continue;
      for (const [, property] of body.matchAll(/([a-z-]+)\s*:/gu)) {
        const redeclared = [...mediaCss.matchAll(/([^{}]+)\{([^{}]*)\}/gu)].some(([, sel, decl]) =>
          sel.split(',').some(item => new RegExp(`#${escapeRe(id)}(?![\\w-])`, 'u').test(item)
            && compareSpec(specificity(item), [1, 0, 0]) > 0
            && new RegExp(`(?:^|[;{\\s])${escapeRe(property)}\\s*:`, 'u').test(decl)));
        if (!redeclared) missing.push(`#${id} { ${property} }`);
      }
    }
  }
  assert.ok(own.length > 0);
  assert.deepEqual([...new Set(missing)], [], 'propriedades de id do style.css sem redeclaração prefixada no Caderno');
});

test('chips de página: grade de 3 colunas em duas linhas inteiras, sem rolagem e sem chip cortado', () => {
  const pages = cssBlockAt(cadernoCss, '#caderno-panel-mochila .inventory-pages {');
  assert.match(pages, /display:\s*grid/u);
  assert.match(pages, /grid-template-columns:\s*repeat\(3, minmax\(0, 1fr\)\)/u);
  assert.match(pages, /overflow:\s*visible/u, 'sem rolagem que deixe chip cortado');
  assert.doesNotMatch(pages, /overflow-x:\s*auto/u);
  const chip = cssBlockAt(cadernoCss, '#caderno-panel-mochila .inventory-page {');
  assert.match(chip, /min-width:\s*0/u);
  assert.match(chip, /white-space:\s*normal/u, 'o rótulo quebra dentro do chip');
  assert.match(cadernoCss, /#caderno-panel-mochila :is\(\.inventory-page[^)]*\)[^{]*\{[^}]*min-height:\s*44px/u, 'alvo de 44 px');
});

test('mapa no celular: style.css não põe botões em colunas 1/3 e 3/5, e a busca e o status ocupam a linha', () => {
  const mobile = cssBlockAt(cadernoCss, '@media (max-width: 740px)');
  assert.match(mobile, /#caderno-panel-mapa #world-map-reset,\s*#caderno-panel-mapa #world-map-reveal-all \{ grid-column: auto; \}/u);
  assert.match(mobile, /#caderno-panel-mapa #world-map-detail-status \{ max-width: none; \}/u);
  assert.match(mobile, /#caderno-panel-mapa #world-map-search \{ width: 100%; min-width: 0;/u);
  assert.match(mobile, /#caderno-panel-mapa \.map-view-tools \{ display: grid; grid-template-columns: repeat\(2, minmax\(0, 1fr\)\);/u);
});

// ---------- Lote 3B: Personagem, Ajuda e Opções; diálogos antigos removidos ----------

import { appearancePreviewState, confirmationKeyAction } from './caderno.mjs';

const styleCss = await readFile(new URL('./style.css', import.meta.url), 'utf8');

// Trecho balanceado de <section>, para painéis que contêm outras seções.
function balancedSection(html, start) {
  const open = html.indexOf('<section', start);
  let depth = 0;
  const re = /<\/?section\b/gu;
  re.lastIndex = start;
  for (let match = re.exec(html); match; match = re.exec(html)) {
    if (match[0] === '</section') {
      depth -= 1;
      if (depth === 0) return html.slice(open, html.indexOf('>', match.index) + 1);
    } else {
      depth += 1;
    }
  }
  return '';
}
const panel = id => balancedSection(indexHtml, indexHtml.indexOf(`<section id="${id}"`));

test('index.html não repete nenhum id (o Caderno agora guarda Personagem, Ajuda e Opções)', () => {
  const ids = [...indexHtml.matchAll(/\sid="([^"]+)"/gu)].map(match => match[1]);
  assert.deepEqual([...new Set(ids.filter((id, index) => ids.indexOf(id) !== index))], []);
});

test('a aba Personagem tem a aparência, os atributos, as técnicas e o selo de pontos', () => {
  const body = panel('caderno-panel-personagem');
  assert.ok(body, 'painel existe');
  for (const id of ['appearance-form', 'appearance-preview', 'appearance-turn-left', 'appearance-turn-right', 'appearance-reset',
    'attribute-points', 'attribute-list', 'skill-points', 'skill-list', 'character-points-badge']) {
    assert.match(body, new RegExp(` id="${id}"`, 'u'), `${id} na aba Personagem`);
  }
  assert.doesNotMatch(panel('caderno-panel-mochila'), /attribute-list|skill-list/u, 'atributos saíram da Mochila');
});

test('a aba Ajuda tem o conteúdo de Para começar, os atalhos atualizados e o link para o próximo passo', () => {
  const body = panel('caderno-panel-ajuda');
  assert.match(body, /Para começar/u);
  assert.match(body, /Mais atalhos/u);
  assert.match(body, /Custos e receitas/u);
  for (const key of ['I', 'N', 'F1', 'Esc', 'Enter', '1–9']) {
    assert.match(body, new RegExp(`<span class="keycap">${escapeRe(key)}</span>`, 'u'), `atalho ${key}`);
  }
  assert.match(body, /data-caderno-go="mochila"/u, 'próximo passo só como link para a Mochila');
  assert.match(body, /id="tool-status"/u, 'tool-status segue existindo para o JS');
});

test('os diálogos e painéis antigos (Aparência, Configurações, Ajuda lateral) não existem mais', () => {
  for (const id of ['settings-dialog', 'appearance-dialog', 'game-help', 'help-toggle', 'settings-close', 'appearance-close']) {
    assert.doesNotMatch(indexHtml, new RegExp(` id="${id}"`, 'u'), `${id} sai do HTML`);
    assert.doesNotMatch(mainJs, new RegExp(`['"#]${id}['"]`, 'u'), `${id} sai do JS`);
  }
  assert.doesNotMatch(mainJs, /panels\.register\('(?:settings|appearance)'/u);
  assert.doesNotMatch(mainJs, /panels\.open\('(?:settings|appearance)'\)/u);
  assert.doesNotMatch(mainJs, /appearanceDialog|settingsDialog/u);
});

test('#logout-button é único e fica dentro do Caderno, em Opções > Conta; o menu antigo não tem Sair', () => {
  assert.equal(indexHtml.match(/id="logout-button"/gu)?.length, 1);
  const topbar = indexHtml.slice(0, indexHtml.indexOf('<dialog id="caderno-dialog"'));
  assert.doesNotMatch(topbar, /logout-button/u, 'nenhum Sair no menu antigo');
  const body = panel('caderno-panel-opcoes');
  assert.match(body, /id="logout-button"[\s\S]*?id="logout-confirm"/u, 'a confirmação vem logo depois do botão');
});

test('a confirmação de saída diz o que acontece, tem Cancelar e Sair, e o logout só roda no Sair', () => {
  assert.match(indexHtml, /Sair do jogo\? Você volta na última posição\./u);
  assert.match(indexHtml, /id="logout-cancel"[^>]*>Cancelar</u);
  assert.match(indexHtml, /id="logout-confirm-yes"[^>]*>Sair</u);
  assert.match(mainJs, /logoutConfirmYes\.addEventListener\('click', \(\) => \{ setLogoutConfirm\(false\); void performLogout\(\); \}\);/u);
  assert.match(mainJs, /ui\.logout\.addEventListener\('click', \(\) => \{ if \(!ui\.logout\.disabled\) setLogoutConfirm\(logoutConfirm\.hidden\); \}\);/u, 'o botão Sair só abre a confirmação');
  assert.match(mainJs, /async function performLogout\(\) \{\n  closeCaderno\(\);/u, 'o logout fecha o Caderno antes de voltar à entrada');
});

test('Esc com a confirmação aberta só cancela a confirmação: o listener de captura para antes do diálogo', () => {
  assert.match(mainJs, /cadernoDialog\.addEventListener\('keydown', event => \{[\s\S]*?confirmationKeyAction\(\{ open: !logoutConfirm\.hidden, key: event\.key \}\)[\s\S]*?event\.preventDefault\(\); event\.stopPropagation\(\); setLogoutConfirm\(false\);\n\}, true\);/u);
  assert.equal(confirmationKeyAction({ open: true, key: 'Escape' }), 'cancel');
  assert.equal(confirmationKeyAction({ open: false, key: 'Escape' }), 'none', 'sem confirmação, Esc segue para o Caderno');
  assert.equal(confirmationKeyAction({ open: true, key: 'Enter' }), 'none');
});

test('os botões antigos do topo saíram; F1 abre a Ajuda e a aparência fica na aba Personagem', () => {
  assert.doesNotMatch(mainJs, /querySelector\('#(?:help-open|settings-toggle|appearance-open|chat-focus-toggle|staff-tools-toggle)'\)/u);
  assert.doesNotMatch(indexHtml, /id="(?:help-open|settings-toggle|appearance-open|hud-edit-toggle|hud-reset|chat-focus-toggle|staff-tools-toggle)"/u);
  assert.match(mainJs, /shortcutAction\(\{ key: event\.key/u, 'F1 segue abrindo a Ajuda pelo atalho da aba');
  assert.equal(shortcutAction({ key: 'F1' }).tab, 'ajuda');
  assert.match(indexHtml, /<section id="caderno-panel-personagem"[\s\S]*?<h4 id="appearance-title">Seu personagem<\/h4>/u, 'a aparência mora na aba Personagem');
});

test('a prévia do personagem gira só com a aba Personagem visível e o Caderno aberto', () => {
  assert.equal(appearancePreviewState({ panelOpen: true, tab: 'personagem', running: false }), 'start');
  assert.equal(appearancePreviewState({ panelOpen: true, tab: 'personagem', running: true }), 'keep');
  assert.equal(appearancePreviewState({ panelOpen: true, tab: 'mochila', running: true }), 'stop', 'trocar de aba para a Mochila para o laço');
  assert.equal(appearancePreviewState({ panelOpen: false, tab: 'personagem', running: true }), 'stop', 'fechar o Caderno para o laço');
  assert.equal(appearancePreviewState({ panelOpen: false, tab: 'personagem', running: false }), 'keep');
  assert.equal(appearancePreviewState({}), 'keep');
  assert.match(mainJs, /function animateAppearancePreview\(timestamp\)\{\n if\(!cadernoTabVisible\('personagem'\)\)\{previewFrame=0;return;\}/u, 'o laço para sozinho fora da aba');
  assert.match(mainJs, /function syncAppearancePreview\(\)\{/u);
  assert.match(mainJs, /tab:getLastTab\(\),running:previewFrame!==0\}\);/u);
});

// ---------- Verificação completa (24/11): botões ativos, equipe, nome, Personagem, Mochila, mapa ----------

// Corpo de uma função nomeada no main.js (pelas chaves balanceadas).
function functionBodyOf(source, name) {
  const start = source.search(new RegExp(`function ${name}\\(`, 'u'));
  if (start < 0) return '';
  const open = source.indexOf('{', start);
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    if (source[index] === '{') depth += 1;
    if (source[index] === '}') { depth -= 1; if (depth === 0) return source.slice(start, index + 1); }
  }
  return '';
}
const dialogHtml = indexHtml.match(/<dialog id="caderno-dialog"[\s\S]*?<\/dialog>/u)[0];

test('Mochila: duas colunas independentes, cada uma num <div> próprio (principal e lateral)', () => {
  const principal = dialogHtml.slice(dialogHtml.indexOf('<div class="mochila-principal">'), dialogHtml.indexOf('<div class="mochila-lateral">'));
  const lateral = dialogHtml.slice(dialogHtml.indexOf('<div class="mochila-lateral">'), dialogHtml.indexOf('<section id="caderno-panel-mapa"'));
  assert.match(principal, /class="inventory-intro"/u, 'nível e dica na principal');
  assert.match(principal, /class="inventory-stacks"/u, 'estoque na principal');
  assert.match(principal, /id="inventory-capacity"/u, 'capacidade na principal');
  assert.match(lateral, /id="crafting-guide"/u, 'próximo passo na lateral');
  assert.match(lateral, /class="inventory-inspector"/u, 'detalhes na lateral');
  assert.doesNotMatch(principal, /id="crafting-guide"|inventory-inspector/u, 'nada da lateral na principal');
  assert.equal(dialogHtml.match(/id="crafting-guide"/gu)?.length, 1, 'um único próximo passo');
  const desktop = cssBlockAt(cadernoCss, '@media (min-width: 900px)');
  assert.match(desktop, /#caderno-panel-mochila:not\(\[hidden\]\)\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1\.3fr\)\s*minmax\(0,\s*1fr\)/u, 'duas colunas no grid do painel');
  assert.match(desktop, /#caderno-panel-mochila \.mochila-principal,\s*#caderno-panel-mochila \.mochila-lateral \{ display: flex; flex-direction: column;/u, 'cada coluna flui sozinha');
  assert.doesNotMatch(desktop, /grid-row|grid-template-rows/u, 'nenhuma linha compartilhada entre as colunas');
  assert.match(cadernoCss, /#caderno-panel-mochila \.mochila-principal,\s*#caderno-panel-mochila \.mochila-lateral \{ display: contents; \}/u, 'no celular as colunas viram uma pilha ordenada');
});

test('Personagem: a prévia fica à esquerda, com os botões de girar embaixo; os campos à direita; Aplicar/Desfazer no fim', () => {
  const form = dialogHtml.slice(dialogHtml.indexOf('<form id="appearance-form"'), dialogHtml.indexOf('</form>', dialogHtml.indexOf('<form id="appearance-form"')));
  const preview = form.slice(form.indexOf('appearance-preview-col'), form.indexOf('appearance-fields'));
  const fields = form.slice(form.indexOf('appearance-fields'));
  assert.match(preview, /id="appearance-preview"/u, 'prévia na coluna da esquerda');
  assert.match(preview, /id="appearance-turn-left"[\s\S]*id="appearance-turn-right"/u, 'girar junto da prévia');
  assert.match(fields, /class="appearance-options"/u, 'campos na direita');
  assert.ok(fields.indexOf('class="appearance-options"') < fields.indexOf('class="appearance-actions"'), 'Aplicar/Desfazer depois dos campos');
  assert.match(form, /id="appearance-reset"[^>]*>Desfazer</u);
  assert.match(cadernoCss, /#caderno-panel-personagem \.appearance-layout \{ display: grid; grid-template-columns: minmax\(0, 200px\) minmax\(0, 1fr\);/u, 'duas colunas no desktop');
});

test('a barra Aplicar/Desfazer não é sticky no Caderno: ela fica no fluxo e não cobre o formulário', () => {
  const actions = cssBlockAt(cadernoCss, '#caderno-panel-personagem .appearance-actions {');
  assert.match(actions, /position:\s*static/u, 'sem sticky');
  assert.doesNotMatch(cadernoCss, /appearance-actions[^{]*\{[^}]*position:\s*sticky/u, 'nenhuma regra sticky no Caderno');
  // style.css põe sticky na barra (0,1,0); a regra do Caderno vence por especificidade.
  const styleCssRule = styleCss.match(/\.appearance-actions\{position:sticky[^}]*\}/u)?.[0] ?? '';
  assert.ok(styleCssRule, 'a regra antiga de style.css existe e é sobrescrita aqui');
  assert.ok(compareSpec(specificity('#caderno-panel-personagem .appearance-actions'), specificity('.appearance-actions')) > 0, 'especificidade maior');
});

test('Opções: botões ativos com texto escuro sobre âmbar, com contraste WCAG >= 7:1 em normal, hover e desabilitado', () => {
  const tokens = cdnTokens();
  const active = cssBlockAt(cadernoCss, '#caderno-panel-opcoes .settings-action[aria-pressed="true"],');
  assert.match(active, /background:\s*var\(--cdn-ambar\)/u, 'fundo âmbar no estado ativo');
  assert.match(active, /color:\s*var\(--cdn-sobre-ambar\)/u, 'texto escuro no estado ativo');
  assert.match(cadernoCss, /#caderno-dialog #caderno-panel-opcoes button span,/u, 'o rótulo dentro do botão herda a cor do botão');
  // O piso de texto usa :is(...) com .eyebrow, então vale (1,1,0); o rótulo precisa passar disso.
  assert.ok(compareSpec(specificity('#caderno-dialog #caderno-panel-opcoes button span'), specificity('#caderno-panel-opcoes :is(p, span, small, label, summary, strong, b, output, kbd, button, li, a, .eyebrow)')) > 0, 'vence o piso de texto do painel');
  const ambar = parseColor(tokens['cdn-ambar']);
  const sobre = parseColor(tokens['cdn-sobre-ambar']);
  assert.ok(contrastRatio(sobre, ambar) >= 7, `ativo: ${contrastRatio(sobre, ambar).toFixed(2)}:1`);
  const campo = parseColor(tokens['cdn-campo']);
  const disabledText = parseColor('#c9c3a8');
  assert.ok(contrastRatio(disabledText, campo) >= 7, `desabilitado legível: ${contrastRatio(disabledText, campo).toFixed(2)}:1`);
  assert.doesNotMatch(cssBlockAt(cadernoCss, '#caderno-panel-opcoes .settings-action:disabled {'), /opacity:\s*0\.[0-6]/u, 'desabilitado sem opacidade que apague o texto');
});

test('Sair do jogo tem estilo de perigo legível (vermelho-rosa com texto escuro, >= 7:1)', () => {
  assert.match(indexHtml, /id="logout-button" class="settings-action perigo"/u);
  assert.match(indexHtml, /id="logout-confirm-yes" class="settings-action perigo"/u);
  const danger = cssBlockAt(cadernoCss, '#caderno-panel-opcoes .settings-action.perigo,');
  assert.match(danger, /background:\s*#f0a08a/u);
  assert.match(danger, /color:\s*#1a0c08/u);
  assert.ok(contrastRatio(parseColor('#1a0c08'), parseColor('#f0a08a')) >= 7, 'texto escuro sobre o rosa de perigo');
});

test('Opções: a seção Equipe começa escondida e só aparece com a permissão (controle de #staff-tools-open)', () => {
  assert.match(indexHtml, /<section class="settings-group" aria-labelledby="settings-team-title" id="caderno-team-section" hidden>/u);
  assert.match(mainJs, /function setStaffToolsHidden\(hidden\) \{ staffTools\.optionsToggle\.hidden = hidden; document\.querySelector\('#caderno-team-section'\)\.hidden = hidden; \}/u);
});

test('Conta: o campo do nome aparece com rótulo; para convidado vem a nota da sessão; para conta, o botão Salvar nome', () => {
  const account = dialogHtml.slice(dialogHtml.indexOf('<div class="conta-campo">'), dialogHtml.indexOf('</div>', dialogHtml.indexOf('<div class="conta-campo">')));
  assert.match(account, /<label class="name-label" for="player-name">Nome de usuário<\/label>/u, 'rótulo visível');
  assert.match(account, /<input id="player-name"(?![^>]*\shidden)/u, 'campo sem hidden no HTML');
  assert.match(indexHtml, /id="player-name-save" class="settings-action" type="button" hidden>Salvar nome</u, 'botão Salvar nome, escondido até saber a conta');
  assert.match(indexHtml, /id="player-name-note" class="caderno-nota" hidden>Visitante: o nome vale só nesta sessão\.</u, 'nota de visitante');
  assert.doesNotMatch(mainJs, /ui\.name\.hidden\s*=|ui\.nameLabel\.hidden\s*=/u, 'o JS não esconde mais o campo do nome');
});

test('o nome só é sincronizado ao abrir o Caderno, no login e ao salvar: nunca ao trocar de aba nem a cada snapshot', () => {
  assert.doesNotMatch(mainJs, /ui\.name\.addEventListener\('change'/u, 'trocar de aba (blur) não salva');
  const openBody = functionBodyOf(mainJs, 'openCaderno');
  assert.match(openBody, /syncPlayerNameField\(\);/u, 'abrir o Caderno sincroniza');
  for (const name of ['selectCadernoTab', 'showCadernoTabContent', 'syncCadernoTabs', 'renderInventory', 'renderInventoryDetails']) {
    assert.doesNotMatch(functionBodyOf(mainJs, name), /syncPlayerNameField|ui\.name\.value\s*=/u, `${name} não mexe no nome`);
  }
  const writes = [...mainJs.matchAll(/ui\.name\.value\s*=(?!=)/gu)];
  assert.equal(writes.length, 3, 'três escritas: sincronizar, salvar com sucesso e desfazer erro');
  assert.match(functionBodyOf(mainJs, 'syncPlayerNameField'), /ui\.name\.value\s*=/u);
  assert.match(functionBodyOf(mainJs, 'savePlayerName'), /ui\.name\.value\s*=/u);
  assert.match(mainJs, /document\.querySelector\('#player-name-save'\)\.addEventListener\('click', \(\) => void savePlayerName\(\)\);/u, 'salva pelo botão');
  assert.match(mainJs, /ui\.name\.addEventListener\('keydown', event => \{ if \(event\.key === 'Enter'\)/u, 'e pelo Enter');
  assert.match(mainJs, /syncPlayerNameField\(profile\);/u, 'no login');
});

test('o mapa: o placeholder da busca é curto e tem reticências; os textos do celular são de 15 px', () => {
  assert.match(indexHtml, /id="world-map-search" type="search" placeholder="Buscar lugar…"/u);
  assert.match(cadernoCss, /#caderno-panel-mapa #world-map-search \{ text-overflow: ellipsis; \}/u);
  const mobile = cssBlockAt(cadernoCss, '@media (max-width: 740px)');
  assert.match(mobile, /#caderno-dialog #caderno-panel-mapa :is\([^)]*\.map-eyebrow[^)]*\.map-zoom-strip label[^)]*\.map-view-tools button[^)]*\)\s*\{ font-size: 15px; \}/u);
});

test('a Ajuda não tem glifo decorativo (✧, ☼) dentro do diálogo', () => {
  assert.doesNotMatch(dialogHtml, /[✧☼]/u);
});

// ---------- Medição final (24/11): ✧ por pseudo-elemento, celular da Personagem, texto do campo de busca ----------

test('pseudo-elementos com content que style.css põe em classes do Caderno são desligados no Caderno (o ✧ era um ::before)', () => {
  const dialogClasses = new Set([...dialogHtml.matchAll(/class="([^"]+)"/gu)].flatMap(match => match[1].split(/\s+/u)));
  const offenders = [];
  for (const [, selectorText, body] of styleCss.matchAll(/([^{}]+)\{([^{}]*)\}/gu)) {
    if (!/::?(?:before|after)\b/u.test(selectorText)) continue;
    if (!/content\s*:\s*(?!none\b)/u.test(body)) continue;
    const items = selectorText.replace(/\/\*[^*]*\*\//gu, '').split(',').map(item => item.trim()).filter(Boolean);
    for (const item of items) {
      for (const [, cls] of item.matchAll(/\.([\w-]+)/gu)) {
        if (!dialogClasses.has(cls)) continue;
        const suppressed = [...cadernoCss.matchAll(/([^{}]+)\{([^{}]*)\}/gu)].some(([, sel, decl]) =>
          sel.includes(`.${cls}`) && /::?(?:before|after)\b/u.test(sel) && /content:\s*none|display:\s*none/u.test(decl));
        if (!suppressed) offenders.push(`${item.replace(/\s+/gu, ' ')} (classe ${cls})`);
      }
    }
  }
  assert.deepEqual([...new Set(offenders)], [], 'pseudo-elementos de style.css que aparecem no Caderno sem supressão');
});

test('a Ajuda desliga o pixel-estrela de .panel-card (o ✧ visível sobre o título) e o círculo de .welcome-card', () => {
  assert.match(cadernoCss, /#caderno-panel-ajuda \.panel-card::before,\s*#caderno-panel-ajuda \.panel-card::after,\s*#caderno-panel-ajuda \.welcome-card::after \{ content: none; display: none; \}/u);
  assert.match(styleCss, /\.panel-card::before\{content:'';/u, 'a origem existe em style.css');
});

test('nenhuma fonte do projeto define o texto antigo do campo de busca do mapa (nem placeholder, nem rótulo)', async () => {
  const forbidden = ['Buscar lugar', 'conhecido'].join(' ');
  const { readdir, readFile: read } = await import('node:fs/promises');
  const root = new URL('../', import.meta.url);
  const hits = [];
  for (const dir of ['game', 'scripts']) {
    const walk = async (folder) => {
      for (const entry of await readdir(new URL(`${folder}/`, root), { withFileTypes: true })) {
        const path = `${folder}/${entry.name}`;
        if (entry.isDirectory()) { if (!/node_modules|\.git/u.test(entry.name)) await walk(path); continue; }
        if (!/\.(?:mjs|js|html|css|json)$/u.test(entry.name)) continue;
        if (await read(new URL(path, root), 'utf8').then(text => text.includes(forbidden)).catch(() => false)) hits.push(path);
      }
    };
    await walk(dir);
  }
  assert.deepEqual(hits, [], 'arquivos com o texto proibido');
  assert.match(indexHtml, /<label class="visually-hidden" for="world-map-search">Buscar lugar<\/label>/u, 'o rótulo usa o mesmo nome curto');
});

test('Personagem no celular: as regras de uma coluna vêm DEPOIS das regras base (senão a base de 2 colunas venceria)', () => {
  const base = cadernoCss.indexOf('#caderno-panel-personagem .appearance-layout { display: grid; grid-template-columns: minmax(0, 200px)');
  const mobileRule = cadernoCss.lastIndexOf('#caderno-panel-personagem .appearance-layout { grid-template-columns: minmax(0, 1fr); gap: 12px; }');
  assert.ok(base > 0 && mobileRule > base, `regra de celular depois da base (${mobileRule} > ${base})`);
  assert.match(cssBlockAt(cadernoCss, '@media (max-width: 740px) {\n  /* Personagem no celular'), /appearance-options label[\s\S]*width: 100%/u);
});

test('a lista de opções da Personagem não tem altura própria nem rolagem (style.css limitava a 20–30dvh)', () => {
  const capped = [...styleCss.matchAll(/\.appearance-options\{max-height:[^}]*\}/gu)].length;
  assert.ok(capped >= 1, 'style.css tem o limite de altura (a causa)');
  assert.match(cadernoCss, /#caderno-panel-personagem \.appearance-options \{ max-height: none; overflow: visible; min-height: 0; \}/u);
  assert.match(cadernoCss, /#caderno-panel-personagem:not\(\[hidden\]\), #caderno-panel-ajuda:not\(\[hidden\]\), #caderno-panel-opcoes:not\(\[hidden\]\) \{ flex: 0 0 auto; \}/u, 'o painel não encolhe dentro do corpo');
});

// Cobertura do piso de 15 px no celular, por seletor inteiro (vírgulas dentro de :is() não contam como separação).
function topLevelItems(selector) {
  const items = [];
  let depth = 0;
  let current = '';
  for (const char of selector) {
    if (char === '(') depth += 1;
    if (char === ')') depth -= 1;
    if (char === ',' && depth === 0) { items.push(current); current = ''; } else current += char;
  }
  items.push(current);
  return items.map(item => item.trim().replace(/\s+/gu, ' ')).filter(Boolean);
}
const tokensOf = text => new Set(text.match(/[#.][\w-]+/gu) ?? []);

test('os cards e grupos do mapa têm piso de 15 px no celular com especificidade acima de (2,0,1)', () => {
  const mobile = cssBlockAt(cadernoCss, '@media (max-width: 740px)') + cadernoCss.slice(cadernoCss.lastIndexOf('/* ---------- Medição final 2'));
  for (const selector of ['#caderno-dialog #caderno-panel-mapa .map-place-card *', '#caderno-dialog #caderno-panel-mapa .map-view-tools *', '#caderno-dialog #caderno-panel-mapa #world-map-results *', '#caderno-dialog #caderno-panel-mapa .map-travel *']) {
    assert.ok(mobile.includes(`${selector}`), `seletor do piso: ${selector}`);
    assert.ok(compareSpec(specificity(selector), [2, 0, 1]) > 0, `${selector} vence (2,0,1)`);
  }
  // Os botões Ir andando e Teletransporte estão dentro do cartão do destino, que o piso cobre como descendentes.
  const card = indexHtml.slice(indexHtml.indexOf('<section class="map-place-card"'), indexHtml.indexOf('</section>', indexHtml.indexOf('<section class="map-place-card"')));
  assert.match(card, /id="world-map-go"/u, 'Ir andando dentro do cartão');
  assert.match(card, /id="world-map-teleport"/u, 'Teletransporte dentro do cartão');
  assert.match(indexHtml, /<div id="world-map-results" role="list">/u, 'lista de resultados com o id esperado');
});

test('celular: o painel, o cabeçalho e a fita de abas têm fundo opaco (sem ver o HUD pela faixa)', () => {
  const token = cdnTokens()['cdn-fundo-solido'];
  assert.match(token, /^#[0-9a-f]{6}$/iu, 'token opaco em hexadecimal');
  const mobile = cssBlockAt(cadernoCss, '@media (max-width: 740px)') + cadernoCss.slice(cadernoCss.lastIndexOf('/* ---------- Medição final 2'));
  for (const selector of ['dialog.caderno .caderno-painel', 'dialog.caderno .caderno-cab', 'dialog.caderno .caderno-abas', 'dialog.caderno .caderno-papel']) {
    const rule = mobile.match(new RegExp(`${escapeRe(selector)},?[^{]*\\{[^}]*background: var\\(--cdn-fundo-solido\\)`, 'u'));
    assert.ok(rule, `${selector} com fundo opaco no celular`);
  }
  assert.match(cadernoCss, /dialog\.caderno::backdrop[^}]*backdrop-filter:\s*blur\(6px\)/u, 'o blur continua no desktop');
});

test('Técnicas e Atributos no celular: texto em largura total e botão de ação embaixo, com 44 px de altura', () => {
  const tail = cadernoCss.slice(cadernoCss.lastIndexOf('/* ---------- Medição final 2'));
  assert.match(tail, /#caderno-panel-personagem \.attribute-row \{ grid-template-columns: minmax\(0, 1fr\); gap: 8px; \}/u, 'uma coluna por cartão');
  assert.match(tail, /#caderno-panel-personagem \.attribute-row button \{ width: 100%; min-width: 0; min-height: 44px;/u, 'botão em largura total e 44 px');
  assert.ok(cadernoCss.indexOf('#caderno-panel-personagem .attribute-row {') < cadernoCss.lastIndexOf('#caderno-panel-personagem .attribute-row { grid-template-columns: minmax(0, 1fr); gap: 8px; }'), 'a regra de celular vem depois da base');
});

test('o botão desabilitado "Bloqueada" tem texto com contraste acima de 7:1 e sem opacidade reduzida', () => {
  const rule = cssBlockAt(cadernoCss, '#caderno-panel-personagem .attribute-row button:disabled {');
  assert.match(rule, /opacity:\s*1\b/u, 'sem opacidade reduzida');
  assert.ok(!/opacity:\s*0\.\d/u.test(rule));
  const text = parseColor('#c9c3a8');
  const field = parseColor(cdnTokens()['cdn-campo']);
  assert.ok(contrastRatio(text, field) >= 7, `Bloqueada: ${contrastRatio(text, field).toFixed(2)}:1`);
  assert.match(cadernoCss, /#caderno-panel-personagem \.attribute-row button:disabled \{ opacity: 1; color: #c9c3a8;/u);
});

// Alternativas de um seletor com :is(...) (a especificidade vem da mais específica delas).
function expandIs(selector) {
  const start = selector.indexOf(':is(');
  if (start < 0) return [selector.trim()];
  let depth = 0;
  let end = -1;
  for (let index = start + 3; index < selector.length; index += 1) {
    if (selector[index] === '(') depth += 1;
    if (selector[index] === ')') { depth -= 1; if (depth === 0) { end = index; break; } }
  }
  const prefix = selector.slice(0, start);
  const suffix = selector.slice(end + 1);
  return topLevelItems(selector.slice(start + 4, end)).flatMap(alt => expandIs(`${prefix}${alt}${suffix}`));
}
// Elemento alvo: a última parte do seletor, se for tipo (button, h3, p…) ou * quando não há tipo.
const elementOf = alt => {
  const last = alt.trim().split(/\s+/u).at(-1) ?? '';
  return (last.match(/^([a-z][\w-]*|\*)/u)?.[1]) ?? '*';
};
const scopeTokens = alt => new Set([...tokensOf(alt)].filter(token => token !== '#caderno-dialog'));

test('cada alternativa de cada seletor com texto abaixo de 15 px tem uma regra de celular que a cobre (elemento, ancestrais e especificidade)', () => {
  const mobile = cssBlockAt(cadernoCss, '@media (max-width: 740px)') + cadernoCss.slice(cadernoCss.lastIndexOf('/* ---------- Medição final 2'));
  const mobileRules = [...mobile.matchAll(/([^{}]+)\{([^{}]*)\}/gu)].map(([, sel, decl]) => ({ sel: sel.trim().replace(/\s+/gu, ' '), decl }));
  const sizeIn = decl => {
    const m = decl.match(/font-size:\s*(\d+)px/u) ?? decl.match(/\bfont:[^;]*?(\d+)px/u);
    return m ? Number(m[1]) : null;
  };
  // Candidatos: alternativas (já expandidas) de cada regra de celular com texto de 15 px ou mais.
  const candidates = [];
  for (const rule of mobileRules) {
    const size = sizeIn(rule.decl);
    if (size === null || size < 15) continue;
    const full = rule.sel;
    for (const item of topLevelItems(full)) {
      for (const alt of expandIs(item)) candidates.push({ alt, spec: specificity(item) });
    }
  }
  const base = stripMediaAndKeyframes(cadernoCss.replace(/\/\*[\s\S]*?\*\//gu, ''));
  const offenders = [];
  let checked = 0;
  for (const [, selectorText, body] of base.matchAll(/([^{}]+)\{([^{}]*)\}/gu)) {
    if (selectorText.trim().startsWith('@')) continue;
    const sizes = [...body.matchAll(/font-size:\s*(\d+)px/gu)].map(match => Number(match[1]));
    for (const match of body.matchAll(/\bfont:\s*([^;]+);/gu)) { const px = match[1].match(/(\d+)px/u); if (px) sizes.push(Number(px[1])); }
    if (!sizes.some(size => size < 15)) continue;
    for (const item of topLevelItems(selectorText)) {
      if (!/\.caderno|#caderno|dialog\.caderno|#caderno-panel|#world-map|\.map-|\.attribute-|\.skill-|\.appearance|\.settings|\.inventory|\.craft|\.progression/u.test(item)) continue;
      checked += 1;
      const itemSpec = specificity(item);
      const universal = UNIVERSAL_SCOPES.some(({ scope, spec }) => item.includes(scope) && compareSpec(itemSpec, spec) <= 0);
      if (universal) continue;
      const hidden = mobileRules.some(rule => rule.sel.split(',').map(part => part.trim()).includes(item.trim()) && /display:\s*none/u.test(rule.decl));
      if (hidden) continue;
      for (const alt of expandIs(item)) {
        const altTokens = scopeTokens(alt);
        const altElement = elementOf(alt);
        const covered = candidates.some(({ alt: candidate, spec }) => {
          const candidateElement = elementOf(candidate);
          const elementOk = candidateElement === '*' || (altElement !== '*' && candidateElement === altElement);
          const tokensOk = [...scopeTokens(candidate)].every(token => altTokens.has(token));
          return elementOk && tokensOk && compareSpec(spec, itemSpec) >= 0;
        });
        if (!covered) offenders.push(`${alt} (base ${itemSpec.join(',')})`);
      }
    }
  }
  assert.ok(checked > 10, `há regras de texto para conferir (${checked})`);
  assert.deepEqual([...new Set(offenders)], [], 'alternativas com texto abaixo de 15 px sem regra de celular');
});

// ---------- Chips de página em 320 px: duas colunas, altura automática, sem corte ----------

test('chips de página em 320 px: duas colunas até 360 px, altura automática e nada cortado; três colunas acima disso', () => {
  const block = cadernoCss.slice(cadernoCss.lastIndexOf('/* ---------- Chips de página em 320 px'));
  const narrow = cssBlockAt(block, '@media (max-width: 360px) {');
  assert.match(narrow, /#caderno-panel-mochila \.inventory-pages \{ grid-template-columns: repeat\(2, minmax\(0, 1fr\)\);/u, 'duas colunas em 360 px ou menos');
  assert.match(narrow, /\.inventory-pages \{[^}]*height: auto;/u, 'altura automática no container');
  assert.match(narrow, /\.inventory-pages \{[^}]*max-height: none;[^}]*overflow: visible;/u, 'sem limite de altura nem overflow escondido');
  assert.match(narrow, /#caderno-panel-mochila \.inventory-page \{ height: auto; min-height: 44px;/u, 'chip com altura automática e 44 px no mínimo');
  assert.match(narrow, /\.inventory-page \{[^}]*font-size: 15px;/u, 'texto de 15 px');
  assert.match(narrow, /\.inventory-page \{[^}]*white-space: normal;/u, 'o texto quebra');
  assert.doesNotMatch(narrow, /overflow-wrap:\s*anywhere|word-break:\s*break-all|-webkit-line-clamp|overflow:\s*hidden/u, 'nada que corte ou quebre palavra no meio');
  // Acima de 360 px, a base continua com três colunas.
  const base = cadernoCss.slice(0, cadernoCss.indexOf('/* ---------- Chips de página em 320 px'));
  assert.match(base, /#caderno-panel-mochila \.inventory-pages \{[^}]*grid-template-columns: repeat\(3, minmax\(0, 1fr\)\);/u, 'três colunas na base');
  // Nenhum limite de altura nem overflow escondido sobre os chips, em nenhuma folha.
  for (const [name, css] of [['caderno.css', cadernoCss], ['style.css', styleCss]]) {
    for (const [, sel, decl] of css.matchAll(/([^{}]+)\{([^{}]*)\}/gu)) {
      if (!/inventory-pages?\b/u.test(sel)) continue;
      assert.doesNotMatch(decl, /max-height:\s*[^n;\s][^;]*|max-height:\s*n(?!one\b)|overflow(?:-y)?:\s*hidden|(?<![\w-])height:\s*\d+px/u, `${name}: ${sel.trim()} não limita a altura dos chips`);
    }
  }
});

test('I, N e F1 em main.js usam shortcutAction e isTypingTarget, e o N abre o Mapa também fora da clareira', () => {
  assert.match(mainJs, /import \{[^}]*\bshortcutAction\b[^}]*\} from '\.\/caderno\.mjs'/u, 'shortcutAction é importado do módulo');
  assert.match(mainJs, /import \{[^}]*\bisTypingTarget\b[^}]*\} from '\.\/input\.mjs'/u, 'isTypingTarget é importado de input.mjs');
  const block = mainJs.match(/const cadernoOpen = panels\.isOpen && panels\.current === 'caderno';[\s\S]*?runCadernoShortcut\(shortcut\); return; \}\n  \}/u)?.[0];
  assert.ok(block, 'o bloco de atalhos existe no keydown');
  assert.match(block, /shortcutAction\(\{ key: event\.key, open: cadernoOpen, visibleTab: getLastTab\(\)/u);
  assert.match(block, /isTypingTarget\(event\.target\)/u);
  assert.doesNotMatch(block, /isTextEntryTarget/u, 'o bloco de atalhos não usa a checagem antiga de campo');
  assert.match(mainJs, /if \(!worldInputReady \|\| panels\.isOpen \|\| isTypingTarget\(event\.target\)\) return;/u, 'a guarda do mundo usa isTypingTarget');
  assert.doesNotMatch(mainJs, /tabForShortcut/u, 'main.js não tem uma segunda tabela de atalhos');
  const openWorldMap = mainJs.match(/function openWorldMap\(\{localDetail=false\}=\{\}\)\{[\s\S]*?\n\}/u)?.[0];
  assert.ok(openWorldMap, 'openWorldMap existe');
  assert.doesNotMatch(openWorldMap, /clearing/u, 'openWorldMap não exige a clareira; o aviso "fora" fica na aba');
});
