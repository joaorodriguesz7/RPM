import { and, asc, desc, eq, gte, inArray, lte, or, sql, type SQL } from 'drizzle-orm';
import { getDb, type DatabaseClient } from '@/infrastructure/db/client';
import {
  dataSources,
  engines,
  fipeCurrentSnapshots,
  fipeVersionLinks,
  fuelConsumption,
  manufacturers,
  sourceEvidence,
  transmissions,
  vehicleAssets,
  vehicleEquipment,
  vehicleGenerations,
  vehicleModels,
  vehicleSpecs,
  vehicleVersions,
} from '@/infrastructure/db/schema';
import type {
  CatalogFacets,
  CatalogSort,
  CatalogVehicleSummary,
  CoverageTier,
  VehicleConsumptionRecord,
  VehicleEquipmentItem,
  VehicleSpecItem,
} from '@/shared/api-contracts';
import { centsToBrl } from '@/shared/money';
import type { DataStatus, EquipmentStatus, Evidence, SourceTier } from '@/shared/provenance';
import { normalizeSearchText } from '@/modules/ingestion/domain/normalizer';
import {
  extractPowertrainLabel,
  extractTransmissionInfo,
  groupAndCurateCatalogItems,
  resolveDetailSiblingContext,
  type RawCatalogGroupCandidate,
} from '../domain/catalog-grouper';
import {
  isUuid,
  type CatalogListRepoParams,
  type CatalogListRepoResult,
  type CatalogRepository,
  type VehicleDetailRepoRecord,
} from '../domain/catalog-contracts';

const PT_ACCENTS_FROM = 'áàâãäéèêëíìîïóòôõöúùûüçÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇ';
const PT_ACCENTS_TO = 'aaaaaeeeeiiiiooooouuuucaaaaaeeeeiiiiooooouuuuc';

const SPEC_LABELS: Record<string, string> = {
  pbev_energy_mj_km: 'Consumo energético (Inmetro PBEV)',
  pbev_electric_range_km: 'Autonomia elétrica (Inmetro PBEV)',
  pbev_electric_urban_km_le: 'Consumo elétrico urbano (Inmetro PBEV)',
  pbev_electric_highway_km_le: 'Consumo elétrico rodoviário (Inmetro PBEV)',
  pbev_co2_combined_g_km: 'Emissão de CO₂ combinada',
  pbev_ence_category: 'Classificação ENCE na categoria',
  pbev_ence_general: 'Classificação ENCE geral',
  pbev_steering_assistance: 'Direção assistida',
  latin_ncap_adult_stars: 'Latin NCAP — Proteção de adultos',
  latin_ncap_rating: 'Avaliação Latin NCAP',
  power_cv: 'Potência máxima',
  power_cv_gasoline: 'Potência máxima (gasolina)',
  ice_power_cv_gasoline: 'Potência motor a combustão (gasolina)',
  torque_nm: 'Torque máximo',
  curb_weight_kg: 'Peso em ordem de marcha',
  acceleration_0_100_s: 'Aceleração 0–100 km/h',
  top_speed_kmh: 'Velocidade máxima',
  battery_capacity_kwh: 'Capacidade da bateria',
  electric_range_inmetro_km: 'Autonomia elétrica (Inmetro)',
  trunk_liters: 'Porta-malas',
  trunk_capacity_l: 'Porta-malas',
  cargo_bed_volume_l: 'Volume da caçamba',
  fuel_tank_liters: 'Tanque de combustível',
  fuel_tank_l: 'Tanque de combustível',
  wheelbase_mm: 'Entre-eixos',
  length_mm: 'Comprimento',
  width_mm: 'Largura',
  height_mm: 'Altura',
};

const MAX_SEARCH_TOKENS = 6;

export function tokenizeCatalogSearchQuery(rawQuery: string): string[] {
  const normalized = normalizeSearchText(rawQuery);
  if (!normalized) return [];
  return normalized
    .split(/\s+/)
    .filter((token) => token.length > 0)
    .slice(0, MAX_SEARCH_TOKENS);
}

function unaccentLowerSql(column: SQL) {
  return sql`translate(lower(${column}), ${PT_ACCENTS_FROM}, ${PT_ACCENTS_TO})`;
}

/**
 * Strictly allowlisted Drizzle `ORDER BY` builder — zero dynamic SQL identifiers.
 */
function buildSortOrderBy(sort: CatalogSort): SQL[] {
  switch (sort) {
    case 'relevance':
      return [
        sql`CASE WHEN ${fipeCurrentSnapshots.priceCents} IS NOT NULL THEN 1 ELSE 0 END DESC`,
        desc(vehicleVersions.modelYear),
        asc(manufacturers.name),
        asc(vehicleModels.name),
        asc(vehicleVersions.name),
        asc(vehicleVersions.id),
      ];
    case 'name_asc':
      return [asc(manufacturers.name), asc(vehicleModels.name), asc(vehicleVersions.name), asc(vehicleVersions.id)];
    case 'name_desc':
      return [desc(manufacturers.name), desc(vehicleModels.name), desc(vehicleVersions.name), desc(vehicleVersions.id)];
    case 'year_desc':
      return [desc(vehicleVersions.modelYear), asc(manufacturers.name), asc(vehicleVersions.name), asc(vehicleVersions.id)];
    case 'year_asc':
      return [asc(vehicleVersions.modelYear), asc(manufacturers.name), asc(vehicleVersions.name), asc(vehicleVersions.id)];
    case 'fipe_desc':
      return [sql`${fipeCurrentSnapshots.priceCents} DESC NULLS LAST`, asc(vehicleVersions.id)];
    case 'fipe_asc':
      return [sql`${fipeCurrentSnapshots.priceCents} ASC NULLS LAST`, asc(vehicleVersions.id)];
  }
}

