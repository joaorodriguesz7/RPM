import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { safeFetch } from './lib/http.ts';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '../..');
const OUT_PATH = resolve(ROOT, 'docs/evidence/specs-sources-homologation.json');

interface ProbeAttempt {
  source: string;
  url: string;
  status: number | null;
  ok: boolean;
  durationMs: number | null;
  bytes: number | null;
  contentType: string | null;
  sha256: string | null;
  error?: string;
}

async function probe(
  source: string,
  url: string,
  attempts: ProbeAttempt[],
  maxBytes = 300_000,
): Promise<{
  ok: boolean;
  status: number | null;
  bodyText: string;
  finalUrl: string;
  contentType: string | null;
} | null> {
  try {
    const res = await safeFetch(url, { minDelayMs: 400, timeoutMs: 18_000, maxBytes, retries: 1 });
    attempts.push({
      source,
      url: res.finalUrl,
      status: res.status,
      ok: res.ok,
      durationMs: res.durationMs,
      bytes: res.bytes,
      contentType: res.contentType,
      sha256: res.sha256,
    });
    return {
      ok: res.ok,
      status: res.status,
      bodyText: res.bodyText,
      finalUrl: res.finalUrl,
      contentType: res.contentType,
    };
  } catch (err) {
    attempts.push({
      source,
      url,
      status: null,
      ok: false,
      durationMs: null,
      bytes: null,
      contentType: null,
      sha256: null,
      error: err instanceof Error ? err.message : String(err),
    });
    return null;
  }
}

function extractMatchingUrls(htmlOrXml: string, pattern: RegExp, limit = 50): string[] {
  const matches = htmlOrXml.match(pattern) ?? [];
  return [...new Set(matches)].slice(0, limit);
}

