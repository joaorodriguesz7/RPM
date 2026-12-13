import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { and, eq } from 'drizzle-orm';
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
} from '@/infrastructure/db/schema';
import { normalizeSearchText, slugify } from '@/modules/ingestion/domain/normalizer';
import { safeIngestionFetch, type IngestionFetcher } from '@/modules/ingestion/infrastructure/http-client';
import { runStorageAudit } from './storage-audit';

export const ALLOWED_WIKIMEDIA_HOSTS = new Set<string>([
  'commons.wikimedia.org',
  'upload.wikimedia.org',
]);

const WIKIMEDIA_COMMONS_PREFIX = 'https://upload.wikimedia.org/wikipedia/commons/';
const WIKIMEDIA_API_URL = 'https://commons.wikimedia.org/w/api.php';
const WIKIMEDIA_USER_AGENT =
  'RPM-Automotive-Media/0.1 (private-academic; +https://github.com/rpm-project)';

const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);

const REJECTED_TITLE_PATTERNS = [
  /\blogo\b/i,
  /\bemblem\b/i,
  /\bbadge\b/i,
  /\binterior\b/i,
  /\bdashboard\b/i,
  /\bcockpit\b/i,
  /\bsteering\b/i,
  /\bengine\b/i,
  /\bmotor\b/i,
  /\bcrash\b/i,
  /\bwreck\b/i,
  /\baccident\b/i,
  /\bdamaged\b/i,
  /\bwatermark\b/i,
  /\bshutterstock\b/i,
  /\bgetty\b/i,
  /\balamy\b/i,
  /\bdiagram\b/i,
  /\bblueprint\b/i,
  /\bicon\b/i,
  /\bposter\b/i,
  /\bbrochure\b/i,
  /\bdiecast\b/i,
  /\bscale\s*model\b/i,
  /\bhot\s*wheels\b/i,
  /\btoy\b/i,
  /\.svg$/i,
];

/**
 * Curated high-precision Wikimedia Commons search queries for Brazilian models whose short names
 * could otherwise return non-automotive files (e.g. "Uno" card game, "Gol" football, "Fit" fitness).
 */
const CURATED_SEARCH_QUERIES: Record<string, string[]> = {
  'fiat::uno': ['Fiat Uno car', 'Fiat Mille Brazil'],
  'volkswagen::gol': ['Volkswagen Gol Brazil', 'VW Gol car'],
  'chevrolet::celta': ['Chevrolet Celta', 'GM Celta'],
  'chevrolet::prisma': ['Chevrolet Prisma sedan', 'Chevrolet Prisma'],
  'chevrolet::onix': ['Chevrolet Onix', 'Chevrolet Onix Plus'],
  'chevrolet::onix-plus': ['Chevrolet Onix Plus', 'Chevrolet Onix Sedan'],
  'honda::civic': ['Honda Civic sedan', 'Honda Civic'],
  'honda::fit': ['Honda Fit car', 'Honda Fit Jazz'],
  'honda::city': ['Honda City sedan', 'Honda City'],
  'honda::hr-v': ['Honda HR-V', 'Honda HRV'],
  'toyota::corolla': ['Toyota Corolla sedan', 'Toyota Corolla'],
  'toyota::corolla-cross': ['Toyota Corolla Cross'],
  'toyota::yaris': ['Toyota Yaris'],
  'toyota::hilux': ['Toyota Hilux'],
  'hyundai::hb20': ['Hyundai HB20'],
  'hyundai::creta': ['Hyundai Creta'],
  'fiat::strada': ['Fiat Strada pickup', 'Fiat Strada'],
  'fiat::argo': ['Fiat Argo'],
  'fiat::mobi': ['Fiat Mobi'],
  'fiat::pulse': ['Fiat Pulse'],
  'fiat::fastback': ['Fiat Fastback'],
  'fiat::toro': ['Fiat Toro pickup', 'Fiat Toro'],
  'fiat::cronos': ['Fiat Cronos'],
  'fiat::palio': ['Fiat Palio'],
  'byd::dolphin': ['BYD Dolphin EV', 'BYD Dolphin'],
  'byd::song-plus': ['BYD Song Plus'],
  'byd::yuan-plus': ['BYD Yuan Plus', 'BYD Atto 3'],
  'gwm::haval-h6': ['Haval H6'],
  'gwm::ora-03': ['ORA Good Cat', 'GWM Ora 03'],
  'volkswagen::polo': ['Volkswagen Polo'],
  'volkswagen::virtus': ['Volkswagen Virtus'],
  'volkswagen::t-cross': ['Volkswagen T-Cross'],
  'volkswagen::nivus': ['Volkswagen Nivus'],
  'volkswagen::saveiro': ['Volkswagen Saveiro'],
  'volkswagen::fox': ['Volkswagen Fox car'],
  'ford::ka': ['Ford Ka Brazil', 'Ford Ka car'],
  'ford::fiesta': ['Ford Fiesta'],
  'ford::ranger': ['Ford Ranger pickup'],
  'ford::maverick': ['Ford Maverick pickup'],
  'jeep::renegade': ['Jeep Renegade'],
  'jeep::compass': ['Jeep Compass'],
  'renault::kwid': ['Renault Kwid'],
  'renault::kardian': ['Renault Kardian'],
  'renault::duster': ['Renault Duster'],
  'renault::sandero': ['Renault Sandero'],
  'nissan::kicks': ['Nissan Kicks'],
  'nissan::versa': ['Nissan Versa'],
  'nissan::sentra': ['Nissan Sentra'],
  'peugeot::208': ['Peugeot 208'],
  'peugeot::2008': ['Peugeot 2008'],
  'citroen::c3': ['Citroen C3'],
  'caoa-chery::tiggo-5x': ['Chery Tiggo 5x', 'Chery Tiggo 4'],
  'caoa-chery::tiggo-7': ['Chery Tiggo 7'],
  'caoa-chery::tiggo-8': ['Chery Tiggo 8'],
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
  relevanceScore: number;
}