function mapSpecGroup(raw: string): VehicleSpecItem['group'] {
  const valid: VehicleSpecItem['group'][] = [
    'motor',
    'desempenho',
    'consumo',
    'dimensoes',
    'seguranca',
    'custos',
  ];
  return (valid as string[]).includes(raw) ? (raw as VehicleSpecItem['group']) : 'motor';
}

function formatEngineSummary(row: {
  code: string | null;
  displacementCc: number | null;
  aspiration: string | null;
  powerCv: string | null;
}): string | null {
  if (!row.code && !row.displacementCc && !row.powerCv) return null;
  const parts: string[] = [];
  if (row.code) parts.push(row.code);
  if (row.displacementCc) parts.push(`${row.displacementCc} cm³`);
  if (row.aspiration) parts.push(row.aspiration);
  if (row.powerCv) parts.push(`${row.powerCv} cv`);
  return parts.join(' · ');
}

function formatTransmissionSummary(row: {
  code: string | null;
  type: string | null;
  gears: number | null;
}): string | null {
  if (!row.type && !row.code) return null;
  const parts: string[] = [];
  if (row.type) parts.push(row.type.toUpperCase());
  if (row.gears) parts.push(`${row.gears} marchas`);
  if (row.code) parts.push(`(${row.code})`);
  return parts.join(' ');
}

function parseCycleYearFromMethodology(methodology: string): number {
  const match = /(20\d{2})/.exec(methodology);
  return match?.[1] ? Number.parseInt(match[1], 10) : new Date().getUTCFullYear();
}

interface BaseCatalogQueryRow {
  id: string;
  generationId: string;
  generationCode: string | null;
  canonicalKey: string;
  manufacturer: string;
  manufacturerSlug: string;
  model: string;
  versionName: string;
  modelYear: number;
  bodyType: string | null;
  fuelType: string;
  engineCode: string | null;
  displacementCc: number | null;
  aspiration: string | null;
  powerCv: string | null;
  transmissionType: string | null;
  fipeCode: string | null;
  isZeroKm: boolean | null;
  snapshotModelYear: number | null;
  priceCents: bigint | null;
  referenceMonth: string | null;
}

export class DrizzleCatalogRepository implements CatalogRepository {
  private readonly getDbClient: () => DatabaseClient;

  constructor(getDbClient: () => DatabaseClient = getDb) {
    this.getDbClient = getDbClient;
  }

