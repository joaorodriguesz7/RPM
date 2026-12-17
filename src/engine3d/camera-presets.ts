export const GARAGE_CAMERA_PRESETS = [
  'Perspectiva',
  'Frontal',
  'Lateral',
  'Traseira',
] as const;

export type GarageCameraPreset = (typeof GARAGE_CAMERA_PRESETS)[number];

export interface CameraPresetConfig {
  id: GarageCameraPreset;
  label: string;
  shortcut: '1' | '2' | '3' | '4';
  description: string;
  position: readonly [number, number, number];
  target: readonly [number, number, number];
  fov: number;
}

export interface RubyStudioTelemetry {
  fps: number | null;
  triangles: number;
  drawCalls: number;
  loadTimeMs: number | null;
  rendererName: string | null;
  fileSizeBytes: number;
}

export const CAMERA_LIMITS = {
  minDistance: 2.8,
  maxDistance: 8.5,
  minPolarAngle: 0.22,
  maxPolarAngle: Math.PI / 2 - 0.04,
  dampingFactor: 0.07,
  targetModelLength: 3.8,
  keyboardAzimuthStepRad: Math.PI / 16,
  presetTransitionDurationMs: 650,
} as const;

export const CAMERA_PRESET_CONFIGS: Readonly<Record<GarageCameraPreset, CameraPresetConfig>> = {
  Perspectiva: {
    id: 'Perspectiva',
    label: 'Perspectiva',
    shortcut: '1',
    description: 'Enquadramento 3/4 cinematográfico de estúdio',
    position: [4.1, 1.55, 4.3],
    target: [0, 0.65, 0],
    fov: 38,
  },
  Frontal: {
    id: 'Frontal',
    label: 'Frontal',
    shortcut: '2',
    description: 'Vista dianteira centralizada',
    position: [0, 1.25, 5.2],
    target: [0, 0.65, 0],
    fov: 36,
  },
  Lateral: {
    id: 'Lateral',
    label: 'Lateral',
    shortcut: '3',
    description: 'Perfil completo e proporções reais',
    position: [5.2, 1.2, 0.2],
    target: [0, 0.65, 0],
    fov: 36,
  },
  Traseira: {
    id: 'Traseira',
    label: 'Traseira',
    shortcut: '4',
    description: 'Vista traseira de estúdio',
    position: [0, 1.35, -5.2],
    target: [0, 0.65, 0],
    fov: 36,
  },
};

export function getCameraPresetConfig(preset: GarageCameraPreset): CameraPresetConfig {
  return CAMERA_PRESET_CONFIGS[preset];
}

export function resolvePresetFromKey(key: string): GarageCameraPreset | null {
  switch (key) {
    case '1':
    case 'r':
    case 'R':
      return 'Perspectiva';
    case '2':
      return 'Frontal';
    case '3':
      return 'Lateral';
    case '4':
      return 'Traseira';
    default:
      return null;
  }
}

export function formatAssetSizeMb(fileSizeBytes: number): string {
  if (!Number.isFinite(fileSizeBytes) || fileSizeBytes <= 0) {
    return '0,0 MB';
  }
  const mb = fileSizeBytes / (1024 * 1024);
  return `${mb.toFixed(1).replace('.', ',')} MB`;
}
