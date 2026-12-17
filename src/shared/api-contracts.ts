import type { DataStatus, EquipmentStatus, Evidence } from './provenance';
import type { ComparisonResult } from '@/modules/comparison/domain/comparison-engine';

/**
 * Shared HTTP v1 contracts for Phase 3 modules:
 * - Catalog (/api/v1/catalog, /api/v1/vehicles/[id])
 * - Market  (/api/v1/market/[id]/history, /api/v1/market/rankings)
 *
 * Strictly zero fictional data: missing metrics are null with explicit DataStatus.
 */

export type CatalogSort =
  | 'relevance'
  | 'name_asc'
  | 'name_desc'
  | 'year_desc'
  | 'year_asc'
  | 'fipe_desc'
  | 'fipe_asc';

export type CatalogViewMode = 'curated' | 'all_groups' | 'raw';

export type MarketPeriod = '6m' | '1y' | '3y' | '5y' | 'max';

export type MarketRankingMetric =
  | 'top_appreciation'
  | 'top_depreciation'
  | 'highest_price'
  | 'lowest_price';

export type MarketRankingPeriod = '1m' | '6m' | '1y';

export type CoverageTier = 'fipe_only' | 'fipe_pbev' | 'curated_complete';

export interface CatalogVariantOption {
  id: string;
  canonicalKey: string;
  versionName: string;
  modelYear: number | null;
  isZeroKm: boolean;
  fuelType: string;
  transmissionLabel: string | null;
  transmissionCategory: 'manual' | 'automatic' | null;
  powertrainLabel: string | null;
  fipeCode: string | null;
  latestFipePriceBrl: string | null;
  latestFipeReferenceMonth: string | null;
  fipeStatus: DataStatus;
  pbevUrbanKmL: string | null;
  pbevHighwayKmL: string | null;
  pbevEnergyMjKm: string | null;
  pbevFuelLabel: string | null;
  coverageTier: CoverageTier;
  verifiedSpecsCount: number;
  photoUrl: string | null;
  photoAttribution: string | null;
}

export interface CatalogRelatedTrim {
  id: string;
  label: string;
  generationLabel: string | null;
  subModel: string | null;
  yearRangeLabel: string | null;
  latestFipePriceBrl: string | null;
  variantCount: number;
}

export interface CatalogVehicleSummary {
  id: string;
  canonicalKey: string;
  manufacturer: string;
  manufacturerSlug: string;
  model: string;
  versionName: string;
  modelYear: number | null;
  isZeroKm: boolean;
  bodyType: string | null;
  fuelType: string;
  fipeCode: string | null;
  latestFipePriceBrl: string | null;
  latestFipeReferenceMonth: string | null;
  fipeStatus: DataStatus;
  pbevUrbanKmL: string | null;
  pbevHighwayKmL: string | null;
  pbevEnergyMjKm: string | null;
  pbevFuelLabel: string | null;
  coverageTier: CoverageTier;
  verifiedSpecsCount: number;
  photoUrl: string | null;
  photoAttribution: string | null;
  /** Optional curated catalog grouping & selector metadata (additive, backward-compatible). */
  subModel?: string | null;
  commercialTrim?: string | null;
  generationLabel?: string | null;
  transmissionLabel?: string | null;
  transmissionCategory?: 'manual' | 'automatic' | null;
  powertrainLabel?: string | null;
  groupKey?: string;
  variants?: CatalogVariantOption[];
  familyTotalGroups?: number;
  familyTotalVersions?: number;
  familyHiddenGroups?: number;
}

export interface CatalogFacets {
  manufacturers: Array<{ name: string; slug: string; count: number }>;
  bodyTypes: Array<{ name: string; count: number }>;
  fuels: Array<{ name: string; count: number }>;
  yearRange: { min: number | null; max: number | null };
}

export interface CatalogListResponse {
  data: {
    items: CatalogVehicleSummary[];
    facets: CatalogFacets;
    pagination: {
      limit: number;
      nextCursor: string | null;
      totalMatched: number;
      totalRawVersions?: number;
      totalAllGroups?: number;
    };
    viewMode?: CatalogViewMode;
    databaseState: 'ready' | 'empty' | 'not_configured';
  };
  meta: {
    requestId: string;
    latestReferenceMonth: string | null;
    stale: boolean;
    generatedAt: string;
  };
}

