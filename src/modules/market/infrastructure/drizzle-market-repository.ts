import { and, asc, desc, eq, isNull, sql, type SQL } from 'drizzle-orm';
import { getDb, type DatabaseClient } from '@/infrastructure/db/client';
import {
  dataSources,
  fipeCurrentSnapshots,
  fipePrices,
  fipeVersionLinks,
  manufacturers,
  sourceEvidence,
  vehicleGenerations,
  vehicleModels,
  vehicleVersions,
} from '@/infrastructure/db/schema';
import type {
  MarketRankingItem,
  MarketRankingMetric,
  MarketRankingPeriod,
} from '@/shared/api-contracts';
import { centsToBrl, roundBrl, roundDecimal, toDecimal } from '@/shared/money';
import type { Evidence, SourceTier } from '@/shared/provenance';
import { isUuid } from '@/modules/catalog/domain/catalog-contracts';
import { normalizeSearchText } from '@/modules/ingestion/domain/normalizer';
import {
  subtractCalendarMonths,
  type MarketRankingsRepoParams,
  type MarketRankingsRepoResult,
  type MarketRepository,
  type VehicleMarketHistoryRepoRecord,
} from '../domain/market-contracts';

const RANKING_PERIOD_MONTHS: Record<MarketRankingPeriod, number> = {
  '1m': 1,
  '6m': 6,
  '1y': 12,
};

function buildIdentityLabel(parts: {
  manufacturer: string;
  model: string;
  versionName: string;
  modelYear: number | null;
  isZeroKm: boolean;
}): string {
  const yearLabel = parts.isZeroKm || parts.modelYear === null ? '0 km' : String(parts.modelYear);
  const base = parts.versionName.toLowerCase().includes(parts.model.toLowerCase())
    ? `${parts.manufacturer} ${parts.versionName}`
    : `${parts.manufacturer} ${parts.model} ${parts.versionName}`;
  return `${base} (${yearLabel})`;
}

export class DrizzleMarketRepository implements MarketRepository {
  private readonly getDbClient: () => DatabaseClient;

  constructor(getDbClient: () => DatabaseClient = getDb) {
    this.getDbClient = getDbClient;
  }

