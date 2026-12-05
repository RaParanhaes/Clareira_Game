// Ponte entre o jogo e o personagem em camadas (paper doll).
// Ligado por padrão. `?avatar=classic` (ou localStorage['clareira.avatar']==='classic') volta ao desenho antigo;
// `?avatar=paperdoll` força ligado. Desligado, nada aqui carrega nem desenha.
// `tryDrawPaperdollAvatar` devolve false sempre que o chamador deve usar o desenho antigo
// (flag desligada, manifest ainda carregando ou falho, ação sem arte, carga dos atlas da ação falha). Enquanto os atlas de uma
// ação nova decodificam, o paper doll segura o próprio parado (sempre quente) em vez de trocar para o desenho antigo no meio do gesto.
import { PAPERDOLL_ASSET_URL, loadPaperdollManifest, paperdollAtlasUrl } from './paperdoll-manifest.mjs';
import { paperdollCycleDistance, selectPaperdollFrame } from './paperdoll-frames.mjs';
import { createPaperdollRenderer } from './paperdoll-renderer.mjs';
import { applyAvatarSurfaceLight } from '../avatar-surface-light.mjs';

export const PAPERDOLL_FLAG_KEY = 'clareira.avatar';
export const PAPERDOLL_FLAG_VALUE = 'paperdoll';
export const PAPERDOLL_CLASSIC_VALUE = 'classic';
// Só parado e andar ficam sempre quentes; as demais animações carregam sob demanda, no primeiro desenho, e o
// renderizador descarta as ociosas (LRU, `maxAtlasBytes`). Só o traje camponês tem arte em camadas; armadura, manto etc. caem no desenho antigo.
export const PAPERDOLL_OUTFIT_IDS = Object.freeze(['outfit.commoner', 'outfit.white-base']);
export const PAPERDOLL_MANIFEST_RETRY_MS = 5000;

/** Aparência sem outfitId usa o alias legado `outfit` ('white-base'); sem nenhum dos dois vale o padrão (camponês). */
export function isPaperdollOutfit(appearance) {
  if (!appearance) return false;
  const id = typeof appearance.outfitId === 'string' ? appearance.outfitId
    : typeof appearance.outfit === 'string' ? `outfit.${appearance.outfit}` : 'outfit.white-base';
  return PAPERDOLL_OUTFIT_IDS.includes(id);
}

export const PAPERDOLL_DEFAULT_PRELOAD = Object.freeze(['parado', 'andar']);

/** Ligado por padrão. URL (?avatar=) vence o armazenamento; só 'classic' desliga, valor desconhecido mantém o padrão. */
export function readPaperdollFlag({ search = '', storage = null } = {}) {
  let fromUrl = null;
  try { fromUrl = new URLSearchParams(search).get('avatar'); } catch { fromUrl = null; }
  if (fromUrl === PAPERDOLL_FLAG_VALUE) return true;
  if (fromUrl === PAPERDOLL_CLASSIC_VALUE) return false;
  try { return storage?.getItem?.(PAPERDOLL_FLAG_KEY) !== PAPERDOLL_CLASSIC_VALUE; } catch { return true; }
}

/**
 * Estado do jogo -> entrada de selectPaperdollFrame.
 * info: { action, facing, phase, moving, running, reducedMotion, nowMs, tool: { action, progress, elapsedMs },
 *          frame, elapsedMs, transition, transitionProgress, z, vz }
 * `action` é a do jogo (idle, walk, run, wave, jump, sit-ground, ...); ação sem arte cai no desenho antigo.
 * `frame` é o quadro (0..7) já calculado por selectAvatarFrame; `transition`/`transitionProgress` vêm de motionState.
 * `tool.action` ('chop' | 'use-tool') tem prioridade: é o golpe de ferramenta em andamento.
 */
export function mapGameStateToPaperdollInput(info = {}) {
  const tool = info.tool && (info.tool.action === 'chop' || info.tool.action === 'use-tool') ? info.tool : null;
  const action = tool ? tool.action : (typeof info.action === 'string' && info.action ? info.action : undefined);
  const input = {
    action,
    facing: info.facing,
    phase: info.phase,
    nowMs: info.nowMs,
    moving: Boolean(info.moving),
    running: Boolean(info.running),
    reducedMotion: Boolean(info.reducedMotion),
  };
  for (const key of ['frame', 'transition', 'transitionProgress', 'z', 'vz', 'elapsedMs', 'progress']) {
    if (info[key] !== undefined) input[key] = info[key];
  }
  if (tool) {
    if (tool.progress !== undefined) input.progress = tool.progress;
    if (tool.elapsedMs !== undefined) input.elapsedMs = tool.elapsedMs;
  }
  return input;
}

