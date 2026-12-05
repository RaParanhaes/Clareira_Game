// API pública do personagem em camadas (paper doll). Ligada ao jogo por padrão; ?avatar=classic volta ao desenho antigo (paperdoll-runtime.mjs).
export {
  PAPERDOLL_ASSET_URL, PAPERDOLL_CELL, PAPERDOLL_FACINGS, PAPERDOLL_LAYOUT, PAPERDOLL_PIVOT,
  loadPaperdollManifest, paperdollAtlasUrl, paperdollCellOrigin, paperdollHandSocket,
  PAPERDOLL_ANIMATION_NAMES, paperdollAnimationBytes, paperdollLayersFor, parsePaperdollManifest, validatePaperdollManifest,
} from './paperdoll-manifest.mjs';
export {
  PAPERDOLL_ACTIONS, PAPERDOLL_CYCLE_DISTANCE, PAPERDOLL_UNSUPPORTED_ACTIONS, paperdollCycleDistance, paperdollDirection, selectPaperdollFrame,
} from './paperdoll-frames.mjs';
export { PAPERDOLL_CACHE_LIMITS, createPaperdollRenderer } from './paperdoll-renderer.mjs';
export {
  RECOLOR_CHANNELS, appearanceRecolorKey, buildMapping, isIdentityMapping, mappingKey, recolorRGBA,
} from './recolor.mjs';
export {
  PAPERDOLL_CLASSIC_VALUE, PAPERDOLL_DEFAULT_PRELOAD, PAPERDOLL_FLAG_KEY, createPaperdollRuntime, isPaperdollEnabled,
  gaitCycleDistance, mapGameStateToPaperdollInput, paperdollGaitCycleDistance, readPaperdollFlag, tryDrawPaperdollAvatar,
} from './paperdoll-runtime.mjs';
