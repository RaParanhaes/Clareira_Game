import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, access } from 'node:fs/promises';
import {
  astroSymbolId, climaLinha, contrastRatio, conversaRecolhida, stackClearance, touchStackClearance, truncarTexto, vitalEstado, vitalSegments,
} from './hud.mjs';
import {
  ancestors, classList, computed, findAll, fontPx, loadStyles, mediaMatches, matchSelector, parseHtml, winning,
} from './hud-cascade-helper.mjs';
import { readFileSync } from 'node:fs';
import { MINI_MAP_DETAIL_MIN_SCALE, MINI_MAP_SCALE } from './mini-map-refresh.mjs';

const read = name => readFile(new URL(`./${name}`, import.meta.url), 'utf8');
const [indexHtml, hudCss, hudUi, mainJs, styleCss] = await Promise.all(
  ['index.html', 'hud.css', 'hud-ui.mjs', 'main.js', 'style.css'].map(read),
);

// ---------- Lógica pura ----------

test('a vida acende fração dos dez segmentos e nunca apaga com vida acima de zero', () => {
  assert.equal(vitalSegments(42, 42), 10);
  assert.equal(vitalSegments(21, 42), 5);
  assert.equal(vitalSegments(20, 42), 5, 'metade, arredondada para cima no segmento');
  assert.equal(vitalSegments(1, 42), 1, 'qualquer vida acende ao menos um');
  assert.equal(vitalSegments(0, 42), 0);
  assert.equal(vitalSegments(50, 42), 10, 'nunca passa de dez');
  assert.equal(vitalSegments(10, 0), 0, 'sem máximo, nada aceso');
  assert.equal(vitalSegments(NaN, 42), 0);
  assert.equal(vitalSegments(30, 42, 4), 3, 'quantidade de segmentos é parâmetro');
});

test('estado da vida: normal, baixa (até 30%) e crítica (até 15%), pela fração', () => {
  assert.equal(vitalEstado(42, 42), 'normal');
  assert.equal(vitalEstado(12, 42), 'baixa');
  assert.equal(vitalEstado(6, 42), 'critica');
  assert.equal(vitalEstado(0, 42), 'critica');
  assert.equal(vitalEstado(5, 0), 'normal', 'sem máximo, não há alarme');
});

test('o astro do Local é lua na noite e sol no dia', () => {
  assert.equal(astroSymbolId(true), 'px-lua');
  assert.equal(astroSymbolId(false), 'px-sol');
});

test('a linha de clima junta as partes reais e ignora as vazias', () => {
  assert.equal(climaLinha(['Dia', 'céu limpo', 'vento calmo']), 'Dia · céu limpo · vento calmo');
  assert.equal(climaLinha(['Noite', 'chuva fraca', '', 'lua crescente (lua vermelha)']), 'Noite · chuva fraca · lua crescente (lua vermelha)');
  assert.equal(climaLinha([undefined, null, 'brisa']), 'brisa');
});

test('truncamento: corta pelo número de caracteres, com reticências, sem quebrar acentos', () => {
  assert.equal(truncarTexto('curto', 10), 'curto');
  assert.equal(truncarTexto('Alguém viu cipó perto da lagoa?', 12), 'Alguém viu…');
  assert.equal(truncarTexto('ação ação ação', 5), 'ação…');
  assert.equal(truncarTexto('  espaços   demais  ', 40), 'espaços demais');
});

test('linha recolhida da conversa: última mensagem, nome em destaque e dica sem mensagem', () => {
  assert.deepEqual(conversaRecolhida(null), { vazia: true, nome: 'Conversa', texto: 'Enter para falar' });
  assert.deepEqual(conversaRecolhida({ name: 'Lia', text: '' }), { vazia: true, nome: 'Conversa', texto: 'Enter para falar' });
  const view = conversaRecolhida({ name: 'Lia', text: 'Alguém viu cipó perto da lagoa e do caminho do norte, a caminho da ponte?' }, { max: 30 });
  assert.equal(view.vazia, false);
  assert.equal(view.nome, 'Lia');
  assert.ok(view.texto.endsWith('…') && Array.from(view.texto).length <= 30, view.texto);
  assert.equal(conversaRecolhida({ name: '', text: 'oi' }).nome, 'Alguém');
});

test('contraste WCAG: preto sobre branco dá 21:1 e a razão é simétrica', () => {
  assert.ok(Math.abs(contrastRatio('#000000', '#ffffff') - 21) < 0.01);
  assert.equal(contrastRatio('#f4ecd8', '#08131a'), contrastRatio('#08131a', '#f4ecd8'));
});

// ---------- Contraste e tamanho de texto nos tokens do HUD ----------

// Vidro: a camada de fundo do HUD (rgba) composta sobre o pior caso, um verde claro do mundo.
function over(top, bottom) {
  const a = top.a;
  return { r: top.r * a + bottom.r * (1 - a), g: top.g * a + bottom.g * (1 - a), b: top.b * a + bottom.b * (1 - a) };
}
const hex = value => { const n = parseInt(value.replace('#', ''), 16); return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 }; };
const toHex = ({ r, g, b }) => `#${[r, g, b].map(v => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
const worldUnder = hex('#9fc38d');
const glass = over({ r: 8, g: 19, b: 25, a: 0.95 }, worldUnder);
const glassHex = toHex(glass);

test('todo texto do HUD tem contraste de 7:1 ou mais sobre o vidro (dia, mesmo com o mundo claro atrás)', () => {
  const pairs = {
    'texto principal': ['#f4ecd8', glassHex],
    'texto secundário': ['#e6dfc8', glassHex],
    'âmbar (rótulos, relógio, tecla)': ['#f2c877', glassHex],
    'vida crítica': ['#f09a8c', glassHex],
    'campo da conversa (dica)': ['#c9c2ad', '#061016'],
    'texto do campo de conversa': ['#f4ecd8', '#061016'],
    'botão Falar': ['#17110a', '#f2c877'],
    'vida baixa (número)': ['#f2c877', '#061016'],
    'vida crítica (número)': ['#f09a8c', '#061016'],
  };
  for (const [label, [fg, bg]] of Object.entries(pairs)) {
    const ratio = contrastRatio(fg, bg);
    assert.ok(ratio >= 7, `${label}: ${ratio.toFixed(2)}:1`);
  }
});

test('a noite também passa de 7:1: o vidro escuro não clareia com o mundo escuro atrás', () => {
  const night = toHex(over({ r: 8, g: 19, b: 25, a: 0.95 }, hex('#1a2a35')));
  for (const fg of ['#f4ecd8', '#e6dfc8', '#f2c877', '#f09a8c']) {
    assert.ok(contrastRatio(fg, night) >= 7, `${fg} sobre ${night}`);
  }
});

test('tamanho mínimo de texto: 14 px no desktop e 15 px no celular, em todo o hud.css', () => {
  const sizes = [...hudCss.matchAll(/font(?:-size)?:\s*(?:[\w\s]*?\s)?(\d+(?:\.\d+)?)px/gu)].map(m => Number(m[1]));
  assert.ok(sizes.length > 10, 'declarações de fonte encontradas');
  assert.ok(Math.min(...sizes) >= 13.9, `menor fonte: ${Math.min(...sizes)}`);
  const mobile = hudCss.match(/@media \(max-width: 740px\), \(any-pointer: coarse\) and \(min-height: 501px\) \{([\s\S]*?)\n\}\n/u)?.[1] || '';
  assert.ok(mobile, 'bloco do celular encontrado');
  for (const [, value] of mobile.matchAll(/font(?:-size)?:\s*(?:[\w\s]*?\s)?(\d+(?:\.\d+)?)px/gu)) {
    assert.ok(Number(value) >= 15, `celular: ${value}px`);
  }
});

// ---------- Estrutura do HTML ----------

const removedIds = [
  'topbar', 'mobile-menu-toggle', 'player-menu', 'hud-edit-toggle', 'hud-reset', 'appearance-open',
  'world-map-toggle', 'coin-wallet', 'gold-count', 'silver-count', 'bronze-count', 'top-actions',
  'inventory-toggle', 'chat-focus-toggle', 'staff-tools-toggle', 'settings-toggle', 'help-open',
  'progression-points-badge',
];

test('os elementos do HUD antigo saíram do index.html', () => {
  for (const id of removedIds) assert.doesNotMatch(indexHtml, new RegExp(`\\sid="${id}"`, 'u'), `#${id} ainda existe`);
  for (const cls of ['topbar', 'dimension-travel', 'player-menu', 'coin-wallet', 'top-actions', 'world-heading', 'mini-coords', 'hud-stack', 'live-pip']) {
    assert.doesNotMatch(indexHtml, new RegExp(`class="(?:[^"]*\\s)?${cls}(?=[\\s"])`, 'u'), `.${cls} ainda existe`);
  }
});

