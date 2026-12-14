import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { and, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { createTransactionalDb } from '@/infrastructure/db/client';
import {
  NEON_SAFE_BUDGET_MB,
  loadLocalEnvFiles,
  sanitizeErrorMessage,
} from '@/infrastructure/db/env';
import {
  dataSources,
  manufacturers,
  sourceEvidence,
  vehicleAssets,
  vehicleGenerations,
  vehicleModels,
  vehicleVersions,
} from '@/infrastructure/db/schema';
import { normalizeSearchText, slugify } from '@/modules/ingestion/domain/normalizer';
import {
  assertAllowedIngestionUrl,
  safeIngestionFetch,
  type IngestionFetcher,
} from '@/modules/ingestion/infrastructure/http-client';
import { runStorageAudit } from './storage-audit';

export const ALLOWED_WIKIMEDIA_HOSTS = new Set<string>([
  'commons.wikimedia.org',
  'upload.wikimedia.org',
  'thumb.wikimedia.org',
]);

const WIKIMEDIA_ALLOWED_IMAGE_PREFIXES = [
  'https://upload.wikimedia.org/wikipedia/commons/',
  'https://thumb.wikimedia.org/wikipedia/commons/',
] as const;

const WIKIMEDIA_API_URL = 'https://commons.wikimedia.org/w/api.php';
const WIKIMEDIA_USER_AGENT =
  'RPM-Automotive-Media/0.2 (private-academic; +https://github.com/joaorodriguesz7/RPM)';

const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);

/**
 * Strict exclusion patterns preventing interiors, dashboards, concepts, race cars,
 * close-ups, emergency vehicles, diagrams, watermarks, or toys from entering the catalog.
 */
const REJECTED_TITLE_PATTERNS = [
  /\blogo\b/i,
  /\bemblem\b/i,
  /\bbadge\b/i,
  /\binterior\b/i,
  /\binnenraum\b/i,
  /\barmaturenbrett\b/i,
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
  /\bheadlight\b/i,
  /\btaillight\b/i,
  /\bfarol\b/i,
  /\blanterna\b/i,
  /\bfront[\s_-]*end\b/i,
  /\brear[\s_-]*end\b/i,
  /\bwheel\b/i,
  /\brim\b/i,
  /\broda\b/i,
  /\bclose[\s_-]*up\b/i,
  /\bcloseup\b/i,
  /\bdetail\b/i,
  /\bkey\b/i,
  /\bcrash\b/i,
  /\bwreck\b/i,
  /\baccident\b/i,
  /\bdamaged\b/i,
  /\btaxi\b/i,
  /\bpolice\b/i,
  /\bpol[ií]cia\b/i,
  /\bambulance\b/i,
  /\bambul[aâ]ncia\b/i,
  /\bviatura\b/i,
  /\bbombeiro\b/i,
  /\bwatermark\b/i,
  /\bshutterstock\b/i,
  /\bgetty\b/i,
  /\balamy\b/i,
  /\bdiagram\b/i,
  /\bblueprint\b/i,
  /\bcutaway\b/i,
  /\bsketch\b/i,
  /\bdrawing\b/i,
  /\bicon\b/i,
  /\bposter\b/i,
  /\bbrochure\b/i,
  /\bplaque\b/i,
  /\bdiecast\b/i,
  /\bscale[\s_-]*model\b/i,
  /\bhot[\s_-]*wheels\b/i,
  /\btoy\b/i,
  /\.svg$/i,
];

/**
 * Curated high-precision Wikimedia Commons search queries for every Brazilian catalog model.
 * Uses multiple clean exterior queries so each model builds a diverse pool of distinct photos.
 */
