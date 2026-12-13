import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  NEON_SAFE_BUDGET_MB,
  loadLocalEnvFiles,
  sanitizeErrorMessage,
} from '@/infrastructure/db/env';
import {
  runEtlPipeline,
  type EtlSourceSelection,
} from '@/modules/ingestion/application/run-etl-pipeline';
import { FileSystemCuratedSpecsProvider } from '@/modules/ingestion/infrastructure/curated-specs-provider';
import { DrizzleIngestionRepository } from '@/modules/ingestion/infrastructure/drizzle-ingestion-repository';
import {
  FIPEX_PRESETS,
  FipeXProvider,
  type CuratedFipeTarget,
  type FipePresetName,
} from '@/modules/ingestion/infrastructure/fipex-provider';
import { InmetroPbevProvider } from '@/modules/ingestion/infrastructure/inmetro-pbev-parser';
import { runStorageAudit } from './storage-audit';

/**
 * CLI runner for the 3-layer RPM ETL pipeline (FIPE + Inmetro PBEV + Curated OEM Specs).
 *
 * Supported flags:
 * - `--source=fipe|pbev|curated|all` (default: `all`)
 * - `--preset=matrix10|br-market` (default: `br-market`, ~58 popular BR families across ~16 automakers)
 * - `--families=onix,civic,corolla` (explicit family list; overrides `--preset`)
 * - `--max-models=N` (max FIPE car models per family, 1..50; default: `3`)
 * - `--years-per-model=N` (most recent model years per model, 1..12; default: `4` -> zero-km + 2027 + 2026 + 2025)
 * - `--curated-fipe-codes` / `--no-curated-fipe-codes` (fetch FIPE prices for curated JSON targets; auto-enabled when `--source=all`)
 * - `--all-cars-pages=N` (progressive `/v1/models` pagination 1..100 for incremental expansion under the 768 MB Neon Free Gate G6 limit)
 * - `--window-months=N` (hot history window in months, 1..60; default: `36`)
 * - `--pbev-cycle=YYYY` (default: `2026`), `--pbev-pdf=PATH`, `--pbev-url=HTTPS_URL`
 * - `--curated-dir=PATH`, `--dry-run`
 */
export interface ParsedEtlCliArgs {
  source: EtlSourceSelection;
  preset: FipePresetName;
  presetExplicit: boolean;
  dryRun: boolean;
  windowMonths: number;
  families?: string[];
  maxModelsPerFamily: number;
  yearsPerModel: number;
  curatedFipeCodes: boolean;
  allCarsPages: number;
  pbevCycleYear: number;
  pbevPdfPath?: string;
  pbevPdfUrl?: string;
  curatedDir?: string;
}

const VALID_SOURCES = new Set<EtlSourceSelection>(['fipe', 'pbev', 'curated', 'all']);
const VALID_PRESETS = new Set<FipePresetName>(['matrix10', 'br-market']);

export function parseEtlCliArgs(argv: readonly string[]): ParsedEtlCliArgs {
  let source: EtlSourceSelection = 'all';
  let preset: FipePresetName = 'br-market';
  let presetExplicit = false;
  let dryRun = false;
  let windowMonths = 36;
  let families: string[] | undefined;
  let maxModelsPerFamily = 3;
  let yearsPerModel = 4;
  let curatedFipeCodesOverride: boolean | undefined;
  let allCarsPages = 0;
  let pbevCycleYear = 2026;
  let pbevPdfPath: string | undefined;
  let pbevPdfUrl: string | undefined;
  let curatedDir: string | undefined;

  for (const arg of argv) {
    if (arg === '--dry-run') {
      dryRun = true;
      continue;
    }
    if (arg === '--curated-fipe-codes') {
      curatedFipeCodesOverride = true;
      continue;
    }
    if (arg === '--no-curated-fipe-codes') {
      curatedFipeCodesOverride = false;
      continue;
    }
    if (arg.startsWith('--source=')) {
      const val = arg.slice('--source='.length).trim() as EtlSourceSelection;
      if (!VALID_SOURCES.has(val)) {
        throw new Error(`Valor inválido para --source: "${val}". Use fipe|pbev|curated|all.`);
      }
      source = val;
      continue;
    }
    if (arg.startsWith('--preset=')) {
      const val = arg.slice('--preset='.length).trim() as FipePresetName;
      if (!VALID_PRESETS.has(val)) {
        throw new Error(`Valor inválido para --preset: "${val}". Use matrix10|br-market.`);
      }
      preset = val;
      presetExplicit = true;
      continue;
    }
    if (arg.startsWith('--window-months=')) {
      const val = Number.parseInt(arg.slice('--window-months='.length), 10);
      if (!Number.isInteger(val) || val < 1 || val > 60) {
        throw new Error(`--window-months deve ser inteiro entre 1 e 60 (Neon Free quota guard).`);
      }
      windowMonths = val;
      continue;
    }
    if (arg.startsWith('--families=')) {
      const raw = arg.slice('--families='.length);
      families = raw
        .split(',')
        .map((s) => s.trim())
        .filter((s) => s.length > 0);
      continue;
    }
    if (arg.startsWith('--max-models=')) {
      const val = Number.parseInt(arg.slice('--max-models='.length), 10);
      if (!Number.isInteger(val) || val < 1 || val > 50) {
        throw new Error(`--max-models deve ser inteiro entre 1 e 50.`);
      }
      maxModelsPerFamily = val;
      continue;
    }
    if (arg.startsWith('--years-per-model=')) {
      const val = Number.parseInt(arg.slice('--years-per-model='.length), 10);
      if (!Number.isInteger(val) || val < 1 || val > 12) {
        throw new Error(`--years-per-model deve ser inteiro entre 1 e 12.`);
      }
      yearsPerModel = val;
      continue;
    }
    if (arg.startsWith('--all-cars-pages=')) {
      const val = Number.parseInt(arg.slice('--all-cars-pages='.length), 10);
      if (!Number.isInteger(val) || val < 0 || val > 100) {
        throw new Error(`--all-cars-pages deve ser inteiro entre 0 e 100.`);
      }
      allCarsPages = val;
      continue;
    }
    if (arg.startsWith('--pbev-cycle=')) {
      const val = Number.parseInt(arg.slice('--pbev-cycle='.length), 10);
      if (!Number.isInteger(val) || val < 2015 || val > 2030) {
        throw new Error(`--pbev-cycle inválido: "${val}".`);
      }
      pbevCycleYear = val;
      continue;
    }
    if (arg.startsWith('--pbev-pdf=')) {
      pbevPdfPath = arg.slice('--pbev-pdf='.length).trim();
      continue;
    }
    if (arg.startsWith('--pbev-url=')) {
      pbevPdfUrl = arg.slice('--pbev-url='.length).trim();
      continue;
    }
    if (arg.startsWith('--curated-dir=')) {
      curatedDir = arg.slice('--curated-dir='.length).trim();
      continue;
    }
  }

  const curatedFipeCodes = curatedFipeCodesOverride ?? source === 'all';

  return {
    source,
    preset,
    presetExplicit,
    dryRun,
    windowMonths,
    families,
    maxModelsPerFamily,
    yearsPerModel,
    curatedFipeCodes,
    allCarsPages,
    pbevCycleYear,
    pbevPdfPath,
    pbevPdfUrl,
    curatedDir,
  };
}

