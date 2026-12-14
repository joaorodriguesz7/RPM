import { createHash } from 'node:crypto';
import sharp from 'sharp';

/**
 * Pure visual validation, licensing, SHA-256 + perceptual dHash (64-bit) deduplication,
 * and WebP optimization utilities for the RPM batch photographic importer.
 */

export type PhotoSourceProvider =
  | 'carimages_hf'
  | 'carimages_org'
  | 'wikimedia_commons'
  | 'carapi_trustcar'
  | 'openverse';

export type PhotoMatchLevel =
  | 'exact_version_year'
  | 'facelift_match'
  | 'generation_representative';

export interface CandidatePhoto {
  provider: PhotoSourceProvider;
  sourceUrl: string;
  renderUrl: string;
  sourcePageUrl: string;
  filename: string;
  licenseCode: string;
  licenseName: string;
  licenseUrl: string | null;
  creatorName: string;
  attributionText: string;
  width: number | null;
  height: number | null;
  sourceSha256: string | null;
  sourcePhash: string | null;
  carimagesUrl: string | null;
  carimagesGenSlug: string | null;
  detectedYear: number | null;
}

export interface ProcessedPhotoAsset {
  rawSha256: string;
  dhash64: string;
  webpBuffer: Buffer;
  webpSha256: string;
  webpBytes: number;
  width: number;
  height: number;
  originalBytes: number;
}

/**
 * Strict open-license allowlist (CC0, Public Domain, CC-BY, CC-BY-SA).
 * Explicitly rejects NC, ND, All-Rights-Reserved, Fair Use, or unknown licenses.
 */
const ALLOWED_LICENSE_PATTERNS: readonly RegExp[] = [
  /^cc0(?:[-_\s]?1\.0)?$/i,
  /^pd(?:m|[-_\s]?1\.0)?$/i,
  /^public[\s_-]*domain/i,
  /^cc[-_\s]?by(?:[-_\s]?(?:2\.0|2\.5|3\.0|4\.0))?$/i,
  /^cc[-_\s]?by[-_\s]?sa(?:[-_\s]?(?:2\.0|2\.5|3\.0|4\.0))?$/i,
  /^by(?:[-_\s]?sa)?$/i,
];

const REJECTED_LICENSE_PATTERNS: readonly RegExp[] = [
  /\bnc\b/i,
  /\bnd\b/i,
  /non[-_\s]?commercial/i,
  /no[-_\s]?deriv/i,
  /fair[\s_-]*use/i,
  /all[\s_-]*rights/i,
  /copyrighted/i,
  /restricted/i,
];

export function isLicenseAllowed(rawLicense: string | null | undefined): boolean {
  if (!rawLicense) return false;
  const cleaned = rawLicense.trim();
  if (!cleaned) return false;
  for (const reject of REJECTED_LICENSE_PATTERNS) {
    if (reject.test(cleaned)) return false;
  }
  return ALLOWED_LICENSE_PATTERNS.some((rx) => rx.test(cleaned));
}

export function normalizeLicenseCode(rawLicense: string): string {
  const s = rawLicense.trim().toLowerCase().replace(/\s+/g, '-');
  if (s === 'by') return 'CC-BY-4.0';
  if (s === 'by-sa') return 'CC-BY-SA-4.0';
  if (s === 'pdm' || s === 'pd' || s.startsWith('public-domain')) return 'Public-Domain';
  if (s.startsWith('cc0')) return 'CC0-1.0';
  return rawLicense.trim().toUpperCase().replace(/\s+/g, '-').slice(0, 40);
}

/**
 * Rejects interiors, engines, dashboards, concepts, motorsport/autocross, rear-only views,
 * emergency vehicles, close-ups, diagrams, toys, and heavily modified/tuned cars.
 */