async function main(): Promise<void> {
  const runId = `homolog-specs-${new Date().toISOString()}`;
  const attempts: ProbeAttempt[] = [];
  console.log(`[specs] Starting G1/G4/G5 specs & public sources homologation: ${runId}`);

  // 1. Automóveis Brasil — full 4-sitemap audit, SSR page inspection, and public API health check
  const abRobots = await probe('automoveisbrasil:robots', 'https://automoveisbrasil.com.br/robots.txt', attempts, 64_000);
  const abMetodologia = await probe('automoveisbrasil:metodologia', 'https://automoveisbrasil.com.br/metodologia', attempts, 250_000);
  const abSitemap = await probe('automoveisbrasil:sitemap', 'https://automoveisbrasil.com.br/sitemap.xml', attempts, 200_000);

  const subSitemaps = abSitemap?.ok
    ? extractMatchingUrls(abSitemap.bodyText, /https?:\/\/automoveisbrasil\.com\.br\/sitemap\/\d+\.xml/g, 10)
    : [];

  const subSitemapStats: Array<{ url: string; count: number; sample: string[] }> = [];
  let modelUrls: string[] = [];
  for (const sub of subSitemaps) {
    const res = await probe(`automoveisbrasil:${sub.split('/').pop()}`, sub, attempts, 1_500_000);
    if (res?.ok) {
      const urls = extractMatchingUrls(
        res.bodyText,
        /https?:\/\/automoveisbrasil\.com\.br\/[^<\s"']+/g,
        5000,
      );
      subSitemapStats.push({ url: sub, count: urls.length, sample: urls.slice(0, 6) });
      if (sub.endsWith('/1.xml')) {
        modelUrls = urls;
      }
    }
  }

  // Check coverage of the 10 mandatory families in Automóveis Brasil catalog (sitemap/1.xml)
  const familyTokens = ['uno', 'gol', 'celta', 'prisma', 'civic', 'corolla', 'onix', 'hb20', 'strada', 'dolphin'];
  const abFamilyCoverage: Record<string, { inCatalogSitemap: boolean; matchedUrls: string[] }> = {};
  for (const tok of familyTokens) {
    const rx = new RegExp(`/${tok}(?:$|-)`, 'i');
    const matches = modelUrls.filter((u) => rx.test(u));
    abFamilyCoverage[tok] = {
      inCatalogSitemap: matches.length > 0,
      matchedUrls: matches,
    };
  }

  // Test real public API endpoints documented in /metodologia AND sample SSR vehicle pages
  const abApiTests: Array<Record<string, unknown>> = [];
  for (const [label, url] of [
    [
      'ab-api-subdomain-onix',
      'https://api.automoveisbrasil.com.br/v1/public/specs/chevrolet/onix/hatch-1-0-12v-tb-flex-5p-aut-2026',
    ],
    [
      'ab-main-domain-onix',
      'https://automoveisbrasil.com.br/v1/public/specs/chevrolet/onix/hatch-1-0-12v-tb-flex-5p-aut-2026',
    ],
    [
      'ab-ssr-onix-version',
      'https://automoveisbrasil.com.br/carros/chevrolet/onix/hatch-1-0-12v-tb-flex-5p-aut-2026',
    ],
    [
      'ab-ssr-hb20-model',
      'https://automoveisbrasil.com.br/carros/hyundai/hb20',
    ],
    [
      'ab-ssr-dolphin-model',
      'https://automoveisbrasil.com.br/carros/byd/dolphin',
    ],
    [
      'ab-ssr-uno-legacy-check',
      'https://automoveisbrasil.com.br/carros/fiat/uno',
    ],
  ] as const) {
    const res = await probe(label, url, attempts, 250_000);
    const hasSpecKeywords =
      res?.ok &&
      /pot[êe]ncia|torque|cilindrada|consumo|porta-malas|entre-eixos/i.test(res.bodyText);
    const hasJsonLd = res?.ok && res.bodyText.includes('application/ld+json');
    abApiTests.push({
      label,
      url,
      status: res?.status ?? null,
      ok: res?.ok ?? false,
      contentType: res?.contentType ?? null,
      hasSpecKeywords: Boolean(hasSpecKeywords),
      hasJsonLd: Boolean(hasJsonLd),
      bodySnippet: res?.bodyText.slice(0, 350).replace(/\s+/g, ' ') ?? null,
    });
  }

  // 2. Inmetro PBEV — verified real gov.br portal URL
  const pbevIndexUrl =
    'https://www.gov.br/inmetro/pt-br/assuntos/regulamentacao/avaliacao-da-conformidade/programa-brasileiro-de-etiquetagem/tabelas-de-eficiencia-energetica/veiculos-automotivos-pbe-veicular';
  const pbevIndex = await probe('inmetro:pbev-index', pbevIndexUrl, attempts, 350_000);
  const pbevLinks = pbevIndex?.ok
    ? extractMatchingUrls(
        pbevIndex.bodyText,
        /https?:\/\/www\.gov\.br\/inmetro\/[^\s"'<>]+(?:veiculos-leves|pbe-veicular|tabela|\.pdf|\.xlsx|\.csv)[^\s"'<>]*/gi,
        30,
      )
    : [];

  // Follow the latest cycle link if found (e.g., 2026 / 18o ciclo)
  const latestCyclePageUrl =
    pbevLinks.find((u) => u.includes('2026')) ??
    pbevLinks.find((u) => u.includes('2025')) ??
    null;
  let latestCycleFiles: string[] = [];
  if (latestCyclePageUrl && !latestCyclePageUrl.endsWith('.pdf')) {
    const cycleRes = await probe('inmetro:pbev-latest-cycle', latestCyclePageUrl, attempts, 250_000);
    if (cycleRes?.ok) {
      latestCycleFiles = extractMatchingUrls(
        cycleRes.bodyText,
        /https?:\/\/[^\s"'<>]+(?:\.pdf|\.xlsx|\.csv|@@download[^\s"'<>]*)/gi,
        20,
      );
    }
  }

  // 3. ANP fuel prices
  const anpRes = await probe(
    'anp:fuel-prices',
    'https://www.gov.br/anp/pt-br/centrais-de-conteudo/dados-abertos/serie-historica-de-precos-de-combustiveis',
    attempts,
    250_000,
  );
  const anpLinks = anpRes?.ok
    ? extractMatchingUrls(anpRes.bodyText, /https?:\/\/www\.gov\.br\/anp\/[^\s"'<>]+(?:\.zip|\.csv)/gi, 15)
    : [];

  // 4. BCB SGS (Selic 432 + Aquisição Veículos PF 25471)
  const bcbSelic = await probe(
    'bcb:sgs-432-selic',
    'https://api.bcb.gov.br/dados/serie/bcdata.sgs.432/dados/ultimos/3?formato=json',
    attempts,
    32_000,
  );
  const bcbAuto = await probe(
    'bcb:sgs-25471-veiculos-pf',
    'https://api.bcb.gov.br/dados/serie/bcdata.sgs.25471/dados/ultimos/6?formato=json',
    attempts,
    32_000,
  );

  // 5. IBGE SIDRA IPCA
  const ibgeIpca = await probe(
    'ibge:sidra-1737-ipca',
    'https://servicodados.ibge.gov.br/api/v3/agregados/1737/periodos/-6/variaveis/63?localidades=N1%5Ball%5D',
    attempts,
    32_000,
  );

  // 6. Latin NCAP robots + results page
  const latinRobots = await probe('latinncap:robots', 'https://www.latinncap.com/robots.txt', attempts, 32_000);
  const latinResults = await probe('latinncap:po-resultados', 'https://www.latinncap.com/po/resultados', attempts, 150_000);

  const parseJsonSafe = (s?: string) => {
    if (!s) return null;
    try {
      return JSON.parse(s);
    } catch {
      return null;
    }
  };

  const report = {
    runId,
    generatedAt: new Date().toISOString(),
    automoveisBrasil: {
      robotsOk: abRobots?.ok ?? false,
      metodologiaOk: abMetodologia?.ok ?? false,
      declaredLicense: 'CC BY 4.0 (per /metodologia)',
      subSitemapStats,
      totalModelsInSitemap: modelUrls.length,
      familyCoverageInSitemap: abFamilyCoverage,
      coveredFamiliesCount: Object.values(abFamilyCoverage).filter((v) => v.inCatalogSitemap).length,
      totalFamiliesInMatrix: familyTokens.length,
      apiAndSsrTests: abApiTests,
    },
    inmetroPbev: {
      indexOk: pbevIndex?.ok ?? false,
      indexStatus: pbevIndex?.status ?? null,
      discoveredLinks: pbevLinks,
      latestCyclePageUrl,
      latestCycleFiles,
    },
    anp: {
      ok: anpRes?.ok ?? false,
      datasetLinksSample: anpLinks,
    },
    bcbSgs: {
      selic432Ok: bcbSelic?.ok ?? false,
      selic432Latest: bcbSelic?.ok ? parseJsonSafe(bcbSelic.bodyText) : null,
      autoFinancing25471Ok: bcbAuto?.ok ?? false,
      autoFinancing25471Latest: bcbAuto?.ok ? parseJsonSafe(bcbAuto.bodyText) : null,
    },
    ibgeSidra: {
      ipca1737Ok: ibgeIpca?.ok ?? false,
      ipca1737Latest: ibgeIpca?.ok ? parseJsonSafe(ibgeIpca.bodyText) : null,
    },
    latinNcap: {
      robotsOk: latinRobots?.ok ?? false,
      resultsPageOk: latinResults?.ok ?? false,
    },
    attemptsSummary: {
      totalRequests: attempts.length,
      succeeded: attempts.filter((a) => a.ok).length,
      failed: attempts.filter((a) => !a.ok).length,
      attempts,
    },
  };

  await mkdir(dirname(OUT_PATH), { recursive: true });
  await writeFile(OUT_PATH, JSON.stringify(report, null, 2), 'utf8');
  console.log(`[specs] Saved G4/G5 evidence report to ${OUT_PATH}`);
  console.log(
    `[specs] Automóveis Brasil sitemap models: ${modelUrls.length} | Matrix families in sitemap: ${report.automoveisBrasil.coveredFamiliesCount}/10 | Inmetro PBEV OK: ${report.inmetroPbev.indexOk}`,
  );
}

main().catch((err) => {
  console.error('[specs] Fatal error:', err);
  process.exitCode = 1;
});