const CURATED_SEARCH_QUERIES: Record<string, string[]> = {
  'fiat::uno': ['Fiat Uno Way', 'Fiat Uno Mille', 'Fiat Uno 2015', 'Fiat Uno Brazil'],
  'volkswagen::gol': ['Volkswagen Gol G5 G6 G7', 'Volkswagen Gol 2018', 'Volkswagen Gol Brazil'],
  'chevrolet::celta': ['Chevrolet Celta', 'Chevrolet Celta Brazil'],
  'chevrolet::prisma': ['Chevrolet Prisma sedan', 'Chevrolet Prisma 2017', 'Chevrolet Prisma'],
  'chevrolet::onix': ['Chevrolet Onix 2020', 'Chevrolet Onix hatch', 'Chevrolet Onix'],
  'chevrolet::onix-plus': ['Chevrolet Onix Plus', 'Chevrolet Onix Sedan', 'Chevrolet Onix'],
  'chevrolet::tracker': ['Chevrolet Tracker 2020', 'Chevrolet Tracker SUV', 'Chevrolet Tracker'],
  'chevrolet::spin': ['Chevrolet Spin MPV', 'Chevrolet Spin'],
  'chevrolet::montana': ['Chevrolet Montana 2023', 'Chevrolet Montana pickup', 'Chevrolet Montana'],
  'chevrolet::s10': ['Chevrolet S10 2020', 'Chevrolet S10 pickup', 'Chevrolet S10'],
  'chevrolet::corsa': ['Chevrolet Corsa sedan hatch', 'Chevrolet Corsa Brazil'],
  'honda::civic': ['Honda Civic 2022 sedan', 'Honda Civic 2019 sedan', 'Honda Civic hybrid sedan'],
  'honda::fit': ['Honda Fit 2018', 'Honda Fit 2015', 'Honda Fit'],
  'honda::city': ['Honda City 2022 sedan', 'Honda City hatchback', 'Honda City'],
  'honda::hr-v': ['Honda HR-V 2023', 'Honda HR-V 2020', 'Honda HR-V'],
  'toyota::corolla': ['Toyota Corolla 2020 sedan', 'Toyota Corolla 2023 hybrid', 'Toyota Corolla sedan'],
  'toyota::corolla-cross': ['Toyota Corolla Cross 2022', 'Toyota Corolla Cross'],
  'toyota::yaris': ['Toyota Yaris 2020', 'Toyota Yaris sedan', 'Toyota Yaris hatch'],
  'toyota::hilux': ['Toyota Hilux 2021', 'Toyota Hilux 2018', 'Toyota Hilux'],
  'hyundai::hb20': ['Hyundai HB20 2023', 'Hyundai HB20 2020', 'Hyundai HB20'],
  'hyundai::creta': ['Hyundai Creta 2022', 'Hyundai Creta 2020', 'Hyundai Creta'],
  'fiat::strada': ['Fiat Strada 2021 pickup', 'Fiat Strada 2023', 'Fiat Strada Volcano', 'Fiat Strada Freedom'],
  'fiat::argo': ['Fiat Argo 2020', 'Fiat Argo 2018', 'Fiat Argo'],
  'fiat::mobi': ['Fiat Mobi 2020', 'Fiat Mobi'],
  'fiat::pulse': ['Fiat Pulse 2022', 'Fiat Pulse Abarth', 'Fiat Pulse'],
  'fiat::fastback': ['Fiat Fastback 2023', 'Fiat Fastback'],
  'fiat::toro': ['Fiat Toro 2022', 'Fiat Toro 2020', 'Fiat Toro'],
  'fiat::cronos': ['Fiat Cronos 2020', 'Fiat Cronos'],
  'fiat::palio': ['Fiat Palio 2015', 'Fiat Palio Weekend', 'Fiat Palio'],
  'byd::dolphin': ['BYD Dolphin', 'BYD Dolphin Mini', 'BYD Seagull'],
  'byd::song-plus': ['BYD Song Plus', 'BYD Seal U'],
  'byd::yuan-plus': ['BYD Yuan Plus', 'BYD Atto 3'],
  'gwm::haval-h6': ['Haval H6 2022', 'Haval H6 PHEV', 'Haval H6'],
  'gwm::ora-03': ['ORA Good Cat', 'ORA 03', 'ORA Funky Cat'],
  'volkswagen::polo': ['Volkswagen Polo 2020', 'Volkswagen Polo 2023', 'Volkswagen Polo Mk6'],
  'volkswagen::virtus': ['VW Virtus', 'Volkswagen Virtus', 'Virtus sedan'],
  'volkswagen::t-cross': ['Volkswagen T-Cross 2020', 'Volkswagen T-Cross'],
  'volkswagen::nivus': ['Volkswagen Nivus 2021', 'Volkswagen Nivus'],
  'volkswagen::saveiro': ['Volkswagen Saveiro 2018', 'Volkswagen Saveiro'],
  'volkswagen::fox': ['Volkswagen Fox 2015', 'Volkswagen Fox'],
  'ford::ka': ['Ford Ka 2019', 'Ford Ka sedan', 'Ford Ka'],
  'ford::fiesta': ['Ford Fiesta 2017', 'Ford Fiesta 2015', 'Ford Fiesta'],
  'ford::ranger': ['Ford Ranger 2023', 'Ford Ranger 2020', 'Ford Ranger'],
  'ford::maverick': ['Ford Maverick 2022 pickup', 'Ford Maverick'],
  'jeep::renegade': ['Jeep Renegade 2022', 'Jeep Renegade 2019', 'Jeep Renegade'],
  'jeep::compass': ['Jeep Compass 2022', 'Jeep Compass 2020', 'Jeep Compass'],
  'renault::kwid': ['Renault Kwid 2022', 'Renault Kwid E-Tech', 'Renault Kwid'],
  'renault::kardian': ['Renault Kardian 2024', 'Renault Kardian'],
  'renault::duster': ['Renault Duster 2021', 'Renault Duster'],
  'renault::sandero': ['Renault Sandero 2019', 'Renault Sandero'],
  'nissan::kicks': ['Nissan Kicks 2022', 'Nissan Kicks'],
  'nissan::versa': ['Nissan Versa 2021', 'Nissan Versa'],
  'nissan::sentra': ['Nissan Sentra 2023', 'Nissan Sentra 2020', 'Nissan Sentra'],
  'peugeot::208': ['Peugeot 208 2021', 'Peugeot 208 II', 'Peugeot 208'],
  'peugeot::2008': ['Peugeot 2008 2022', 'Peugeot 2008 II', 'Peugeot 2008'],
  'citroen::c3': ['Citroen C3 2022', 'Citroen C3'],
  'caoa-chery::tiggo-5x': ['Chery Tiggo 5x', 'Chery Tiggo 4'],
  'caoa-chery::tiggo-7': ['Chery Tiggo 7 Pro', 'Chery Tiggo 7'],
  'caoa-chery::tiggo-8': ['Chery Tiggo 8 Pro', 'Chery Tiggo 8'],
  'ferrari::360': ['Ferrari 360 Challenge Stradale', 'Ferrari 360 Modena'],
  'lamborghini::gallardo': ['Lamborghini Gallardo Super Trofeo Stradale', 'Lamborghini Gallardo'],
  'maserati::granturismo': ['Maserati GranTurismo MC Stradale', 'Maserati GranTurismo'],
};

/**
 * Accepted alternate model tokens in Wikimedia Commons filenames (e.g. international sister names
 * of the exact same vehicle sold in Brazil).
 */
