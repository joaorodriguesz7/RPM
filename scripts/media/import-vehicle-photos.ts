import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { and, eq, inArray, sql } from 'drizzle-orm';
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
  fipeCurrentSnapshots,
} from '@/infrastructure/db/schema';
import { extractSubModel } from '@/modules/catalog/domain/catalog-grouper';
import { runStorageAudit } from '../db/storage-audit';
import {
  evaluateGenerationCompatibility,
  extractPhotoYearFromText,
  isExteriorFilenameValid,
  isLicenseAllowed,
  normalizeLicenseCode,
  perceptualHashDistance,
  toWikimediaThumb960Url,
  verifyAndOptimizeToWebp,
  type CandidatePhoto,
  type PhotoMatchLevel,
  type PhotoSourceProvider,
  type ProcessedPhotoAsset,
} from './photo-matcher';

const USER_AGENT =
  'RPM-Automotive-Media/0.3 (academic-noncommercial; +https://github.com/joaorodriguesz7/RPM)';

const CARIMAGES_HF_JSONL_URL =
  'https://huggingface.co/datasets/carimages/carimages-rights/resolve/main/carimages-rights.jsonl';
const WIKIMEDIA_API_URL = 'https://commons.wikimedia.org/w/api.php';
const OPENVERSE_API_URL = 'https://api.openverse.org/v1/images/';
const TRUSTCAR_API_URL = 'https://carapi.trustcar.info/';

const MAX_REUSE_PER_GENERATION = 3;
const PERCEPTUAL_DUPE_HAMMING_THRESHOLD = 6;

const CSP_COMPATIBLE_HOSTS = new Set<string>([
  'thumb.wikimedia.org',
  'upload.wikimedia.org',
]);

interface CliOptions {
  apply: boolean;
  carimagesJsonlPath: string;
  webpDir: string;
  reportPath: string;
  modelFilter?: string;
  limit?: number;
  allowExternalCsp: boolean;
}

interface ActiveVersionAuditRow {
  id: string;
  generationId: string;
  manufacturer: string;
  model: string;
  subModel: string;
  versionName: string;
  modelYear: number;
  isZeroKm: boolean;
  effectiveYear: number;
  currentAssetId: string | null;
  currentAssetVersionId: string | null;
  currentUrl: string | null;
  currentLicense: string | null;
  currentAttribution: string | null;
  currentSha256: string | null;
}

type FlagSeverity = 'preserve' | 'soft_over_repeated' | 'hard_mismatch';

interface FlaggedVersion {
  row: ActiveVersionAuditRow;
  severity: FlagSeverity;
  reasons: string[];
}

interface CarImagesIndexEntry {
  photoId: number;
  sha256: string;
  phash: string;
  sourcePageUrl: string;
  sourceUrl: string;
  filename: string;
  licenseCode: string;
  licenseName: string;
  licenseUrl: string;
  creatorName: string;
  creditText: string;
  width: number;
  height: number;
  carimagesUrl: string;
  makeSlug: string;
  modelSlug: string;
  genSlug: string | null;
}

interface PlannedAssignment {
  versionId: string;
  generationId: string;
  manufacturer: string;
  model: string;
  subModel: string;
  versionName: string;
  effectiveYear: number;
  previousUrl: string | null;
  action: 'assign_new' | 'archive_incompatible' | 'keep_existing_representative';
  reasons: string[];
  candidate?: CandidatePhoto;
  processed?: ProcessedPhotoAsset;
  matchLevel?: PhotoMatchLevel;
  isRepresentative?: boolean;
  localWebpPath?: string;
}