  private async enrichRawCandidates(
    db: DatabaseClient,
    pageRows: readonly BaseCatalogQueryRow[],
  ): Promise<RawCatalogGroupCandidate[]> {
    const versionIds = pageRows.map((r) => r.id);
    const generationIds = [...new Set(pageRows.map((r) => r.generationId))];
    const consumptionByVersion = new Map<
      string,
      { urban: string | null; highway: string | null; fuelLabel: string | null }
    >();
    const specMetricsByVersion = new Map<
      string,
      { verifiedCount: number; energyMjKm: string | null; hasCuratedNonPbev: boolean }
    >();
    const photoByVersion = new Map<string, { url: string; attribution: string | null }>();
    const photoByGeneration = new Map<string, { url: string; attribution: string | null }>();

    if (versionIds.length > 0) {
      const photoMatchCond =
        generationIds.length > 0
          ? or(
              inArray(vehicleAssets.versionId, versionIds),
              inArray(vehicleAssets.generationId, generationIds),
            )
          : inArray(vehicleAssets.versionId, versionIds);

      const [consRows, specRows, photoRows] = await Promise.all([
        db
          .select({
            versionId: fuelConsumption.versionId,
            fuelType: fuelConsumption.fuelType,
            cycle: fuelConsumption.cycle,
            value: fuelConsumption.consumptionValue,
          })
          .from(fuelConsumption)
          .where(
            and(
              inArray(fuelConsumption.versionId, versionIds),
              eq(fuelConsumption.status, 'verified'),
            ),
          ),
        db
          .select({
            versionId: vehicleSpecs.versionId,
            attributeKey: vehicleSpecs.attributeKey,
            valueNumeric: vehicleSpecs.valueNumeric,
            valueText: vehicleSpecs.valueText,
            status: vehicleSpecs.status,
          })
          .from(vehicleSpecs)
          .where(inArray(vehicleSpecs.versionId, versionIds)),
        db
          .select({
            versionId: vehicleAssets.versionId,
            generationId: vehicleAssets.generationId,
            url: vehicleAssets.url,
            authorAttribution: vehicleAssets.authorAttribution,
          })
          .from(vehicleAssets)
          .where(
            and(
              photoMatchCond,
              eq(vehicleAssets.assetType, 'photo'),
              eq(vehicleAssets.status, 'active'),
            ),
          )
          .orderBy(
            sql`CASE WHEN ${vehicleAssets.versionId} IS NOT NULL THEN 1 ELSE 0 END DESC`,
            sql`COALESCE((${vehicleAssets.variants}->>'priority')::int, 50) DESC`,
            desc(vehicleAssets.createdAt),
          ),
      ]);

      for (const c of consRows) {
        const current = consumptionByVersion.get(c.versionId) ?? {
          urban: null,
          highway: null,
          fuelLabel: null,
        };
        const prefer = c.fuelType === 'gasoline' || c.fuelType === 'diesel' || !current.fuelLabel;
        if (prefer && c.value) {
          if (c.cycle === 'urban') current.urban = c.value;
          if (c.cycle === 'highway') current.highway = c.value;
          current.fuelLabel = c.fuelType;
        }
        consumptionByVersion.set(c.versionId, current);
      }

      for (const s of specRows) {
        const current = specMetricsByVersion.get(s.versionId) ?? {
          verifiedCount: 0,
          energyMjKm: null,
          hasCuratedNonPbev: false,
        };
        if (s.status === 'verified') {
          current.verifiedCount++;
          if (!s.attributeKey.startsWith('pbev_')) {
            current.hasCuratedNonPbev = true;
          }
        }
        if (s.attributeKey === 'pbev_energy_mj_km') {
          current.energyMjKm = s.valueNumeric ?? s.valueText ?? null;
        }
        specMetricsByVersion.set(s.versionId, current);
      }

      for (const p of photoRows) {
        if (p.versionId && !photoByVersion.has(p.versionId)) {
          photoByVersion.set(p.versionId, { url: p.url, attribution: p.authorAttribution });
        }
        if (p.generationId && !photoByGeneration.has(p.generationId)) {
          photoByGeneration.set(p.generationId, { url: p.url, attribution: p.authorAttribution });
        }
      }
    }

    return pageRows.map((row) => {
      const cons = consumptionByVersion.get(row.id);
      const specMeta = specMetricsByVersion.get(row.id);
      const photo = photoByVersion.get(row.id) ?? photoByGeneration.get(row.generationId);
      const verifiedSpecsCount = specMeta?.verifiedCount ?? 0;
      const hasPbev = Boolean(cons?.urban || cons?.highway || specMeta?.energyMjKm);
      const coverageTier: CoverageTier =
        specMeta?.hasCuratedNonPbev && verifiedSpecsCount >= 6
          ? 'curated_complete'
          : hasPbev
            ? 'fipe_pbev'
            : 'fipe_only';

      const isZeroKm = Boolean(row.isZeroKm);
      const dbEngineSummary = formatEngineSummary({
        code: row.engineCode,
        displacementCc: row.displacementCc,
        aspiration: row.aspiration,
        powerCv: row.powerCv,
      });
      const tx = extractTransmissionInfo(row.versionName, row.transmissionType, row.fuelType);
      const powertrainLabel = extractPowertrainLabel(row.versionName, row.fuelType, dbEngineSummary);

      return {
        id: row.id,
        canonicalKey: row.canonicalKey,
        manufacturer: row.manufacturer,
        manufacturerSlug: row.manufacturerSlug,
        model: row.model,
        versionName: row.versionName,
        modelYear: isZeroKm ? null : (row.snapshotModelYear ?? row.modelYear),
        isZeroKm,
        bodyType: row.bodyType,
        fuelType: row.fuelType,
        fipeCode: row.fipeCode,
        latestFipePriceBrl: row.priceCents !== null ? centsToBrl(row.priceCents) : null,
        latestFipeReferenceMonth: row.referenceMonth,
        fipeStatus: row.priceCents !== null ? 'verified' : 'unknown',
        pbevUrbanKmL: cons?.urban ?? null,
        pbevHighwayKmL: cons?.highway ?? null,
        pbevEnergyMjKm: specMeta?.energyMjKm ?? null,
        pbevFuelLabel: cons?.fuelLabel ?? null,
        coverageTier,
        verifiedSpecsCount,
        photoUrl: photo?.url ?? null,
        photoAttribution: photo?.attribution ?? null,
        transmissionLabel: tx.label,
        transmissionCategory: tx.category,
        powertrainLabel,
        generationCode: row.generationCode,
        dbTransmissionType: row.transmissionType,
        dbEngineSummary,
      };
    });
  }