export interface ParsedSeedPhotosArgs {
  dryRun: boolean;
  force: boolean;
  limit: number | null;
}

export function parseSeedPhotosArgs(argv: readonly string[]): ParsedSeedPhotosArgs {
  let dryRun = false;
  let force = false;
  let limit: number | null = null;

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
    }
  }

  return { dryRun, force, limit };
}

/**
 * Strips HTML markup from Wikimedia `extmetadata.Artist` / `Credit` fields into clean plain text.
 */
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

/**
 * Verifies and normalizes a Wikimedia Commons license short name to an audited open SPDX/PD ID.
 * Rejects non-commercial (NC), no-derivatives (ND), fair use, restricted, and unknown licenses.
 */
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

/**
 * Evaluates a Wikimedia Commons search result against strict license, attribution,
 * resolution, aspect-ratio, domain, and anti-watermark/junk quality rules.
 */
export function isAcceptableVehiclePhotoCandidate(input: {
  title: string;
  imageUrl: string;
  sourcePageUrl: string;
  mime?: string;
  width?: number;
  height?: number;
  licenseShortName?: string;
  artistHtml?: string;
  creditHtml?: string;
  manufacturer: string;
  model: string;
}): VerifiedWikimediaPhotoCandidate | null {
  if (!input.imageUrl.startsWith(WIKIMEDIA_COMMONS_PREFIX)) {
    return null;
  }
  if (!input.sourcePageUrl.startsWith('https://commons.wikimedia.org/')) {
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
  if (aspectRatio < 1.1 || aspectRatio > 2.6) {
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
  const normModel = normalizeSearchText(input.model);

  const hasModelToken = normModel
    .split(/\s+/)
    .filter((t) => t.length >= 2)
    .every((tok) => normTitle.includes(tok));
  if (!hasModelToken) {
    return null;
  }

  let relevanceScore = 50;
  if (
    normTitle.includes(normMfg) ||
    (normMfg === 'volkswagen' && /\bvw\b/.test(normTitle)) ||
    (normMfg === 'chevrolet' && /\bgm\b/.test(normTitle))
  ) {
    relevanceScore += 30;
  }
  if (licenseId === 'CC-BY-SA-4.0' || licenseId === 'CC-BY-4.0' || licenseId === 'CC0-1.0') {
    relevanceScore += 10;
  }
  if (width >= 1000) relevanceScore += 5;
  if (/\bfront\b|\b3\/4\b|\bquarter\b/i.test(normTitle)) relevanceScore += 5;

  return {
    title: input.title,
    imageUrl: input.imageUrl,
    sourcePageUrl: input.sourcePageUrl,
    licenseId,
    authorAttribution,
    mime: input.mime.toLowerCase(),
    width,
    height,
    relevanceScore,
  };
}

async function findVerifiedPhotoForModel(
  manufacturer: string,
  manufacturerSlug: string,
  model: string,
  modelSlug: string,
  fetcher: IngestionFetcher = safeIngestionFetch,
): Promise<{
  candidate: VerifiedWikimediaPhotoCandidate;
  sha256: string;
  bytes: number;
} | null> {
  const curatedKey = `${manufacturerSlug}::${modelSlug}`;
  const queries = CURATED_SEARCH_QUERIES[curatedKey] ?? [`${manufacturer} ${model}`];

  const accepted: VerifiedWikimediaPhotoCandidate[] = [];

  for (const query of queries) {
    const params = new URLSearchParams({
      action: 'query',
      generator: 'search',
      gsrnamespace: '6',
      gsrlimit: '10',
      gsrsearch: `${query} filetype:bitmap`,
      prop: 'imageinfo',
      iiprop: 'url|extmetadata|mime|size',
      iiurlwidth: '1200',
      format: 'json',
      origin: '*',
    });

    const apiUrl = `${WIKIMEDIA_API_URL}?${params.toString()}`;
    const apiRes = await fetcher(apiUrl, {
      allowedHosts: ALLOWED_WIKIMEDIA_HOSTS,
      minDelayMs: 300,
      timeoutMs: 20_000,
      retries: 3,
      maxBytes: 2_000_000,
      headers: { 'User-Agent': WIKIMEDIA_USER_AGENT },
    });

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
      const preferredUrl = info.thumburl ?? info.url;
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
        licenseShortName: stripHtmlToText(meta?.LicenseShortName?.value),
        artistHtml: meta?.Artist?.value !== undefined ? String(meta.Artist.value) : undefined,
        creditHtml: meta?.Credit?.value !== undefined ? String(meta.Credit.value) : undefined,
        manufacturer,
        model,
      });

      if (candidate) {
        accepted.push(candidate);
      }
    }

    if (accepted.length >= 3) break;
  }

  accepted.sort((a, b) => b.relevanceScore - a.relevanceScore);

  // Validate HTTP 200 + image content-type + real SHA-256 on top candidates
  for (const candidate of accepted.slice(0, 4)) {
    try {
      const imgRes = await fetcher(candidate.imageUrl, {
        allowedHosts: ALLOWED_WIKIMEDIA_HOSTS,
        minDelayMs: 300,
        timeoutMs: 20_000,
        retries: 2,
        maxBytes: 6_000_000,
        headers: {
          'User-Agent': WIKIMEDIA_USER_AGENT,
          Accept: 'image/webp,image/jpeg,image/png,*/*;q=0.8',
        },
      });

      const normalizedContentType = imgRes.contentType?.split(';')[0]?.trim().toLowerCase() ?? '';
      if (
        imgRes.status === 200 &&
        imgRes.bytes >= 5_000 &&
        imgRes.sha256.length === 64 &&
        ALLOWED_IMAGE_MIMES.has(normalizedContentType) &&
        imgRes.finalUrl.startsWith(WIKIMEDIA_COMMONS_PREFIX)
      ) {
        return {
          candidate: { ...candidate, imageUrl: imgRes.finalUrl },
          sha256: imgRes.sha256,
          bytes: imgRes.bytes,
        };
      }
    } catch {
      // Try next candidate
    }
  }

  return null;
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
    generationsLinked: 0,
    warnings: [] as string[],
  };

  try {
    const genRows = await conn.db
      .select({
        generationId: vehicleGenerations.id,
        modelId: vehicleModels.id,
        modelName: vehicleModels.name,
        modelSlug: vehicleModels.slug,
        manufacturerName: manufacturers.name,
        manufacturerSlug: manufacturers.slug,
      })
      .from(vehicleGenerations)
      .innerJoin(vehicleModels, eq(vehicleGenerations.modelId, vehicleModels.id))
      .innerJoin(manufacturers, eq(vehicleModels.manufacturerId, manufacturers.id));

    const existingPhotos = await conn.db
      .select({ generationId: vehicleAssets.generationId })
      .from(vehicleAssets)
      .where(and(eq(vehicleAssets.assetType, 'photo'), eq(vehicleAssets.status, 'active')));

    const seededGenerationIds = new Set(
      existingPhotos.map((p) => p.generationId).filter((id): id is string => Boolean(id)),
    );

    const byModel = new Map<
      string,
      {
        manufacturerName: string;
        manufacturerSlug: string;
        modelName: string;
        modelSlug: string;
        generationIds: string[];
      }
    >();

    for (const row of genRows) {
      const entry = byModel.get(row.modelId) ?? {
        manufacturerName: row.manufacturerName,
        manufacturerSlug: row.manufacturerSlug,
        modelName: row.modelName,
        modelSlug: row.modelSlug,
        generationIds: [],
      };
      entry.generationIds.push(row.generationId);
      byModel.set(row.modelId, entry);
    }

    const modelsList = [...byModel.values()];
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
            'Fotografias licenciadas obtidas da Wikimedia Commons com atribuição explícita por obra.',
          isActive: true,
        })
        .onConflictDoNothing({ target: dataSources.id });
    }

    for (const modelGroup of targetModels) {
      const missingGenerations = args.force
        ? modelGroup.generationIds
        : modelGroup.generationIds.filter((gid) => !seededGenerationIds.has(gid));

      if (missingGenerations.length === 0) {
        summary.modelsSkippedAlreadySeeded++;
        continue;
      }

      summary.modelsEvaluated++;
      const verified = await findVerifiedPhotoForModel(
        modelGroup.manufacturerName,
        modelGroup.manufacturerSlug,
        modelGroup.modelName,
        modelGroup.modelSlug,
      );

      if (!verified) {
        summary.modelsWithoutVerifiedPhoto++;
        summary.warnings.push(
          `Nenhuma foto Wikimedia Commons com licença verificada encontrada para ${modelGroup.manufacturerName} ${modelGroup.modelName}.`,
        );
        continue;
      }

      summary.modelsMatched++;

      if (args.dryRun) {
        summary.generationsLinked += missingGenerations.length;
        continue;
      }

      const fileSlug = slugify(verified.candidate.title.replace(/^File:/i, ''));

      await conn.db.transaction(async (tx) => {
        const evInserted = await tx
          .insert(sourceEvidence)
          .values({
            sourceId: 'wikimedia-commons',
            url: verified.candidate.sourcePageUrl,
            documentLocator: verified.candidate.title,
            licenseId: verified.candidate.licenseId,
            retrievedAt: new Date(),
            methodology: 'Wikimedia Commons MediaWiki API (licença verificada + HTTP 200 + SHA-256)',
            market: 'BR',
            contentHash: verified.sha256,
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
                eq(sourceEvidence.url, verified.candidate.sourcePageUrl),
                eq(sourceEvidence.contentHash, verified.sha256),
              ),
            )
            .limit(1);
          evidenceId = existingEv[0]?.id;
        }

        for (const generationId of missingGenerations) {
          const storageKey = `wikimedia-commons::${generationId}::${fileSlug}`;
          await tx
            .insert(vehicleAssets)
            .values({
              generationId,
              versionId: null,
              assetType: 'photo',
              storageKey,
              url: verified.candidate.imageUrl,
              licenseId: verified.candidate.licenseId,
              authorAttribution: verified.candidate.authorAttribution,
              checksumSha256: verified.sha256,
              variants: {
                title: verified.candidate.title,
                sourcePageUrl: verified.candidate.sourcePageUrl,
                mime: verified.candidate.mime,
                width: verified.candidate.width,
                height: verified.candidate.height,
                bytes: verified.bytes,
              },
              status: 'active',
              evidenceId: evidenceId ?? null,
            })
            .onConflictDoUpdate({
              target: [vehicleAssets.storageKey, vehicleAssets.checksumSha256],
              set: {
                url: verified.candidate.imageUrl,
                licenseId: verified.candidate.licenseId,
                authorAttribution: verified.candidate.authorAttribution,
                status: 'active',
                evidenceId: evidenceId ?? null,
              },
            });
          summary.generationsLinked++;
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