  async getVehicleMarketHistory(
    idOrCanonicalKey: string,
  ): Promise<VehicleMarketHistoryRepoRecord | null> {
    const db = this.getDbClient();
    const lookupCond = isUuid(idOrCanonicalKey)
      ? eq(vehicleVersions.id, idOrCanonicalKey)
      : eq(vehicleVersions.canonicalSlug, idOrCanonicalKey);

    const vehicleRows = await db
      .select({
        id: vehicleVersions.id,
        manufacturer: manufacturers.name,
        model: vehicleModels.name,
        versionName: vehicleVersions.name,
        modelYear: vehicleVersions.modelYear,
        fuelType: vehicleVersions.fuelType,
      })
      .from(vehicleVersions)
      .innerJoin(vehicleGenerations, eq(vehicleVersions.generationId, vehicleGenerations.id))
      .innerJoin(vehicleModels, eq(vehicleGenerations.modelId, vehicleModels.id))
      .innerJoin(manufacturers, eq(vehicleModels.manufacturerId, manufacturers.id))
      .where(and(lookupCond, eq(vehicleVersions.status, 'active')))
      .limit(1);

    const vehicle = vehicleRows[0];
    if (!vehicle) return null;

    // Resolve FIPE identity from verified fipe_version_links or fipe_current_snapshots
    const linkRows = await db
      .select({
        fipeCode: fipeVersionLinks.fipeCode,
        isZeroKm: fipeVersionLinks.isZeroKm,
        modelYear: fipeVersionLinks.modelYear,
        fuelCode: fipeVersionLinks.fuelCode,
        evidenceId: fipeVersionLinks.evidenceId,
      })
      .from(fipeVersionLinks)
      .where(
        and(eq(fipeVersionLinks.versionId, vehicle.id), eq(fipeVersionLinks.matchStatus, 'verified')),
      )
      .orderBy(desc(fipeVersionLinks.confidence))
      .limit(1);

    const link = linkRows[0];
    if (!link) {
      return {
        vehicleId: vehicle.id,
        identityLabel: buildIdentityLabel({
          manufacturer: vehicle.manufacturer,
          model: vehicle.model,
          versionName: vehicle.versionName,
          modelYear: vehicle.modelYear,
          isZeroKm: false,
        }),
        fipeCode: null,
        modelYear: vehicle.modelYear,
        isZeroKm: false,
        fuelType: vehicle.fuelType,
        observedPoints: [],
        evidence: [],
        latestReferenceMonth: null,
        sourceWindowNote: 'Sem vínculo FIPE verificado para esta versão.',
      };
    }

    const yearMatchCond = link.isZeroKm
      ? isNull(fipePrices.modelYear)
      : eq(fipePrices.modelYear, link.modelYear!);

    const priceRows = await db
      .select({
        referenceMonth: fipePrices.referenceMonth,
        priceCents: fipePrices.priceCents,
      })
      .from(fipePrices)
      .where(
        and(
          eq(fipePrices.fipeCode, link.fipeCode),
          eq(fipePrices.isZeroKm, link.isZeroKm),
          yearMatchCond,
          eq(fipePrices.fuelCode, link.fuelCode),
        ),
      )
      .orderBy(asc(fipePrices.referenceMonth));

    const evidence: Evidence[] = [];
    if (link.evidenceId) {
      const evRows = await db
        .select({
          sourceId: sourceEvidence.sourceId,
          sourceName: dataSources.name,
          sourceTier: dataSources.sourceTier,
          originalSourceId: sourceEvidence.originalSourceId,
          url: sourceEvidence.url,
          documentLocator: sourceEvidence.documentLocator,
          licenseId: sourceEvidence.licenseId,
          retrievedAt: sourceEvidence.retrievedAt,
          referencePeriod: sourceEvidence.referencePeriod,
          methodology: sourceEvidence.methodology,
          market: sourceEvidence.market,
          importRunId: sourceEvidence.importRunId,
          contentHash: sourceEvidence.contentHash,
        })
        .from(sourceEvidence)
        .innerJoin(dataSources, eq(sourceEvidence.sourceId, dataSources.id))
        .where(eq(sourceEvidence.id, link.evidenceId))
        .limit(1);

      const ev = evRows[0];
      if (ev) {
        evidence.push({
          sourceId: ev.sourceId,
          sourceName: ev.sourceName,
          sourceTier: ev.sourceTier as SourceTier,
          ...(ev.originalSourceId ? { originalSourceId: ev.originalSourceId } : {}),
          url: ev.url,
          ...(ev.documentLocator ? { documentLocator: ev.documentLocator } : {}),
          licenseId: ev.licenseId,
          retrievedAt: ev.retrievedAt.toISOString(),
          ...(ev.referencePeriod ? { referencePeriod: ev.referencePeriod } : {}),
          ...(ev.methodology ? { methodology: ev.methodology } : {}),
          ...(ev.market ? { market: ev.market } : {}),
          ...(ev.importRunId ? { importRunId: ev.importRunId } : {}),
          ...(ev.contentHash ? { contentHash: ev.contentHash } : {}),
        });
      }
    }

    const observedPoints = priceRows.map((p) => ({
      referenceMonth: p.referenceMonth,
      priceBrl: centsToBrl(p.priceCents),
    }));

    const latestReferenceMonth =
      observedPoints.length > 0 ? observedPoints[observedPoints.length - 1]!.referenceMonth : null;

    return {
      vehicleId: vehicle.id,
      identityLabel: buildIdentityLabel({
        manufacturer: vehicle.manufacturer,
        model: vehicle.model,
        versionName: vehicle.versionName,
        modelYear: link.isZeroKm ? null : link.modelYear,
        isZeroKm: link.isZeroKm,
      }),
      fipeCode: link.fipeCode,
      modelYear: link.isZeroKm ? null : link.modelYear,
      isZeroKm: link.isZeroKm,
      fuelType: link.fuelCode,
      observedPoints,
      evidence,
      latestReferenceMonth,
      sourceWindowNote:
        'Série mensal servida da janela quente FIPE armazenada em Neon PostgreSQL (centavos inteiros; lacunas preservadas como null).',
    };
  }

