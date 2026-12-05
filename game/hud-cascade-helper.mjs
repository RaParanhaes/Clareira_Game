// Auxiliar dos testes do HUD: um parser de HTML e um cálculo de cascata aproximado, sem navegador
// e sem dependências. Lê index.html e as folhas de estilo do jogo e responde "qual declaração ganha
// neste elemento neste tamanho de tela". Cobre seletores compostos, descendentes, filhos e @media;
// pseudo-classes de estado (hover, focus…) não casam. Serve para os testes de regressão do HUD.
import { readFile } from 'node:fs/promises';

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr', 'use', 'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon']);

// Árvore do HTML. Uma tag de fechamento fecha o ancestral mais próximo de mesmo nome, como o
// analisador do navegador faz com </div> quando há um elemento aberto por dentro.
export function parseHtml(src) {
  const root = { tag: '#root', attrs: {}, children: [], parent: null };
  let current = root;
  const re = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][\w:-]*)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>|([^<]+)/g;
  let match;
  while ((match = re.exec(src))) {
    if (match[0].startsWith('<!--') || match[5] !== undefined) continue;
    const [, closing, rawTag, attrText, selfClosing] = match;
    const tag = rawTag.toLowerCase();
    if (closing) {
      let node = current;
      while (node && node.tag !== tag) node = node.parent;
      if (node) current = node.parent;
      continue;
    }
    const attrs = {};
    for (const a of attrText.matchAll(/([\w:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) attrs[a[1].toLowerCase()] = a[2] ?? a[3] ?? a[4] ?? '';
    const el = { tag, attrs, children: [], parent: current };
    current.children.push(el);
    if (!VOID.has(tag) && !selfClosing && !/\/\s*$/.test(attrText)) current = el;
  }
  return root;
}

export function* walk(node) {
  for (const child of node.children) {
    yield child;
    yield* walk(child);
  }
}

// Separa um bloco CSS em regras de nível superior (com @media aninhado), preservando o texto.
export function splitRules(src, start = 0, end = src.length) {
  const out = [];
  let i = start;
  let segStart = start;
  while (i < end) {
    const c = src[i];
    if (c === '/' && src[i + 1] === '*') { const j = src.indexOf('*/', i + 2); i = j < 0 ? end : j + 2; continue; }
    if (c === '"' || c === "'") { i++; while (i < end && src[i] !== c) { if (src[i] === '\\') i++; i++; } i++; continue; }
    if (c === '{') {
      const prelude = src.slice(segStart, i);
      let depth = 1;
      let j = i + 1;
      while (j < end && depth > 0) {
        const d = src[j];
        if (d === '/' && src[j + 1] === '*') { const k = src.indexOf('*/', j + 2); j = k < 0 ? end : k + 2; continue; }
        if (d === '"' || d === "'") { j++; while (j < end && src[j] !== d) { if (src[j] === '\\') j++; j++; } j++; continue; }
        if (d === '{') depth++; else if (d === '}') depth--;
        j++;
      }
      const block = { prelude, start: segStart, bodyStart: i + 1, bodyEnd: j - 1, end: j };
      const bare = prelude.replace(/^(\s*\/\*[\s\S]*?\*\/)*\s*/u, '');
      if (bare.startsWith('@media') || bare.startsWith('@supports')) block.children = splitRules(src, i + 1, j - 1);
      out.push(block);
      i = j;
      segStart = j;
      continue;
    }
    if (c === ';') { segStart = i + 1; }
    i++;
  }
  return out;
}

function splitTop(text) {
  const out = [];
  let depth = 0;
  let buf = '';
  for (const c of text) {
    if (c === '(') depth++;
    if (c === ')') depth--;
    if (c === ',' && depth === 0) { out.push(buf.trim()); buf = ''; } else buf += c;
  }
  if (buf.trim()) out.push(buf.trim());
  return out;
}

// Seletor -> sequência de (combinador, partes compostas).
function parseSelector(sel) {
  const steps = [];
  let comb = ' ';
  let buf = '';
  let depth = 0;
  const flush = () => { if (buf.trim()) { steps.push({ comb, parts: parseCompound(buf.trim()) }); buf = ''; } };
  for (let i = 0; i < sel.length; i++) {
    const c = sel[i];
    if (c === '(' || c === '[') depth++;
    if (c === ')' || c === ']') depth--;
    if (depth === 0 && (c === ' ' || c === '>' || c === '+' || c === '~')) {
      flush();
      comb = c === ' ' ? ' ' : c;
      continue;
    }
    buf += c;
  }
  flush();
  return steps;
}

function parseCompound(text) {
  const parts = [];
  const re = /::?[\w-]+(?:\([^)]*\))?|\[[^\]]+\]|#[\w-]+|\.[\w-]+|[\w-]+|\*/g;
  for (const m of text.matchAll(re)) {
    const t = m[0];
    if (t.startsWith('::')) parts.push({ pseudoElement: t });
    else if (t.startsWith(':')) parts.push({ pseudo: t });
    else if (t.startsWith('[')) parts.push({ attr: t.slice(1, -1) });
    else if (t.startsWith('#')) parts.push({ id: t.slice(1) });
    else if (t.startsWith('.')) parts.push({ cls: t.slice(1) });
    else if (t !== '*') parts.push({ tag: t.toLowerCase() });
  }
  return parts;
}