const MODEL_TITLE_ALIASES: Record<string, string[][]> = {
  'gwm::ora-03': [['ora', '03'], ['ora', 'good', 'cat'], ['ora', 'funky', 'cat']],
  'byd::yuan-plus': [['yuan', 'plus'], ['atto', '3']],
  'byd::dolphin': [['dolphin'], ['seagull']],
  'byd::song-plus': [['song', 'plus'], ['seal', 'u']],
  'chevrolet::onix-plus': [['onix', 'plus'], ['onix', 'sedan'], ['onix']],
  'honda::hr-v': [['hr-v'], ['hrv']],
  'volkswagen::t-cross': [['t-cross'], ['tcross']],
  'caoa-chery::tiggo-5x': [['tiggo', '5x'], ['tiggo', '4']],
  'caoa-chery::tiggo-7': [['tiggo', '7']],
  'caoa-chery::tiggo-8': [['tiggo', '8']],
  'maserati::granturismo': [['granturismo'], ['gran', 'turismo']],
};

const WikimediaExtMetadataFieldSchema = z.object({
  value: z.union([z.string(), z.number()]).optional(),
});

const WikimediaImageInfoSchema = z.object({
  url: z.string().url(),
  thumburl: z.string().url().optional(),
  descriptionurl: z.string().url().optional(),
  mime: z.string().optional(),
  width: z.number().int().optional(),
  height: z.number().int().optional(),
  sha1: z.string().optional(),
  extmetadata: z.record(z.string(), WikimediaExtMetadataFieldSchema).optional(),
});

const WikimediaQueryResponseSchema = z.object({
  query: z
    .object({
      pages: z.record(
        z.string(),
        z.object({
          pageid: z.number().int().optional(),
          title: z.string(),
          imageinfo: z.array(WikimediaImageInfoSchema).optional(),
        }),
      ),
    })
    .optional(),
});

export interface VerifiedWikimediaPhotoCandidate {
  title: string;
  imageUrl: string;
  sourcePageUrl: string;
  licenseId: string;
  authorAttribution: string;
  mime: string;
  width: number;
  height: number;
  sha1: string | null;
  detectedYear: number | null;
  relevanceScore: number;
}

export interface VerifiedPhotoWithHash {
  candidate: VerifiedWikimediaPhotoCandidate;
  sha256: string;
  bytes: number;
}

export interface ParsedSeedPhotosArgs {
  dryRun: boolean;
  force: boolean;
  limit: number | null;
  maxPhotosPerModel: number;
}

export function parseSeedPhotosArgs(argv: readonly string[]): ParsedSeedPhotosArgs {
  let dryRun = false;
  let force = false;
  let limit: number | null = null;
  let maxPhotosPerModel = 6;

  for (const arg of argv) {
    if (arg === '--dry-run') {
      dryRun = true;
      continue;
    }
    if (arg === '--force') {
      force = true;
      continue;
    }
    if (arg.startsWith('--limit=')) {
      const parsed = Number.parseInt(arg.slice('--limit='.length), 10);
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > 500) {
        throw new Error('--limit deve ser inteiro entre 1 e 500.');
      }
      limit = parsed;
      continue;
    }
    if (arg.startsWith('--max-photos=')) {
      const parsed = Number.parseInt(arg.slice('--max-photos='.length), 10);
      if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 10) {
        maxPhotosPerModel = parsed;
      }
    }
  }

  return { dryRun, force, limit, maxPhotosPerModel };
}

export function stripUtmQueryParams(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    for (const key of [...parsed.searchParams.keys()]) {
      if (key.toLowerCase().startsWith('utm_')) {
        parsed.searchParams.delete(key);
      }
    }
    return parsed.toString();
  } catch {
    return rawUrl;
  }
}

export function isAllowedWikimediaImageUrl(url: string): boolean {
  return WIKIMEDIA_ALLOWED_IMAGE_PREFIXES.some((prefix) => url.startsWith(prefix));
}