export interface VehicleSpecItem {
  key: string;
  label: string;
  group: 'motor' | 'desempenho' | 'consumo' | 'dimensoes' | 'seguranca' | 'custos';
  value: string | null;
  unit: string | null;
  fuel: string | null;
  methodology: string | null;
  status: DataStatus;
  evidence: Evidence[];
}

export interface VehicleEquipmentItem {
  code: string;
  name: string;
  category: string;
  status: EquipmentStatus;
  notes: string | null;
  evidence: Evidence[];
}

export interface VehicleConsumptionRecord {
  fuel: string;
  cycle: 'urban' | 'highway' | 'combined';
  value: string;
  unit: 'km/l' | 'kWh/100km' | 'km/le' | 'MJ/km';
  methodology: string;
  referenceYear: number;
  pbeGradeCategory: string | null;
  pbeGradeGeneral: string | null;
  electricRangeKm: string | null;
  evidence: Evidence[];
}

export interface VehicleDetailResponse {
  data: {
    vehicle: CatalogVehicleSummary & {
      generationCode: string | null;
      market: string;
      engineSummary: string | null;
      transmissionSummary: string | null;
    };
    specs: VehicleSpecItem[];
    equipment: VehicleEquipmentItem[];
    consumption: VehicleConsumptionRecord[];
    coverage: {
      tier: CoverageTier;
      verifiedFields: number;
      unknownFields: number;
      totalTrackedFields: number;
      completenessPercent: number;
    };
    provenanceSummary: Evidence[];
    /** All real active variants sharing the same commercial trim & generation (year/gearbox/powertrain). */
    siblingVariants?: CatalogVariantOption[];
    /** Distinct commercial trims/generations of the same model family for clean navigation. */
    relatedTrims?: CatalogRelatedTrim[];
  };
  meta: {
    requestId: string;
    latestReferenceMonth: string | null;
    stale: boolean;
    generatedAt: string;
  };
}

export interface MarketHistoryPoint {
  referenceMonth: string; // YYYY-MM
  priceBrl: string | null; // null explicitly marks an observed gap — NEVER 0
  status: 'observed' | 'gap';
}

export interface MarketHistorySeries {
  vehicleId: string;
  identityLabel: string;
  fipeCode: string | null;
  modelYear: number | null;
  isZeroKm: boolean;
  fuelType: string;
  currency: 'BRL';
  periodRequested: MarketPeriod;
  points: MarketHistoryPoint[];
  observedCount: number;
  gapCount: number;
  earliestObservedMonth: string | null;
  latestObservedMonth: string | null;
  latestPriceBrl: string | null;
  minObservedPriceBrl: string | null;
  minObservedMonth: string | null;
  maxObservedPriceBrl: string | null;
  maxObservedMonth: string | null;
  absoluteVariationBrl: string | null;
  cumulativeVariationPercent: string | null;
  evidence: Evidence[];
  disclaimer: string;
}

export interface MarketHistoryResponse {
  data: {
    series: MarketHistorySeries;
    databaseState: 'ready' | 'empty' | 'not_configured';
  };
  meta: {
    requestId: string;
    latestReferenceMonth: string | null;
    stale: boolean;
    sourceWindowNote: string;
    generatedAt: string;
  };
}

export interface MarketRankingItem {
  rank: number;
  vehicleId: string;
  identityLabel: string;
  manufacturer: string;
  model: string;
  versionName: string;
  modelYear: number | null;
  isZeroKm: boolean;
  fuelType: string;
  fipeCode: string | null;
  currentPriceBrl: string;
  referenceMonth: string;
  baselinePriceBrl: string | null;
  baselineMonth: string | null;
  absoluteChangeBrl: string | null;
  percentChange: string | null;
}

export interface MarketRankingsResponse {
  data: {
    metric: MarketRankingMetric;
    period: MarketRankingPeriod;
    items: MarketRankingItem[];
    universe: {
      evaluatedCount: number;
      totalActiveCatalogCount: number;
      coveragePercent: number;
      referenceMonth: string | null;
      baselineMonth: string | null;
      methodologyNote: string;
    };
    databaseState: 'ready' | 'empty' | 'not_configured';
  };
  meta: {
    requestId: string;
    stale: boolean;
    generatedAt: string;
  };
}