const NEVER_MATCHES = new Set([':hover', ':focus', ':active', ':focus-visible', ':focus-within', ':visited', ':disabled', ':checked', ':first-child', ':last-child', ':nth-child', ':empty', ':enabled']);

function matchParts(el, parts) {
  for (const p of parts) {
    if (p.pseudoElement) return false;
    if (p.tag && el.tag !== p.tag) return false;
    if (p.id && el.attrs.id !== p.id) return false;
    if (p.cls && !(el.attrs.class || '').split(/\s+/).includes(p.cls)) return false;
    if (p.attr) {
      const m = /^([\w:-]+)\s*(?:([~|^$*]?=)\s*"?([^"]*)"?)?$/.exec(p.attr);
      if (!m) return false;
      const v = el.attrs[m[1].toLowerCase()];
      if (v === undefined) return false;
      if (m[2] === '=' && v !== m[3]) return false;
      if (m[2] === '^=' && !v.startsWith(m[3])) return false;
      if (m[2] === '$=' && !v.endsWith(m[3])) return false;
      if (m[2] === '*=' && !v.includes(m[3])) return false;
    }
    if (p.pseudo) {
      const name = p.pseudo.replace(/\(.*$/, '');
      if (NEVER_MATCHES.has(name)) return false;
      if (name === ':not') {
        const inner = p.pseudo.slice(5, -1);
        if (splitTop(inner).some(alt => matchSelector(el, alt))) return false;
      }
      if (name === ':is' || name === ':where') {
        const inner = p.pseudo.slice(4, -1);
        if (!splitTop(inner).some(alt => matchSelector(el, alt))) return false;
      }
      // :has() e os demais pseudo-classes funcionais não são avaliados: aceitam.
    }
  }
  return true;
}

export function matchSelector(el, sel) {
  const steps = parseSelector(sel);
  if (!steps.length) return false;
  const last = steps[steps.length - 1];
  if (!matchParts(el, last.parts)) return false;
  let node = el;
  for (let i = steps.length - 2; i >= 0; i--) {
    const step = steps[i];
    const combinator = steps[i + 1].comb;
    if (combinator === '>') {
      node = node.parent;
      if (!node || !matchParts(node, step.parts)) return false;
    } else {
      let p = node.parent;
      while (p && !matchParts(p, step.parts)) p = p.parent;
      if (!p) return false;
      node = p;
    }
  }
  return true;
}

export function specificity(sel) {
  let a = 0; let b = 0; let c = 0;
  const cleaned = sel.replace(/::[\w-]+(\([^)]*\))?/g, () => { c++; return ''; });
  for (const step of parseSelector(cleaned)) {
    for (const p of step.parts) {
      if (p.id) a++;
      else if (p.cls || p.attr || p.pseudo) b++;
      else if (p.tag) c++;
    }
  }
  return [a, b, c];
}