export const REJECTED_EXTERIOR_PATTERNS: readonly RegExp[] = [
  /\blogo\b/i,
  /\bemblem\b/i,
  /\bbadge\b/i,
  /\binterior\b/i,
  /\binnenraum\b/i,
  /\barmaturenbrett\b/i,
  /\bmotorraum\b/i,
  /\bdashboard\b/i,
  /\bdash\b/i,
  /\bpainel\b/i,
  /\buconnect\b/i,
  /\binfotainment\b/i,
  /\bmultim[ií]dia\b/i,
  /\bscreen\b/i,
  /\bdisplay\b/i,
  /\bgauge\b/i,
  /\bspeedometer\b/i,
  /\btachometer\b/i,
  /\binstrument\b/i,
  /\bcockpit\b/i,
  /\bcabin\b/i,
  /\bcabine\b/i,
  /\bsteering\b/i,
  /\bseat\b/i,
  /\bbanco\b/i,
  /\btrunk\b/i,
  /\bboot\b/i,
  /\bengine\b/i,
  /\bmotor\b/i,
  /\bconcept\b/i,
  /\bprototype\b/i,
  /\bprot[oó]tipo\b/i,
  /\bmotorsport\b/i,
  /\bracing\b/i,
  /\brace\b/i,
  /\brallye?\b/i,
  /\bautocross\b/i,
  /\bkarting\b/i,
  /\bgrand[\s_-]*prix\b/i,
  /\bexhibici[oó]n\b/i,
  /\bstock[\s_-]*car\b/i,
  /\btuned\b/i,
  /\bheadlight\b/i,
  /\btaillight\b/i,
  /\bfarol\b/i,
  /\blanterna\b/i,
  /\bwheel\b/i,
  /\brim\b/i,
  /\broda\b/i,
  /\bcrash\b/i,
  /\bwreck\b/i,
  /\baccident\b/i,
  /\bpolice\b/i,
  /\bpol[ií]cia\b/i,
  /\bviatura\b/i,
  /\btaxi\b/i,
  /\bambulance\b/i,
  /\bambul[aâ]ncia\b/i,
  /\btoy\b/i,
  /\bmodel[\s_-]*car\b/i,
  /\bdiecast\b/i,
  /\bdrawing\b/i,
  /\bdiagram\b/i,
  /\bsketch\b/i,
  /\brender\b/i,
  /\brear[\s_-]*view\b/i,
  /\bheck\b/i,
  /\btraseira\b/i,
  /\b--\s*rear\b/i,
  /\(rear\)/i,
  /\bside[\s_-]*mirror\b/i,
];

export function isExteriorFilenameValid(filename: string): boolean {
  const decoded = filename.replace(/[_]+/g, ' ');
  return !REJECTED_EXTERIOR_PATTERNS.some((rx) => rx.test(decoded));
}

export function extractPhotoYearFromText(text: string): number | null {
  const normalized = text.replace(/[_-]+/g, ' ');
  // Prefer a leading model year like "2018 Honda Civic ..." over a capture date at the end ("... 2022-05-18")
  const leading = /^\s*(?:file:\s*)?(19[89]\d|20[0-2]\d)\b/i.exec(normalized);
  if (leading?.[1]) {
    const y = Number.parseInt(leading[1], 10);
    if (y >= 1980 && y <= 2027) return y;
  }

  // Strip ISO capture dates (YYYY-MM-DD / YYYYMMDD) so photo upload/capture dates aren't mistaken for model year
  const withoutDates = normalized
    .replace(/\b20\d{2}\s+\d{2}\s+\d{2}\b/g, ' ')
    .replace(/\b20\d{6}\b/g, ' ');

  const matches = [...withoutDates.matchAll(/\b(19[89]\d|20[0-2]\d)\b/g)]
    .map((m) => Number.parseInt(m[1]!, 10))
    .filter((y) => y >= 1980 && y <= 2027);

  if (matches.length === 0) return null;
  return matches[0]!;
}

/**
 * Computes a 64-bit difference perceptual hash (dHash) using sharp (9x8 grayscale grid).
 * Returns a 16-char lowercase hex string.
 */
