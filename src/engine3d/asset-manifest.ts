import type { Homologated3dAssetMetadata } from '@/shared/api-contracts';

export const STUDIO_HDRI_ASSET = {
  id: 'polyhaven-studio-small-09-1k',
  url: '/assets/3d/hdri/studio_small_09_1k.hdr',
  sourceUrl: 'https://polyhaven.com/a/studio_small_09',
  licenseId: 'CC0-1.0',
  attribution: 'Poly Haven · Studio Small 09 (CC0 1.0)',
  fileSizeBytes: 1_615_248,
  sha256: 'e7cfda5f4e98e623db12b8bfd0184e048488e4855d9c83e2751fb44a32e80c45',
} as const;

interface Homologated3dManifestEntry {
  metadata: Homologated3dAssetMetadata;
  matches: (vehicle: {
    manufacturer: string;
    model: string;
    versionName: string;
    modelYear: number | null;
    generationCode?: string | null;
  }) => boolean;
}

const FIAT_UNO_TIPO146_EXCLUDED_KEYWORDS = [
  'evo',
  'attracti',
  'way',
  'vivace',
  'sporting',
  'drive',
  'ciao',
  'novo uno',
] as const;

export const FIAT_UNO_2001_ASSET: Homologated3dAssetMetadata = {
  assetId: 'fiat-uno-2001-bma-cc-by-4',
  modelUrl: '/assets/3d/models/fiat-uno-2001-bma.glb',
  hdriUrl: STUDIO_HDRI_ASSET.url,
  hdriLicenseId: STUDIO_HDRI_ASSET.licenseId,
  hdriAttribution: STUDIO_HDRI_ASSET.attribution,
  title: 'Fiat Uno 2001 (1ª geração · Tipo 146 / Mille)',
  licenseId: 'CC-BY-4.0',
  licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
  author: 'B.M.A',
  authorUrl: 'https://sketchfab.com/B.M.A',
  sourceUrl: 'https://sketchfab.com/3d-models/fiat-uno-2001-cf685e42e7b54f348f6d5c145f1175dc',
  checksumSha256: 'ce1074022a5e149ff852e37bf4e8e3d07e4794b2da51baf6f4a5cd9dc127d7c0',
  fileSizeBytes: 9_511_980,
  triangleCount: 110_209,
  correspondence: 'generation_representative',
  correspondenceNote:
    'Modelo 3D representativo da 1ª geração Fiat Uno (Tipo 146 / Mille). Nunca exibido para Novo Uno (Projeto 327) ou outros modelos.',
  eligibleFamilyLabel: 'Fiat Uno 1ª Geração (Tipo 146 / Mille)',
};

const HOMOLOGATED_3D_ENTRIES: readonly Homologated3dManifestEntry[] = [
  {
    metadata: FIAT_UNO_2001_ASSET,
    matches: ({ manufacturer, model, versionName, modelYear }) => {
      const mfg = manufacturer.trim().toLowerCase();
      const mdl = model.trim().toLowerCase();
      if (mfg !== 'fiat' || mdl !== 'uno') return false;

      const normalizedVersion = versionName.trim().toLowerCase();
      if (FIAT_UNO_TIPO146_EXCLUDED_KEYWORDS.some((kw) => normalizedVersion.includes(kw))) {
        return false;
      }

      if (modelYear !== null && modelYear > 2013) {
        return false;
      }

      return true;
    },
  },
];

/**
 * Resolves a verified, license-audited GLB asset matching the exact vehicle generation.
 * Returns null whenever no genuinely corresponding 3D asset is homologated — NEVER substitutes a generic model.
 */
export function resolveHomologated3dAsset(
  vehicle: {
    manufacturer: string;
    model: string;
    versionName: string;
    modelYear: number | null;
    generationCode?: string | null;
  } | null,
): Homologated3dAssetMetadata | null {
  if (!vehicle) return null;
  for (const entry of HOMOLOGATED_3D_ENTRIES) {
    if (entry.matches(vehicle)) {
      return entry.metadata;
    }
  }
  return null;
}

/**
 * Returns the primary Gate G8 homologated showcase asset for explicit user-triggered 3D inspection
 * on /garagem (always clearly labeled as Fiat Uno 2001 · CC BY 4.0 · B.M.A).
 */
export function getGateG8ShowcaseAsset(): Homologated3dAssetMetadata {
  return FIAT_UNO_2001_ASSET;
}

export function listHomologated3dAssets(): readonly Homologated3dAssetMetadata[] {
  return HOMOLOGATED_3D_ENTRIES.map((entry) => entry.metadata);
}