  async listVehicles(params: CatalogListRepoParams): Promise<CatalogListRepoResult> {
    const db = this.getDbClient();
    const conditions: SQL[] = [eq(vehicleVersions.status, 'active')];
    const queryTokens = params.q ? tokenizeCatalogSearchQuery(params.q) : [];

    if (queryTokens.length > 0) {
      const searchHaystack = unaccentLowerSql(
        sql`(${manufacturers.name} || ' ' || ${vehicleModels.name} || ' ' || ${vehicleVersions.name} || ' ' || ${vehicleVersions.modelYear}::text || ' ' || COALESCE(${fipeCurrentSnapshots.fipeCode}, '') || CASE WHEN COALESCE(${fipeCurrentSnapshots.isZeroKm}, false) THEN ' 0 km zero km 0km' ELSE '' END)`,
      );
      for (const token of queryTokens) {
        const escapedToken = token.replace(/([%_\\])/g, '\\$1');
        const pattern = `%${escapedToken}%`;
        conditions.push(sql`${searchHaystack} LIKE ${pattern} ESCAPE '\\'`);
      }
    }

    if (params.manufacturer) {
      const mfgNorm = normalizeSearchText(params.manufacturer);
      conditions.push(
        sql`(lower(${manufacturers.slug}) = ${mfgNorm} OR ${unaccentLowerSql(sql`${manufacturers.name}`)} = ${mfgNorm})`,
      );
    }

    if (params.model) {
      const modelNorm = normalizeSearchText(params.model);
      conditions.push(sql`${unaccentLowerSql(sql`${vehicleModels.name}`)} = ${modelNorm}`);
    }

    if (params.bodyType) {
      const bodyNorm = normalizeSearchText(params.bodyType);
      conditions.push(sql`${unaccentLowerSql(sql`COALESCE(${vehicleGenerations.bodyStyle}, '')`)} = ${bodyNorm}`);
    }

    if (params.fuel) {
      const dbFuel = params.fuel === 'plug_in_hybrid' ? 'hybrid' : params.fuel;
      conditions.push(eq(vehicleVersions.fuelType, dbFuel));
    }

    if (params.yearMin !== undefined) {
      conditions.push(gte(vehicleVersions.modelYear, params.yearMin));
    }

    if (params.yearMax !== undefined) {
      conditions.push(lte(vehicleVersions.modelYear, params.yearMax));
    }

    if (params.priceMinCents !== undefined) {
      conditions.push(gte(fipeCurrentSnapshots.priceCents, params.priceMinCents));
    }

    if (params.priceMaxCents !== undefined) {
      conditions.push(lte(fipeCurrentSnapshots.priceCents, params.priceMaxCents));
    }

    if (params.onlyComplete) {
      conditions.push(
        sql`(
          EXISTS (
            SELECT 1 FROM vehicle_specs vs
            WHERE vs.version_id = ${vehicleVersions.id}
              AND vs.status = 'verified'
              AND vs.attribute_key NOT LIKE 'pbev_%'
          )
        )`,
      );
    }

    const whereExpr = and(...conditions);
    const viewMode = params.viewMode ?? 'curated';

    const baseSelect = {
      id: vehicleVersions.id,
      generationId: vehicleVersions.generationId,
      generationCode: vehicleGenerations.generationCode,
      canonicalKey: vehicleVersions.canonicalSlug,
      manufacturer: manufacturers.name,
      manufacturerSlug: manufacturers.slug,
      model: vehicleModels.name,
      versionName: vehicleVersions.name,
      modelYear: vehicleVersions.modelYear,
      bodyType: vehicleGenerations.bodyStyle,
      fuelType: vehicleVersions.fuelType,
      engineCode: engines.code,
      displacementCc: engines.displacementCc,
      aspiration: engines.aspiration,
      powerCv: engines.powerCv,
      transmissionType: transmissions.type,
      fipeCode: fipeCurrentSnapshots.fipeCode,
      isZeroKm: fipeCurrentSnapshots.isZeroKm,
      snapshotModelYear: fipeCurrentSnapshots.modelYear,
      priceCents: fipeCurrentSnapshots.priceCents,
      referenceMonth: fipeCurrentSnapshots.referenceMonth,
    };

    let items: CatalogVehicleSummary[];
    let totalMatched: number;
    let totalRawVersions: number;
    let totalAllGroups: number | undefined;
    let hasMore: boolean;

    if (viewMode === 'raw') {
      const [rows, countRows] = await Promise.all([
        db
          .select(baseSelect)
          .from(vehicleVersions)
          .innerJoin(vehicleGenerations, eq(vehicleVersions.generationId, vehicleGenerations.id))
          .innerJoin(vehicleModels, eq(vehicleGenerations.modelId, vehicleModels.id))
          .innerJoin(manufacturers, eq(vehicleModels.manufacturerId, manufacturers.id))
          .leftJoin(engines, eq(vehicleVersions.engineId, engines.id))
          .leftJoin(transmissions, eq(vehicleVersions.transmissionId, transmissions.id))
          .leftJoin(fipeCurrentSnapshots, eq(fipeCurrentSnapshots.versionId, vehicleVersions.id))
          .where(whereExpr)
          .orderBy(...buildSortOrderBy(params.sort))
          .limit(params.limit + 1)
          .offset(params.offset),
        db
          .select({ total: sql<number>`count(*)::int` })
          .from(vehicleVersions)
          .innerJoin(vehicleGenerations, eq(vehicleVersions.generationId, vehicleGenerations.id))
          .innerJoin(vehicleModels, eq(vehicleGenerations.modelId, vehicleModels.id))
          .innerJoin(manufacturers, eq(vehicleModels.manufacturerId, manufacturers.id))
          .leftJoin(fipeCurrentSnapshots, eq(fipeCurrentSnapshots.versionId, vehicleVersions.id))
          .where(whereExpr),
      ]);

      hasMore = rows.length > params.limit;
      const pageRows = hasMore ? rows.slice(0, params.limit) : rows;
      totalMatched = Number(countRows[0]?.total ?? 0);
      totalRawVersions = totalMatched;
      const enriched = await this.enrichRawCandidates(db, pageRows);
      items = enriched.map((candidate) => ({
        id: candidate.id,
        canonicalKey: candidate.canonicalKey,
        manufacturer: candidate.manufacturer,
        manufacturerSlug: candidate.manufacturerSlug,
        model: candidate.model,
        versionName: candidate.versionName,
        modelYear: candidate.modelYear,
        isZeroKm: candidate.isZeroKm,
        bodyType: candidate.bodyType,
        fuelType: candidate.fuelType,
        fipeCode: candidate.fipeCode,
        latestFipePriceBrl: candidate.latestFipePriceBrl,
        latestFipeReferenceMonth: candidate.latestFipeReferenceMonth,
        fipeStatus: candidate.fipeStatus,
        pbevUrbanKmL: candidate.pbevUrbanKmL,
        pbevHighwayKmL: candidate.pbevHighwayKmL,
        pbevEnergyMjKm: candidate.pbevEnergyMjKm,
        pbevFuelLabel: candidate.pbevFuelLabel,
        coverageTier: candidate.coverageTier,
        verifiedSpecsCount: candidate.verifiedSpecsCount,
        photoUrl: candidate.photoUrl,
        photoAttribution: candidate.photoAttribution,
        transmissionLabel: candidate.transmissionLabel,
        transmissionCategory: candidate.transmissionCategory,
        powertrainLabel: candidate.powertrainLabel,
      }));
    } else {
      // Curated or all_groups mode: group raw active versions by manufacturer/model/generation/commercialTrim
      // without deleting any DB row; every version stays selectable inside its group's `variants[]`.
      const allRows = await db
        .select(baseSelect)
        .from(vehicleVersions)
        .innerJoin(vehicleGenerations, eq(vehicleVersions.generationId, vehicleGenerations.id))
        .innerJoin(vehicleModels, eq(vehicleGenerations.modelId, vehicleModels.id))
        .innerJoin(manufacturers, eq(vehicleModels.manufacturerId, manufacturers.id))
        .leftJoin(engines, eq(vehicleVersions.engineId, engines.id))
        .leftJoin(transmissions, eq(vehicleVersions.transmissionId, transmissions.id))
        .leftJoin(fipeCurrentSnapshots, eq(fipeCurrentSnapshots.versionId, vehicleVersions.id))
        .where(whereExpr)
        .orderBy(...buildSortOrderBy(params.sort));

      const enriched = await this.enrichRawCandidates(db, allRows);
      const isScopedQuery = Boolean(params.q || params.model);
      const grouped = groupAndCurateCatalogItems(enriched, {
        viewMode,
        sort: params.sort,
        queryTokens,
        isScopedQuery,
      });

      totalMatched = grouped.items.length;
      totalRawVersions = grouped.totalRawVersions;
      totalAllGroups = grouped.totalAllGroups;
      hasMore = params.offset + params.limit < grouped.items.length;
      items = grouped.items.slice(params.offset, params.offset + params.limit);
    }

    // 4. Facets & latest reference month
    const [mfgFacets, bodyFacets, fuelFacets, yearRangeRows, latestMonthRows] = await Promise.all([
      db
        .select({
          name: manufacturers.name,
          slug: manufacturers.slug,
          count: sql<number>`count(*)::int`,
        })
        .from(vehicleVersions)
        .innerJoin(vehicleGenerations, eq(vehicleVersions.generationId, vehicleGenerations.id))
        .innerJoin(vehicleModels, eq(vehicleGenerations.modelId, vehicleModels.id))
        .innerJoin(manufacturers, eq(vehicleModels.manufacturerId, manufacturers.id))
        .where(eq(vehicleVersions.status, 'active'))
        .groupBy(manufacturers.name, manufacturers.slug)
        .orderBy(desc(sql`count(*)`), asc(manufacturers.name)),
      db
        .select({
          name: vehicleGenerations.bodyStyle,
          count: sql<number>`count(*)::int`,
        })
        .from(vehicleVersions)
        .innerJoin(vehicleGenerations, eq(vehicleVersions.generationId, vehicleGenerations.id))
        .where(and(eq(vehicleVersions.status, 'active'), sql`${vehicleGenerations.bodyStyle} IS NOT NULL`))
        .groupBy(vehicleGenerations.bodyStyle)
        .orderBy(desc(sql`count(*)`)),
      db
        .select({
          name: vehicleVersions.fuelType,
          count: sql<number>`count(*)::int`,
        })
        .from(vehicleVersions)
        .where(eq(vehicleVersions.status, 'active'))
        .groupBy(vehicleVersions.fuelType)
        .orderBy(desc(sql`count(*)`)),
      db
        .select({
          minYear: sql<number | null>`min(${vehicleVersions.modelYear})`,
          maxYear: sql<number | null>`max(${vehicleVersions.modelYear})`,
        })
        .from(vehicleVersions)
        .where(eq(vehicleVersions.status, 'active')),
      db
        .select({
          latest: sql<string | null>`max(${fipeCurrentSnapshots.referenceMonth})`,
        })
        .from(fipeCurrentSnapshots),
    ]);

    const facets: CatalogFacets = {
      manufacturers: mfgFacets.map((m) => ({
        name: m.name,
        slug: m.slug,
        count: Number(m.count),
      })),
      bodyTypes: bodyFacets
        .filter((b): b is { name: string; count: number } => Boolean(b.name))
        .map((b) => ({ name: b.name, count: Number(b.count) })),
      fuels: fuelFacets.map((f) => ({ name: f.name, count: Number(f.count) })),
      yearRange: {
        min: yearRangeRows[0]?.minYear !== null && yearRangeRows[0]?.minYear !== undefined
          ? Number(yearRangeRows[0].minYear)
          : null,
        max: yearRangeRows[0]?.maxYear !== null && yearRangeRows[0]?.maxYear !== undefined
          ? Number(yearRangeRows[0].maxYear)
          : null,
      },
    };

    return {
      items,
      facets,
      totalMatched,
      totalRawVersions,
      ...(totalAllGroups !== undefined ? { totalAllGroups } : {}),
      hasMore,
      latestReferenceMonth: latestMonthRows[0]?.latest ?? null,
    };
  }