export type HealthDiagnosticCode =
  | 'ok'
  | 'not_configured'
  | 'missing_schema'
  | 'auth_failed'
  | 'invalid_url'
  | 'connection_error';

export interface HealthCheckResponse {
  status: 'ok' | 'degraded';
  service: 'rpm';
  databaseConfigured: boolean;
  database: {
    reachable: boolean;
    schemaReady: boolean;
    tablesCount: number;
    activeVersionsCount: number;
    withFipeCount: number;
    withPbevCount: number;
    withCuratedSpecsCount: number;
    latestReferenceMonth: string | null;
    endpointFingerprint: string | null;
    diagnosticCode: HealthDiagnosticCode;
  };
  timestamp: string;
}

export interface CompareVehicleColumnData {
  detail: VehicleDetailResponse['data'];
  yoy12mVariationPercent: string | null;
  weightToPowerKgPerCv: string | null;
  costPerCvBrl: string | null;
  specificPowerCvPerLiter?: string | null;
  specificTorqueNmPerLiter?: string | null;
}

export interface ComparePostRequest {
  ids: string[];
  onlyDifferences?: boolean;
}

export interface CompareVehiclesResponse {
  data: {
    vehicles: CompareVehicleColumnData[];
    engineAnalysis?: ComparisonResult | null;
    databaseState: 'ready' | 'empty' | 'not_configured';
  };
  meta: {
    requestId: string;
    latestReferenceMonth: string | null;
    generatedAt: string;
  };
}

// ============================================================================
// Phase 5: Identity, Favorites, Personal Garage & Ruby Studio 3D (Gate G8)
// ============================================================================

export type UserRole = 'user' | 'curator' | 'admin';

export interface AuthUser {
  id: string;
  name: string | null;
  email: string;
  image: string | null;
  role: UserRole;
  createdAt: string;
}

export interface AuthProvidersStatus {
  credentials: boolean;
  google: boolean;
}

export interface AuthSessionResponse {
  data: {
    authenticated: boolean;
    user: AuthUser | null;
    providers: AuthProvidersStatus;
    databaseState: 'ready' | 'not_configured';
  };
  meta: {
    requestId: string;
    generatedAt: string;
  };
}

export interface FavoriteVehicleItem {
  id: string;
  versionId: string;
  createdAt: string;
  vehicle: CatalogVehicleSummary;
}

export interface FavoritesListResponse {
  data: {
    items: FavoriteVehicleItem[];
    total: number;
  };
  meta: {
    requestId: string;
    generatedAt: string;
  };
}

export interface FavoriteMutationResponse {
  data: {
    versionId: string;
    favorited: boolean;
  };
  meta: {
    requestId: string;
    generatedAt: string;
  };
}

export type GarageExpenseCategory =
  | 'insurance'
  | 'ipva'
  | 'licensing'
  | 'parking'
  | 'toll'
  | 'fine'
  | 'wash'
  | 'other';

export type GarageQuantityUnit = 'L' | 'kWh';

export type GarageOdometerSource = 'manual' | 'service' | 'refuel' | 'inspection';

export type Asset3dCorrespondence = 'exact_version' | 'generation_representative';

export interface Homologated3dAssetMetadata {
  assetId: string;
  modelUrl: string;
  hdriUrl: string;
  hdriLicenseId: string;
  hdriAttribution: string;
  title: string;
  licenseId: string;
  licenseUrl: string;
  author: string;
  authorUrl: string;
  sourceUrl: string;
  checksumSha256: string;
  fileSizeBytes: number;
  triangleCount: number;
  correspondence: Asset3dCorrespondence;
  correspondenceNote: string;
  eligibleFamilyLabel: string;
}

export interface GarageFuelAverage {
  fuelType: string;
  unit: 'km/l' | 'kWh/100km';
  averageValue: string;
  sampleIntervals: number;
  totalDistanceKm: number;
}