function slugifyAscii(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

function stripHtml(raw: string | undefined | null): string {
  return (raw ?? '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

function parseCliArgs(argv: readonly string[]): CliOptions {
  const apply = argv.includes('--apply');
  const allowExternalCsp = argv.includes('--allow-external-csp');
  const readVal = (prefix: string) =>
    argv.find((a) => a.startsWith(prefix))?.slice(prefix.length);

  const carimagesJsonlPath =
    readVal('--carimages-jsonl=') ?? resolve(process.cwd(), '.cache/carimages-rights.jsonl');
  const webpDir = readVal('--webp-dir=') ?? resolve(process.cwd(), '.cache/media-webp');
  const reportPath =
    readVal('--report=') ?? resolve(process.cwd(), '.cache/photo-import-report.json');
  const modelFilter = readVal('--model=');
  const limitRaw = readVal('--limit=');
  const limit = limitRaw ? Number.parseInt(limitRaw, 10) : undefined;

  return {
    apply,
    carimagesJsonlPath,
    webpDir,
    reportPath,
    modelFilter,
    limit: limit && Number.isFinite(limit) && limit > 0 ? limit : undefined,
    allowExternalCsp,
  };
}

function computeEndpointFingerprint(databaseUrl: string): string {
  const parsed = new URL(databaseUrl);
  const database = parsed.pathname.replace(/^\/+/, '');
  return createHash('sha256').update(`${parsed.hostname}/${database}`).digest('hex').slice(0, 8);
}

/**
 * Resolves exact (makeSlug, modelSlug) aliases for CarImages Rights without ever matching unrelated cars.
 */
function resolveCarImagesLookupKeys(manufacturer: string, model: string, subModel: string): string[] {
  let makeSlug = slugifyAscii(manufacturer);
  if (makeSlug === 'caoa-chery') makeSlug = 'chery';

  const keys = new Set<string>();
  const subSlug = slugifyAscii(subModel);
  const modSlug = slugifyAscii(model);

  if (makeSlug === 'byd' && subSlug === 'dolphin-mini') {
    keys.add('byd::seagull');
    keys.add('byd::dolphin-mini');
    return [...keys];
  }
  if (makeSlug === 'toyota' && subSlug === 'corolla-cross') {
    keys.add('toyota::corolla-cross');
    return [...keys];
  }
  if (makeSlug === 'gwm' && modSlug === 'haval-h6') {
    keys.add('haval::h6');
    keys.add('great-wall::haval-h6');
    return [...keys];
  }
  if (makeSlug === 'gwm' && modSlug === 'ora-03') {
    keys.add('ora::good-cat');
    keys.add('ora::funky-cat');
    keys.add('ora::03');
    return [...keys];
  }
  if (makeSlug === 'chevrolet' && modSlug === 's10') {
    keys.add('chevrolet::s10');
    keys.add('chevrolet::s-10');
    return [...keys];
  }
  if (makeSlug === 'byd' && subSlug === 'song-pro') {
    keys.add('byd::song-pro');
    return [...keys];
  }

  keys.add(`${makeSlug}::${subSlug}`);
  if (subSlug !== modSlug) {
    keys.add(`${makeSlug}::${modSlug}`);
  }
  return [...keys];
}

async function ensureCarImagesDataset(jsonlPath: string): Promise<string> {
  if (existsSync(jsonlPath) && statSync(jsonlPath).size > 10_000_000) {
    return jsonlPath;
  }
  mkdirSync(resolve(jsonlPath, '..'), { recursive: true });
  const res = await fetch(CARIMAGES_HF_JSONL_URL, {
    headers: { 'User-Agent': USER_AGENT },
    signal: AbortSignal.timeout(90_000),
  });
  if (!res.ok) {
    throw new Error(`Failed downloading CarImages Rights JSONL: HTTP ${res.status}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  writeFileSync(jsonlPath, buf);
  return jsonlPath;
}

function loadCarImagesIndex(jsonlPath: string): {
  totalRows: number;
  byMakeModel: Map<string, CarImagesIndexEntry[]>;
  byPhotoAnchor: Map<string, CarImagesIndexEntry>;
} {
  const byMakeModel = new Map<string, CarImagesIndexEntry[]>();
  const byPhotoAnchor = new Map<string, CarImagesIndexEntry>();
  const lines = readFileSync(jsonlPath, 'utf8').split('\n');
  let totalRows = 0;

  for (const line of lines) {
    if (!line.trim()) continue;
    let raw: Record<string, unknown>;
    try {
      raw = JSON.parse(line) as Record<string, unknown>;
    } catch {
      continue;
    }
    totalRows += 1;

    const licenseCode = String(raw.license_code ?? '');
    if (!isLicenseAllowed(licenseCode)) continue;

    const filename = String(raw.source_filename ?? '');
    if (!filename || !isExteriorFilenameValid(filename)) continue;

    const width = Number(raw.width ?? 0);
    const height = Number(raw.height ?? 0);
    if (width < 640 || height < 360 || width / height < 1.15) continue;

    const carimagesUrl = String(raw.carimages_url ?? '');
    const urlMatch = /carimages\.org\/cars\/([^/]+)\/([^/]+)(?:\/([^/#]+))?(?:\/?#(.+))?/i.exec(
      carimagesUrl,
    );
    if (!urlMatch?.[1] || !urlMatch[2]) continue;

    const makeSlug = urlMatch[1].toLowerCase();
    const modelSlug = urlMatch[2].toLowerCase();
    const genSlug = urlMatch[3] ? urlMatch[3].toLowerCase() : null;
    const anchor = urlMatch[4] ? urlMatch[4].toLowerCase() : null;

    const entry: CarImagesIndexEntry = {
      photoId: Number(raw.photo_id ?? 0),
      sha256: String(raw.sha256 ?? ''),
      phash: String(raw.phash ?? ''),
      sourcePageUrl: String(raw.source_page_url ?? ''),
      sourceUrl: String(raw.source_url ?? ''),
      filename,
      licenseCode,
      licenseName: String(raw.license_name ?? licenseCode),
      licenseUrl: String(raw.license_url ?? ''),
      creatorName: String(raw.creator_name ?? 'Wikimedia Commons contributor'),
      creditText: String(raw.credit_text ?? ''),
      width,
      height,
      carimagesUrl,
      makeSlug,
      modelSlug,
      genSlug,
    };

    const key = `${makeSlug}::${modelSlug}`;
    const list = byMakeModel.get(key);
    if (list) list.push(entry);
    else byMakeModel.set(key, [entry]);

    if (anchor) {
      byPhotoAnchor.set(`${key}::${anchor}`, entry);
    }
  }

  return { totalRows, byMakeModel, byPhotoAnchor };
}

/**
 * Source 1b: Probes carimages.org model page to verify published generation thumbnails
 * and cross-reference against CarImages Rights (never importing unattributed assets).
 */
async function probeCarImagesOrgModelPage(
  makeSlug: string,
  modelSlug: string,
  byPhotoAnchor: Map<string, CarImagesIndexEntry>,
): Promise<CandidatePhoto[]> {
  try {
    const pageUrl = `https://carimages.org/cars/${encodeURIComponent(makeSlug)}/${encodeURIComponent(modelSlug)}/`;
    const res = await fetch(pageUrl, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'text/html' },
      signal: AbortSignal.timeout(7000),
    });
    if (!res.ok) return [];
    const html = await res.text();
    const anchors = [...new Set([...html.matchAll(/#(p-[a-z0-9]+)/gi)].map((m) => m[1]!.toLowerCase()))];
    const results: CandidatePhoto[] = [];
    for (const anchor of anchors.slice(0, 12)) {
      const match = byPhotoAnchor.get(`${makeSlug}::${modelSlug}::${anchor}`);
      if (!match) continue;
      results.push(carImagesEntryToCandidate(match, 'carimages_org'));
    }
    return results;
  } catch {
    return [];
  }
}

function carImagesEntryToCandidate(
  entry: CarImagesIndexEntry,
  provider: 'carimages_hf' | 'carimages_org',
): CandidatePhoto {
  const renderUrl = toWikimediaThumb960Url(entry.sourceUrl);
  const normLic = normalizeLicenseCode(entry.licenseCode);
  return {
    provider,
    sourceUrl: entry.sourceUrl,
    renderUrl,
    sourcePageUrl: entry.sourcePageUrl || entry.carimagesUrl,
    filename: entry.filename,
    licenseCode: normLic,
    licenseName: entry.licenseName,
    licenseUrl: entry.licenseUrl || null,
    creatorName: entry.creatorName.slice(0, 70),
    attributionText: `${entry.creatorName.slice(0, 70)} · ${normLic} · CarImages / Wikimedia Commons`,
    width: entry.width,
    height: entry.height,
    sourceSha256: entry.sha256 || null,
    sourcePhash: entry.phash || null,
    carimagesUrl: entry.carimagesUrl,
    carimagesGenSlug: entry.genSlug,
    detectedYear: extractPhotoYearFromText(entry.filename),
  };
}

/**
 * Source 2: Complementary Wikimedia Commons search tailored by manufacturer + subModel + era/year.
 */
async function searchWikimediaCandidates(params: {
  manufacturer: string;
  model: string;
  subModel: string;
  yearWindow: { min: number; max: number };
  maxResults?: number;
}): Promise<CandidatePhoto[]> {
  const { manufacturer, model, subModel, yearWindow, maxResults = 12 } = params;
  const searchName = subModel !== model ? subModel : model;
  const cleanMfg = manufacturer === 'CAOA Chery' ? 'Chery' : manufacturer;

  const yearHints: string[] = [];
  for (let y = yearWindow.max; y >= yearWindow.min && yearHints.length < 4; y -= Math.max(1, Math.floor((yearWindow.max - yearWindow.min) / 3) || 1)) {
    yearHints.push(String(y));
  }

  const queries = [
    `"${cleanMfg} ${searchName}" ${yearHints.join(' OR ')}`,
    `"${cleanMfg} ${searchName}"`,
  ];

  const mfgToken = slugifyAscii(cleanMfg).replace(/-/g, ' ');
  const modToken = slugifyAscii(searchName).replace(/-/g, ' ');
  const found: CandidatePhoto[] = [];
  const seenUrls = new Set<string>();

  for (const q of queries) {
    if (found.length >= maxResults) break;
    const urlParams = new URLSearchParams({
      action: 'query',
      format: 'json',
      generator: 'search',
      gsrsearch: `${q} filetype:bitmap`,
      gsrnamespace: '6',
      gsrlimit: '25',
      prop: 'imageinfo',
      iiprop: 'url|mime|size|extmetadata',
      iiurlwidth: '960',
    });

    try {
      const res = await fetch(`${WIKIMEDIA_API_URL}?${urlParams.toString()}`, {
        headers: { 'User-Agent': USER_AGENT },
        signal: AbortSignal.timeout(12_000),
      });
      if (!res.ok) continue;
      const data = (await res.json()) as {
        query?: {
          pages?: Record<
            string,
            {
              title?: string;
              imageinfo?: Array<{
                url?: string;
                thumburl?: string;
                descriptionurl?: string;
                mime?: string;
                width?: number;
                height?: number;
                extmetadata?: Record<string, { value?: string }>;
              }>;
            }
          >;
        };
      };

      for (const page of Object.values(data.query?.pages ?? {})) {
        const title = (page.title ?? '').replace(/^File:/i, '');
        const info = page.imageinfo?.[0];
        if (!info || !title) continue;
        if (!['image/jpeg', 'image/png', 'image/webp'].includes(info.mime ?? '')) continue;
        const w = info.width ?? 0;
        const h = info.height ?? 0;
        if (w < 640 || h < 360 || w / h < 1.15) continue;
        if (!isExteriorFilenameValid(title)) continue;

        const normTitle = slugifyAscii(title).replace(/-/g, ' ');
        // Must strictly contain the model token (and avoid wrong brands)
        if (!normTitle.includes(modToken)) continue;
        // Require manufacturer token unless model name is unambiguously unique
        const uniqueModel = modToken.length >= 6 && !['civic', 'focus', 'pulse', 'fiesta', 'versa'].includes(modToken);
        if (!uniqueModel && !normTitle.includes(mfgToken.split(' ')[0]!)) continue;

        const meta = info.extmetadata ?? {};
        const licShort = stripHtml(meta.LicenseShortName?.value);
        if (!isLicenseAllowed(licShort)) continue;

        const rawUrl = (info.url ?? '').split('?')[0]!;
        const thumbUrl = (info.thumburl ?? rawUrl).split('?')[0]!;
        if (!thumbUrl || seenUrls.has(thumbUrl)) continue;
        seenUrls.add(thumbUrl);

        const creator = stripHtml(meta.Artist?.value || 'Wikimedia Commons contributor').slice(0, 70);
        const normLic = normalizeLicenseCode(licShort);
        found.push({
          provider: 'wikimedia_commons',
          sourceUrl: rawUrl,
          renderUrl: thumbUrl,
          sourcePageUrl: info.descriptionurl ?? `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(title)}`,
          filename: title,
          licenseCode: normLic,
          licenseName: licShort,
          licenseUrl: stripHtml(meta.LicenseUrl?.value) || null,
          creatorName: creator,
          attributionText: `${creator} · ${normLic} · Wikimedia Commons`,
          width: w,
          height: h,
          sourceSha256: null,
          sourcePhash: null,
          carimagesUrl: null,
          carimagesGenSlug: null,
          detectedYear: extractPhotoYearFromText(title),
        });
        if (found.length >= maxResults) break;
      }
    } catch {
      continue;
    }
    await new Promise((r) => setTimeout(r, 150));
  }

  return found;
}

/**
 * Source 3: Health check for TrustCar CarAPI (records status honestly without failing batch).
 */
async function probeTrustCarApi(): Promise<{ available: boolean; reason: string }> {
  try {
    const res = await fetch(TRUSTCAR_API_URL, {
      headers: { 'User-Agent': USER_AGENT },
      signal: AbortSignal.timeout(5000),
    });
    return { available: res.ok, reason: `HTTP ${res.status}` };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    const cause =
      err instanceof Error && 'cause' in err && err.cause && typeof err.cause === 'object' && 'code' in err.cause
        ? String((err.cause as { code?: unknown }).code)
        : msg;
    return { available: false, reason: cause };
  }
}

/**
 * Source 4: Complementary Openverse API search (CC0 / PDM / CC-BY / CC-BY-SA only).
 */
async function searchOpenverseCandidates(params: {
  manufacturer: string;
  model: string;
  subModel: string;
  targetYear: number;
  allowExternalCsp: boolean;
}): Promise<CandidatePhoto[]> {
  const { manufacturer, model, subModel, targetYear, allowExternalCsp } = params;
  const cleanMfg = manufacturer === 'CAOA Chery' ? 'Chery' : manufacturer;
  const searchName = subModel !== model ? subModel : model;
  const modToken = slugifyAscii(searchName).replace(/-/g, ' ');

  const urlParams = new URLSearchParams({
    q: `${cleanMfg} ${searchName} ${targetYear}`,
    license_type: 'commercial,modification',
    page_size: '10',
  });

  try {
    const res = await fetch(`${OPENVERSE_API_URL}?${urlParams.toString()}`, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) return [];
    const json = (await res.json()) as {
      results?: Array<{
        title?: string;
        url?: string;
        foreign_landing_url?: string;
        license?: string;
        license_version?: string;
        license_url?: string;
        creator?: string;
        width?: number;
        height?: number;
      }>;
    };

    const out: CandidatePhoto[] = [];
    for (const item of json.results ?? []) {
      const title = item.title ?? '';
      const imgUrl = (item.url ?? '').split('?')[0]!;
      if (!imgUrl || !title) continue;
      if (!isExteriorFilenameValid(title)) continue;

      const normTitle = slugifyAscii(title).replace(/-/g, ' ');
      if (!normTitle.includes(modToken)) continue;

      const rawLic = item.license_version ? `cc-${item.license}-${item.license_version}` : (item.license ?? '');
      if (!isLicenseAllowed(rawLic)) continue;

      const w = item.width ?? 0;
      const h = item.height ?? 0;
      if (w > 0 && h > 0 && (w < 640 || h < 360 || w / h < 1.15)) continue;

      const host = new URL(imgUrl).hostname;
      if (!allowExternalCsp && !CSP_COMPATIBLE_HOSTS.has(host)) {
        // Skip hosts not yet allowlisted in production CSP to guarantee zero broken images on Vercel
        continue;
      }

      const normLic = normalizeLicenseCode(rawLic);
      const creator = (item.creator || 'Openverse contributor').slice(0, 70);
      out.push({
        provider: 'openverse',
        sourceUrl: imgUrl,
        renderUrl: toWikimediaThumb960Url(imgUrl),
        sourcePageUrl: item.foreign_landing_url ?? imgUrl,
        filename: title,
        licenseCode: normLic,
        licenseName: normLic,
        licenseUrl: item.license_url ?? null,
        creatorName: creator,
        attributionText: `${creator} · ${normLic} · Openverse`,
        width: w || null,
        height: h || null,
        sourceSha256: null,
        sourcePhash: null,
        carimagesUrl: null,
        carimagesGenSlug: null,
        detectedYear: extractPhotoYearFromText(title),
      });
    }
    return out;
  } catch {
    return [];
  }
}

async function downloadAndProcessCandidate(
  candidate: CandidatePhoto,
  webpDir: string,
): Promise<{ renderUrl: string; processed: ProcessedPhotoAsset; localWebpPath: string } | null> {
  const urlsToTry =
    candidate.renderUrl !== candidate.sourceUrl
      ? [candidate.renderUrl, candidate.sourceUrl]
      : [candidate.renderUrl];

  for (const targetUrl of urlsToTry) {
    try {
      const res = await fetch(targetUrl, {
        headers: { 'User-Agent': USER_AGENT },
        signal: AbortSignal.timeout(15_000),
      });
      if (!res.ok) continue;
      const ct = (res.headers.get('content-type') ?? '').toLowerCase();
      if (!ct.includes('image/')) continue;
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length < 4096 || buf.length > 25_000_000) continue;

      const processed = await verifyAndOptimizeToWebp(buf);
      mkdirSync(webpDir, { recursive: true });
      const webpFilename = `${processed.webpSha256.slice(0, 16)}.webp`;
      const localWebpPath = resolve(webpDir, webpFilename);
      if (!existsSync(localWebpPath)) {
        writeFileSync(localWebpPath, processed.webpBuffer);
      }
      return { renderUrl: targetUrl, processed, localWebpPath };
    } catch {
      continue;
    }
  }
  return null;
}

function classifyExistingAuditRows(rows: readonly ActiveVersionAuditRow[]): FlaggedVersion[] {
  const urlStats = new Map<string, { uses: number; minY: number; maxY: number; models: Set<string> }>();
  for (const r of rows) {
    if (!r.currentUrl) continue;
    const s = urlStats.get(r.currentUrl) ?? {
      uses: 0,
      minY: 9999,
      maxY: 0,
      models: new Set<string>(),
    };
    s.uses += 1;
    if (r.effectiveYear < s.minY) s.minY = r.effectiveYear;
    if (r.effectiveYear > s.maxY) s.maxY = r.effectiveYear;
    s.models.add(`${r.manufacturer}::${r.model}`);
    urlStats.set(r.currentUrl, s);
  }

  return rows.map((row) => {
    const reasons: string[] = [];
    let hard = false;

    if (!row.currentUrl) {
      reasons.push('missing_photo');
      hard = true;
    } else {
      const fname = decodeURIComponent(row.currentUrl.split('/').pop() ?? '');
      const photoYr = extractPhotoYearFromText(fname);

      // Check strict generation/body/submodel compatibility
      const compat = evaluateGenerationCompatibility({
        targetYear: row.effectiveYear,
        photoYear: photoYr,
        carimagesGenSlug: null,
        manufacturer: row.manufacturer,
        model: row.model,
        subModel: row.subModel,
        versionName: row.versionName,
        filename: fname,
      });

      if (!compat) {
        reasons.push(`incompatible_generation_or_body(${photoYr ?? 'n/a'}_vs_${row.effectiveYear})`);
        hard = true;
      }
      if (!isExteriorFilenameValid(fname)) {
        reasons.push('non_exterior_or_bad_token');
        hard = true;
      }

      const st = urlStats.get(row.currentUrl);
      if (st) {
        if (st.models.size > 1) {
          reasons.push(`cross_model_duplicate(${st.models.size}_models)`);
          hard = true;
        }
        if (st.maxY - st.minY >= 6) {
          reasons.push(`cross_era_url(${st.minY}-${st.maxY})`);
          hard = true;
        }
        if (st.uses >= 5) {
          reasons.push(`over_repeated(${st.uses}x)`);
        }
      }
    }

    const severity: FlagSeverity = hard
      ? 'hard_mismatch'
      : reasons.length > 0
        ? 'soft_over_repeated'
        : 'preserve';

    return { row, severity, reasons };
  });
}

function summarizePhotoMetrics(
  rows: ReadonlyArray<{
    manufacturer: string;
    model: string;
    effectiveYear: number;
    url: string | null;
    isDirectVersion: boolean;
  }>,
) {
  const urlMap = new Map<string, { uses: number; minY: number; maxY: number; models: Set<string> }>();
  let withPhoto = 0;
  let directVersion = 0;
  for (const r of rows) {
    if (!r.url) continue;
    withPhoto += 1;
    if (r.isDirectVersion) directVersion += 1;
    const s = urlMap.get(r.url) ?? { uses: 0, minY: 9999, maxY: 0, models: new Set<string>() };
    s.uses += 1;
    if (r.effectiveYear < s.minY) s.minY = r.effectiveYear;
    if (r.effectiveYear > s.maxY) s.maxY = r.effectiveYear;
    s.models.add(`${r.manufacturer}::${r.model}`);
    urlMap.set(r.url, s);
  }

  let maxUses = 0;
  let urls5Plus = 0;
  let crossEraUrls = 0;
  let crossModelUrls = 0;
  for (const st of urlMap.values()) {
    if (st.uses > maxUses) maxUses = st.uses;
    if (st.uses >= 5) urls5Plus += 1;
    if (st.maxY - st.minY >= 6) crossEraUrls += 1;
    if (st.models.size > 1) crossModelUrls += 1;
  }

  return {
    totalVersions: rows.length,
    withPhoto,
    withoutPhoto: rows.length - withPhoto,
    coveragePercent: Number(((withPhoto / Math.max(1, rows.length)) * 100).toFixed(2)),
    directVersionPhoto: directVersion,
    distinctUrls: urlMap.size,
    avgUsesPerUrl: urlMap.size > 0 ? Number((withPhoto / urlMap.size).toFixed(2)) : 0,
    maxUsesPerUrl: maxUses,
    urlsUsed5PlusTimes: urls5Plus,
    crossEraUrlsSpan6PlusYears: crossEraUrls,
    crossModelUrls,
  };
}

export async function runPhotoBatchImport(options: CliOptions) {
  loadLocalEnvFiles();
  const rawDbUrl = process.env.DATABASE_URL;
  if (!rawDbUrl) {
    throw new Error('DATABASE_URL not configured in environment.');
  }
  const endpointFingerprint = computeEndpointFingerprint(rawDbUrl);
  const mode = options.apply ? 'APPLY' : 'DRY-RUN';

  console.log(`[RPM Media Import] Mode=${mode} · Neon endpointFingerprint=${endpointFingerprint}`);

  const trustCarStatus = await probeTrustCarApi();
  console.log(`[Source] carapi.trustcar.info -> available=${trustCarStatus.available} (${trustCarStatus.reason})`);

  const jsonlPath = await ensureCarImagesDataset(options.carimagesJsonlPath);
  const carImages = loadCarImagesIndex(jsonlPath);
  console.log(`[Source] CarImages Rights loaded: ${carImages.totalRows} rows (${carImages.byMakeModel.size} make/model pools)`);

  const { db, close } = createTransactionalDb();

  try {
  // 1. Load all active versions + current primary photo from Neon
  const rawDbRows = await db
    .select({
      id: vehicleVersions.id,
      generationId: vehicleVersions.generationId,
      manufacturer: manufacturers.name,
      model: vehicleModels.name,
      versionName: vehicleVersions.name,
      modelYear: vehicleVersions.modelYear,
      isZeroKm: fipeCurrentSnapshots.isZeroKm,
    })
    .from(vehicleVersions)
    .innerJoin(vehicleGenerations, eq(vehicleVersions.generationId, vehicleGenerations.id))
    .innerJoin(vehicleModels, eq(vehicleGenerations.modelId, vehicleModels.id))
    .innerJoin(manufacturers, eq(vehicleModels.manufacturerId, manufacturers.id))
    .leftJoin(fipeCurrentSnapshots, eq(fipeCurrentSnapshots.versionId, vehicleVersions.id))
    .where(eq(vehicleVersions.status, 'active'));

  const activeAssets = await db
    .select({
      id: vehicleAssets.id,
      versionId: vehicleAssets.versionId,
      generationId: vehicleAssets.generationId,
      url: vehicleAssets.url,
      licenseId: vehicleAssets.licenseId,
      authorAttribution: vehicleAssets.authorAttribution,
      checksumSha256: vehicleAssets.checksumSha256,
      variants: vehicleAssets.variants,
      createdAt: vehicleAssets.createdAt,
    })
    .from(vehicleAssets)
    .where(and(eq(vehicleAssets.assetType, 'photo'), eq(vehicleAssets.status, 'active')))
    .orderBy(
      sql`CASE WHEN ${vehicleAssets.versionId} IS NOT NULL THEN 1 ELSE 0 END DESC`,
      sql`COALESCE((${vehicleAssets.variants}->>'priority')::int, 50) DESC`,
      sql`${vehicleAssets.createdAt} DESC`,
    );

  const assetByVersion = new Map<string, (typeof activeAssets)[number]>();
  const assetByGen = new Map<string, (typeof activeAssets)[number]>();
  for (const a of activeAssets) {
    if (a.versionId && !assetByVersion.has(a.versionId)) assetByVersion.set(a.versionId, a);
    if (a.generationId && !assetByGen.has(a.generationId)) assetByGen.set(a.generationId, a);
  }

  const allAuditRows: ActiveVersionAuditRow[] = rawDbRows.map((r) => {
    const asset = assetByVersion.get(r.id) ?? assetByGen.get(r.generationId) ?? null;
    const isZeroKm = Boolean(r.isZeroKm);
    return {
      id: r.id,
      generationId: r.generationId,
      manufacturer: r.manufacturer,
      model: r.model,
      subModel: extractSubModel(r.model, r.versionName),
      versionName: r.versionName,
      modelYear: r.modelYear,
      isZeroKm,
      effectiveYear: isZeroKm ? 2026 : r.modelYear,
      currentAssetId: asset?.id ?? null,
      currentAssetVersionId: asset?.versionId ?? null,
      currentUrl: asset?.url ?? null,
      currentLicense: asset?.licenseId ?? null,
      currentAttribution: asset?.authorAttribution ?? null,
      currentSha256: asset?.checksumSha256 ?? null,
    };
  });

  const beforeMetrics = summarizePhotoMetrics(
    allAuditRows.map((r) => ({
      manufacturer: r.manufacturer,
      model: r.model,
      effectiveYear: r.effectiveYear,
      url: r.currentUrl,
      isDirectVersion: r.currentAssetVersionId !== null,
    })),
  );

  const classified = classifyExistingAuditRows(allAuditRows);
  const preservedCount = classified.filter((c) => c.severity === 'preserve').length;
  let workQueue = classified.filter((c) => c.severity !== 'preserve');

  if (options.modelFilter) {
    const normFilter = slugifyAscii(options.modelFilter);
    workQueue = workQueue.filter((c) => slugifyAscii(c.row.model).includes(normFilter));
  }
  if (options.limit) {
    workQueue = workQueue.slice(0, options.limit);
  }

  console.log(
    `[Audit] Total=${allAuditRows.length} · Preserved=${preservedCount} · Flagged=${workQueue.length} (hard=${workQueue.filter((w) => w.severity === 'hard_mismatch').length}, overRepeated=${workQueue.filter((w) => w.severity === 'soft_over_repeated').length})`,
  );

  // Track global deduplication state seeded with preserved assets
  const urlUsageCount = new Map<string, number>();
  const urlYearSpan = new Map<string, { min: number; max: number; modelKey: string }>();
  const seenRawSha256ByModel = new Map<string, Set<string>>();
  const seenPerceptualByModel = new Map<string, Array<{ hash: string; url: string }>>();

  for (const item of classified) {
    if (item.severity !== 'preserve' || !item.row.currentUrl) continue;
    const u = item.row.currentUrl;
    const mKey = `${item.row.manufacturer}::${item.row.model}`;
    urlUsageCount.set(u, (urlUsageCount.get(u) ?? 0) + 1);
    const prev = urlYearSpan.get(u) ?? {
      min: item.row.effectiveYear,
      max: item.row.effectiveYear,
      modelKey: mKey,
    };
    prev.min = Math.min(prev.min, item.row.effectiveYear);
    prev.max = Math.max(prev.max, item.row.effectiveYear);
    urlYearSpan.set(u, prev);
    if (item.row.currentSha256) {
      const shaSet = seenRawSha256ByModel.get(mKey) ?? new Set<string>();
      shaSet.add(item.row.currentSha256);
      seenRawSha256ByModel.set(mKey, shaSet);
    }
  }

  // Load persistent URL->metadata cache in webpDir so repeated runs skip redundant downloads
  const metaCachePath = resolve(options.webpDir, 'url-meta-cache.json');
  const diskMetaCache: Record<
    string,
    {
      renderUrl: string;
      localWebpPath: string;
      rawSha256: string;
      dhash64: string;
      webpSha256: string;
      webpBytes: number;
      width: number;
      height: number;
      originalBytes: number;
    }
  > = existsSync(metaCachePath)
    ? (JSON.parse(readFileSync(metaCachePath, 'utf8')) as Record<string, never>)
    : {};

  // Group workQueue by (manufacturer, subModel, eraBucket) so external API queries are batched & polite!
  const poolCache = new Map<string, CandidatePhoto[]>();
  const processedCache = new Map<
    string,
    { renderUrl: string; processed: ProcessedPhotoAsset; localWebpPath: string } | null
  >();

  for (const [k, v] of Object.entries(diskMetaCache)) {
    if (v && existsSync(v.localWebpPath)) {
      processedCache.set(k, {
        renderUrl: v.renderUrl,
        localWebpPath: v.localWebpPath,
        processed: {
          rawSha256: v.rawSha256,
          dhash64: v.dhash64,
          webpBuffer: Buffer.alloc(0),
          webpSha256: v.webpSha256,
          webpBytes: v.webpBytes,
          width: v.width,
          height: v.height,
          originalBytes: v.originalBytes,
        },
      });
    }
  }

  async function getCandidatesForRow(row: ActiveVersionAuditRow): Promise<CandidatePhoto[]> {
    const eraBucket = Math.floor(row.effectiveYear / 5) * 5;
    const cacheKey = `${row.manufacturer}::${row.subModel}::${eraBucket}`;
    const existing = poolCache.get(cacheKey);
    if (existing) return existing;

    const candidates: CandidatePhoto[] = [];
    const seen = new Set<string>();
    const addUnique = (list: CandidatePhoto[]) => {
      for (const c of list) {
        if (!seen.has(c.renderUrl)) {
          seen.add(c.renderUrl);
          candidates.push(c);
        }
      }
    };

    // 1. PRIORITY 1: CarImages Rights dataset (HuggingFace CC0-1.0)
    const lookupKeys = resolveCarImagesLookupKeys(row.manufacturer, row.model, row.subModel);
    for (const k of lookupKeys) {
      const entries = carImages.byMakeModel.get(k) ?? [];
      addUnique(entries.map((e) => carImagesEntryToCandidate(e, 'carimages_hf')));
    }

    // 1b. CarImages.org verification for models with sparse HF matches
    if (candidates.length < 4 && lookupKeys[0]) {
      const [mk, md] = lookupKeys[0].split('::');
      if (mk && md) {
        const orgCands = await probeCarImagesOrgModelPage(mk, md, carImages.byPhotoAnchor);
        addUnique(orgCands);
      }
    }

    // Check how many CarImages candidates are actually compatible with this target year/generation
    const compatibleCarImages = candidates.filter((c) =>
      Boolean(
        evaluateGenerationCompatibility({
          targetYear: row.effectiveYear,
          photoYear: c.detectedYear,
          carimagesGenSlug: c.carimagesGenSlug,
          manufacturer: row.manufacturer,
          model: row.model,
          subModel: row.subModel,
          versionName: row.versionName,
          filename: c.filename,
        }),
      ),
    );

    // 2. PRIORITY 2: Wikimedia Commons (complements gaps & older/newer BR generations)
    if (compatibleCarImages.length < 6) {
      const wikiCands = await searchWikimediaCandidates({
        manufacturer: row.manufacturer,
        model: row.model,
        subModel: row.subModel,
        yearWindow: { min: Math.max(1985, row.effectiveYear - 3), max: Math.min(2027, row.effectiveYear + 2) },
        maxResults: 12,
      });
      addUnique(wikiCands);
    }

    // 3. PRIORITY 3: Openverse API (complements remaining gaps when CarImages + Wikimedia lack compatible matches)
    const compatibleAfterWiki = candidates.filter((c) =>
      Boolean(
        evaluateGenerationCompatibility({
          targetYear: row.effectiveYear,
          photoYear: c.detectedYear,
          carimagesGenSlug: c.carimagesGenSlug,
          manufacturer: row.manufacturer,
          model: row.model,
          subModel: row.subModel,
          versionName: row.versionName,
          filename: c.filename,
        }),
      ),
    );
    if (compatibleAfterWiki.length < 2) {
      const ovCands = await searchOpenverseCandidates({
        manufacturer: row.manufacturer,
        model: row.model,
        subModel: row.subModel,
        targetYear: row.effectiveYear,
        allowExternalCsp: options.allowExternalCsp,
      });
      addUnique(ovCands);
    }

    poolCache.set(cacheKey, candidates);
    return candidates;
  }

  const plans: PlannedAssignment[] = [];
  const providerHits: Record<PhotoSourceProvider, number> = {
    carimages_hf: 0,
    carimages_org: 0,
    wikimedia_commons: 0,
    carapi_trustcar: 0,
    openverse: 0,
  };
  let perceptualDupesRejected = 0;
  let sha256DupesRejected = 0;
  let webpFilesOptimized = 0;
  let totalOriginalBytes = 0;
  let totalWebpBytes = 0;

  // Sort workQueue: hard_mismatch first so broken/cross-gen vehicles get first pick of distinct photos
  workQueue.sort((a, b) => {
    if (a.severity !== b.severity) return a.severity === 'hard_mismatch' ? -1 : 1;
    return b.row.effectiveYear - a.row.effectiveYear;
  });

  for (const item of workQueue) {
    const { row, severity, reasons } = item;
    const modelKey = `${row.manufacturer}::${row.model}`;
    const candidates = await getCandidatesForRow(row);

    // Score & rank compatible candidates prioritizing CarImages -> Wikimedia -> Openverse + year accuracy + lowest reuse
    const scored = candidates
      .map((c) => {
        const compat = evaluateGenerationCompatibility({
          targetYear: row.effectiveYear,
          photoYear: c.detectedYear,
          carimagesGenSlug: c.carimagesGenSlug,
          manufacturer: row.manufacturer,
          model: row.model,
          subModel: row.subModel,
          versionName: row.versionName,
          filename: c.filename,
        });
        if (!compat) return null;

        const currentUses = urlUsageCount.get(c.renderUrl) ?? 0;
        if (currentUses >= MAX_REUSE_PER_GENERATION) return null;

        const span = urlYearSpan.get(c.renderUrl);
        if (span) {
          if (span.modelKey !== modelKey) return null;
          if (Math.max(span.max, row.effectiveYear) - Math.min(span.min, row.effectiveYear) >= 5) {
            return null;
          }
        }

        const providerBoost =
          c.provider === 'carimages_hf' || c.provider === 'carimages_org'
            ? 20
            : c.provider === 'wikimedia_commons'
              ? 10
              : 0;
        const diversityPenalty = currentUses * 35;

        return {
          candidate: c,
          compat,
          totalScore: compat.score + providerBoost - diversityPenalty,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null)
      .sort((a, b) => b.totalScore - a.totalScore);

    let chosen: {
      candidate: CandidatePhoto;
      compat: { matchLevel: PhotoMatchLevel; isRepresentative: boolean; score: number };
      renderUrl: string;
      processed: ProcessedPhotoAsset;
      localWebpPath: string;
    } | null = null;

    const modelShaSet = seenRawSha256ByModel.get(modelKey) ?? new Set<string>();
    const modelPhashList = seenPerceptualByModel.get(modelKey) ?? [];

    for (const entry of scored.slice(0, 8)) {
      const cand = entry.candidate;
      const cacheKey = cand.renderUrl;

      let procResult = processedCache.get(cacheKey);
      if (procResult === undefined) {
        procResult = await downloadAndProcessCandidate(cand, options.webpDir);
        processedCache.set(cacheKey, procResult);
        if (procResult) {
          webpFilesOptimized += 1;
          totalOriginalBytes += procResult.processed.originalBytes;
          totalWebpBytes += procResult.processed.webpBytes;
          diskMetaCache[cacheKey] = {
            renderUrl: procResult.renderUrl,
            localWebpPath: procResult.localWebpPath,
            rawSha256: procResult.processed.rawSha256,
            dhash64: procResult.processed.dhash64,
            webpSha256: procResult.processed.webpSha256,
            webpBytes: procResult.processed.webpBytes,
            width: procResult.processed.width,
            height: procResult.processed.height,
            originalBytes: procResult.processed.originalBytes,
          };
        }
        await new Promise((r) => setTimeout(r, 80));
      }
      if (!procResult) continue;

      const resolvedUrl = procResult.renderUrl;
      const alreadyUsedHere = (urlUsageCount.get(resolvedUrl) ?? 0) > 0;

      // Exact SHA-256 & perceptual dHash/pHash deduplication against DIFFERENT URLs of the same model
      if (!alreadyUsedHere) {
        if (modelShaSet.has(procResult.processed.rawSha256)) {
          sha256DupesRejected += 1;
          continue;
        }
        const nearDupe = modelPhashList.some(
          (prev) =>
            prev.url !== resolvedUrl &&
            perceptualHashDistance(prev.hash, procResult.processed.dhash64) <=
              PERCEPTUAL_DUPE_HAMMING_THRESHOLD,
        );
        if (nearDupe) {
          perceptualDupesRejected += 1;
          continue;
        }
      }

      chosen = {
        candidate: cand,
        compat: entry.compat,
        renderUrl: resolvedUrl,
        processed: procResult.processed,
        localWebpPath: procResult.localWebpPath,
      };
      break;
    }

    if (chosen) {
      urlUsageCount.set(chosen.renderUrl, (urlUsageCount.get(chosen.renderUrl) ?? 0) + 1);
      const span = urlYearSpan.get(chosen.renderUrl) ?? {
        min: row.effectiveYear,
        max: row.effectiveYear,
        modelKey,
      };
      span.min = Math.min(span.min, row.effectiveYear);
      span.max = Math.max(span.max, row.effectiveYear);
      urlYearSpan.set(chosen.renderUrl, span);

      modelShaSet.add(chosen.processed.rawSha256);
      seenRawSha256ByModel.set(modelKey, modelShaSet);
      if (!modelPhashList.some((p) => p.url === chosen.renderUrl)) {
        modelPhashList.push({ hash: chosen.processed.dhash64, url: chosen.renderUrl });
        seenPerceptualByModel.set(modelKey, modelPhashList);
      }

      providerHits[chosen.candidate.provider] += 1;
      plans.push({
        versionId: row.id,
        generationId: row.generationId,
        manufacturer: row.manufacturer,
        model: row.model,
        subModel: row.subModel,
        versionName: row.versionName,
        effectiveYear: row.effectiveYear,
        previousUrl: row.currentUrl,
        action: 'assign_new',
        reasons,
        candidate: { ...chosen.candidate, renderUrl: chosen.renderUrl },
        processed: chosen.processed,
        matchLevel: chosen.compat.matchLevel,
        isRepresentative: chosen.compat.isRepresentative,
        localWebpPath: chosen.localWebpPath,
      });
    } else if (severity === 'hard_mismatch') {
      // Never retain an incompatible generation/model photo when no verified match exists!
      plans.push({
        versionId: row.id,
        generationId: row.generationId,
        manufacturer: row.manufacturer,
        model: row.model,
        subModel: row.subModel,
        versionName: row.versionName,
        effectiveYear: row.effectiveYear,
        previousUrl: row.currentUrl,
        action: 'archive_incompatible',
        reasons,
      });
    } else {
      // Same-generation valid photo that only exceeded 4 uses and had no additional unique photo available: keep honestly!
      if (row.currentUrl) {
        urlUsageCount.set(row.currentUrl, (urlUsageCount.get(row.currentUrl) ?? 0) + 1);
      }
      plans.push({
        versionId: row.id,
        generationId: row.generationId,
        manufacturer: row.manufacturer,
        model: row.model,
        subModel: row.subModel,
        versionName: row.versionName,
        effectiveYear: row.effectiveYear,
        previousUrl: row.currentUrl,
        action: 'keep_existing_representative',
        reasons,
      });
    }
  }

  // Compute simulated/projected AFTER state across ALL 584 versions
  const planByVersionId = new Map(plans.map((p) => [p.versionId, p]));
  const projectedRows = allAuditRows.map((r) => {
    const p = planByVersionId.get(r.id);
    if (!p) {
      return {
        manufacturer: r.manufacturer,
        model: r.model,
        effectiveYear: r.effectiveYear,
        url: r.currentUrl,
        isDirectVersion: r.currentAssetVersionId !== null,
      };
    }
    if (p.action === 'assign_new' && p.candidate) {
      return {
        manufacturer: r.manufacturer,
        model: r.model,
        effectiveYear: r.effectiveYear,
        url: p.candidate.renderUrl,
        isDirectVersion: true,
      };
    }
    if (p.action === 'archive_incompatible') {
      return {
        manufacturer: r.manufacturer,
        model: r.model,
        effectiveYear: r.effectiveYear,
        url: null,
        isDirectVersion: false,
      };
    }
    return {
      manufacturer: r.manufacturer,
      model: r.model,
      effectiveYear: r.effectiveYear,
      url: r.currentUrl,
      isDirectVersion: r.currentAssetVersionId !== null,
    };
  });

  const projectedAfterMetrics = summarizePhotoMetrics(projectedRows);
  const stillWithoutPhoto = plans
    .filter((p) => p.action === 'archive_incompatible')
    .map((p) => ({
      id: p.versionId,
      vehicle: `${p.manufacturer} ${p.subModel} — ${p.versionName} (${p.effectiveYear})`,
      reasons: p.reasons,
    }));

  // 2. If --apply, persist validated records transactionally to Neon!
  let dbApplied = false;
  let storageAuditMb: number | null = null;

  if (options.apply) {
    const preStorage = await runStorageAudit();
    if (preStorage.totalDatabaseMb > NEON_SAFE_BUDGET_MB) {
      throw new Error(
        `Storage budget exceeded (${preStorage.totalDatabaseMb} MB > ${NEON_SAFE_BUDGET_MB} MB). Aborting write.`,
      );
    }

    const toAssign = plans.filter((p) => p.action === 'assign_new' && p.candidate && p.processed);
    const toArchiveOnly = plans.filter((p) => p.action === 'archive_incompatible');

    await db.transaction(async (tx) => {
      // Ensure data_sources rows exist for all active providers
      const sourceDefs: Array<{
        id: string;
        name: string;
        baseUrl: string;
        licenseId: string;
        termsUrl: string;
        attributionText: string;
      }> = [
        {
          id: 'carimages-rights',
          name: 'CarImages Rights Dataset (HuggingFace + CarImages.org)',
          baseUrl: 'https://huggingface.co/datasets/carimages/carimages-rights',
          licenseId: 'CC0-1.0',
          termsUrl: 'https://carimages.org/cars/',
          attributionText: 'CarImages / Wikimedia Commons contributors',
        },
        {
          id: 'wikimedia-commons',
          name: 'Wikimedia Commons',
          baseUrl: 'https://commons.wikimedia.org/',
          licenseId: 'CC-BY-SA-4.0',
          termsUrl: 'https://commons.wikimedia.org/wiki/Commons:Licensing',
          attributionText: 'Wikimedia Commons contributors',
        },
        {
          id: 'openverse',
          name: 'Openverse Openly Licensed Media',
          baseUrl: 'https://api.openverse.org/v1/',
          licenseId: 'CC-BY-4.0',
          termsUrl: 'https://openverse.org/about',
          attributionText: 'Openverse contributors',
        },
      ];

      for (const sd of sourceDefs) {
        await tx
          .insert(dataSources)
          .values({
            id: sd.id,
            name: sd.name,
            sourceTier: 'intermediary',
            baseUrl: sd.baseUrl,
            licenseId: sd.licenseId,
            termsUrl: sd.termsUrl,
            attributionText: sd.attributionText,
            isActive: true,
          })
          .onConflictDoNothing();
      }

      // Create/fetch reusable batch source_evidence rows per provider
      const evidenceIdByProvider = new Map<string, string>();
      const batchHash = createHash('sha256')
        .update(`rpm-media-import-v1:${new Date().toISOString().slice(0, 10)}`)
        .digest('hex');

      for (const sd of sourceDefs) {
        const existingEv = await tx
          .select({ id: sourceEvidence.id })
          .from(sourceEvidence)
          .where(
            and(
              eq(sourceEvidence.sourceId, sd.id),
              eq(sourceEvidence.url, sd.baseUrl),
              eq(sourceEvidence.contentHash, batchHash),
            ),
          )
          .limit(1);

        if (existingEv[0]?.id) {
          evidenceIdByProvider.set(sd.id, existingEv[0].id);
        } else {
          const [insertedEv] = await tx
            .insert(sourceEvidence)
            .values({
              sourceId: sd.id,
              url: sd.baseUrl,
              documentLocator: 'scripts/media/import-vehicle-photos.ts',
              licenseId: sd.licenseId,
              retrievedAt: new Date(),
              methodology: 'sha256+dhash64+webp-verified-batch',
              market: 'BR',
              contentHash: batchHash,
            })
            .returning({ id: sourceEvidence.id });
          if (insertedEv?.id) {
            evidenceIdByProvider.set(sd.id, insertedEv.id);
          }
        }
      }

      // Archive previous active assets for versions being updated or honestly cleared
      const allAffectedVersionIds = [
        ...toAssign.map((p) => p.versionId),
        ...toArchiveOnly.map((p) => p.versionId),
      ];
      if (allAffectedVersionIds.length > 0) {
        await tx
          .update(vehicleAssets)
          .set({ status: 'archived' })
          .where(
            and(
              inArray(vehicleAssets.versionId, allAffectedVersionIds),
              eq(vehicleAssets.assetType, 'photo'),
              eq(vehicleAssets.status, 'active'),
            ),
          );
      }

      // Also archive generation-level fallback assets ONLY for generations whose versions were strictly cleared
      // so cleared incompatible versions genuinely show no mismatched photo!
      const clearedGenIds = [...new Set(toArchiveOnly.map((p) => p.generationId))];
      if (clearedGenIds.length > 0) {
        await tx
          .update(vehicleAssets)
          .set({ status: 'archived' })
          .where(
            and(
              inArray(vehicleAssets.generationId, clearedGenIds),
              sql`${vehicleAssets.versionId} IS NULL`,
              eq(vehicleAssets.assetType, 'photo'),
              eq(vehicleAssets.status, 'active'),
            ),
          );
      }

      // Insert validated new version-level assets with full provenance, SHA-256, dHash, WebP stats & matchLevel
      for (const p of toAssign) {
        const cand = p.candidate!;
        const proc = p.processed!;
        const sourceId =
          cand.provider === 'carimages_hf' || cand.provider === 'carimages_org'
            ? 'carimages-rights'
            : cand.provider === 'openverse'
              ? 'openverse'
              : 'wikimedia-commons';
        const evId = evidenceIdByProvider.get(sourceId) ?? null;

        const priority =
          p.matchLevel === 'exact_version_year'
            ? 100
            : p.matchLevel === 'facelift_match'
              ? 95
              : 85;
        const repSuffix = p.isRepresentative ? ' (imagem representativa da geração)' : '';
        const attribution = `${cand.attributionText}${repSuffix}`.slice(0, 240);
        const storageKey = `${sourceId}/${p.versionId.slice(0, 8)}/${proc.webpSha256.slice(0, 16)}.webp`;

        await tx
          .insert(vehicleAssets)
          .values({
            versionId: p.versionId,
            generationId: null,
            assetType: 'photo',
            storageKey,
            url: cand.renderUrl,
            licenseId: cand.licenseCode,
            authorAttribution: attribution,
            checksumSha256: proc.rawSha256,
            evidenceId: evId,
            status: 'active',
            variants: {
              priority,
              sourceProvider: cand.provider,
              matchLevel: p.matchLevel,
              isRepresentative: Boolean(p.isRepresentative),
              dhash64: proc.dhash64,
              carimagesPhash: cand.sourcePhash,
              carimagesUrl: cand.carimagesUrl,
              sourcePageUrl: cand.sourcePageUrl,
              licenseUrl: cand.licenseUrl,
              creatorName: cand.creatorName,
              photoYear: cand.detectedYear,
              webpSha256: proc.webpSha256,
              webpBytes: proc.webpBytes,
              webpWidth: proc.width,
              webpHeight: proc.height,
            },
          })
          .onConflictDoUpdate({
            target: [vehicleAssets.storageKey, vehicleAssets.checksumSha256],
            set: {
              url: cand.renderUrl,
              status: 'active',
              authorAttribution: attribution,
            },
          });
      }
    });

    dbApplied = true;
    const postStorage = await runStorageAudit();
    storageAuditMb = postStorage.totalDatabaseMb;
  }

  const report = {
    mode,
    endpointFingerprint,
    dbApplied,
    storageAuditMb,
    sourcesStatus: {
      carimages_hf: { available: true, indexedRows: carImages.totalRows },
      carimages_org: { available: true },
      wikimedia_commons: { available: true },
      carapi_trustcar: trustCarStatus,
      openverse: { available: true },
    },
    deduplicationAndWebp: {
      webpFilesOptimized,
      totalOriginalKb: Math.round(totalOriginalBytes / 1024),
      totalWebpKb: Math.round(totalWebpBytes / 1024),
      compressionSavingsPercent:
        totalOriginalBytes > 0
          ? Number((((totalOriginalBytes - totalWebpBytes) / totalOriginalBytes) * 100).toFixed(1))
          : 0,
      sha256DupesRejected,
      perceptualDupesRejected,
    },
    providerAssignments: providerHits,
    summaryCounts: {
      preservedExistingValid: preservedCount,
      assignedNewValidated: plans.filter((p) => p.action === 'assign_new').length,
      archivedIncompatibleWithoutMatch: stillWithoutPhoto.length,
      keptValidRepresentative: plans.filter((p) => p.action === 'keep_existing_representative').length,
      matchLevels: {
        exact_version_year: plans.filter((p) => p.matchLevel === 'exact_version_year').length,
        facelift_match: plans.filter((p) => p.matchLevel === 'facelift_match').length,
        generation_representative: plans.filter((p) => p.matchLevel === 'generation_representative').length,
      },
    },
    beforeMetrics,
    afterMetrics: projectedAfterMetrics,
    stillWithoutPhoto,
  };

  mkdirSync(resolve(options.webpDir), { recursive: true });
  writeFileSync(metaCachePath, JSON.stringify(diskMetaCache, null, 2), 'utf8');
  mkdirSync(resolve(options.reportPath, '..'), { recursive: true });
  writeFileSync(options.reportPath, JSON.stringify(report, null, 2), 'utf8');
  console.log(JSON.stringify(report, null, 2));
  return report;
  } finally {
    await close();
  }
}

const isDirectExecution =
  typeof process !== 'undefined' &&
  process.argv[1] !== undefined &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectExecution) {
  const opts = parseCliArgs(process.argv.slice(2));
  runPhotoBatchImport(opts)
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('[RPM Media Import] Failed:', sanitizeErrorMessage(err));
      process.exit(1);
    });
}