  async getVehicleDetail(idOrCanonicalKey: string): Promise<VehicleDetailRepoRecord | null> {
    const db = this.getDbClient();
    const lookupCond = isUuid(idOrCanonicalKey)
      ? eq(vehicleVersions.id, idOrCanonicalKey)
      : eq(vehicleVersions.canonicalSlug, idOrCanonicalKey);

    const rows = await db
      .select({
        id: vehicleVersions.id,
        generationId: vehicleVersions.generationId,
        modelId: vehicleModels.id,
        canonicalKey: vehicleVersions.canonicalSlug,
        manufacturer: manufacturers.name,
        manufacturerSlug: manufacturers.slug,
        model: vehicleModels.name,
        versionName: vehicleVersions.name,
        modelYear: vehicleVersions.modelYear,
        curbWeightKg: vehicleVersions.curbWeightKg,
        bodyType: vehicleGenerations.bodyStyle,
        generationCode: vehicleGenerations.generationCode,
        market: vehicleGenerations.market,
        fuelType: vehicleVersions.fuelType,
        engineCode: engines.code,
        displacementCc: engines.displacementCc,
        aspiration: engines.aspiration,
        powerCv: engines.powerCv,
        powerFuelContext: engines.powerFuelContext,
        torqueNm: engines.torqueNm,
        torqueFuelContext: engines.torqueFuelContext,
        engineEvidenceId: engines.evidenceId,
        transmissionCode: transmissions.code,
        transmissionType: transmissions.type,
        transmissionGears: transmissions.gears,
        fipeCode: fipeCurrentSnapshots.fipeCode,
        isZeroKm: fipeCurrentSnapshots.isZeroKm,
        snapshotModelYear: fipeCurrentSnapshots.modelYear,
        priceCents: fipeCurrentSnapshots.priceCents,
        referenceMonth: fipeCurrentSnapshots.referenceMonth,
      })
      .from(vehicleVersions)
      .innerJoin(vehicleGenerations, eq(vehicleVersions.generationId, vehicleGenerations.id))
      .innerJoin(vehicleModels, eq(vehicleGenerations.modelId, vehicleModels.id))
      .innerJoin(manufacturers, eq(vehicleModels.manufacturerId, manufacturers.id))
      .leftJoin(engines, eq(vehicleVersions.engineId, engines.id))
      .leftJoin(transmissions, eq(vehicleVersions.transmissionId, transmissions.id))
      .leftJoin(fipeCurrentSnapshots, eq(fipeCurrentSnapshots.versionId, vehicleVersions.id))
      .where(and(lookupCond, eq(vehicleVersions.status, 'active')))
      .limit(1);

    const base = rows[0];
    if (!base) return null;

    const [specRows, equipRows, consRows, photoRows, fipeLinkRows, sameModelRows] = await Promise.all([
      db
        .select({
          attributeKey: vehicleSpecs.attributeKey,
          attributeGroup: vehicleSpecs.attributeGroup,
          valueText: vehicleSpecs.valueText,
          valueNumeric: vehicleSpecs.valueNumeric,
          unit: vehicleSpecs.unit,
          status: vehicleSpecs.status,
          methodology: vehicleSpecs.methodology,
          fuelContext: vehicleSpecs.fuelContext,
          evidenceId: vehicleSpecs.evidenceId,
        })
        .from(vehicleSpecs)
        .where(eq(vehicleSpecs.versionId, base.id)),
      db
        .select({
          equipmentKey: vehicleEquipment.equipmentKey,
          equipmentGroup: vehicleEquipment.equipmentGroup,
          label: vehicleEquipment.label,
          status: vehicleEquipment.status,
          evidenceId: vehicleEquipment.evidenceId,
        })
        .from(vehicleEquipment)
        .where(eq(vehicleEquipment.versionId, base.id)),
      db
        .select({
          fuelType: fuelConsumption.fuelType,
          cycle: fuelConsumption.cycle,
          consumptionValue: fuelConsumption.consumptionValue,
          unit: fuelConsumption.unit,
          methodology: fuelConsumption.methodology,
          evidenceId: fuelConsumption.evidenceId,
        })
        .from(fuelConsumption)
        .where(eq(fuelConsumption.versionId, base.id)),
      db
        .select({
          versionId: vehicleAssets.versionId,
          generationId: vehicleAssets.generationId,
          url: vehicleAssets.url,
          authorAttribution: vehicleAssets.authorAttribution,
        })
        .from(vehicleAssets)
        .where(
          and(
            or(
              eq(vehicleAssets.versionId, base.id),
              eq(vehicleAssets.generationId, base.generationId),
            ),
            eq(vehicleAssets.assetType, 'photo'),
            eq(vehicleAssets.status, 'active'),
          ),
        )
        .orderBy(
          sql`CASE WHEN ${vehicleAssets.versionId} IS NOT NULL THEN 1 ELSE 0 END DESC`,
          sql`COALESCE((${vehicleAssets.variants}->>'priority')::int, 50) DESC`,
          desc(vehicleAssets.createdAt),
        )
        .limit(5),
      db
        .select({
          fipeCode: fipeVersionLinks.fipeCode,
          evidenceId: fipeVersionLinks.evidenceId,
        })
        .from(fipeVersionLinks)
        .where(eq(fipeVersionLinks.versionId, base.id))
        .limit(5),
      db
        .select({
          id: vehicleVersions.id,
          generationId: vehicleVersions.generationId,
          generationCode: vehicleGenerations.generationCode,
          canonicalKey: vehicleVersions.canonicalSlug,
          manufacturer: manufacturers.name,
          manufacturerSlug: manufacturers.slug,
          model: vehicleModels.name,
          versionName: vehicleVersions.name,
          modelYear: vehicleVersions.modelYear,
          bodyType: vehicleGenerations.bodyStyle,
          fuelType: vehicleVersions.fuelType,
          engineCode: engines.code,
          displacementCc: engines.displacementCc,
          aspiration: engines.aspiration,
          powerCv: engines.powerCv,
          transmissionType: transmissions.type,
          fipeCode: fipeCurrentSnapshots.fipeCode,
          isZeroKm: fipeCurrentSnapshots.isZeroKm,
          snapshotModelYear: fipeCurrentSnapshots.modelYear,
          priceCents: fipeCurrentSnapshots.priceCents,
          referenceMonth: fipeCurrentSnapshots.referenceMonth,
        })
        .from(vehicleVersions)
        .innerJoin(vehicleGenerations, eq(vehicleVersions.generationId, vehicleGenerations.id))
        .innerJoin(vehicleModels, eq(vehicleGenerations.modelId, vehicleModels.id))
        .innerJoin(manufacturers, eq(vehicleModels.manufacturerId, manufacturers.id))
        .leftJoin(engines, eq(vehicleVersions.engineId, engines.id))
        .leftJoin(transmissions, eq(vehicleVersions.transmissionId, transmissions.id))
        .leftJoin(fipeCurrentSnapshots, eq(fipeCurrentSnapshots.versionId, vehicleVersions.id))
        .where(and(eq(vehicleModels.id, base.modelId), eq(vehicleVersions.status, 'active'))),
    ]);

    const evidenceIds = [
      ...new Set(
        [
          base.engineEvidenceId,
          ...specRows.map((s) => s.evidenceId),
          ...equipRows.map((e) => e.evidenceId),
          ...consRows.map((c) => c.evidenceId),
          ...fipeLinkRows.map((l) => l.evidenceId),
        ].filter((id): id is string => Boolean(id)),
      ),
    ];

    const evidenceMap = new Map<string, Evidence>();
    if (evidenceIds.length > 0) {
      const evRows = await db
        .select({
          id: sourceEvidence.id,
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
        .where(inArray(sourceEvidence.id, evidenceIds));

      for (const ev of evRows) {
        evidenceMap.set(ev.id, {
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

    const resolveEv = (id: string | null): Evidence[] => {
      if (!id) return [];
      const found = evidenceMap.get(id);
      return found ? [found] : [];
    };

    const pbevGradeCategory =
      specRows.find((s) => s.attributeKey === 'pbev_ence_category')?.valueText ?? null;
    const pbevGradeGeneral =
      specRows.find((s) => s.attributeKey === 'pbev_ence_general')?.valueText ?? null;
    const electricRangeKm =
      specRows.find((s) => s.attributeKey === 'pbev_electric_range_km')?.valueNumeric ?? null;
    const energyMjKm =
      specRows.find((s) => s.attributeKey === 'pbev_energy_mj_km')?.valueNumeric ?? null;

    const specs: VehicleSpecItem[] = specRows.map((s) => ({
      key: s.attributeKey,
      label: SPEC_LABELS[s.attributeKey] ?? s.attributeKey,
      group: mapSpecGroup(s.attributeGroup),
      value: s.valueNumeric ?? s.valueText ?? null,
      unit: s.unit,
      fuel: s.fuelContext === 'default' ? null : s.fuelContext,
      methodology: s.methodology === 'default' ? null : s.methodology,
      status: s.status as DataStatus,
      evidence: resolveEv(s.evidenceId),
    }));

    if (base.powerCv !== null && !specs.some((s) => s.key === 'power_cv')) {
      specs.push({
        key: 'power_cv',
        label: SPEC_LABELS.power_cv ?? 'Potência máxima',
        group: 'motor',
        value: base.powerCv,
        unit: 'cv',
        fuel: base.powerFuelContext ?? null,
        methodology: 'ficha_tecnica_montadora',
        status: 'verified',
        evidence: resolveEv(base.engineEvidenceId),
      });
    }

    if (base.torqueNm !== null && !specs.some((s) => s.key === 'torque_nm')) {
      specs.push({
        key: 'torque_nm',
        label: SPEC_LABELS.torque_nm ?? 'Torque máximo',
        group: 'motor',
        value: base.torqueNm,
        unit: 'Nm',
        fuel: base.torqueFuelContext ?? null,
        methodology: 'ficha_tecnica_montadora',
        status: 'verified',
        evidence: resolveEv(base.engineEvidenceId),
      });
    }

    if (base.curbWeightKg !== null && !specs.some((s) => s.key === 'curb_weight_kg')) {
      specs.push({
        key: 'curb_weight_kg',
        label: SPEC_LABELS.curb_weight_kg ?? 'Peso em ordem de marcha',
        group: 'dimensoes',
        value: String(base.curbWeightKg),
        unit: 'kg',
        fuel: null,
        methodology: 'ficha_tecnica_montadora',
        status: 'verified',
        evidence: resolveEv(base.engineEvidenceId),
      });
    }

    const bestPhoto =
      photoRows.find((p) => p.versionId === base.id) ??
      photoRows.find((p) => p.generationId === base.generationId) ??
      photoRows[0] ??
      null;

    const equipment: VehicleEquipmentItem[] = equipRows.map((e) => ({
      code: e.equipmentKey,
      name: e.label,
      category: e.equipmentGroup,
      status: e.status as EquipmentStatus,
      notes: null,
      evidence: resolveEv(e.evidenceId),
    }));

    const consumption: VehicleConsumptionRecord[] = consRows
      .filter((c) => c.consumptionValue !== null)
      .map((c) => ({
        fuel: c.fuelType,
        cycle: c.cycle as 'urban' | 'highway' | 'combined',
        value: c.consumptionValue!,
        unit: c.unit as 'km/l' | 'kWh/100km',
        methodology: c.methodology,
        referenceYear: parseCycleYearFromMethodology(c.methodology),
        pbeGradeCategory: pbevGradeCategory,
        pbeGradeGeneral: pbevGradeGeneral,
        electricRangeKm,
        evidence: resolveEv(c.evidenceId),
      }));

    const primaryUrban =
      consumption.find((c) => c.fuel === 'gasoline' && c.cycle === 'urban') ??
      consumption.find((c) => c.cycle === 'urban') ??
      null;
    const primaryHighway =
      consumption.find((c) => c.fuel === 'gasoline' && c.cycle === 'highway') ??
      consumption.find((c) => c.cycle === 'highway') ??
      null;

    const verifiedSpecsCount = specs.filter((s) => s.status === 'verified').length;
    const hasCuratedNonPbev = specs.some(
      (s) => s.status === 'verified' && !s.key.startsWith('pbev_'),
    );
    const coverageTier: CoverageTier =
      hasCuratedNonPbev && verifiedSpecsCount >= 6
        ? 'curated_complete'
        : consumption.length > 0 || energyMjKm
          ? 'fipe_pbev'
          : 'fipe_only';

    const isZeroKm = Boolean(base.isZeroKm);
    const enrichedModelCandidates =
      sameModelRows.length > 0 ? await this.enrichRawCandidates(db, sameModelRows) : [];
    const siblingContext = resolveDetailSiblingContext(base.id, enrichedModelCandidates);

    return {
      vehicle: {
        id: base.id,
        canonicalKey: base.canonicalKey,
        manufacturer: base.manufacturer,
        manufacturerSlug: base.manufacturerSlug,
        model: base.model,
        versionName: base.versionName,
        modelYear: isZeroKm ? null : (base.snapshotModelYear ?? base.modelYear),
        isZeroKm,
        bodyType: base.bodyType,
        fuelType: base.fuelType,
        fipeCode: base.fipeCode ?? fipeLinkRows[0]?.fipeCode ?? null,
        latestFipePriceBrl: base.priceCents !== null ? centsToBrl(base.priceCents) : null,
        latestFipeReferenceMonth: base.referenceMonth,
        fipeStatus: base.priceCents !== null ? 'verified' : 'unknown',
        pbevUrbanKmL: primaryUrban?.value ?? null,
        pbevHighwayKmL: primaryHighway?.value ?? null,
        pbevEnergyMjKm: energyMjKm,
        pbevFuelLabel: primaryUrban?.fuel ?? primaryHighway?.fuel ?? null,
        coverageTier,
        verifiedSpecsCount,
        photoUrl: bestPhoto?.url ?? null,
        photoAttribution: bestPhoto?.authorAttribution ?? null,
        subModel: siblingContext.subModel,
        commercialTrim: siblingContext.commercialTrim,
        generationLabel: siblingContext.generationLabel,
        transmissionLabel: siblingContext.transmissionLabel,
        transmissionCategory: siblingContext.transmissionCategory,
        powertrainLabel: siblingContext.powertrainLabel,
        ...(siblingContext.groupKey ? { groupKey: siblingContext.groupKey } : {}),
        generationCode: base.generationCode,
        market: base.market,
        engineSummary: formatEngineSummary({
          code: base.engineCode,
          displacementCc: base.displacementCc,
          aspiration: base.aspiration,
          powerCv: base.powerCv,
        }),
        transmissionSummary: formatTransmissionSummary({
          code: base.transmissionCode,
          type: base.transmissionType,
          gears: base.transmissionGears,
        }),
      },
      specs,
      equipment,
      consumption,
      provenanceSummary: [...evidenceMap.values()],
      siblingVariants: siblingContext.siblingVariants,
      relatedTrims: siblingContext.relatedTrims,
      latestReferenceMonth: base.referenceMonth,
    };
  }
}
