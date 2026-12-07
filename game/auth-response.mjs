// Leitura das respostas das rotas /auth/* para a tela de entrada.
//
// Um proxy, uma página de erro do servidor ou uma queda de rede podem responder
// sem JSON. Nesses casos o formulário precisa mostrar uma mensagem clara em
// português, e não a mensagem técnica do navegador ("Unexpected token <", "Failed to fetch").

export const AUTH_NETWORK_ERROR = 'A conexão caiu. Tente novamente.';
export const AUTH_FALLBACK_ERROR = 'Não consegui entrar agora. Tente novamente.';
export const AUTH_RATE_LIMIT_ERROR = 'Muitas tentativas seguidas. Aguarde alguns minutos.';

export class AuthError extends Error {
  constructor(message, { fieldError = false } = {}) {
    super(message);
    this.name = 'AuthError';
    this.isAuthError = true;
    // true quando o erro aponta para os campos preenchidos (senha errada, nome inválido), não para o servidor.
    this.fieldError = fieldError;
  }
}

async function jsonBody(response) {
  try { return await response.json(); }
  catch { return null; }
}

// Devolve { profile, ... } quando a resposta é de sucesso; lança AuthError com
// uma mensagem pronta para exibir caso contrário.
export async function readAuthResult(response) {
  const body = await jsonBody(response);
  if (!response.ok) {
    const fieldError = response.status === 400 || response.status === 401;
    if (typeof body?.error === 'string' && body.error.trim()) throw new AuthError(body.error, { fieldError });
    if (response.status === 429) throw new AuthError(AUTH_RATE_LIMIT_ERROR);
    throw new AuthError(AUTH_FALLBACK_ERROR);
  }
  if (!body || typeof body.profile !== 'object' || body.profile === null) throw new AuthError(AUTH_FALLBACK_ERROR);
  return body;
}

// Mensagem a mostrar para qualquer erro do fluxo de entrada. Só erros de
// autenticação conhecidos expõem o próprio texto; o resto vira mensagem genérica.
export function authErrorMessage(error) {
  if (error?.isAuthError) return error.message;
  // fetch() rejeita com TypeError quando não há rede ou o servidor não responde.
  if (error instanceof TypeError) return AUTH_NETWORK_ERROR;
  return AUTH_FALLBACK_ERROR;
}
