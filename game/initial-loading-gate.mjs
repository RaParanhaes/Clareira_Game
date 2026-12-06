// Regras puras do carregamento inicial. O 100% só pode aparecer quando todo o
// preparo que a primeira cena exige terminou de verdade, não quando o primeiro
// quadro é desenhado.
export function initialPreparationReady({ progressFinished = false, cacheComplete = false, lightingReady = false } = {}) {
  return progressFinished === true && cacheComplete === true && lightingReady === true;
}

// Tempo de esvanecimento da tela de carregamento antes de ela sair do DOM.
// Com movimento reduzido a troca é instantânea.
export const SCENE_LOADING_FADE_MS = 640;
export function sceneLoadingFadeDelay(reducedMotion = false) {
  return reducedMotion === true ? 0 : SCENE_LOADING_FADE_MS;
}