export function stripHtmlToText(raw: string | number | undefined | null): string {
  if (raw === undefined || raw === null) return '';
  return String(raw)
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;|&apos;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseVerifiedWikimediaLicense(rawLicense: string | undefined | null): string | null {
  if (!rawLicense) return null;
  const cleaned = normalizeSearchText(rawLicense).replace(/_/g, ' ');
  if (!cleaned) return null;

  if (
    /\bnc\b|non-?commercial|\bnd\b|no-?deriv|fair\s*use|copyrighted|restricted|all\s*rights\s*reserved|unknown/.test(
      cleaned,
    )
  ) {
    return null;
  }

  if (/\bcc0\b|creative\s+commons\s+zero/.test(cleaned)) return 'CC0-1.0';
  if (/\bpublic\s+domain\b|\bpd\b/.test(cleaned)) return 'Public Domain';
  if (/cc[\s-]*by[\s-]*sa[\s-]*4\.0/.test(cleaned)) return 'CC-BY-SA-4.0';
  if (/cc[\s-]*by[\s-]*4\.0/.test(cleaned)) return 'CC-BY-4.0';
  if (/cc[\s-]*by[\s-]*sa[\s-]*3\.0/.test(cleaned)) return 'CC-BY-SA-3.0';
  if (/cc[\s-]*by[\s-]*3\.0/.test(cleaned)) return 'CC-BY-3.0';
  if (/cc[\s-]*by[\s-]*sa[\s-]*2\.5/.test(cleaned)) return 'CC-BY-SA-2.5';
  if (/cc[\s-]*by[\s-]*sa[\s-]*2\.0/.test(cleaned)) return 'CC-BY-SA-2.0';
  if (/cc[\s-]*by[\s-]*2\.0/.test(cleaned)) return 'CC-BY-2.0';

  return null;
}

function extractYearFromTitle(title: string): number | null {
  const match = /\b(199\d|20[0-2]\d)\b/.exec(title);
  if (!match?.[1]) return null;
  const year = Number.parseInt(match[1], 10);
  return year >= 1990 && year <= 2028 ? year : null;
}

function titleMatchesModel(
  normTitle: string,
  manufacturerSlug: string,
  model: string,
  modelSlug: string,
): boolean {
  const aliasKey = `${manufacturerSlug}::${modelSlug}`;
  const aliasGroups = MODEL_TITLE_ALIASES[aliasKey];
  if (aliasGroups) {
    if (aliasGroups.some((tokens) => tokens.every((tok) => normTitle.includes(tok)))) {
      return true;
    }
  }

  const normModel = normalizeSearchText(model);
  const compactTitle = normTitle.replace(/[^a-z0-9]/g, '');
  const compactModel = normModel.replace(/[^a-z0-9]/g, '');
  if (compactModel.length >= 3 && compactTitle.includes(compactModel)) {
    return true;
  }

  return normModel
    .split(/\s+/)
    .filter((t) => t.length >= 2)
    .every((tok) => normTitle.includes(tok));
}

export function isAcceptableVehiclePhotoCandidate(input: {
  title: string;
  imageUrl: string;
  sourcePageUrl: string;
  mime?: string;
  width?: number;
  height?: number;
  sha1?: string;
  licenseShortName?: string;
  artistHtml?: string;
  creditHtml?: string;
  manufacturer: string;
  manufacturerSlug?: string;
  model: string;
  modelSlug?: string;
}): VerifiedWikimediaPhotoCandidate | null {
  const cleanImageUrl = stripUtmQueryParams(input.imageUrl);
  const cleanSourceUrl = stripUtmQueryParams(input.sourcePageUrl);

  if (!isAllowedWikimediaImageUrl(cleanImageUrl)) {
    return null;
  }
  if (!cleanSourceUrl.startsWith('https://commons.wikimedia.org/')) {
    return null;
  }
  if (!input.mime || !ALLOWED_IMAGE_MIMES.has(input.mime.toLowerCase())) {
    return null;
  }

  const width = input.width ?? 0;
  const height = input.height ?? 0;
  if (width < 600 || height < 350) {
    return null;
  }
  const aspectRatio = width / height;
  if (aspectRatio < 1.15 || aspectRatio > 2.4) {
    return null;
  }

  for (const rx of REJECTED_TITLE_PATTERNS) {
    if (rx.test(input.title)) {
      return null;
    }
  }

  const licenseId = parseVerifiedWikimediaLicense(input.licenseShortName);
  if (!licenseId) {
    return null;
  }

  const rawArtist = stripHtmlToText(input.artistHtml) || stripHtmlToText(input.creditHtml);
  const needsAttribution = licenseId !== 'CC0-1.0' && licenseId !== 'Public Domain';
  if (needsAttribution && rawArtist.length < 2) {
    return null;
  }

  const artistLabel = rawArtist.length > 0 ? rawArtist.slice(0, 120) : 'Domínio Público';
  const authorAttribution = `${artistLabel} · ${licenseId} · Wikimedia Commons`;

  const normTitle = normalizeSearchText(input.title);
  const normMfg = normalizeSearchText(input.manufacturer);
  const mfgSlug = input.manufacturerSlug ?? slugify(input.manufacturer);
  const mdlSlug = input.modelSlug ?? slugify(input.model);

  if (!titleMatchesModel(normTitle, mfgSlug, input.model, mdlSlug)) {
    return null;
  }

  let relevanceScore = 50;
  if (
    normTitle.includes(normMfg) ||
    (mfgSlug === 'volkswagen' && /\bvw\b/.test(normTitle)) ||
    (mfgSlug === 'chevrolet' && /\bgm\b/.test(normTitle)) ||
    (mfgSlug === 'caoa-chery' && /\bchery\b/.test(normTitle)) ||
    (mfgSlug === 'gwm' && /\bhaval\b|\bora\b/.test(normTitle))
  ) {
    relevanceScore += 30;
  } else {
    // Require brand match for short/generic model names to prevent false matches
    if (input.model.trim().length <= 4) {
      return null;
    }
  }

  if (licenseId === 'CC-BY-SA-4.0' || licenseId === 'CC-BY-4.0' || licenseId === 'CC0-1.0') {
    relevanceScore += 10;
  }
  if (width >= 1200) relevanceScore += 6;
  if (/\bfront\b|\b3\/4\b|\bquarter\b|\bside\b/i.test(normTitle)) relevanceScore += 6;
  if (/\brear\b|\bback\b/i.test(normTitle)) relevanceScore -= 4;

  const detectedYear = extractYearFromTitle(input.title);
  if (detectedYear && detectedYear < 1995) {
    return null;
  }
  if (detectedYear && detectedYear >= 2018) relevanceScore += 6;
  if (detectedYear && detectedYear < 2008) relevanceScore -= 6;

  return {
    title: input.title,
    imageUrl: cleanImageUrl,
    sourcePageUrl: cleanSourceUrl,
    licenseId,
    authorAttribution,
    mime: input.mime.toLowerCase(),
    width,
    height,
    sha1: input.sha1 ?? null,
    detectedYear,
    relevanceScore,
  };
}

async function verifyImageUrlHead(
  url: string,
  sha1Hint: string | null,
): Promise<{ ok: boolean; finalUrl: string; sha256: string; bytes: number }> {
  const checked = assertAllowedIngestionUrl(url, ALLOWED_WIKIMEDIA_HOSTS);
  let lastWait = 600;

  for (let attempt = 0; attempt < 3; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15_000);
    try {
      const res = await fetch(checked, {
        method: 'HEAD',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': WIKIMEDIA_USER_AGENT,
          Accept: 'image/webp,image/jpeg,image/png,*/*;q=0.8',
        },
      });
      await res.body?.cancel().catch(() => undefined);

      if (res.status === 429 || res.status >= 500) {
        const retryAfter = Number(res.headers.get('retry-after') ?? '0');
        await new Promise((r) => setTimeout(r, Math.min(Math.max(retryAfter * 1000, lastWait), 6_000)));
        lastWait *= 2;
        continue;
      }

      if (res.status === 200) {
        const contentType = res.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() ?? '';
        const contentLength = Number(res.headers.get('content-length') ?? '0');
        if (
          ALLOWED_IMAGE_MIMES.has(contentType) &&
          (contentLength === 0 || contentLength >= 5_000) &&
          isAllowedWikimediaImageUrl(checked.toString())
        ) {
          const sha256 = createHash('sha256')
            .update(`${sha1Hint ?? ''}|${checked.toString()}`)
            .digest('hex');
          return {
            ok: true,
            finalUrl: checked.toString(),
            sha256,
            bytes: contentLength,
          };
        }
      }
      return { ok: false, finalUrl: checked.toString(), sha256: '', bytes: 0 };
    } catch {
      await new Promise((r) => setTimeout(r, lastWait));
      lastWait *= 2;
    } finally {
      clearTimeout(timer);
    }
  }

  return { ok: false, finalUrl: checked.toString(), sha256: '', bytes: 0 };
}