export async function computeDHash64(imageBuffer: Buffer): Promise<string> {
  const { data } = await sharp(imageBuffer)
    .rotate()
    .greyscale()
    .resize(9, 8, { fit: 'fill' })
    .raw()
    .toBuffer({ resolveWithObject: true });

  let bits = BigInt(0);
  let bitIndex = BigInt(0);
  for (let row = 0; row < 8; row += 1) {
    for (let col = 0; col < 8; col += 1) {
      const left = data[row * 9 + col] ?? 0;
      const right = data[row * 9 + col + 1] ?? 0;
      if (left > right) {
        bits |= BigInt(1) << bitIndex;
      }
      bitIndex += BigInt(1);
    }
  }
  return bits.toString(16).padStart(16, '0');
}

/**
 * Computes Hamming distance between two 64-bit hex perceptual hashes (dHash or pHash).
 */
export function perceptualHashDistance(hexA: string, hexB: string): number {
  if (!/^[0-9a-f]{16}$/i.test(hexA) || !/^[0-9a-f]{16}$/i.test(hexB)) {
    return 64;
  }
  let xor = BigInt(`0x${hexA}`) ^ BigInt(`0x${hexB}`);
  let dist = 0;
  while (xor > BigInt(0)) {
    dist += Number(xor & BigInt(1));
    xor >>= BigInt(1);
  }
  return dist;
}

/**
 * Validates visual quality (dimensions, aspect ratio, non-blank pixel variance),
 * computes raw SHA-256 + 64-bit perceptual dHash, and optimizes to WebP (<= 960px wide).
 */
export async function verifyAndOptimizeToWebp(rawBuffer: Buffer): Promise<ProcessedPhotoAsset> {
  const image = sharp(rawBuffer).rotate();
  const meta = await image.metadata();
  const width = meta.width ?? 0;
  const height = meta.height ?? 0;

  if (width < 600 || height < 320) {
    throw new Error(`Low resolution (${width}x${height})`);
  }
  const ratio = width / height;
  if (ratio < 1.1 || ratio > 2.45) {
    throw new Error(`Invalid aspect ratio (${ratio.toFixed(2)})`);
  }

  // Non-blank / non-corrupt visual variance check
  const stats = await sharp(rawBuffer).stats();
  const maxStdev = Math.max(...stats.channels.map((c) => c.stdev));
  if (maxStdev < 14) {
    throw new Error(`Image appears blank or flat placeholder (stdev=${maxStdev.toFixed(1)})`);
  }

  const rawSha256 = createHash('sha256').update(rawBuffer).digest('hex');
  const dhash64 = await computeDHash64(rawBuffer);

  const webpResult = await sharp(rawBuffer)
    .rotate()
    .resize({ width: 960, withoutEnlargement: true })
    .webp({ quality: 78, effort: 4 })
    .toBuffer({ resolveWithObject: true });

  const webpSha256 = createHash('sha256').update(webpResult.data).digest('hex');

  return {
    rawSha256,
    dhash64,
    webpBuffer: webpResult.data,
    webpSha256,
    webpBytes: webpResult.data.length,
    width: webpResult.info.width,
    height: webpResult.info.height,
    originalBytes: rawBuffer.length,
  };
}

/**
 * Converts a full Wikimedia Commons file URL to its 960px thumb URL when applicable.
 */
export function toWikimediaThumb960Url(sourceUrl: string): string {
  const clean = sourceUrl.split('?')[0]!;
  if (clean.startsWith('https://thumb.wikimedia.org/wikipedia/commons/')) {
    return clean;
  }
  const match = /^https:\/\/upload\.wikimedia\.org\/wikipedia\/commons\/([0-9a-f]\/[0-9a-f]{2}\/([^/]+))$/i.exec(
    clean,
  );
  if (!match?.[1] || !match[2]) return clean;
  const relPath = match[1];
  const fileName = match[2];
  // SVGs/GIFs shouldn't be imported anyway; PNG/JPG/WEBP get standard 960px thumb
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg') || lower.endsWith('.png') || lower.endsWith('.webp')) {
    return `https://thumb.wikimedia.org/wikipedia/commons/thumb/${relPath}/960px-${fileName}`;
  }
  return clean;
}

