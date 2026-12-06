import { test } from 'node:test';
import assert from 'node:assert/strict';
import { initialPreparationReady, sceneLoadingFadeDelay, SCENE_LOADING_FADE_MS } from './initial-loading-gate.mjs';

test('100% exige tarefas, cache e iluminação prontos ao mesmo tempo', () => {
  assert.equal(initialPreparationReady({ progressFinished: true, cacheComplete: true, lightingReady: true }), true);
  assert.equal(initialPreparationReady({ progressFinished: false, cacheComplete: true, lightingReady: true }), false);
  assert.equal(initialPreparationReady({ progressFinished: true, cacheComplete: false, lightingReady: true }), false);
  assert.equal(initialPreparationReady({ progressFinished: true, cacheComplete: true, lightingReady: false }), false);
  assert.equal(initialPreparationReady(), false);
});

test('valores não booleanos nunca liberam o 100%', () => {
  assert.equal(initialPreparationReady({ progressFinished: 1, cacheComplete: 'yes', lightingReady: {} }), false);
});

test('esvanecimento usa o tempo fixo e some com movimento reduzido', () => {
  assert.equal(sceneLoadingFadeDelay(false), SCENE_LOADING_FADE_MS);
  assert.equal(sceneLoadingFadeDelay(true), 0);
  assert.ok(SCENE_LOADING_FADE_MS >= 400 && SCENE_LOADING_FADE_MS <= 900);
});