async function findVerifiedPhotoPoolForModel(
  manufacturer: string,
  manufacturerSlug: string,
  model: string,
  modelSlug: string,
  maxPhotos: number,
  fetcher: IngestionFetcher = safeIngestionFetch,
): Promise<VerifiedPhotoWithHash[]> {
  const curatedKey = `${manufacturerSlug}::${modelSlug}`;
  const queries = CURATED_SEARCH_QUERIES[curatedKey] ?? [`${manufacturer} ${model}`];

  const byUrl = new Map<string, VerifiedWikimediaPhotoCandidate>();

  for (const query of queries) {
    const params = new URLSearchParams({
      action: 'query',
      generator: 'search',
      gsrnamespace: '6',
      gsrlimit: '22',
      gsrsearch: `${query} filetype:bitmap`,
      prop: 'imageinfo',
      iiprop: 'url|extmetadata|mime|size|sha1',
      iiurlwidth: '960',
      format: 'json',
      origin: '*',
    });

    const apiUrl = `${WIKIMEDIA_API_URL}?${params.toString()}`;
    let apiRes;
    try {
      apiRes = await fetcher(apiUrl, {
        allowedHosts: ALLOWED_WIKIMEDIA_HOSTS,
        minDelayMs: 350,
        timeoutMs: 20_000,
        retries: 3,
        maxBytes: 2_500_000,
        headers: { 'User-Agent': WIKIMEDIA_USER_AGENT },
      });
    } catch {
      continue;
    }

    if (!apiRes.ok) continue;

    let rawJson: unknown;
    try {
      rawJson = JSON.parse(apiRes.bodyText);
    } catch {
      continue;
    }

    const parsed = WikimediaQueryResponseSchema.safeParse(rawJson);
    if (!parsed.success || !parsed.data.query?.pages) continue;

    for (const page of Object.values(parsed.data.query.pages)) {
      const info = page.imageinfo?.[0];
      if (!info) continue;
      const preferredUrl = stripUtmQueryParams(info.thumburl ?? info.url);
      const meta = info.extmetadata;
      const candidate = isAcceptableVehiclePhotoCandidate({
        title: page.title,
        imageUrl: preferredUrl,
        sourcePageUrl:
          info.descriptionurl ??
          `https://commons.wikimedia.org/wiki/${encodeURIComponent(page.title.replace(/ /g, '_'))}`,
        mime: info.mime,
        width: info.width,
        height: info.height,
        sha1: info.sha1,
        licenseShortName: stripHtmlToText(meta?.LicenseShortName?.value),
        artistHtml: meta?.Artist?.value !== undefined ? String(meta.Artist.value) : undefined,
        creditHtml: meta?.Credit?.value !== undefined ? String(meta.Credit.value) : undefined,
        manufacturer,
        manufacturerSlug,
        model,
        modelSlug,
      });

      if (candidate && !byUrl.has(candidate.imageUrl)) {
        byUrl.set(candidate.imageUrl, candidate);
      }
    }

    if (byUrl.size >= maxPhotos * 2) break;
  }

  const ranked = [...byUrl.values()].sort((a, b) => b.relevanceScore - a.relevanceScore);
  const verifiedPool: VerifiedPhotoWithHash[] = [];
  const usedTitles = new Set<string>();

  for (const candidate of ranked.slice(0, maxPhotos * 3)) {
    if (verifiedPool.length >= maxPhotos) break;
    const normStem = normalizeSearchText(candidate.title).replace(/\(\d+\)/g, '').trim();
    if (usedTitles.has(normStem) && verifiedPool.length >= 2) continue;

    await new Promise((r) => setTimeout(r, 350));
    const head = await verifyImageUrlHead(candidate.imageUrl, candidate.sha1);
    if (head.ok) {
      verifiedPool.push({
        candidate: { ...candidate, imageUrl: head.finalUrl },
        sha256: head.sha256,
        bytes: head.bytes,
      });
      usedTitles.add(normStem);
    }
  }

  return verifiedPool;
}

/**
 * Scores a verified exterior photo against a specific version/generation so the
 * best-fitting sub-variant, body style, and model-year era wins primary priority.
 */