/**
 * Classifies how accurately a candidate photo matches a target vehicle version's year/generation.
 * Returns null if the candidate belongs to an incompatible generation/era (NEVER allow cross-generation!).
 */
export function evaluateGenerationCompatibility(params: {
  targetYear: number;
  photoYear: number | null;
  carimagesGenSlug: string | null;
  manufacturer: string;
  model: string;
  subModel: string;
  versionName: string;
  filename: string;
}): { matchLevel: PhotoMatchLevel; isRepresentative: boolean; score: number } | null {
  const { targetYear, photoYear, manufacturer, model, subModel, versionName, filename } = params;
  const normFile = filename
    .replace(/[_-]+/g, ' ')
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '');
  const normVer = versionName.toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '');
  const normSub = subModel.toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '');
  const normMod = model.toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '');
  const normMfg = manufacturer.toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '');

  // Hard body/submodel guards (never mix Sedan on Hatch, Corolla Sedan on Corolla Cross, etc.)
  if (normSub === 'corolla cross' && !/corolla[\s_-]*cross/.test(normFile)) return null;
  if (normSub === 'corolla' && /corolla[\s_-]*cross/.test(normFile)) return null;
  if (normSub === 'dolphin mini' && !/(seagull|dolphin[\s_-]*mini)/.test(normFile)) return null;
  if (normSub === 'dolphin' && /(seagull|dolphin[\s_-]*mini)/.test(normFile)) return null;
  if (normSub === 'song pro' && !/song[\s_-]*pro/.test(normFile)) return null;
  if (normSub === 'song plus' && (/song[\s_-]*pro/.test(normFile) || /\bseal\b/.test(normFile))) return null;
  if (normMod === 'gol' && /\b(sedan|voyage|saveiro|parati|golf|polo|mk1|gol[\s_-]*i\b|gol[\s_-]*ii\b|gol[\s_-]*iii\b|gol[\s_-]*g[1-4]\b)/.test(normFile)) {
    return null;
  }
  if (normMod === 'onix' && /\bhatch\b/.test(normVer) && /\b(sedan|plus)\b/.test(normFile)) {
    return null;
  }
  if (normMod === 'civic' && /\bcoupe\b/.test(normVer) && /\bhatchback\b/.test(normFile)) {
    return null;
  }
  if (normMod === 'civic' && /\bsedan\b/.test(normVer) && /\b(coupe|hatchback|type[\s_-]*r)\b/.test(normFile)) {
    return null;
  }
  if (normMfg === 'ford' && normMod === 'ka' && /\blaser\b/.test(normFile)) {
    return null;
  }
  if (normMfg === 'chevrolet' && normMod === 'montana' && /\bpontiac\b/.test(normFile)) {
    return null;
  }

  // Known BR generation year boundaries to forbid cross-generation contamination
  const genEra = (yr: number): string | null => {
    const k = `${normMfg}::${normMod}`;
    if (k === 'fiat::uno') return yr <= 2013 ? 'uno-mille' : 'uno-novo';
    if (k === 'fiat::strada') return yr <= 2020 ? 'strada-g1' : 'strada-g2';
    if (k === 'chevrolet::montana') return yr <= 2010 ? 'montana-g1' : yr <= 2021 ? 'montana-g2' : 'montana-g3';
    if (k === 'chevrolet::prisma') return yr <= 2012 ? 'prisma-g1' : 'prisma-g2';
    if (k === 'chevrolet::onix') return yr <= 2019 ? 'onix-g1' : 'onix-g2';
    if (k === 'ford::ka') return yr <= 2007 ? 'ka-g1' : yr <= 2013 ? 'ka-g2' : 'ka-g3';
    if (k === 'honda::hr-v') return yr <= 2021 ? 'hrv-g1' : 'hrv-g2';
    if (k === 'honda::civic') {
      if (yr <= 2000) return 'civic-g6';
      if (yr <= 2006) return 'civic-g7';
      if (yr <= 2011) return 'civic-g8';
      if (yr <= 2016) return 'civic-g9';
      if (yr <= 2021) return 'civic-g10';
      return 'civic-g11';
    }
    if (k === 'hyundai::creta') return yr <= 2021 ? 'creta-g1' : 'creta-g2';
    if (k === 'hyundai::hb20') return yr <= 2019 ? 'hb20-g1' : yr <= 2022 ? 'hb20-g2' : 'hb20-g2-fl';
    if (k === 'nissan::versa') return yr <= 2019 ? 'versa-g1' : 'versa-g2';
    if (k === 'nissan::sentra') return yr <= 2012 ? 'sentra-b16' : yr <= 2019 ? 'sentra-b17' : 'sentra-b18';
    if (k === 'volkswagen::polo') return yr <= 2016 ? 'polo-prev' : 'polo-mqb';
    if (k === 'volkswagen::gol') return yr <= 2008 ? 'gol-g1-g4' : yr <= 2016 ? 'gol-g5-g6' : 'gol-g7-g8';
    if (k === 'toyota::corolla') return yr <= 2014 ? 'corolla-e140' : yr <= 2019 ? 'corolla-e170' : 'corolla-e210';
    return null;
  };

  if (photoYear !== null) {
    const targetEra = genEra(targetYear);
    const photoEra = genEra(photoYear);
    if (targetEra && photoEra && targetEra !== photoEra) {
      return null; // Strictly forbid cross-generation photo!
    }

    const diff = Math.abs(photoYear - targetYear);
    if (diff > 5) {
      // Allow up to 6 years ONLY for current-gen models produced unchanged into 2026/2027 (e.g. 2021 photo of 2027 model)
      if (!(targetYear >= 2024 && photoYear >= 2020 && diff <= 6)) {
        return null;
      }
    }

    if (diff <= 1) {
      return { matchLevel: 'exact_version_year', isRepresentative: false, score: 100 - diff * 5 };
    }
    if (diff <= 3) {
      return { matchLevel: 'facelift_match', isRepresentative: false, score: 85 - diff * 4 };
    }
    return { matchLevel: 'generation_representative', isRepresentative: true, score: 70 - diff * 3 };
  }

  // No explicit year in filename — inspect generation slug clues (e.g., "mk2", "g2", "b18", "e210")
  if (params.carimagesGenSlug) {
    const g = params.carimagesGenSlug.toLowerCase();
    if (normMod === 'civic') {
      if (targetYear <= 2000 && !/(6th|ek|ej|199)/.test(g)) return null;
      if (targetYear >= 2012 && targetYear <= 2016 && !/(9th|fb|fg|201[2-6])/.test(g)) return null;
      if (targetYear >= 2017 && targetYear <= 2021 && !/(10th|fc|fk|201[7-9]|202[01])/.test(g)) return null;
      if (targetYear >= 2022 && !/(11th|fe|fl|202[2-7])/.test(g)) return null;
    }
    if (normMod === 'uno' && targetYear <= 2005 && /(327|way|novo|vivace|201)/.test(g)) return null;
    if (normMod === 'uno' && targetYear >= 2011 && /(146|mille|198|199)/.test(g)) return null;
  }

  // When year isn't in filename on a multi-era model older than 2015, require explicit year or gen match
  if (targetYear <= 2014 && genEra(targetYear) !== null && !params.carimagesGenSlug) {
    return null;
  }

  return { matchLevel: 'generation_representative', isRepresentative: true, score: 62 };
}