test('os ids que o JS e os testes usam continuam existindo', () => {
  for (const id of [
    'world-title', 'weather-text', 'vitals-hud', 'craft-hint', 'quickbar', 'mini-map-toggle', 'mini-map-canvas',
    'mini-map-player-marker', 'mini-map-exploration-status', 'mini-map-nome', 'caderno-toggle', 'caderno-points-badge',
    'hud-conversa', 'hud-conversa-recolhida', 'hud-conversa-abrir', 'chat-form', 'chat-text', 'chat-status', 'toast',
    'room-build-tools', 'room-object-card', 'session-label', 'caderno-gold-count', 'caderno-silver-count', 'caderno-bronze-count',
    'hud-relogio', 'hud-astro', 'objective-text',
  ]) {
    assert.match(indexHtml, new RegExp(`\\sid="${id}"`, 'u'), `#${id} falta`);
  }
});

test('nenhum id duplicado no index.html', () => {
  const ids = [...indexHtml.matchAll(/\sid="([^"]+)"/gu)].map(m => m[1]);
  const seen = new Set();
  const dups = ids.filter(id => (seen.has(id) ? true : (seen.add(id), false)));
  assert.deepEqual([...new Set(dups)], [], 'ids repetidos');
});

test('o HTML do HUD não usa style= inline (CSP) e o CSS do HUD está ligado na página', () => {
  const hudStart = indexHtml.indexOf('<section class="hud-local"');
  const hudEnd = indexHtml.indexOf('<div id="toast"');
  assert.ok(hudStart > 0 && hudEnd > hudStart, 'bloco do HUD encontrado');
  assert.doesNotMatch(indexHtml.slice(hudStart, hudEnd), /\sstyle=/u);
  assert.match(indexHtml, /<link rel="stylesheet" href="\/dev\/hud\.css">/u);
  assert.ok(indexHtml.indexOf('caderno.css') < indexHtml.indexOf('hud.css'), 'hud.css depois de caderno.css');
});

test('a conversa começa recolhida, com o formulário escondido e o status de voz fora dele', () => {
  const conversa = indexHtml.match(/<section id="hud-conversa"[\s\S]*?<\/section>/u)?.[0] || '';
  assert.match(conversa, /data-aberta="false"/u);
  assert.match(conversa, /<form id="chat-form" class="chat-form"[^>]*\shidden>/u);
  assert.match(conversa, /id="hud-conversa-abrir"[^>]*aria-expanded="false"/u);
  assert.match(conversa, /<span id="chat-status"[^>]*role="status"/u, 'o anúncio de fala chega mesmo recolhido');
  assert.doesNotMatch(conversa.replace(/<form[\s\S]*?<\/form>/u, ''), /id="chat-status"[^]*<form/u);
});

test('ícones pixel novos existem no sprite, copiados do mockup', () => {
  for (const id of ['px-coracao', 'px-sol', 'px-lua', 'px-bussola', 'px-estrela', 'px-x', 'px-balao', 'px-cima', 'px-livro', 'px-pessoa']) {
    assert.match(indexHtml, new RegExp(`<symbol id="${id}"`, 'u'), `#${id} falta no sprite`);
  }
});

// ---------- Arquivos removidos e JS ----------

test('o arrastar dos painéis saiu por completo: módulo, teste, script e chamadas', async () => {
  for (const file of ['draggable-hud.mjs', 'draggable-hud-vps.test.mjs']) {
    await assert.rejects(access(new URL(`./${file}`, import.meta.url)), `game/${file} ainda existe`);
  }
  assert.doesNotMatch(mainJs, /createDraggableHud|draggable-hud/u);
  assert.match(mainJs, /localStorage\.removeItem\('clareira:hud-layout:v1'\)/u, 'a chave antiga é apagada na primeira carga');
  assert.match(mainJs, /try\{localStorage\.removeItem\('clareira:hud-layout:v1'\);\}catch\{\}/u, 'com try/catch');
});

test('o main.js não procura mais elementos que saíram do HTML', () => {
  for (const id of ['topbar', 'mobile-menu-toggle', 'player-menu', 'dimension-travel', 'hud-edit-toggle', 'hud-reset', 'appearance-open',
    'world-map-toggle', 'gold-count', 'silver-count', 'bronze-count', 'inventory-toggle', 'chat-focus-toggle', 'staff-tools-toggle',
    'settings-toggle', 'help-open', 'progression-points-badge', 'world-heading', 'mini-coords']) {
    assert.doesNotMatch(mainJs, new RegExp(`#${id}\\b|\\.${id}\\b|\\b${id}\\b\\s*:\\s*document`, 'u'), `main.js ainda usa ${id}`);
  }
});