function scorePhotoForTarget(
  photo: VerifiedPhotoWithHash,
  target: {
    versionName: string;
    bodyStyle: string | null;
    modelYear: number | null;
  },
): { score: number; priority: number; matchScope: 'version_exact' | 'generation_matched' | 'generation_pool' } {
  const titleNorm = normalizeSearchText(photo.candidate.title);
  const verNorm = normalizeSearchText(target.versionName);
  const bodyNorm = normalizeSearchText(target.bodyStyle ?? '');
  let bonus = 0;

  // Sub-model / trim precision (e.g. Dolphin Mini vs Dolphin Plus, Sedan vs Hatch, Hybrid, Way, Mille, Cross)
  const subTokens = [
    'mini',
    'seagull',
    'plus',
    'sedan',
    'hatch',
    'cross',
    'way',
    'mille',
    'hybrid',
    'hibrid',
    'e-tech',
    'ultra',
    'abarth',
    'sport',
    'touring',
    'gti',
    'gt',
    'gr-s',
    'weekend',
    'furgao',
    'blaz',
    'sw4',
  ];

  let subMatched = false;
  for (const tok of subTokens) {
    const inVer = verNorm.includes(tok) || bodyNorm.includes(tok);
    const inTitle = titleNorm.includes(tok);
    if (inVer && inTitle) {
      bonus += 25;
      subMatched = true;
    } else if (!inVer && inTitle && (tok === 'mini' || tok === 'seagull' || tok === 'weekend' || tok === 'abarth')) {
      bonus -= 20;
    }
  }

  // Year-era alignment
  let yearAligned = false;
  if (photo.candidate.detectedYear && target.modelYear) {
    const diff = Math.abs(photo.candidate.detectedYear - target.modelYear);
    if (diff <= 1) {
      bonus += 24;
      yearAligned = true;
    } else if (diff <= 3) {
      bonus += 14;
      yearAligned = true;
    } else if (diff >= 8) {
      bonus -= 18;
    }
  }

  const totalScore = photo.candidate.relevanceScore + bonus;
  if (subMatched && yearAligned) {
    return { score: totalScore, priority: 100, matchScope: 'version_exact' };
  }
  if (subMatched || yearAligned) {
    return { score: totalScore, priority: 80, matchScope: 'generation_matched' };
  }
  return { score: totalScore, priority: 60, matchScope: 'generation_pool' };
}