  async getMarketRankings(params: MarketRankingsRepoParams): Promise<MarketRankingsRepoResult> {
    const db = this.getDbClient();

    const [catalogCountRows, latestRefRows] = await Promise.all([
      db
        .select({ total: sql<number>`count(*)::int` })
        .from(vehicleVersions)
        .where(eq(vehicleVersions.status, 'active')),
      db
        .select({ latest: sql<string | null>`max(${fipeCurrentSnapshots.referenceMonth})` })
        .from(fipeCurrentSnapshots),
    ]);

    const totalActiveCatalogCount = Number(catalogCountRows[0]?.total ?? 0);
    const referenceMonth = latestRefRows[0]?.latest ?? null;

    if (!referenceMonth || totalActiveCatalogCount === 0) {
      return {
        items: [],
        evaluatedCount: 0,
        totalActiveCatalogCount,
        referenceMonth,
        baselineMonth: null,
      };
    }

    const monthsBack = RANKING_PERIOD_MONTHS[params.period];
    const baselineMonth = subtractCalendarMonths(referenceMonth, monthsBack);
    const needsVariation =
      params.metric === 'top_appreciation' || params.metric === 'top_depreciation';

    const filterConditions: SQL[] = [
      eq(fipeCurrentSnapshots.referenceMonth, referenceMonth),
      eq(vehicleVersions.status, 'active'),
    ];

    if (params.fuel) {
      filterConditions.push(eq(fipeCurrentSnapshots.fuelCode, params.fuel));
    }

    if (params.manufacturer) {
      const mfgNorm = normalizeSearchText(params.manufacturer);
      filterConditions.push(sql`lower(${manufacturers.slug}) = ${mfgNorm}`);
    }

    // Fetch latest snapshots joined with catalog identity and exact baseline price for the selected period
    const rawRows = await db
      .select({
        vehicleId: vehicleVersions.id,
        manufacturer: manufacturers.name,
        model: vehicleModels.name,
        versionName: vehicleVersions.name,
        isZeroKm: fipeCurrentSnapshots.isZeroKm,
        modelYear: fipeCurrentSnapshots.modelYear,
        fuelType: fipeCurrentSnapshots.fuelCode,
        fipeCode: fipeCurrentSnapshots.fipeCode,
        currentPriceCents: fipeCurrentSnapshots.priceCents,
        referenceMonth: fipeCurrentSnapshots.referenceMonth,
        baselinePriceCents: fipePrices.priceCents,
      })
      .from(fipeCurrentSnapshots)
      .innerJoin(vehicleVersions, eq(fipeCurrentSnapshots.versionId, vehicleVersions.id))
      .innerJoin(vehicleGenerations, eq(vehicleVersions.generationId, vehicleGenerations.id))
      .innerJoin(vehicleModels, eq(vehicleGenerations.modelId, vehicleModels.id))
      .innerJoin(manufacturers, eq(vehicleModels.manufacturerId, manufacturers.id))
      .leftJoin(
        fipePrices,
        and(
          eq(fipePrices.fipeCode, fipeCurrentSnapshots.fipeCode),
          eq(fipePrices.isZeroKm, fipeCurrentSnapshots.isZeroKm),
          sql`${fipePrices.modelYear} IS NOT DISTINCT FROM ${fipeCurrentSnapshots.modelYear}`,
          eq(fipePrices.fuelCode, fipeCurrentSnapshots.fuelCode),
          eq(fipePrices.referenceMonth, baselineMonth),
        ),
      )
      .where(and(...filterConditions));

    // Compute exact deterministic changes using Decimal.js
    const computed: Array<{
      item: Omit<MarketRankingItem, 'rank'>;
      sortPriceCents: bigint;
      sortPctNum: number | null;
    }> = [];

    for (const row of rawRows) {
      const currentBrl = centsToBrl(row.currentPriceCents);
      let baselineBrl: string | null = null;
      let absChangeBrl: string | null = null;
      let pctChange: string | null = null;
      let sortPctNum: number | null = null;

      if (row.baselinePriceCents !== null && row.baselinePriceCents > 0n) {
        baselineBrl = centsToBrl(row.baselinePriceCents);
        const curDec = toDecimal(currentBrl);
        const baseDec = toDecimal(baselineBrl);
        absChangeBrl = roundBrl(curDec.minus(baseDec));
        const pctDec = curDec.div(baseDec).minus(1).mul(100);
        pctChange = roundDecimal(pctDec, 2);
        sortPctNum = Number(pctDec.toFixed(6));
      }

      if (needsVariation && sortPctNum === null) {
        continue;
      }

      computed.push({
        item: {
          vehicleId: row.vehicleId,
          identityLabel: buildIdentityLabel({
            manufacturer: row.manufacturer,
            model: row.model,
            versionName: row.versionName,
            modelYear: row.isZeroKm ? null : row.modelYear,
            isZeroKm: row.isZeroKm,
          }),
          manufacturer: row.manufacturer,
          model: row.model,
          versionName: row.versionName,
          modelYear: row.isZeroKm ? null : row.modelYear,
          isZeroKm: row.isZeroKm,
          fuelType: row.fuelType,
          fipeCode: row.fipeCode,
          currentPriceBrl: currentBrl,
          referenceMonth: row.referenceMonth,
          baselinePriceBrl: baselineBrl,
          baselineMonth: baselineBrl ? baselineMonth : null,
          absoluteChangeBrl: absChangeBrl,
          percentChange: pctChange,
        },
        sortPriceCents: row.currentPriceCents,
        sortPctNum,
      });
    }

    const evaluatedCount = computed.length;
    sortRankingsDeterministically(computed, params.metric);

    const items: MarketRankingItem[] = computed.slice(0, params.limit).map((entry, idx) => ({
      rank: idx + 1,
      ...entry.item,
    }));

    return {
      items,
      evaluatedCount,
      totalActiveCatalogCount,
      referenceMonth,
      baselineMonth: needsVariation || evaluatedCount > 0 ? baselineMonth : null,
    };
  }
}

function sortRankingsDeterministically(
  entries: Array<{
    item: Omit<MarketRankingItem, 'rank'>;
    sortPriceCents: bigint;
    sortPctNum: number | null;
  }>,
  metric: MarketRankingMetric,
): void {
  entries.sort((a, b) => {
    switch (metric) {
      case 'top_appreciation': {
        const diff = (b.sortPctNum ?? -Infinity) - (a.sortPctNum ?? -Infinity);
        if (diff !== 0) return diff;
        break;
      }
      case 'top_depreciation': {
        const diff = (a.sortPctNum ?? Infinity) - (b.sortPctNum ?? Infinity);
        if (diff !== 0) return diff;
        break;
      }
      case 'highest_price': {
        if (b.sortPriceCents !== a.sortPriceCents) {
          return b.sortPriceCents > a.sortPriceCents ? 1 : -1;
        }
        break;
      }
      case 'lowest_price': {
        if (a.sortPriceCents !== b.sortPriceCents) {
          return a.sortPriceCents > b.sortPriceCents ? 1 : -1;
        }
        break;
      }
    }
    return a.item.vehicleId.localeCompare(b.item.vehicleId);
  });
}
