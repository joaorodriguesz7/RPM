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

export const HONDA_CIVIC_EG6_ASSET: Homologated3dAssetMetadata = {
  assetId: 'honda-civic-eg6-rifdanzz-cc-by-4',
  modelUrl: '/assets/3d/models/honda-civic-eg6-rifdanzz.glb',
  hdriUrl: STUDIO_HDRI_ASSET.url,
  hdriLicenseId: STUDIO_HDRI_ASSET.licenseId,
  hdriAttribution: STUDIO_HDRI_ASSET.attribution,
  title: 'Honda Civic 5ª Geração (EG6 · 1991–1995)',
  licenseId: 'CC-BY-4.0',
  licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
  author: 'rifdanzz',
  authorUrl: 'https://sketchfab.com/rifdanzz',
  sourceUrl: 'https://sketchfab.com/3d-models/1991-honda-civic-eg6-f81da34570b145deb463fa091604d251',
  checksumSha256: '0bf94a7d3d3f6dd574a64b15c08820735cdaf78a7213d4d747af438a886d3710',
  fileSizeBytes: 1_677_568,
  triangleCount: 21_594,
  correspondence: 'generation_representative',
  correspondenceNote:
    'Modelo 3D representativo da 5ª geração Honda Civic (EG/EJ, 1991–1995). Nunca exibido para Civic G6–G11.',
  eligibleFamilyLabel: 'Honda Civic 5ª Geração (EG/EJ · 1991–1995)',
};

export const PEUGEOT_208_CMP_ASSET: Homologated3dAssetMetadata = {
  assetId: 'peugeot-208-muha692-cc-by-4',
  modelUrl: '/assets/3d/models/peugeot-208-muha692.glb',
  hdriUrl: STUDIO_HDRI_ASSET.url,
  hdriLicenseId: STUDIO_HDRI_ASSET.licenseId,
  hdriAttribution: STUDIO_HDRI_ASSET.attribution,
  title: 'Peugeot 208 (2ª geração · Plataforma CMP)',
  licenseId: 'CC-BY-4.0',
  licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
  author: 'muha692',
  authorUrl: 'https://sketchfab.com/muha692',
  sourceUrl: 'https://sketchfab.com/3d-models/peugeot-208-low-poly-1acd0a4c70ea47888040f0c2cda3f408',
  checksumSha256: '03d74d757224929528c6be9096583596b1a3b963daec7d2482d8595f33e55b3d',
  fileSizeBytes: 1_526_372,
  triangleCount: 20_522,
  correspondence: 'generation_representative',
  correspondenceNote:
    'Modelo 3D representativo da 2ª geração Peugeot 208 (CMP, 2020–2026). Nunca aplicado à 1ª geração (2013–2019).',
  eligibleFamilyLabel: 'Peugeot 208 2ª Geração (CMP)',
};

export const LAMBORGHINI_GALLARDO_ASSET: Homologated3dAssetMetadata = {
  assetId: 'lamborghini-gallardo-alieeen-cc-by-4',
  modelUrl: '/assets/3d/models/lamborghini-gallardo-alieeen.glb',
  hdriUrl: STUDIO_HDRI_ASSET.url,
  hdriLicenseId: STUDIO_HDRI_ASSET.licenseId,
  hdriAttribution: STUDIO_HDRI_ASSET.attribution,
  title: 'Lamborghini Gallardo (1ª geração · Coupé)',
  licenseId: 'CC-BY-4.0',
  licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
  author: 'ALIEEEN',
  authorUrl: 'https://sketchfab.com/ALIEEEN',
  sourceUrl:
    'https://sketchfab.com/3d-models/free-lamborghini-gallardo-2004-e6a7d7e98f4c46ca841eb930184b0f09',
  checksumSha256: '8f249dffc5ffbdf03044ee22829b8fdf1a6b71bcf5160a2b4e13fba605919e57',
  fileSizeBytes: 6_665_604,
  triangleCount: 82_146,
  correspondence: 'generation_representative',
  correspondenceNote:
    'Modelo 3D representativo da família Lamborghini Gallardo (carroceria Coupé, 2004–2013).',
  eligibleFamilyLabel: 'Lamborghini Gallardo (1ª Geração)',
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
  {
    metadata: HONDA_CIVIC_EG6_ASSET,
    matches: ({ manufacturer, model, modelYear }) => {
      const mfg = manufacturer.trim().toLowerCase();
      const mdl = model.trim().toLowerCase();
      if (mfg !== 'honda' || mdl !== 'civic') return false;
      return modelYear !== null && modelYear >= 1991 && modelYear <= 1995;
    },
  },
  {
    metadata: PEUGEOT_208_CMP_ASSET,
    matches: ({ manufacturer, model, modelYear }) => {
      const mfg = manufacturer.trim().toLowerCase();
      const mdl = model.trim().toLowerCase();
      if (mfg !== 'peugeot' || mdl !== '208') return false;
      return modelYear !== null && modelYear >= 2020;
    },
  },
  {
    metadata: LAMBORGHINI_GALLARDO_ASSET,
    matches: ({ manufacturer, model }) => {
      const mfg = manufacturer.trim().toLowerCase();
      const mdl = model.trim().toLowerCase();
      return mfg === 'lamborghini' && mdl === 'gallardo';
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
 * on /garagem (always clearly labeled with author, license, and correspondence level).
 */
export function getGateG8ShowcaseAsset(assetId?: string): Homologated3dAssetMetadata {
  if (assetId) {
    const matched = HOMOLOGATED_3D_ENTRIES.find((entry) => entry.metadata.assetId === assetId);
    if (matched) return matched.metadata;
  }
  return FIAT_UNO_2001_ASSET;
}

export function listHomologated3dAssets(): readonly Homologated3dAssetMetadata[] {
  return HOMOLOGATED_3D_ENTRIES.map((entry) => entry.metadata);
}