function browserImageLoader(url) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.decoding = 'async';
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`Falha ao carregar o atlas do personagem: ${url}`));
    image.src = url;
  }).then(async image => {
    if (typeof image.decode === 'function') await image.decode().catch(() => {});
    return image;
  });
}

function browserCanvas(width, height) {
  if (typeof OffscreenCanvas === 'function') return new OffscreenCanvas(width, height);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function browserPrefetch(urls) {
  if (typeof fetch !== 'function') return Promise.resolve();
  // Em fila, um por vez e em baixa prioridade: não disputa banda com o mundo nem com os atlas em uso.
  return urls.reduce((chain, url) => chain.then(() => fetch(url, { cache: 'force-cache', priority: 'low' }).then(response => response.arrayBuffer()).catch(() => {})), Promise.resolve());
}

/** Cria o runtime com dependências injetáveis (testes e navegador). */
export function createPaperdollRuntime({
  enabled = false,
  loadManifest = () => loadPaperdollManifest({ baseUrl: PAPERDOLL_ASSET_URL }),
  loadImage = browserImageLoader,
  createCanvas = browserCanvas,
  now = () => Date.now(),
  limits = {},
  // Aquece o cache HTTP do navegador com os PNG das animações que não ficam sempre quentes (sem decodificar nem ocupar o
  // orçamento de memória do renderizador), para a primeira vez de cada ação carregar rápido. `null` desliga.
  prefetch = typeof document === 'undefined' ? null : browserPrefetch,
  onReady = null,
  retryMs = PAPERDOLL_MANIFEST_RETRY_MS,
  onError = error => console.warn('Personagem em camadas indisponível; usando o desenho clássico.', error),
} = {}) {
  let state = enabled ? 'idle' : 'off'; // off | idle | loading | ready | failed
  let renderer = null;
  let assetBase = null;
  let prefetched = false;
  let manifestPromise = null;
  const requested = new Map(); // animação -> instante a partir do qual pode ser pedida de novo (Infinity: carga em andamento)
  let lastError = null;
  let failedAt = 0;

  function ensureRenderer() {
    if (!enabled || manifestPromise) return manifestPromise;
    // Falha antiga: tenta de novo só depois de retryMs (relógio injetável), nunca a cada quadro.
    if (state === 'failed' && now() - failedAt < retryMs) return Promise.resolve(null);
    state = 'loading';
    manifestPromise = Promise.resolve().then(loadManifest).then(({ manifest, baseUrl }) => {
      assetBase = baseUrl;
      renderer = createPaperdollRenderer({ manifest, baseUrl, loadImage, createCanvas, now, limits });
      state = 'ready';
      return renderer;
    }).catch(error => {
      state = 'failed';
      failedAt = now();
      manifestPromise = null;
      lastError = error;
      try { onError(error); } catch { /* o aviso não pode derrubar o jogo */ }
      return null;
    });
    return manifestPromise;
  }

  async function preload(appearance, { anims = PAPERDOLL_DEFAULT_PRELOAD } = {}) {
    if (!enabled || !isPaperdollOutfit(appearance)) return null;
    const active = await ensureRenderer();
    if (!active || !appearance) return null;
    const result = await active.preload(appearance, { anims });
    try { onReady?.(result); } catch { /* ouvinte opcional */ }
    return result;
  }

  // Uma vez, depois do primeiro desenho: busca (sem decodificar) os atlas das animações sob demanda.
  function warmNetwork() {
    if (prefetched || typeof prefetch !== 'function' || !renderer) return;
    prefetched = true;
    const manifest = renderer.manifest;
    const pinned = new Set(PAPERDOLL_DEFAULT_PRELOAD);
    const base = assetBase.endsWith('/') ? assetBase : `${assetBase}/`;
    const urls = [];
    for (const anim of Object.keys(manifest.animations)) {
      if (pinned.has(anim)) continue;
      for (const layer of Object.keys(manifest.animations[anim].atlases || {})) {
        if (manifest.layers?.[layer]?.drawn === false) continue;
        const url = paperdollAtlasUrl(manifest, base, anim, layer);
        if (url) urls.push(url);
      }
    }
    try { Promise.resolve(prefetch(urls)).catch(() => {}); } catch { /* aquecer o cache é opcional */ }
  }

  function tryDraw(context, x, y, appearance, info = {}) {
    if (!enabled || !context || !appearance || !isPaperdollOutfit(appearance)) return false;
    if (!renderer) {
      void ensureRenderer();
      return false;
    }
    const selection = selectPaperdollFrame(renderer.manifest, mapGameStateToPaperdollInput({ nowMs: now(), ...info }));
    if (!selection.supported) return false;
    const surfaceLight = Array.isArray(info.surfaceLight) && info.surfaceLight.length ? info.surfaceLight : null;
    const options = {
      scale: info.scale ?? 1,
      omit: info.omit,
      postProcess: surfaceLight ? (ctx, width, height) => applyAvatarSurfaceLight(ctx, width, height, surfaceLight) : null,
      beforeBody: typeof info.beforeBody === 'function' ? info.beforeBody : null,
      afterBody: typeof info.afterBody === 'function' ? info.afterBody : null,
    };
    if (renderer.draw(context, x, y, appearance, selection, options)) { warmNetwork(); return true; }
    // Falta o quadro e o atlas não está pronto (primeira vez da ação, ou atlas descartado pelo LRU e este quadro
    // nunca montado): pede os atlas. Quadro já montado desenha sem atlas, então não recarrega à toa.
    // Falha de carga espera `retryMs` antes de nova tentativa; descarte por LRU (sem falha) recarrega já.
    if (!renderer.isReady(selection.anim) && now() >= (requested.get(selection.anim) ?? 0)) {
      requested.set(selection.anim, Infinity);
      preload(appearance, { anims: [selection.anim] })
        .then(result => requested.set(selection.anim, result?.failed ? now() + retryMs : 0), () => requested.set(selection.anim, now() + retryMs));
    }
    // Os atlas desta animação ainda decodificam (primeira vez da ação, ou descartados pelo LRU): no meio do gesto o
    // personagem segura o parado do próprio paper doll (sempre quente) em vez de pular para o desenho antigo. Se a carga
    // falhou (espera de nova tentativa), devolve false e o jogo usa o desenho antigo.
    if (selection.anim !== 'parado' && requested.get(selection.anim) === Infinity && renderer.isReady('parado')) {
      const hold = selectPaperdollFrame(renderer.manifest, { facing: selection.facing, action: 'idle', nowMs: info.nowMs ?? now(), reducedMotion: info.reducedMotion });
      return renderer.draw(context, x, y, appearance, hold, options);
    }
    return false;
  }

  return {
    isEnabled: () => enabled,
    state: () => state,
    error: () => lastError,
    preload,
    tryDraw,
    stats: () => (renderer ? renderer.stats() : null),
    getRenderer: () => renderer,
  };
}

let defaultRuntime = null;
function readableStorage() {
  try { return globalThis.localStorage ?? null; } catch { return null; }
}

/** Runtime do jogo, criado uma vez a partir da URL e do armazenamento. */
export function getPaperdollRuntime() {
  defaultRuntime ??= createPaperdollRuntime({
    enabled: readPaperdollFlag({ search: globalThis.location?.search || '', storage: readableStorage() }),
    onReady: () => { try { paperdollReadyListener?.(); } catch { /* ouvinte opcional */ } },
  });
  return defaultRuntime;
}

let paperdollReadyListener = null;
/** Avisa quando atlas novos terminam de carregar (a prévia da aparência redesenha). */
export function setPaperdollReadyListener(listener) { paperdollReadyListener = typeof listener === 'function' ? listener : null; }

export function isPaperdollEnabled() { return getPaperdollRuntime().isEnabled(); }

/**
 * Distância por ciclo (tiles) da fase de passada de um ator. Devolve `classicDistance` (o valor do catálogo do
 * desenho antigo) sempre que o paper doll não vai desenhar o ator: flag desligada, runtime em falha, traje que não
 * é camponês. Com o paper doll, só andar puro e correr têm valor próprio; andar agachado e andar acenando (arte
 * antiga, ainda com a passada curta de A7) e qualquer outro caso ficam no valor do catálogo.
 * `motion`: { running, crouching, gesture }.
 */
export function gaitCycleDistance(appearance, motion = {}, classicDistance, { enabled = isPaperdollEnabled(), failed = false } = {}) {
  if (!enabled || failed || !isPaperdollOutfit(appearance)) return classicDistance;
  if (motion.crouching) return classicDistance;
  if (motion.running) return paperdollCycleDistance('correr', classicDistance);
  if (motion.gesture) return classicDistance;
  return paperdollCycleDistance('andar', classicDistance);
}

/** O mesmo, lendo flag e estado do runtime do jogo. */
export function paperdollGaitCycleDistance(appearance, motion, classicDistance) {
  const runtime = getPaperdollRuntime();
  return gaitCycleDistance(appearance, motion, classicDistance, { enabled: runtime.isEnabled(), failed: runtime.state() === 'failed' });
}
export function preloadPaperdoll(appearance, options) { return getPaperdollRuntime().preload(appearance, options); }
export function tryDrawPaperdollAvatar(context, x, y, appearance, info) {
  return getPaperdollRuntime().tryDraw(context, x, y, appearance, info);
}
