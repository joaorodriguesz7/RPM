export {
  STUDIO_HDRI_ASSET,
  FIAT_UNO_2001_ASSET,
  resolveHomologated3dAsset,
  getGateG8ShowcaseAsset,
  listHomologated3dAssets,
} from './asset-manifest';

export {
  GARAGE_CAMERA_PRESETS,
  CAMERA_LIMITS,
  CAMERA_PRESET_CONFIGS,
  getCameraPresetConfig,
  resolvePresetFromKey,
  formatAssetSizeMb,
  type GarageCameraPreset,
  type CameraPresetConfig,
  type RubyStudioTelemetry,
} from './camera-presets';

export {
  detectWebGLSupport,
  prefersReducedMotion,
  type WebGLCapabilityReport,
} from './webgl-support';

export {
  RubyStudioErrorBoundary,
  type RubyStudioErrorBoundaryProps,
} from './ruby-studio-error-boundary';