export interface GarageVehicleSummary {
  id: string;
  nickname: string;
  versionId: string | null;
  fipeCode: string | null;
  modelYear: number | null;
  purchaseDate: string | null;
  purchasePriceBrl: string | null;
  currentOdometerKm: number | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
  catalogVehicle: CatalogVehicleSummary | null;
  latestFipePriceBrl: string | null;
  latestFipeReferenceMonth: string | null;
  asset3d: Homologated3dAssetMetadata | null;
  metrics: {
    totalServicesCostBrl: string;
    totalRefuelsCostBrl: string;
    totalExpensesCostBrl: string;
    totalTrackedSpendBrl: string;
    servicesCount: number;
    refuelsCount: number;
    expensesCount: number;
    fuelAverages: GarageFuelAverage[];
    nextServiceAlert: {
      serviceDescription: string;
      nextServiceDate: string | null;
      nextServiceKm: number | null;
      remainingKm: number | null;
    } | null;
  };
}

export interface GarageServiceItem {
  id: string;
  garageVehicleId: string;
  serviceDate: string;
  odometerKm: number | null;
  category: string;
  description: string;
  costBrl: string;
  nextServiceDate: string | null;
  nextServiceKm: number | null;
  createdAt: string;
}

export interface GarageRefuelItem {
  id: string;
  garageVehicleId: string;
  refuelDate: string;
  odometerKm: number;
  fuelType: string;
  quantity: string;
  quantityUnit: GarageQuantityUnit;
  unitPriceBrl: string;
  totalCostBrl: string;
  fullTank: boolean;
  createdAt: string;
}

export interface GarageExpenseItem {
  id: string;
  garageVehicleId: string;
  expenseDate: string;
  category: GarageExpenseCategory;
  description: string | null;
  amountBrl: string;
  createdAt: string;
}

export interface GarageOdometerItem {
  id: string;
  garageVehicleId: string;
  recordedDate: string;
  odometerKm: number;
  source: GarageOdometerSource;
  createdAt: string;
}

export interface GarageListResponse {
  data: {
    vehicles: GarageVehicleSummary[];
    total: number;
  };
  meta: {
    requestId: string;
    generatedAt: string;
  };
}

export interface GarageVehicleDetailResponse {
  data: {
    vehicle: GarageVehicleSummary;
    services: GarageServiceItem[];
    refuels: GarageRefuelItem[];
    expenses: GarageExpenseItem[];
    odometerHistory: GarageOdometerItem[];
  };
  meta: {
    requestId: string;
    generatedAt: string;
  };
}

export type SavedSimulationType =
  | 'finance'
  | 'amortization'
  | 'consortium'
  | 'fuel'
  | 'ownership'
  | 'depreciation';

export interface SavedComparisonItem {
  id: string;
  title: string | null;
  versionIds: string[];
  onlyDifferences: boolean;
  vehicles: CatalogVehicleSummary[];
  createdAt: string;
  updatedAt: string;
}

export interface SavedComparisonsListResponse {
  data: {
    items: SavedComparisonItem[];
    total: number;
  };
  meta: {
    requestId: string;
    generatedAt: string;
  };
}

export interface SavedSimulationItem {
  id: string;
  simulationType: SavedSimulationType;
  formulaVersion: string;
  title: string | null;
  versionId: string | null;
  vehicleLabel: string | null;
  assumptionsSnapshot: Record<string, unknown>;
  resultSummarySnapshot: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface SavedSimulationsListResponse {
  data: {
    items: SavedSimulationItem[];
    total: number;
  };
  meta: {
    requestId: string;
    generatedAt: string;
  };
}

export interface AccountDataExportResponse {
  data: {
    exportedAt: string;
    privacyNotice: string;
    user: AuthUser;
    favorites: FavoriteVehicleItem[];
    comparisons?: SavedComparisonItem[];
    savedSimulations?: SavedSimulationItem[];
    garage: Array<{
      vehicle: GarageVehicleSummary;
      services: GarageServiceItem[];
      refuels: GarageRefuelItem[];
      expenses: GarageExpenseItem[];
      odometerHistory: GarageOdometerItem[];
    }>;
  };
  meta: {
    requestId: string;
    generatedAt: string;
  };
}

