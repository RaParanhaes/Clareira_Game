// Limite de tentativas para rotas de entrada (/auth/*) e outras ações sensíveis.
//
// O endereço do cliente só é lido do cabeçalho X-Forwarded-For quando o
// servidor roda atrás de um proxy confiável (TRUST_PROXY=1). Nesse caso usamos
// o ÚLTIMO valor da lista: é o que o próprio proxy acrescentou. O primeiro valor
// é escrito pelo cliente e pode ser forjado para trocar de "endereço" a cada
// tentativa, o que anularia o limite.

const HOUR_MS = 60 * 60 * 1000;
const MAX_TRACKED_KEYS = 2000;

export function clientAddress(request, { trustProxy = false } = {}) {
  if (trustProxy) {
    const forwarded = String(request.headers['x-forwarded-for'] || '')
      .split(',')
      .map(part => part.trim())
      .filter(Boolean);
    const trusted = forwarded.at(-1);
    if (trusted) return trusted;
  }
  return request.socket?.remoteAddress || 'unknown';
}

export function createRateLimiter({ trustProxy = false, now = () => Date.now(), maxTrackedKeys = MAX_TRACKED_KEYS } = {}) {
  const attempts = new Map();

  function prune(current) {
    for (const [key, timestamps] of attempts) {
      if (!timestamps.some(timestamp => current - timestamp < HOUR_MS)) attempts.delete(key);
    }
  }

  // Retorna true se a tentativa cabe no limite (e a registra), false se excedeu.
  return function consume(request, bucket, maximum, periodMs) {
    const current = now();
    const key = `${bucket}:${clientAddress(request, { trustProxy })}`;
    const recent = (attempts.get(key) || []).filter(timestamp => current - timestamp < periodMs);
    if (recent.length >= maximum) {
      attempts.set(key, recent);
      return false;
    }
    recent.push(current);
    attempts.set(key, recent);
    if (attempts.size > maxTrackedKeys) prune(current);
    return true;
  };
}

export function trustProxyFromEnvironment(environment = process.env) {
  return environment.TRUST_PROXY === '1';
}
