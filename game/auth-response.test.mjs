import test from 'node:test';
import assert from 'node:assert/strict';
import { AUTH_FALLBACK_ERROR, AUTH_NETWORK_ERROR, AUTH_RATE_LIMIT_ERROR, authErrorMessage, readAuthResult } from './auth-response.mjs';

function jsonResponse(status, body) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

test('sucesso devolve o perfil', async () => {
  const result = await readAuthResult(jsonResponse(200, { profile: { id: 'a', guest: false } }));
  assert.equal(result.profile.id, 'a');
});

test('erro do servidor mostra a mensagem do servidor', async () => {
  await assert.rejects(readAuthResult(jsonResponse(401, { error: 'Usuário ou senha incorretos.' })), error => {
    assert.equal(authErrorMessage(error), 'Usuário ou senha incorretos.');
    return true;
  });
});

test('resposta que não é JSON (página de erro de proxy) não vaza erro técnico', async () => {
  const html = new Response('<html>502 Bad Gateway</html>', { status: 502, headers: { 'content-type': 'text/html' } });
  await assert.rejects(readAuthResult(html), error => {
    assert.equal(authErrorMessage(error), AUTH_FALLBACK_ERROR);
    assert.doesNotMatch(authErrorMessage(error), /Unexpected|JSON|SyntaxError/);
    return true;
  });
});

test('429 sem corpo JSON mostra a mensagem de limite', async () => {
  await assert.rejects(readAuthResult(new Response('', { status: 429 })), error => {
    assert.equal(authErrorMessage(error), AUTH_RATE_LIMIT_ERROR);
    return true;
  });
});

test('200 sem perfil é tratado como falha, não como entrada', async () => {
  await assert.rejects(readAuthResult(jsonResponse(200, { ok: true })), error => {
    assert.equal(authErrorMessage(error), AUTH_FALLBACK_ERROR);
    return true;
  });
});

test('falha de rede (TypeError do fetch) vira mensagem de conexão', () => {
  assert.equal(authErrorMessage(new TypeError('Failed to fetch')), AUTH_NETWORK_ERROR);
});

test('erro inesperado não expõe a mensagem interna', () => {
  assert.equal(authErrorMessage(new Error('Cannot read properties of undefined')), AUTH_FALLBACK_ERROR);
  assert.equal(authErrorMessage(undefined), AUTH_FALLBACK_ERROR);
});

test('401 com mensagem marca os campos como erro de dado', async () => {
  await assert.rejects(readAuthResult(jsonResponse(401, { error: 'Usuário ou senha incorretos.' })), error => {
    assert.equal(error.fieldError, true);
    return true;
  });
});

test('502 e 429 não marcam campos: o problema não está no que foi digitado', async () => {
  await assert.rejects(readAuthResult(new Response('<html>502</html>', { status: 502 })), error => {
    assert.equal(error.fieldError, false);
    return true;
  });
  await assert.rejects(readAuthResult(new Response('', { status: 429 })), error => {
    assert.equal(error.fieldError, false);
    return true;
  });
});