// Avalia uma condição de @media para a janela dada.
export function mediaMatches(query, vp) {
  const q = query.replace(/^@media\s*/u, '').trim();
  if (!q) return true;
  return splitTop(q).some(alt => alt.split(/\band\b/u).every(cond => {
    const c = cond.trim().replace(/^\(|\)$/g, '').trim();
    const m = /^([\w-]+)\s*:\s*(.+)$/u.exec(c);
    if (!m) return !/^print$/u.test(c);
    const [, feature, raw] = m;
    const value = raw.trim();
    const px = Number.parseFloat(value);
    switch (feature) {
      case 'max-width': return vp.width <= px;
      case 'min-width': return vp.width >= px;
      case 'max-height': return vp.height <= px;
      case 'min-height': return vp.height >= px;
      case 'any-pointer':
      case 'pointer': return value === 'coarse' ? vp.coarse === true : value === 'fine';
      case 'orientation': return value === (vp.width > vp.height ? 'landscape' : 'portrait');
      case 'prefers-reduced-motion': return value === 'no-preference';
      case 'prefers-color-scheme': return value === 'light';
      default: return true;
    }
  }));
}

export async function loadStyles(gameUrl, files) {
  const rules = [];
  let order = 0;
  for (const file of files) {
    const src = await readFile(new URL(file, gameUrl), 'utf8');
    const visit = (list, query) => {
      for (const r of list) {
        if (r.children) {
          const inner = r.prelude.replace(/^(\s*\/\*[\s\S]*?\*\/)*\s*/u, '');
          visit(r.children, inner);
          continue;
        }
        const pre = r.prelude.replace(/^(\s*\/\*[\s\S]*?\*\/)*\s*/u, '');
        if (!pre || pre.startsWith('@')) continue;
        const body = src.slice(r.bodyStart, r.bodyEnd);
        const decls = [];
        for (const d of body.split(';')) {
          const i = d.indexOf(':');
          if (i < 0) continue;
          const name = d.slice(0, i).trim().toLowerCase();
          if (!name) continue;
          decls.push({ name, value: d.slice(i + 1).replace(/!important\s*$/u, '').trim() });
        }
        for (const sel of splitTop(pre)) {
          rules.push({ file, line: src.slice(0, r.start).split('\n').length, query, sel, decls, order: order++ });
        }
      }
    };
    visit(splitRules(src), '');
  }
  return rules;
}

// Declaração que vence para (elemento, propriedade) no viewport dado, com a origem.
export function winning(rules, el, name, vp) {
  let best = null;
  for (const rule of rules) {
    if (rule.query && !mediaMatches(rule.query, vp)) continue;
    const decl = [...rule.decls].reverse().find(d => d.name === name);
    if (!decl) continue;
    if (!matchSelector(el, rule.sel)) continue;
    const key = [...specificity(rule.sel), rule.order];
    if (!best || compareKeys(key, best.key) >= 0) best = { key, value: decl.value, file: rule.file, line: rule.line, sel: rule.sel };
  }
  return best;
}

function compareKeys(a, b) {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
}

const INHERITED = new Set(['font-size', 'color', 'font-family', 'font-weight', 'line-height']);
// Valor calculado aproximado: segue 'inherit' e herda as propriedades herdáveis.
export function computed(rules, el, name, vp) {
  const hit = winning(rules, el, name, vp);
  if (hit && hit.value !== 'inherit') return { ...hit, value: hit.value };
  if ((hit && hit.value === 'inherit') || INHERITED.has(name)) {
    if (el.parent && el.parent.tag !== '#root') return computed(rules, el.parent, name, vp);
  }
  return null;
}

// Tamanho de fonte em px: vence entre font-size e o atalho font; herda quando o valor é inherit.
export function fontPx(rules, el, vp) {
  const a = winning(rules, el, 'font-size', vp);
  const b = winning(rules, el, 'font', vp);
  let best = null;
  for (const hit of [a, b]) if (hit && (!best || compareKeys(hit.key, best.key) >= 0)) best = hit;
  if (!best || best.value === 'inherit') {
    return el.parent && el.parent.tag !== '#root' ? fontPx(rules, el.parent, vp) : null;
  }
  const m = /(\d+(?:\.\d+)?)px/u.exec(best.value);
  return m ? Number(m[1]) : null;
}

export function findAll(dom, predicate) {
  return [...walk(dom)].filter(predicate);
}

export function ancestors(el) {
  const out = [];
  for (let p = el.parent; p && p.tag !== '#root'; p = p.parent) out.push(p);
  return out;
}

export function classList(el) {
  return (el.attrs.class || '').split(/\s+/).filter(Boolean);
}
