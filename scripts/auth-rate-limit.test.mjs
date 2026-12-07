import test from 'node:test';
import assert from 'node:assert/strict';
import { clientAddress, createRateLimiter, trustProxyFromEnvironment } from './auth-rate-limit.mjs';

function request(remoteAddress, forwardedFor) {
  return {
    headers: forwardedFor === undefined ? {} : { 'x-forwarded-for': forwardedFor },
    socket: { remoteAddress },
  };
}

test('sem proxy confiável, o endereço é sempre o do socket (XFF ignorado)', () => {
  assert.equal(clientAddress(request('203.0.113.7', '198.51.100.1')), '203.0.113.7');
  assert.equal(clientAddress(request('203.0.113.7')), '203.0.113.7');
  assert.equal(clientAddress({ headers: {}, socket: {} }), 'unknown');
});

test('com proxy confiável, usa o último valor do X-Forwarded-For (o que o proxy acrescentou)', () => {
  assert.equal(clientAddress(request('10.0.0.2', '198.51.100.1, 203.0.113.7'), { trustProxy: true }), '203.0.113.7');
  assert.equal(clientAddress(request('10.0.0.2', '  203.0.113.7  '), { trustProxy: true }), '203.0.113.7');
  assert.equal(clientAddress(request('10.0.0.2'), { trustProxy: true }), '10.0.0.2');
});

test('forjar X-Forwarded-For não escapa do limite de login sem proxy confiável', () => {
  let clock = 0;
  const consume = createRateLimiter({ now: () => clock });
  for (let attempt = 0; attempt < 10; attempt += 1) {
    assert.equal(consume(request('203.0.113.7', `198.51.100.${attempt}`), 'login', 10, 15 * 60 * 1000), true);
  }
  assert.equal(consume(request('203.0.113.7', '192.0.2.200'), 'login', 10, 15 * 60 * 1000), false);
});

test('com proxy confiável, cada cliente real tem o próprio balde', () => {
  let clock = 0;
  const consume = createRateLimiter({ trustProxy: true, now: () => clock });
  for (let attempt = 0; attempt < 10; attempt += 1) {
    assert.equal(consume(request('10.0.0.2', '203.0.113.7'), 'login', 10, 15 * 60 * 1000), true);
  }
  assert.equal(consume(request('10.0.0.2', '203.0.113.7'), 'login', 10, 15 * 60 * 1000), false);
  assert.equal(consume(request('10.0.0.2', '198.51.100.9'), 'login', 10, 15 * 60 * 1000), true);
});

test('o limite volta a liberar depois do período', () => {
  let clock = 0;
  const consume = createRateLimiter({ now: () => clock });
  assert.equal(consume(request('203.0.113.7'), 'register', 1, 1000), true);
  assert.equal(consume(request('203.0.113.7'), 'register', 1, 1000), false);
  clock = 1000;
  assert.equal(consume(request('203.0.113.7'), 'register', 1, 1000), true);
});

test('baldes diferentes (login, cadastro) são independentes', () => {
  const consume = createRateLimiter({ now: () => 0 });
  assert.equal(consume(request('203.0.113.7'), 'login', 1, 1000), true);
  assert.equal(consume(request('203.0.113.7'), 'login', 1, 1000), false);
  assert.equal(consume(request('203.0.113.7'), 'register', 1, 1000), true);
});

test('a memória é limitada: entradas antigas são descartadas ao passar do máximo', () => {
  let clock = 0;
  const consume = createRateLimiter({ now: () => clock, maxTrackedKeys: 3 });
  for (let index = 0; index < 5; index += 1) {
    clock = index;
    consume(request(`203.0.113.${index}`), 'guest', 5, 60 * 60 * 1000);
  }
  // Depois de uma hora, todas as entradas antigas são elegíveis para remoção; o limitador segue funcionando.
  clock = 2 * 60 * 60 * 1000;
  assert.equal(consume(request('203.0.113.99'), 'guest', 1, 1000), true);
});

test('TRUST_PROXY só vale com o valor exato "1"', () => {
  assert.equal(trustProxyFromEnvironment({ TRUST_PROXY: '1' }), true);
  assert.equal(trustProxyFromEnvironment({ TRUST_PROXY: 'true' }), false);
  assert.equal(trustProxyFromEnvironment({}), false);
});
