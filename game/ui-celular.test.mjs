import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { TOUCH_INPUT_QUERY } from './input-mode.mjs';

const [html, css, main] = await Promise.all(['index.html', 'style.css', 'main.js'].map(file => readFile(new URL(`./${file}`, import.meta.url), 'utf8')));
// Layout do HUD fixo (lote 4) mora em hud.css; o teste de geometria fica em hud.test.mjs.
const help = html.match(/<section class="panel-card controls-card">([\s\S]*?)<\/section>/)?.[1] || '';

test('a Ajuda traz o essencial primeiro e deixa os custos numa seção recolhida', () => {
  assert.ok(help, 'cartão da Ajuda encontrado');
  const firstDetails = help.indexOf('<details');
  const essentials = help.slice(0, firstDetails);
  assert.match(essentials, /W A S D/);
  assert.match(essentials, />E<\/span>/);
  assert.match(essentials, /mochila/);
  assert.match(essentials, /help-next/);
  assert.doesNotMatch(essentials, /\d+ (madeira|pedras|gravetos)|golpes/, 'nenhum custo antes das seções recolhidas');
  assert.match(help, /<details class="help-more help-costs">/);
  assert.doesNotMatch(help, /<details[^>]*\bopen\b/, 'seções começam fechadas');
  const costs = help.slice(help.indexOf('help-costs'));
  for (const text of ['24 madeira bruta', '12 pedras', '25 pedras', '20 gravetos']) assert.match(costs, new RegExp(text));
});

test('a Ajuda fala em toque no celular e em teclas no teclado, pela mesma consulta do CSS', () => {
  assert.match(help, /help-touch-only"><span class="keycap">Toque/);
  assert.match(help, /help-touch-only"><span class="keycap">Usar/);
  assert.match(css, /\.help-touch-only\{display:none\}/);
  assert.match(css, /@media\(max-width:740px\),\(any-pointer:coarse\)\{\s*\.help-keys-only\{display:none\}/);
  assert.equal(TOUCH_INPUT_QUERY.replace(/\s/g, ''), '(max-width:740px),(any-pointer:coarse)');
});

test('ao deixar o Breu o cliente mostra o aviso de chegada ao bosque', () => {
  assert.match(main, /forestArrivalNoticePending=true/);
  assert.match(main, /announce\(forestArrivalNotice\(\),/);
});

test('o aviso de chegada ao bosque é descartado ao reconectar', () => {
  assert.match(main, /if \(socket !== connection\) return;\s*forestArrivalNoticePending=false;/);
});

