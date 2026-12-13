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
import { FipeXProvider } from '@/modules/ingestion/infrastructure/fipex-provider';
import { InmetroPbevProvider } from '@/modules/ingestion/infrastructure/inmetro-pbev-parser';
import { runStorageAudit } from './storage-audit';

export interface ParsedEtlCliArgs {
  source: EtlSourceSelection;
  dryRun: boolean;
  windowMonths: number;
  families?: string[];
  maxModelsPerFamily?: number;
  pbevCycleYear: number;
  pbevPdfPath?: string;
  pbevPdfUrl?: string;
  curatedDir?: string;
}

const VALID_SOURCES = new Set<EtlSourceSelection>(['fipe', 'pbev', 'curated', 'all']);

export function parseEtlCliArgs(argv: readonly string[]): ParsedEtlCliArgs {
  let source: EtlSourceSelection = 'all';
  let dryRun = false;
  let windowMonths = 36;
  let families: string[] | undefined;
  let maxModelsPerFamily: number | undefined;
  let pbevCycleYear = 2026;
  let pbevPdfPath: string | undefined;
  let pbevPdfUrl: string | undefined;
  let curatedDir: string | undefined;

  for (const arg of argv) {
    if (arg === '--dry-run') {
      dryRun = true;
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
      if (Number.isInteger(val) && val >= 1 && val <= 50) {
        maxModelsPerFamily = val;
      }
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

  return {
    source,
    dryRun,
    windowMonths,
    families,
    maxModelsPerFamily,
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

  const result = await runEtlPipeline(
    {
      source: args.source,
      dryRun: args.dryRun,
      windowMonths: args.windowMonths,
      families: args.families,
      maxModelsPerFamily: args.maxModelsPerFamily,
      pbevCycleYear: args.pbevCycleYear,
      pbevPdfPath: args.pbevPdfPath,
      pbevPdfUrl: args.pbevPdfUrl,
      curatedDir: args.curatedDir,
    },
    {
      fipeProvider:
        args.source === 'fipe' || args.source === 'all' ? new FipeXProvider() : undefined,
      consumptionProvider:
        args.source === 'pbev' || args.source === 'all' ? new InmetroPbevProvider() : undefined,
      specsProvider:
        args.source === 'curated' || args.source === 'all'
          ? new FileSystemCuratedSpecsProvider()
          : undefined,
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
        cliArgs: args,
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