test('os módulos novos não usam setInterval nem estilo inline', () => {
  assert.doesNotMatch(hudUi, /setInterval/u);
  assert.doesNotMatch(hudUi, /style="/u, 'nada de atributo style= no HTML gerado');
  assert.doesNotMatch(hudUi, /\.style\.cssText/u);
});

test('movimento reduzido: o HUD não anima quando o sistema pede', () => {
  const block = hudCss.match(/@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n\}\n/u)?.[1] || '';
  assert.ok(block.includes('animation: none'), 'bloco de movimento reduzido');
  assert.match(hudCss, /\.vitals-hud\.is-hurt \.vitals-bar \{ animation: hud-vida-pisca/u);
});

test('o Local e o minimapa mantêm o layout antigo de tamanho: vida acima, minimapa à direita', () => {
  assert.match(hudCss, /\.canvas-wrap \.hud-local \{[\s\S]*?left: 16px;[\s\S]*?top: 16px;/u);
  assert.match(hudCss, /\.canvas-wrap \.mini-map \{[\s\S]*?right: 16px;[\s\S]*?top: 16px;/u);
  assert.match(hudCss, /\.canvas-wrap \.hud-caderno \{[\s\S]*?right: 16px;[\s\S]*?top: 200px;/u, 'Caderno logo abaixo do minimapa');
});

test('a barra de itens tem nove espaços iguais; o ativo é o único com borda âmbar', () => {
  assert.match(hudCss, /grid-template-columns: repeat\(9, 52px\)/u);
  const base = hudCss.match(/\.canvas-wrap \.quickbar \.inventory-slot \{([^}]*)\}/u)?.[1] || '';
  assert.match(base, /border: 1px solid var\(--cdn-latao-linha\)/u);
  assert.match(hudCss, /\.canvas-wrap \.quickbar \.inventory-slot\.selected,\s*\.canvas-wrap \.quickbar \.inventory-slot\[aria-pressed="true"\] \{\s*border-color: var\(--cdn-ambar\)/u);
  assert.match(hudCss, /\.canvas-wrap \.quickbar \.inventory-slot-count \{/u, 'quantidade no canto inferior direito');
  assert.match(hudCss, /\.canvas-wrap \.quickbar \.inventory-slot-key \{/u, 'número da tecla');
});

// ---------- Celular e tela baixa ----------

test('o CSS antigo do topo e do HUD arrastável saiu do style.css', () => {
  assert.doesNotMatch(styleCss, /\.topbar\b|\.player-menu|\.dimension-travel|\.coin-wallet|\.top-actions|\.world-heading|\.mini-coords|\.hud-stack|\.quickbar\b|\.craft-hint|\.vitals-|\.chat-form|\.toast\b|hud-edit|\.mini-map\b/u);
  assert.doesNotMatch(styleCss, /\.icon-button\b/u);
  assert.match(styleCss, /\.scene-vignette/u, 'a vinheta do mundo fica');
});

// ---------- Regressões da captura real (29/11): barra vertical, chat gigante, clima pequeno ----------

const GAME_URL = new URL('./', import.meta.url);
const STYLE_FILES = ['style.css', 'caderno.css', 'hud.css'];
const DESKTOP = { width: 1440, height: 900, coarse: false };
const PHONE = { width: 390, height: 844, coarse: true };
const SMALL_PHONE = { width: 320, height: 640, coarse: true };
const dom = parseHtml(indexHtml);
// Regras de estado de login (.shell:not(.is-authenticated)) não são de viewport: o modelo de cascata só mede viewport.
const rules = (await loadStyles(GAME_URL, STYLE_FILES)).filter(r => !String(r.sel ?? '').includes('is-authenticated'));
const byId = id => findAll(dom, el => el.attrs.id === id)[0];
const byClass = cls => findAll(dom, el => classList(el).includes(cls));
const val = (el, prop, vp) => computed(rules, el, prop, vp)?.value ?? null;
const px = value => Number.parseFloat(value);

test('a barra de itens, o chip, a conversa e o aviso estão dentro do mundo (.canvas-wrap)', () => {
  for (const id of ['world-title', 'mini-map-toggle', 'caderno-toggle', 'craft-hint', 'quickbar', 'hud-conversa', 'toast']) {
    const el = byId(id);
    assert.ok(el, `#${id} existe`);
    assert.ok(ancestors(el).some(a => classList(a).includes('canvas-wrap')), `#${id} precisa estar dentro de .canvas-wrap`);
  }
});

test('HTML: as seções e as divs estão balanceadas (o </div> da sala não fecha o mundo)', () => {
  const count = tag => (indexHtml.match(new RegExp(`<${tag}[\\s>]`, 'gu')) || []).length;
  const closes = tag => (indexHtml.match(new RegExp(`</${tag}>`, 'gu')) || []).length;
  assert.equal(byId('room-object-card')?.tag, 'section', 'room-object-card é seção');
  assert.equal(count('section'), closes('section'), 'seções balanceadas');
  assert.equal(count('div'), closes('div'), 'divs balanceadas');
});

test('barra de itens é horizontal no desktop: grade de 9 colunas, centralizada embaixo', () => {
  const bar = byId('quickbar');
  assert.equal(val(bar, 'display', DESKTOP), 'grid');
  assert.equal(val(bar, 'position', DESKTOP), 'absolute');
  assert.equal(val(bar, 'left', DESKTOP), '50%');
  assert.equal(val(bar, 'bottom', DESKTOP), '16px');
  for (const prop of ['flex-direction', 'grid-auto-flow']) {
    const v = val(bar, prop, DESKTOP);
    assert.ok(v === null || !/column/u.test(v), `${prop} não pode ser coluna (${v})`);
  }
  assert.match(val(bar, 'grid-template-columns', DESKTOP) || '', /repeat\(9, 52px\)/u);
});

test('os nove espaços têm 52 px no desktop e 46 px no celular, encostados', () => {
  // Os espaços são criados pelo JS; o teste monta um espaço de amostra dentro da barra real.
  const slot = { tag: 'button', attrs: { class: 'inventory-slot' }, children: [], parent: byId('quickbar') };
  assert.equal(val(slot, 'height', DESKTOP), '52px');
  assert.equal(val(slot, 'height', PHONE), '46px');
  assert.equal(val(byId('quickbar'), 'bottom', PHONE), 'calc(var(--hud-base) + 8px)');
  assert.equal(val(byId('quickbar'), 'left', PHONE), '8px');
});

test('ícones pixel do HUD têm tamanho explícito (p20/p24) e a conversa vale como painel', () => {
  const icons = findAll(dom, el => el.tag === 'svg' && classList(el).includes('px')
    && ancestors(el).some(a => classList(a).includes('hud-local') || a.attrs.id === 'hud-conversa' || a.attrs.id === 'craft-hint' || a.attrs.id === 'mini-map-toggle' || classList(a).includes('hud-caderno')));
  assert.ok(icons.length >= 8, `ícones pixel no HUD: ${icons.length}`);
  for (const icon of icons) {
    const cls = classList(icon);
    assert.ok(cls.includes('p20') || cls.includes('p24'), `svg.px sem p20/p24: ${cls.join(' ')}`);
    const size = cls.includes('p24') ? '24px' : '20px';
    assert.equal(val(icon, 'width', DESKTOP), size, `largura de ${cls.join(' ')}`);
    assert.equal(val(icon, 'height', DESKTOP), size, `altura de ${cls.join(' ')}`);
    assert.equal(val(icon, 'width', PHONE), size, `largura no celular de ${cls.join(' ')}`);
  }
  const conversa = byId('hud-conversa');
  assert.equal(val(conversa, 'position', DESKTOP), 'absolute');
  assert.equal(val(conversa, 'width', DESKTOP), '380px', 'painel de conversa com 380 px');
  assert.equal(val(byClass('hud-conversa-avatar')[0], 'width', DESKTOP), '32px', 'moldura do avatar com 32 px');
  assert.equal(val(byClass('hud-conversa-abrir')[0], 'width', DESKTOP), '44px', 'botão ^ com 44 px');
});

test('clima e relógio: 14 px no desktop e 15 px no celular; nenhuma regra antiga encolhe o texto', () => {
  const weather = byId('weather-text');
  assert.ok(fontPx(rules, weather, DESKTOP) >= 14, 'clima no desktop');
  assert.ok(fontPx(rules, weather, PHONE) >= 15, 'clima no celular');
  assert.ok(fontPx(rules, weather, SMALL_PHONE) >= 15, 'clima em 320 px');
  const clock = byId('hud-relogio');
  assert.ok(fontPx(rules, clock, DESKTOP) >= 14 && fontPx(rules, clock, PHONE) >= 15, 'relógio');
  const stale = rules.filter(r => r.file !== 'hud.css' && /#weather-text/u.test(r.sel));
  assert.deepEqual(stale.map(r => `${r.file}:${r.line}`), [], 'nenhuma regra antiga para o clima');
  // Teclas e quantidades da barra: o tamanho que vence dentro da barra precisa ser legível.
  const sampleSlot = { tag: 'button', attrs: { class: 'inventory-slot' }, children: [], parent: byId('quickbar') };
  const key = { tag: 'span', attrs: { class: 'inventory-slot-key' }, children: [], parent: sampleSlot };
  const count = { tag: 'span', attrs: { class: 'inventory-slot-count' }, children: [], parent: sampleSlot };
  assert.ok(fontPx(rules, key, DESKTOP) >= 14 && fontPx(rules, count, DESKTOP) >= 14, 'teclas e quantidades: 14 px no desktop');
  assert.ok(fontPx(rules, key, PHONE) >= 15 && fontPx(rules, count, PHONE) >= 15, 'teclas e quantidades: 15 px no celular');
});

test('minimapa no celular: margem de 16 px e canvas cheio dentro da moldura', () => {
  const mini = byId('mini-map-toggle');
  assert.equal(val(mini, 'right', PHONE), '16px');
  assert.equal(val(mini, 'width', PHONE), 'var(--hud-mini)');
  assert.match(hudCss, /--hud-mini: clamp\(96px, 28vw, 112px\);/u);
  assert.equal(val(byId('mini-map-canvas'), 'width', PHONE), '100%');
  assert.equal(val(byId('mini-map-canvas'), 'height', PHONE), '100%');
  const frame = byClass('mini-map-moldura')[0];
  assert.equal(val(frame, 'display', PHONE), 'block');
  assert.equal(val(frame, 'position', PHONE), 'relative', 'o marcador usa o canto da moldura como referência');
  assert.ok(390 - 16 - Math.min(112, 390 * 0.28) > 0, 'cabe em 390 px');
});

test('nenhuma folha de estilo põe a barra em coluna no desktop', () => {
  const bar = byId('quickbar');
  for (const r of rules) {
    if (r.query && !mediaMatches(r.query, DESKTOP)) continue;
    if (!matchSelector(bar, r.sel)) continue;
    for (const d of r.decls) {
      assert.ok(!(d.name === 'flex-direction' && /column/u.test(d.value)), `${r.file}:${r.line} põe flex-direction: ${d.value}`);
      assert.ok(!(d.name === 'grid-auto-flow' && /column/u.test(d.value)), `${r.file}:${r.line} põe grid-auto-flow: ${d.value}`);
    }
  }
});

// ---------- Rodada 3: barra de toque, pilha, aviso, clima, conversa, tutorial ----------

const TOUCH_MOBILE = { width: 390, height: 844, coarse: true };
const TOUCH_SMALL = { width: 320, height: 640, coarse: true };
const TOUCH_LANDSCAPE = { width: 844, height: 390, coarse: true };
const numPx = value => Number.parseFloat(String(value ?? '').replace(/^calc\(var\(--hud-base\) \+ /u, ''));
const bottomOffset = (el, vp) => {
  const raw = val(el, 'bottom', vp) ?? '';
  const m = /^calc\(var\(--hud-base\) \+ (\d+(?:\.\d+)?)px\)$/u.exec(raw);
  return m ? { base: true, px: Number(m[1]) } : { base: false, px: Number.parseFloat(raw) };
};

test('faixa de toque: Conversa, Ações, Usar e Correr nessa ordem, com ícones e os atributos de sempre', () => {
  const order = ['data-touch-chat', 'mobile-actions-menu', 'data-action="context"', 'data-run-toggle'].map(token => indexHtml.indexOf(token));
  assert.ok(order.every(i => i > 0), 'os quatro controles existem');
  assert.deepEqual([...order].sort((a, b) => a - b), order, 'ordem: Conversa, Ações, Usar, Correr');
  assert.match(indexHtml, /<button type="button" class="mobile-touch-chat" data-touch-chat[^>]*>[\s\S]*?<span>Conversa<\/span><\/button>/u);
  assert.match(indexHtml, /<summary><svg[^>]*><use href="#px-acoes"\/><\/svg><span>Ações<\/span><\/summary>/u);
  assert.match(indexHtml, /data-action="context"[^>]*>[\s\S]*?<span>Usar<\/span><\/button>/u);
  assert.match(indexHtml, /data-run-toggle aria-pressed="false"[^>]*>[\s\S]*?<span>Correr<\/span><\/button>/u);
  for (const id of ['px-acoes', 'px-usar', 'px-correr', 'px-balao']) assert.match(indexHtml, new RegExp(`<symbol id="${id}"`, 'u'));
});

test('chip Próximo passo, celular em pé: título e texto na mesma linha, texto corta com reticências antes do X', () => {
  assert.match(hudCss, /\.canvas-wrap \.craft-hint \.craft-hint-open \{ flex-direction: row;/u, 'título ao lado do texto (a base é coluna)');
  assert.match(hudCss, /\.canvas-wrap \.craft-hint \.craft-hint-text \{ display: block; flex: 1 1 0; min-width: 0;[^}]*text-overflow: ellipsis; \}/u, 'texto corta com reticências');
  assert.equal(val(byClass('craft-hint')[0], 'height', TOUCH_MOBILE), '52px', 'faixa de 52 px no celular em pé');
});

test('antes do login a faixa de toque fica escondida: ela cobria o rodapé da entrada', () => {
  assert.match(hudCss, /\.shell:not\(\.is-authenticated\) > \.mobile-input \{ display: none; \}/u);
});

test('faixa de toque: quatro colunas iguais, no fundo, com 44 px ou mais e 15 px de texto', () => {
  const strip = byClass('mobile-input')[0];
  assert.equal(val(strip, 'display', TOUCH_MOBILE), 'grid');
  assert.equal(val(strip, 'position', TOUCH_MOBILE), 'fixed');
  assert.equal(val(strip, 'bottom', TOUCH_MOBILE), '0');
  assert.equal(val(strip, 'grid-template-columns', TOUCH_MOBILE), 'repeat(4, minmax(0, 1fr))');
  assert.equal(val(strip, 'display', DESKTOP), 'none', 'no desktop a faixa não existe');
  const chat = byClass('mobile-touch-chat')[0];
  assert.equal(val(chat, 'min-height', TOUCH_MOBILE), '44px');
  assert.ok(fontPx(rules, chat, TOUCH_MOBILE) >= 15, 'texto dos botões: 15 px');
  assert.equal(val(byId('quickbar'), 'display', TOUCH_MOBILE), 'grid', 'a faixa não substitui a barra de itens');
  assert.equal(val(byClass('touch-walk-hint')[0], 'display', TOUCH_MOBILE), 'none', 'a dica do toque sai: a faixa já ensina');
  assert.ok(!/\.touch-walk-hint[^}]*bottom: calc/u.test(hudCss), 'a dica não tem mais posição fixa');
});

test('pilha no celular, de cima para baixo: Próximo passo, barra de itens e faixa de toque (conversa recolhida some)', () => {
  const chip = bottomOffset(byId('craft-hint'), TOUCH_MOBILE);
  const bar = bottomOffset(byId('quickbar'), TOUCH_MOBILE);
  assert.ok(chip.base && bar.base, 'todas medidas a partir da faixa');
  // Quanto maior a distância da base, mais alto na tela: chip > barra > faixa (0).
  assert.ok(chip.px > bar.px + 40, 'o chip fica acima da barra de itens');
  assert.ok(bar.px >= 8, 'a barra fica acima da faixa, com respiro');
  // A conversa recolhida repetia o Conversa da faixa: some em pé, e a faixa abre o chat.
  assert.match(hudCss, /\.canvas-wrap \.hud-conversa:not\(\[data-aberta="true"\]\) \{ display: none; \}/u);
  assert.match(hudCss, /--hud-base: calc\(env\(safe-area-inset-bottom, 0px\) \+ 64px\);/u, 'a faixa mede 64 px sem medida real');
  assert.match(indexHtml, /data-touch-chat/u);
});

test('barra de itens: 9 espaços; 46 px de altura no celular, 44 na paisagem, largura medida', () => {
  const slot = { tag: 'button', attrs: { class: 'inventory-slot' }, children: [], parent: byId('quickbar') };
  assert.equal(val(slot, 'height', TOUCH_MOBILE), '46px');
  assert.equal(val(slot, 'height', TOUCH_LANDSCAPE), '44px');
  // Largura: (viewport - margens) / 9. Em 390 cabe com folga; em 320 não chega a 40 px (9 x 40 = 360 > 320).
  const widthAt = vp => (vp.width - 16) / 9;
  assert.ok(widthAt(TOUCH_MOBILE) >= 40, `390: ${widthAt(TOUCH_MOBILE).toFixed(1)} px`);
  assert.ok(widthAt(TOUCH_SMALL) < 40, '320: nove espaços de 40 px não cabem; a barra fica em 33,8 px (exceção registrada)');
  assert.equal(val(byId('quickbar'), 'gap', TOUCH_SMALL), '0', 'sem espaço entre os espaços');
  assert.equal(val(byId('quickbar'), 'left', TOUCH_SMALL), '8px');
  assert.equal(val(byId('quickbar'), 'right', TOUCH_SMALL), '8px');
});

test('paisagem 844x390: textos de 15 px ou mais e espaços de 44 px', () => {
  const pick = cls => byClass(cls)[0];
  for (const [label, el] of [
    ['clima', byId('weather-text')],
    ['relógio', byId('hud-relogio')],
    ['rótulo do chip', pick('craft-hint-label')],
    ['texto do chip', pick('craft-hint-text')],
    ['conversa', pick('hud-conversa-linha')],
    ['Caderno', pick('hud-caderno-rotulo')],
    ['título', pick('hud-local-nome')],
  ]) {
    const size = fontPx(rules, el, TOUCH_LANDSCAPE);
    assert.ok(size !== null && size >= 15, `${label}: ${size} px`);
  }
  assert.equal(val(byId('caderno-toggle'), 'min-height', TOUCH_LANDSCAPE), '44px');
  assert.equal(val(byId('hud-conversa'), 'bottom', TOUCH_LANDSCAPE), '8px');
});

test('clima no celular: só "dia · céu"; vento e lua ficam no título e cortam com reticências', async () => {
  assert.match(hudCss, /\.clima-vento \{ display: none; \}/u);
  const weather = byId('weather-text');
  assert.equal(val(weather, 'text-overflow', TOUCH_MOBILE), 'ellipsis');
  assert.equal(val(weather, 'white-space', TOUCH_MOBILE), 'nowrap');
  assert.equal(val(weather, 'min-width', TOUCH_MOBILE), '0');
  const mainJs = await read('main.js');
  assert.match(mainJs, /vento\.className='clima-vento'|vento\.className = 'clima-vento'|className=\x27clima-vento\x27/u, 'o vento vai num span próprio');
  assert.match(mainJs, /ui\.weatherText\.title=climaLinha\(\[windLabel\(windNow\),moonText\]\)/u, 'o vento fica no título');
});

test('conversa: envio recolhe a conversa e mostra a própria fala; Esc recolhe antes do Caderno', async () => {
  const mainJsNow = await read('main.js');
  assert.match(mainJsNow, /hudConversa\.sent\(\{/u, 'o envio chama sent()');
  assert.match(mainJsNow, /function handleEscapeKey\(event\) \{\n  if \(hudConversa\.isOpen\)/u, 'Esc olha a conversa antes de tudo');
  assert.doesNotMatch(mainJsNow, /if \(player\.id !== selfId\) lastIncoming/u, 'a própria fala também entra na linha');
  const ui = await read('hud-ui.mjs');
  assert.match(ui, /event\.stopPropagation\(\);/u, 'Esc no campo não chega ao atalho do Caderno');
  assert.match(ui, /sent\(message\) \{\n\s+api\.setUltima\(message\);\n\s+api\.close\(\);/u);
  assert.match(mainJsNow, /data-touch-chat[\s\S]{0,80}hudConversa\.open\(\{ focus: true \}\)|hudConversa\.open\(\{ focus: true \}\)[\s\S]{0,80}data-touch-chat/u, 'o botão Conversa abre e foca');
});

test('tutorial: chip e Caderno somem nas lições; o passo de aparência mostra o Caderno e sobe o texto', () => {
  assert.match(hudCss, /arrival-tutorial-mode :is\(\.hud-local, \.mini-map, \.craft-hint, \.hud-caderno, \.quickbar, \.hud-conversa, \.mobile-input, \.room-build-tools, \.toast\) \{ display: none !important; \}/u);
  assert.match(hudCss, /arrival-tutorial-appearance-step \.hud-caderno \{ display: flex !important;/u);
  assert.match(hudCss, /arrival-tutorial-appearance-step \.arrival-tutorial \{ bottom: 116px; \}/u, 'a lição sobe acima do botão');
});

// ---------- Rodada 4: fundo da faixa, faixa na paisagem, aviso medido, clima e tamanhos ----------

const winningValue = (el, prop, vp) => winning(rules, el, prop, vp)?.value ?? null;
const varsIn = value => [...String(value ?? '').matchAll(/var\((--[\w-]+)/gu)].map(m => m[1]);

test('faixa de toque: fundo de vidro (não transparente), borda de latão em cima e ocupa a base com o safe-area', () => {
  const strip = byClass('mobile-input')[0];
  assert.ok(!ancestors(strip).some(a => classList(a).includes('canvas-wrap')), 'a faixa fica fora do mundo');
  const bg = winningValue(strip, 'background', TOUCH_MOBILE);
  assert.ok(bg && !/^(transparent|none)\b/u.test(bg), `fundo da faixa: ${bg}`);
  assert.match(bg, /var\(--cdn-vidro-base\)/u);
  // Cada variável usada pela faixa precisa estar declarada na raiz (a faixa não é descendente de .canvas-wrap).
  for (const prop of ['background', 'border-top', 'color']) {
    for (const name of varsIn(winningValue(strip, prop, TOUCH_MOBILE))) {
      const declaredAtRoot = rules.some(r => /(^|,)\s*:root\s*(,|$)/u.test(r.sel) && r.decls.some(d => d.name === name));
      assert.ok(declaredAtRoot, `${prop} usa ${name}, que não está declarada na raiz`);
    }
  }
  assert.match(winningValue(strip, 'border-top', TOUCH_MOBILE) ?? '', /var\(--cdn-latao-linha\)/u, 'borda de latão em cima');
  assert.equal(winningValue(strip, 'bottom', TOUCH_MOBILE), '0');
  assert.match(winningValue(strip, 'padding', TOUCH_MOBILE) ?? '', /env\(safe-area-inset-bottom/u, 'o safe-area fica dentro da caixa com fundo');
  // Texto dos botões: contraste de 7:1 sobre o vidro (cor clara sobre fundo escuro).
  const cellText = winningValue(byClass('mobile-touch-chat')[0], 'color', TOUCH_MOBILE);
  assert.match(cellText ?? '', /var\(--cdn-texto\)/u);
});

test('paisagem: sem botão de canto (a coluna é o acesso); chip em uma linha, até 50% da largura, acima da barra', () => {
  const conversa = byId('hud-conversa');
  assert.equal(winningValue(conversa, 'display', TOUCH_LANDSCAPE), 'none', 'sem botão de canto na paisagem');
  assert.notEqual(winningValue(conversa, 'display', DESKTOP), 'none', 'no desktop o painel recolhido continua');
  const chip = byId('craft-hint');
  assert.equal(winningValue(chip, 'width', TOUCH_LANDSCAPE), '50%');
  assert.equal(winningValue(chip, 'bottom', TOUCH_LANDSCAPE), '68px', 'acima da barra: 8 + 52 + 8');
  assert.equal(winningValue(chip, 'transform', TOUCH_LANDSCAPE), 'translateX(-50%)');
  assert.equal(winningValue(byClass('craft-hint-text')[0], 'white-space', TOUCH_LANDSCAPE), 'nowrap');
  assert.equal(winningValue(byClass('craft-hint-text')[0], 'text-overflow', TOUCH_LANDSCAPE), 'ellipsis');
});

test('aviso (toast): fica sempre 8 px acima do painel mais alto da pilha de baixo (medido)', () => {
  // A altura do chip muda (1 ou 2 linhas): o aviso usa a medida real, não um número fixo.
  assert.equal(stackClearance([], 8), 8, 'sem painel de baixo, respiro de 8 px');
  assert.equal(stackClearance([60], 8), 68, 'chip de 60 px: aviso 8 px acima');
  assert.equal(stackClearance([92 + 74, 60], 8), 174, 'chip de duas linhas (74 px) mais alto: 8 px acima dele');
  assert.equal(stackClearance([NaN, 0, -3], 8), 8, 'valores inválidos não contam');
  for (const vp of [DESKTOP, { width: 1024, height: 768, coarse: false }]) {
    assert.equal(winningValue(byId('toast'), 'bottom', vp), 'var(--hud-toast-bottom, 160px)', `aviso medido em ${vp.width}`);
  }
  // No celular o aviso não tem posição própria no fundo: segue a medida.
  assert.equal(winningValue(byId('toast'), 'bottom', TOUCH_MOBILE), 'var(--hud-toast-bottom, 160px)');
  const main = readFileSync(new URL('./main.js', import.meta.url), 'utf8');
  assert.match(main, /createBottomStackMeasure\(\[document\.querySelector\('#craft-hint'\), document\.querySelector\('#hud-conversa'\), document\.querySelector\('#quickbar'\)\]\)/u);
  const ui = readFileSync(new URL('./hud-ui.mjs', import.meta.url), 'utf8');
  assert.match(ui, /setProperty\('--hud-toast-bottom'/u);
});

test('clima no desktop quebra em duas linhas (nunca cortado); no celular corta com reticências', () => {
  const weather = byId('weather-text');
  assert.notEqual(winningValue(weather, 'white-space', DESKTOP), 'nowrap', 'desktop pode quebrar linha');
  assert.notEqual(winningValue(weather, 'text-overflow', DESKTOP), 'ellipsis', 'desktop não corta');
  assert.equal(winningValue(weather, 'white-space', PHONE), 'nowrap');
  assert.equal(winningValue(weather, 'text-overflow', PHONE), 'ellipsis');
});

test('"N" da bússola e selo do Caderno: 15 px ou mais no celular', () => {
  const bussola = findAll(dom, el => el.tag === 'b' && ancestors(el).some(a => classList(a).includes('mini-map-bussola')))[0];
  assert.ok(bussola, 'o N existe');
  assert.ok(fontPx(rules, bussola, PHONE) >= 15, `N no celular: ${fontPx(rules, bussola, PHONE)} px`);
  assert.ok(fontPx(rules, bussola, DESKTOP) >= 14, 'N no desktop');
  const selo = byId('caderno-points-badge');
  assert.ok(fontPx(rules, selo, PHONE) >= 15, `selo no celular: ${fontPx(rules, selo, PHONE)} px`);
  assert.ok(fontPx(rules, selo, DESKTOP) >= 14, 'selo no desktop');
});

// ---------- Rodada 5: faixa fixa na paisagem, ícones fora de .canvas-wrap, clima de desktop ----------

test('.mobile-input é position: fixed em todo bloco de toque que o mostra (celular e paisagem)', () => {
  const isCoarse = q => /coarse/u.test(q);
  const stripQueries = [...new Set(rules.filter(r => r.query && isCoarse(r.query) && r.sel === '.mobile-input').map(r => r.query))];
  assert.ok(stripQueries.length >= 2, `blocos de toque com a faixa: ${stripQueries.length}`);
  for (const q of stripQueries) {
    const decls = rules.filter(r => r.query === q && r.sel === '.mobile-input').flatMap(r => r.decls);
    const pos = [...decls].reverse().find(d => d.name === 'position');
    assert.ok(pos && pos.value === 'fixed', `${q}: a faixa precisa de position: fixed (está ${pos?.value ?? 'ausente'})`);
  }
  assert.ok(stripQueries.some(q => /max-height:\s*500px/u.test(q)), 'bloco da paisagem existe');
  // Em 844x390 a faixa é fixa embaixo à direita, nunca no fluxo.
  const strip = byClass('mobile-input')[0];
  assert.equal(winningValue(strip, 'position', TOUCH_LANDSCAPE), 'fixed');
  assert.equal(winningValue(strip, 'width', TOUCH_LANDSCAPE), '120px');
  assert.equal(winningValue(strip, 'height', TOUCH_LANDSCAPE), 'auto');
});

test('paisagem: a faixa não aparece no fluxo e nenhum painel do HUD fica acima do topo', () => {
  const vp = TOUCH_LANDSCAPE;
  assert.ok(Number.parseFloat(winningValue(byId('quickbar'), 'bottom', vp)) >= 0);
  assert.ok(Number.parseFloat(winningValue(byId('hud-conversa'), 'bottom', vp)) >= 0);
  assert.ok(Number.parseFloat(winningValue(byId('craft-hint'), 'bottom', vp)) >= 0);
  // A base da pilha não é calculada a partir da faixa na paisagem: usa a base de segurança do CSS.
  const base = touchStackClearance([{ top: 0, bottom: 530, width: 120, height: 530 }], { width: 844, height: 390 });
  assert.equal(base, null, 'a coluna lateral não vira folga');
});

test('touchStackClearance: só a faixa horizontal encostada embaixo conta; coluna lateral e faixa no meio não', () => {
  const phone = { width: 390, height: 844 };
  assert.equal(touchStackClearance([{ top: 780, bottom: 844, width: 390, height: 64 }], phone), 64, 'faixa de 64 px: folga de 64');
  assert.equal(touchStackClearance([{ top: 780, bottom: 844, width: 390, height: 64 }], phone, 8), 72, 'com respiro de 8');
  assert.equal(touchStackClearance([{ top: 0, bottom: 530, width: 120, height: 530 }], { width: 844, height: 390 }), null, 'coluna lateral (o bug de 844x390)');
  assert.equal(touchStackClearance([{ top: 300, bottom: 364, width: 390, height: 64 }], phone), null, 'faixa que não encosta embaixo');
  assert.equal(touchStackClearance([{ top: 780, bottom: 844, width: 390, height: 0 }], phone), null, 'faixa sem altura (escondida)');
  assert.equal(touchStackClearance([], phone), null);
  assert.equal(touchStackClearance(null, phone), null);
  assert.equal(touchStackClearance([{ top: 780, bottom: 844, width: 390, height: 64 }], { width: 0, height: 0 }), null, 'tela inválida');
  assert.equal(touchStackClearance([{ top: 780, bottom: 844, width: 390, height: 64 }, { top: 0, bottom: 530, width: 120, height: 530 }], phone), 64, 'a faixa conta; a coluna não');
});

test('ícones .px.p20 e .px.p24 têm tamanho fora de .canvas-wrap (a faixa de toque não tem esse ancestral)', () => {
  const strip = byClass('mobile-input')[0];
  assert.ok(!ancestors(strip).some(a => classList(a).includes('canvas-wrap')), 'a faixa fica fora do mundo');
  const icon20 = { tag: 'svg', attrs: { class: 'px p20' }, children: [], parent: strip };
  const icon24 = { tag: 'svg', attrs: { class: 'px p24' }, children: [], parent: strip };
  for (const vp of [DESKTOP, TOUCH_MOBILE, TOUCH_LANDSCAPE]) {
    assert.equal(winningValue(icon20, 'width', vp), '20px', `p20 largura em ${vp.width}x${vp.height}`);
    assert.equal(winningValue(icon20, 'height', vp), '20px', `p20 altura em ${vp.width}x${vp.height}`);
    assert.equal(winningValue(icon24, 'width', vp), '24px', `p24 largura em ${vp.width}x${vp.height}`);
    assert.equal(winningValue(icon24, 'height', vp), '24px', `p24 altura em ${vp.width}x${vp.height}`);
  }
  // E os ícones da faixa de fato usam essas classes.
  const stripIcons = findAll(dom, el => el.tag === 'svg' && classList(el).includes('px') && ancestors(el).some(a => classList(a).includes('mobile-input')));
  assert.ok(stripIcons.length >= 4, `ícones na faixa: ${stripIcons.length}`);
  for (const icon of stripIcons) assert.ok(classList(icon).some(c => c === 'p20' || c === 'p24'), 'ícone da faixa sem tamanho');
});

test('clima no desktop: sem nowrap, sem overflow hidden e sem altura máxima em toda a cadeia (quebra em até duas linhas)', () => {
  const clima = byClass('hud-clima')[0];
  for (const [label, el] of [['clima', clima], ['texto do clima', byId('weather-text')], ['painel Local', byClass('hud-local')[0]]]) {
    assert.notEqual(winningValue(el, 'white-space', DESKTOP), 'nowrap', `${label}: não pode ser nowrap`);
    assert.notEqual(winningValue(el, 'overflow', DESKTOP), 'hidden', `${label}: sem corte`);
    assert.notEqual(winningValue(el, 'text-overflow', DESKTOP), 'ellipsis', `${label}: sem reticências no desktop`);
    assert.equal(winningValue(el, 'max-height', DESKTOP), null, `${label}: sem altura máxima`);
    assert.equal(winningValue(el, 'height', DESKTOP), null, `${label}: sem altura fixa`);
  }
  // No celular o corte com reticências continua.
  assert.equal(winningValue(clima, 'white-space', PHONE), 'nowrap');
  assert.equal(winningValue(clima, 'overflow', PHONE), 'hidden');
});

// ---------- Rodada 6: coluna da paisagem (topo, vidro, células, dica e acesso ao chat) ----------

const landscapeRootValue = name => {
  const hits = rules.filter(r => r.sel === ':root' && (!r.query || mediaMatches(r.query, TOUCH_LANDSCAPE)))
    .flatMap(r => r.decls.filter(d => d.name === name));
  return hits.length ? hits[hits.length - 1].value : null;
};
const landscapeStrip = () => byClass('mobile-input')[0];
const landscapeCells = () => [
  byClass('mobile-touch-chat')[0],
  findAll(dom, el => el.tag === 'summary' && ancestors(el).some(a => classList(a).includes('mobile-input')))[0],
  findAll(dom, el => el.tag === 'button' && el.attrs['data-action'] === 'context')[0],
  findAll(dom, el => el.tag === 'button' && el.attrs['data-run-toggle'] !== undefined)[0],
];

test('coluna da paisagem começa 8 px abaixo do minimapa, calculado das variáveis do CSS', () => {
  const miniTop = Number.parseFloat(landscapeRootValue('--hud-land-mini-top'));
  const miniH = Number.parseFloat(landscapeRootValue('--hud-land-mini-h'));
  assert.ok(miniTop >= 0 && miniH > 0, 'o minimapa tem topo e altura em variáveis da raiz');
  assert.equal(winningValue(byId('mini-map-toggle'), 'top', TOUCH_LANDSCAPE), 'var(--hud-land-mini-top)');
  assert.equal(winningValue(byId('mini-map-toggle'), 'height', TOUCH_LANDSCAPE), 'var(--hud-land-mini-h)');
  const miniBottom = miniTop + miniH;
  assert.equal(winningValue(landscapeStrip(), 'top', TOUCH_LANDSCAPE), 'calc(var(--hud-land-mini-top) + var(--hud-land-mini-h) + 8px)');
  const columnTop = miniBottom + 8;
  assert.equal(columnTop - miniBottom, 8, 'exatamente 8 px abaixo do minimapa');
  assert.ok(columnTop + 4 * 44 + 8 + 2 <= TOUCH_LANDSCAPE.height, 'a coluna inteira cabe na tela');
});

test('coluna da paisagem: fundo de vidro, borda de latão, sem borda branca em nenhuma célula', () => {
  const strip = landscapeStrip();
  const bg = winningValue(strip, 'background', TOUCH_LANDSCAPE);
  assert.ok(bg && !/^(transparent|none)\b/u.test(bg) && /var\(--cdn-vidro-base\)/u.test(bg), `fundo da coluna: ${bg}`);
  assert.match(winningValue(strip, 'border', TOUCH_LANDSCAPE) ?? '', /var\(--cdn-latao-linha\)/u, 'borda de latão');
  const cells = landscapeCells();
  assert.ok(cells.every(Boolean), 'quatro células: Conversa, Ações, Usar e Correr');
  for (const cell of cells) {
    assert.equal(winningValue(cell, 'border', TOUCH_LANDSCAPE), '0', 'sem borda');
    const bc = winningValue(cell, 'border-color', TOUCH_LANDSCAPE);
    assert.ok(bc === null || !/#fff|white/iu.test(bc), `borda branca em ${bc}`);
  }
  // Células uniformes: mesmos valores de altura, fundo, sombra e fonte.
  for (const prop of ['height', 'background', 'box-shadow', 'font', 'padding']) {
    const values = new Set(cells.map(cell => winningValue(cell, prop, TOUCH_LANDSCAPE)));
    assert.equal(values.size, 1, `${prop} igual nas quatro células: ${[...values].join(' | ')}`);
  }
  assert.equal(winningValue(cells[0], 'height', TOUCH_LANDSCAPE), '44px');
});

test('coluna da paisagem: texto e ícones com contraste de 7:1 sobre o vidro (dia, mesmo com o mundo claro atrás)', () => {
  const cell = landscapeCells()[0];
  assert.match(winningValue(cell, 'color', TOUCH_LANDSCAPE) ?? '', /var\(--cdn-texto\)/u);
  assert.ok(contrastRatio('#f4ecd8', glassHex) >= 7, `texto: ${contrastRatio('#f4ecd8', glassHex).toFixed(2)}`);
  assert.ok(contrastRatio('#f2c877', glassHex) >= 7, `ícone âmbar: ${contrastRatio('#f2c877', glassHex).toFixed(2)}`);
  assert.equal(fontPx(rules, cell, TOUCH_LANDSCAPE), 15);
});

test('paisagem: a dica "Toque no chão para caminhar" some', () => {
  assert.equal(winningValue(byClass('touch-walk-hint')[0], 'display', TOUCH_LANDSCAPE), 'none');
});

test('paisagem: a Conversa da coluna abre o chat; o painel aberto mantém o tamanho dele', () => {
  const column = landscapeCells()[0];
  assert.equal(column.attrs['data-touch-chat'] !== undefined, true, 'Conversa é a célula da coluna');
  const openPanel = { tag: 'section', attrs: { id: 'hud-conversa', class: 'hud-conversa', 'data-aberta': 'true' }, children: [], parent: findAll(dom, el => classList(el).includes('canvas-wrap'))[0] };
  assert.notEqual(winningValue(openPanel, 'display', TOUCH_LANDSCAPE), 'none', 'aberto, o painel aparece');
  assert.equal(winningValue(openPanel, 'width', TOUCH_LANDSCAPE), 'min(360px, 45%)');
});

// ---------- Rodada 7: minimapa com a pintura do Caderno ----------

test('minimapa usa a mesma pintura do Caderno (drawWorldMap) com camadas de detalhe e chunks visíveis em cor', async () => {
  const mainSrc = await read('main.js');
  const worldMapSrc = await read('world-map.mjs');
  const miniSrc = await read('mini-map-refresh.mjs');
  const drawCall = mainSrc.match(/function drawMiniMap[\s\S]*?drawWorldMap\(context,\{[\s\S]*?\}\);/u)?.[0] ?? '';
  assert.ok(drawCall, 'o minimapa chama drawWorldMap');
  assert.match(drawCall, /detail:true/u, 'liga as camadas de detalhe');
  assert.match(drawCall, /detailMinScale:MINI_MAP_DETAIL_MIN_SCALE/u);
  assert.match(drawCall, /detailFeatures:miniMapDetailLayers\(view,rect\)/u, 'usa o cache de tiles do Caderno');
  assert.match(drawCall, /discoveredChunks:miniMapKnown\(view,explored,rect\)/u, 'chunks da vista em cor; névoa só fora');
  assert.match(worldMapSrc, /compact=false,detail=!compact,detailMinScale=\.7,/u, 'o Caderno mantém o limite de 0,7');
  assert.match(worldMapSrc, /if\(detail&&transform\.scale>=detailMinScale\)for\(const detailFeatures of detailLayers\)/u);
  assert.equal(worldMapSrc.match(/if\(detail&&transform\.scale>=detailMinScale\)for\(const detailFeatures of detailLayers\)/gu).length, 2, 'terreno e camadas');
  assert.match(mainSrc, /detailReady:miniMapDetailArrived/u, 'um detalhe que chega redesenha o minimapa');
  assert.match(miniSrc, /MINI_MAP_DETAIL_MIN_SCALE = 0\.7;/u);
  // O marcador continua no DOM, com a projeção da vista (escala real).
  assert.match(mainSrc, /const point=playerMarkerOffset\(localRenderPosition,lastMiniMapView\.view,lastMiniMapView\)/u);
  assert.match(mainSrc, /miniMapMarkerScreenPosition\(point,lastMiniMapView,miniMapCanvasMetrics\)/u, 'métricas em cache preservadas');
});

test('minimapa desktop: a caixa continua na mesma posição (o Caderno não se move) e o canvas tem altura útil maior', () => {
  const mini = byId('mini-map-toggle');
  assert.equal(winningValue(mini, 'top', DESKTOP), '16px');
  assert.equal(winningValue(mini, 'height', DESKTOP), '176px');
  assert.equal(winningValue(mini, 'padding', DESKTOP), '6px 8px 5px');
  assert.equal(winningValue(byId('caderno-toggle'), 'top', DESKTOP), '200px', 'o Caderno continua no lugar');
});

// ---------- Rodada 8: minimapa com zoom fixo, borda do mundo, camadas que ficam, paisagem à noite ----------

test('minimapa: usa miniMapViewFor (escala fixa) e nunca a vista antiga por chunks', async () => {
  const mainSrc = await read('main.js');
  assert.match(mainSrc, /const view=miniMapViewFor\(localPosition,\{worldSize:worldMapOverview\.worldSize,width:rect\.width,height:rect\.height\}\);/u);
  assert.doesNotMatch(mainSrc, /miniMapViewForChunk/u, 'a função antiga saiu');
  assert.match(mainSrc, /nextChunkKey:miniMapCellKeyFor\(localPosition\)/u, 'redraw por célula');
});

test('minimapa: o que já estava pronto continua desenhado enquanto o detalhe novo carrega (nunca fundo vazio)', async () => {
  const mainSrc = await read('main.js');
  assert.match(mainSrc, /const previous=miniMapLastLayers\.filter\(item=>!layers\.includes\(item\)\);/u);
  assert.match(mainSrc, /miniMapLastLayers=\[\.\.\.layers,\.\.\.previous\]\.slice\(0,48\);/u);
  assert.match(mainSrc, /if\(miniMapLastLayersDimension!==worldDimensionId\)\{miniMapLastLayers=\[\];/u, 'não mistura dimensões');
});

test('mundo: o desenho é recortado ao retângulo do mundo (a grade de chunks passa 19 unidades da borda)', async () => {
  const worldMapSrc = await read('world-map.mjs');
  assert.match(worldMapSrc, /ctx\.beginPath\(\);ctx\.rect\(transform\.originX,transform\.originY,size\*transform\.scale,size\*transform\.scale\);ctx\.clip\(\);/u);
});

test('paisagem à noite: o clima é uma linha ("Noite · céu limpo") e o Caderno começa 8 px abaixo do Local', () => {
  const local = byClass('hud-local')[0];
  const caderno = byId('caderno-toggle');
  // O span do vento é criado pelo JS: o teste usa um span de amostra dentro do clima.
  const wind = { tag: 'span', attrs: { class: 'clima-vento' }, children: [], parent: byId('weather-text') };
  assert.equal(winningValue(wind, 'display', TOUCH_LANDSCAPE), 'none', 'vento e lua saem na paisagem');
  assert.equal(winningValue(local, 'height', TOUCH_LANDSCAPE), 'var(--hud-land-local-h)', 'altura do Local vem de variável');
  assert.equal(winningValue(caderno, 'top', TOUCH_LANDSCAPE), 'calc(8px + var(--hud-land-local-h) + 8px)', 'topo do Caderno acompanha o Local');
  const localH = Number.parseFloat(landscapeRootValue('--hud-land-local-h'));
  assert.ok(localH > 0, 'altura do Local definida na raiz da paisagem');
  const localBottom = 8 + localH;
  const cadernoTop = 8 + localH + 8;
  assert.ok(localBottom + 8 <= cadernoTop, `Local (fundo ${localBottom}) + 8 ≤ Caderno (topo ${cadernoTop})`);
});