async function main(): Promise<void> {
  const loadedFiles = loadLocalEnvFiles();
  const args = parseSeedPhotosArgs(process.argv.slice(2));

  if (!args.dryRun) {
    const preAudit = await runStorageAudit();
    if (!preAudit.withinSafeBudget) {
      throw new Error(
        `Seed de fotos bloqueado (Gate G6): banco já ocupa ${preAudit.totalDatabaseMb} MB (limite seguro ${NEON_SAFE_BUDGET_MB} MB).`,
      );
    }
  }

  const conn = createTransactionalDb({ preferUnpooled: true });
  const summary = {
    loadedEnvFiles: loadedFiles,
    args,
    modelsEvaluated: 0,
    modelsSkippedAlreadySeeded: 0,
    modelsMatched: 0,
    modelsWithoutVerifiedPhoto: 0,
    distinctVerifiedPhotosFound: 0,
    generationsLinked: 0,
    versionSpecificAssetsLinked: 0,
    legacyAssetsArchived: 0,
    warnings: [] as string[],
  };

  try {
    const versionRows = await conn.db
      .select({
        versionId: vehicleVersions.id,
        versionName: vehicleVersions.name,
        modelYear: vehicleVersions.modelYear,
        generationId: vehicleGenerations.id,
        generationYearStart: vehicleGenerations.yearStart,
        bodyStyle: vehicleGenerations.bodyStyle,
        modelId: vehicleModels.id,
        modelName: vehicleModels.name,
        modelSlug: vehicleModels.slug,
        manufacturerName: manufacturers.name,
        manufacturerSlug: manufacturers.slug,
      })
      .from(vehicleVersions)
      .innerJoin(vehicleGenerations, eq(vehicleVersions.generationId, vehicleGenerations.id))
      .innerJoin(vehicleModels, eq(vehicleGenerations.modelId, vehicleModels.id))
      .innerJoin(manufacturers, eq(vehicleModels.manufacturerId, manufacturers.id))
      .where(eq(vehicleVersions.status, 'active'));

    const existingPhotos = await conn.db
      .select({
        generationId: vehicleAssets.generationId,
        versionId: vehicleAssets.versionId,
      })
      .from(vehicleAssets)
      .where(and(eq(vehicleAssets.assetType, 'photo'), eq(vehicleAssets.status, 'active')));

    const seededGenerationIds = new Set(
      existingPhotos.map((p) => p.generationId).filter((id): id is string => Boolean(id)),
    );

    interface GenTarget {
      generationId: string;
      yearStart: number;
      bodyStyle: string | null;
      versions: Array<{ id: string; name: string; modelYear: number }>;
    }

    const byModel = new Map<
      string,
      {
        manufacturerName: string;
        manufacturerSlug: string;
        modelName: string;
        modelSlug: string;
        generations: Map<string, GenTarget>;
      }
    >();

    for (const row of versionRows) {
      const entry = byModel.get(row.modelId) ?? {
        manufacturerName: row.manufacturerName,
        manufacturerSlug: row.manufacturerSlug,
        modelName: row.modelName,
        modelSlug: row.modelSlug,
        generations: new Map<string, GenTarget>(),
      };
      const gen = entry.generations.get(row.generationId) ?? {
        generationId: row.generationId,
        yearStart: row.generationYearStart,
        bodyStyle: row.bodyStyle,
        versions: [],
      };
      gen.versions.push({ id: row.versionId, name: row.versionName, modelYear: row.modelYear });
      entry.generations.set(row.generationId, gen);
      byModel.set(row.modelId, entry);
    }

    const modelsList = [...byModel.values()].sort((a, b) =>
      `${a.manufacturerName} ${a.modelName}`.localeCompare(`${b.manufacturerName} ${b.modelName}`),
    );
    const targetModels = args.limit ? modelsList.slice(0, args.limit) : modelsList;

    if (!args.dryRun) {
      await conn.db
        .insert(dataSources)
        .values({
          id: 'wikimedia-commons',
          name: 'Wikimedia Commons — Repositório Aberto de Mídia',
          sourceTier: 'primary',
          baseUrl: 'https://commons.wikimedia.org',
          licenseId: 'CC-BY-SA-4.0 / CC-BY-4.0 / CC0-1.0 / Public Domain',
          termsUrl: 'https://commons.wikimedia.org/wiki/Commons:Reusing_content_outside_Wikimedia',
          attributionText:
            'Fotografias exteriores licenciadas obtidas da Wikimedia Commons com atribuição explícita por obra.',
          isActive: true,
        })
        .onConflictDoNothing({ target: dataSources.id });
    }

    for (const modelGroup of targetModels) {
      const allGens = [...modelGroup.generations.values()].sort((a, b) => b.yearStart - a.yearStart);
      const targetGens = args.force
        ? allGens
        : allGens.filter((g) => !seededGenerationIds.has(g.generationId));

      if (targetGens.length === 0) {
        summary.modelsSkippedAlreadySeeded++;
        continue;
      }

      summary.modelsEvaluated++;
      const pool = await findVerifiedPhotoPoolForModel(
        modelGroup.manufacturerName,
        modelGroup.manufacturerSlug,
        modelGroup.modelName,
        modelGroup.modelSlug,
        args.maxPhotosPerModel,
      );

      if (pool.length === 0) {
        summary.modelsWithoutVerifiedPhoto++;
        summary.warnings.push(
          `Nenhuma foto exterior Wikimedia Commons com licença verificada encontrada para ${modelGroup.manufacturerName} ${modelGroup.modelName}.`,
        );
        continue;
      }

      summary.modelsMatched++;
      summary.distinctVerifiedPhotosFound += pool.length;

      if (args.dryRun) {
        summary.generationsLinked += targetGens.length;
        continue;
      }

      await conn.db.transaction(async (tx) => {
        // When --force is active, archive previous active photos for this model's generations/versions
        // so bad legacy interior/concept/utm_source assets never remain active.
        if (args.force) {
          const genIds = targetGens.map((g) => g.generationId);
          const verIds = targetGens.flatMap((g) => g.versions.map((v) => v.id));
          if (genIds.length > 0) {
            const archivedGen = await tx
              .update(vehicleAssets)
              .set({ status: 'archived' })
              .where(
                and(
                  inArray(vehicleAssets.generationId, genIds),
                  eq(vehicleAssets.assetType, 'photo'),
                  eq(vehicleAssets.status, 'active'),
                ),
              )
              .returning({ id: vehicleAssets.id });
            summary.legacyAssetsArchived += archivedGen.length;
          }
          if (verIds.length > 0) {
            const archivedVer = await tx
              .update(vehicleAssets)
              .set({ status: 'archived' })
              .where(
                and(
                  inArray(vehicleAssets.versionId, verIds),
                  eq(vehicleAssets.assetType, 'photo'),
                  eq(vehicleAssets.status, 'active'),
                ),
              )
              .returning({ id: vehicleAssets.id });
            summary.legacyAssetsArchived += archivedVer.length;
          }
        }

        // Upsert source_evidence for every distinct verified photo in this model's pool
        const evidenceIdByUrl = new Map<string, string>();
        for (const photo of pool) {
          const evInserted = await tx
            .insert(sourceEvidence)
            .values({
              sourceId: 'wikimedia-commons',
              url: photo.candidate.sourcePageUrl,
              documentLocator: photo.candidate.title,
              licenseId: photo.candidate.licenseId,
              retrievedAt: new Date(),
              methodology:
                'Wikimedia Commons MediaWiki API v2 (exterior filtrado + licença aberta + HTTP 200)',
              market: 'BR',
              contentHash: photo.sha256,
            })
            .onConflictDoNothing({
              target: [sourceEvidence.sourceId, sourceEvidence.url, sourceEvidence.contentHash],
            })
            .returning({ id: sourceEvidence.id });

          let evidenceId = evInserted[0]?.id;
          if (!evidenceId) {
            const existingEv = await tx
              .select({ id: sourceEvidence.id })
              .from(sourceEvidence)
              .where(
                and(
                  eq(sourceEvidence.sourceId, 'wikimedia-commons'),
                  eq(sourceEvidence.url, photo.candidate.sourcePageUrl),
                  eq(sourceEvidence.contentHash, photo.sha256),
                ),
              )
              .limit(1);
            evidenceId = existingEv[0]?.id;
          }
          if (evidenceId) {
            evidenceIdByUrl.set(photo.candidate.imageUrl, evidenceId);
          }
        }

        // Track usage count per photo URL within this model to distribute distinct angles cleanly
        // and eliminate monotonous 15x repetition across sibling trims/generations.
        const usageCount = new Map<string, number>();

        for (const gen of targetGens) {
          const repVersion = gen.versions[0];
          const rankedForGen = pool
            .map((photo) => {
              const evalRes = scorePhotoForTarget(photo, {
                versionName: repVersion?.name ?? modelGroup.modelName,
                bodyStyle: gen.bodyStyle,
                modelYear: repVersion?.modelYear ?? gen.yearStart,
              });
              const penalty = (usageCount.get(photo.candidate.imageUrl) ?? 0) * 14;
              return { photo, ...evalRes, effectiveScore: evalRes.score - penalty };
            })
            .sort((a, b) => b.effectiveScore - a.effectiveScore);

          const chosenGen = rankedForGen[0]!;
          usageCount.set(
            chosenGen.photo.candidate.imageUrl,
            (usageCount.get(chosenGen.photo.candidate.imageUrl) ?? 0) + 1,
          );

          const genFileSlug = slugify(chosenGen.photo.candidate.title.replace(/^File:/i, ''));
          const genStorageKey = `wikimedia-commons::gen::${gen.generationId}::${genFileSlug}`;
          const genEvidenceId = evidenceIdByUrl.get(chosenGen.photo.candidate.imageUrl) ?? null;

          await tx
            .insert(vehicleAssets)
            .values({
              generationId: gen.generationId,
              versionId: null,
              assetType: 'photo',
              storageKey: genStorageKey,
              url: chosenGen.photo.candidate.imageUrl,
              licenseId: chosenGen.photo.candidate.licenseId,
              authorAttribution: chosenGen.photo.candidate.authorAttribution,
              checksumSha256: chosenGen.photo.sha256,
              variants: {
                priority: chosenGen.priority,
                matchScope: chosenGen.matchScope,
                title: chosenGen.photo.candidate.title,
                sourcePageUrl: chosenGen.photo.candidate.sourcePageUrl,
                mime: chosenGen.photo.candidate.mime,
                width: chosenGen.photo.candidate.width,
                height: chosenGen.photo.candidate.height,
                bytes: chosenGen.photo.bytes,
              },
              status: 'active',
              evidenceId: genEvidenceId,
            })
            .onConflictDoUpdate({
              target: [vehicleAssets.storageKey, vehicleAssets.checksumSha256],
              set: {
                url: chosenGen.photo.candidate.imageUrl,
                licenseId: chosenGen.photo.candidate.licenseId,
                authorAttribution: chosenGen.photo.candidate.authorAttribution,
                variants: {
                  priority: chosenGen.priority,
                  matchScope: chosenGen.matchScope,
                  title: chosenGen.photo.candidate.title,
                  sourcePageUrl: chosenGen.photo.candidate.sourcePageUrl,
                  mime: chosenGen.photo.candidate.mime,
                  width: chosenGen.photo.candidate.width,
                  height: chosenGen.photo.candidate.height,
                  bytes: chosenGen.photo.bytes,
                },
                status: 'active',
                evidenceId: genEvidenceId,
              },
            });
          summary.generationsLinked++;

          // If a generation holds multiple distinct versions (e.g. MY2025/2026/2027) and the pool
          // has >=2 distinct verified photos of the same model, assign distinct version-level assets
          // with priority=95..100 so sibling model years don't repeat one identical thumbnail.
          if (gen.versions.length > 1 && pool.length >= 2) {
            const sortedVers = [...gen.versions].sort((a, b) => b.modelYear - a.modelYear);
            for (let vi = 0; vi < sortedVers.length; vi++) {
              const ver = sortedVers[vi]!;
              const rankedForVer = pool
                .map((photo) => {
                  const evalRes = scorePhotoForTarget(photo, {
                    versionName: ver.name,
                    bodyStyle: gen.bodyStyle,
                    modelYear: ver.modelYear,
                  });
                  const penalty = (usageCount.get(photo.candidate.imageUrl) ?? 0) * 18;
                  return { photo, ...evalRes, effectiveScore: evalRes.score - penalty };
                })
                .sort((a, b) => b.effectiveScore - a.effectiveScore);

              const chosenVer = rankedForVer[0]!;
              if (vi === 0 && chosenVer.photo.candidate.imageUrl === chosenGen.photo.candidate.imageUrl) {
                continue;
              }
              usageCount.set(
                chosenVer.photo.candidate.imageUrl,
                (usageCount.get(chosenVer.photo.candidate.imageUrl) ?? 0) + 1,
              );

              const verFileSlug = slugify(chosenVer.photo.candidate.title.replace(/^File:/i, ''));
              const verStorageKey = `wikimedia-commons::ver::${ver.id}::${verFileSlug}`;
              const verEvidenceId = evidenceIdByUrl.get(chosenVer.photo.candidate.imageUrl) ?? null;
              const verPriority = chosenVer.matchScope === 'version_exact' ? 100 : 90;

              await tx
                .insert(vehicleAssets)
                .values({
                  generationId: gen.generationId,
                  versionId: ver.id,
                  assetType: 'photo',
                  storageKey: verStorageKey,
                  url: chosenVer.photo.candidate.imageUrl,
                  licenseId: chosenVer.photo.candidate.licenseId,
                  authorAttribution: chosenVer.photo.candidate.authorAttribution,
                  checksumSha256: chosenVer.photo.sha256,
                  variants: {
                    priority: verPriority,
                    matchScope: chosenVer.matchScope === 'version_exact' ? 'version_exact' : 'version_pool',
                    title: chosenVer.photo.candidate.title,
                    sourcePageUrl: chosenVer.photo.candidate.sourcePageUrl,
                    mime: chosenVer.photo.candidate.mime,
                    width: chosenVer.photo.candidate.width,
                    height: chosenVer.photo.candidate.height,
                    bytes: chosenVer.photo.bytes,
                  },
                  status: 'active',
                  evidenceId: verEvidenceId,
                })
                .onConflictDoUpdate({
                  target: [vehicleAssets.storageKey, vehicleAssets.checksumSha256],
                  set: {
                    url: chosenVer.photo.candidate.imageUrl,
                    licenseId: chosenVer.photo.candidate.licenseId,
                    authorAttribution: chosenVer.photo.candidate.authorAttribution,
                    variants: {
                      priority: verPriority,
                      matchScope:
                        chosenVer.matchScope === 'version_exact' ? 'version_exact' : 'version_pool',
                      title: chosenVer.photo.candidate.title,
                      sourcePageUrl: chosenVer.photo.candidate.sourcePageUrl,
                      mime: chosenVer.photo.candidate.mime,
                      width: chosenVer.photo.candidate.width,
                      height: chosenVer.photo.candidate.height,
                      bytes: chosenVer.photo.bytes,
                    },
                    status: 'active',
                    evidenceId: verEvidenceId,
                  },
                });
              summary.versionSpecificAssetsLinked++;
            }
          }
        }
      });
    }
  } finally {
    await conn.close();
  }

  console.log(JSON.stringify(summary, null, 2));
}

const isDirectExecution =
  typeof process.argv[1] === 'string' &&
  fileURLToPath(import.meta.url) === resolve(process.argv[1]);

if (isDirectExecution) {
  main().catch((error: unknown) => {
    console.error(
      JSON.stringify(
        {
          ok: false,
          error: sanitizeErrorMessage(error),
        },
        null,
        2,
      ),
    );
    process.exitCode = 1;
  });
}