async function main(): Promise<void> {
  const loadedFiles = loadLocalEnvFiles();
  const args = parseEtlCliArgs(process.argv.slice(2));

  if (!args.dryRun) {
    // Gate G6 pre-flight quota check: block writes if Neon Free is already over 768 MB safe budget
    const preAudit = await runStorageAudit();
    if (!preAudit.withinSafeBudget) {
      throw new Error(
        `Ingestão bloqueada (Gate G6): banco já ocupa ${preAudit.totalDatabaseMb} MB (limite seguro ${NEON_SAFE_BUDGET_MB} MB).`,
      );
    }
  }

  const specsProvider = new FileSystemCuratedSpecsProvider();
  const includeFipe = args.source === 'fipe' || args.source === 'all';

  let curatedTargets: CuratedFipeTarget[] = [];
  if (includeFipe && args.curatedFipeCodes) {
    const curatedBatch = await specsProvider.loadCuratedSpecs({ directory: args.curatedDir });
    curatedTargets = curatedBatch.records.map((rec) => ({
      fipeCode: rec.fipeCode ?? null,
      manufacturer: rec.manufacturer,
      model: rec.model,
      versionName: rec.versionName,
      modelYear: rec.modelYear,
      fuelType: rec.fuelType,
    }));
  }

  const pureAllCarsCrawl =
    args.allCarsPages > 0 && !args.presetExplicit && (!args.families || args.families.length === 0);
  const resolvedFamilies = args.families
    ? args.families
    : pureAllCarsCrawl
      ? []
      : [...FIPEX_PRESETS[args.preset]];

  const result = await runEtlPipeline(
    {
      source: args.source,
      dryRun: args.dryRun,
      windowMonths: args.windowMonths,
      families: resolvedFamilies,
      maxModelsPerFamily: args.maxModelsPerFamily,
      pbevCycleYear: args.pbevCycleYear,
      pbevPdfPath: args.pbevPdfPath,
      pbevPdfUrl: args.pbevPdfUrl,
      curatedDir: args.curatedDir,
    },
    {
      fipeProvider: includeFipe
        ? new FipeXProvider({
            minDelayMs: 150,
            yearsPerModel: args.yearsPerModel,
            curatedTargets,
            allCarsPages: args.allCarsPages,
            skipDefaultFamilies: pureAllCarsCrawl,
          })
        : undefined,
      consumptionProvider:
        args.source === 'pbev' || args.source === 'all' ? new InmetroPbevProvider() : undefined,
      specsProvider:
        args.source === 'curated' || args.source === 'all' ? specsProvider : undefined,
      repository: args.dryRun ? undefined : new DrizzleIngestionRepository(),
    },
  );

  let postAuditMb: number | null = null;
  if (!args.dryRun && result.status === 'succeeded') {
    const postAudit = await runStorageAudit();
    postAuditMb = postAudit.totalDatabaseMb;
    if (!postAudit.withinSafeBudget) {
      console.error(
        `[run-etl] ALERTA CRÍTICO (Gate G6): banco atingiu ${postAudit.totalDatabaseMb} MB (> ${NEON_SAFE_BUDGET_MB} MB).`,
      );
      process.exitCode = 1;
    }
  }

  console.log(
    JSON.stringify(
      {
        loadedEnvFiles: loadedFiles,
        cliArgs: {
          ...args,
          resolvedFamiliesCount: resolvedFamilies.length,
          curatedTargetsCount: curatedTargets.length,
        },
        postAuditMb,
        result,
      },
      null,
      2,
    ),
  );

  if (result.status === 'failed') {
    process.exitCode = 1;
  }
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
