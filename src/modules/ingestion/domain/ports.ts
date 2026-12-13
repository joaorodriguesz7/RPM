import type { DataStatus, EquipmentStatus, Evidence, SourceTier } from '@/shared/provenance';

/**
 * Pure domain ports & DTOs for Layer 1 (FIPE), Layer 2 (Inmetro PBEV), and Layer 3 (Curated Specs).
 * ZERO imports or coupling to concrete providers (e.g. fipeX, Inmetro PDF, filesystem).
 */

export type CanonicalFuelType =
  | 'gasoline'
  | 'ethanol'
  | 'flex'
  | 'diesel'
  | 'electric'
  | 'hybrid'
  | 'plug_in_hybrid';

/**
 * Subset accepted by PostgreSQL CHECK constraints on `vehicle_versions.fuel_type` and `engines.fuel_type`.
 */
export type DbFuelType = 'gasoline' | 'ethanol' | 'flex' | 'diesel' | 'electric' | 'hybrid';

export type TransmissionKind =
  | 'manual'
  | 'automatic'
  | 'cvt'
  | 'dct'
  | 'automated'
  | 'single_speed'
  | 'unknown';

export type AspirationKind = 'turbo' | 'aspirated' | 'electric' | 'unknown';

export interface EngineSignature {
  displacementLiters: string | null;
  isTurbo: boolean;
  aspiration: AspirationKind;
  valves: number | null;
  rawToken: string | null;
}

export interface TransmissionSignature {
  type: TransmissionKind;
  gears: number | null;
  rawToken: string | null;
}

export interface DataSourceRegistration {
  id: string;
  name: string;
  sourceTier: SourceTier;
  baseUrl: string;
  licenseId: string;
  termsUrl?: string | null;
  attributionText?: string | null;
}

export interface FipeReferencePeriod {
  referenceMonth: string; // YYYY-MM
  year: number;
  month: number;
  priceCount?: number;
  externalId?: string;
}

export interface RawFipePriceRecord {
  fipeCode: string;
  manufacturer: string;
  model: string;
  versionName: string;
  modelYear: number | string | null;
  isZeroKm?: boolean;
  fuel: string;
  bodyType?: string | null;
  vehicleCategory?: 'cars' | 'motorcycles' | 'trucks';
  referenceMonth: string; // YYYY-MM
  priceCents: number;
  evidence: Evidence;
}

export interface NormalizedFipeRecord {
  canonicalKey: string;
  fipeCode: string;
  manufacturer: string;
  manufacturerSlug: string;
  countryCode: string | null;
  model: string;
  modelSlug: string;
  versionName: string;
  modelYear: number | null;
  isZeroKm: boolean;
  fuelType: CanonicalFuelType;
  dbFuelType: DbFuelType;
  bodyType: string | null;
  vehicleCategory: 'cars' | 'motorcycles' | 'trucks';
  referenceMonth: string;
  priceCents: bigint;
  priceBrl: string;
  engineSignature: EngineSignature;
  transmissionSignature: TransmissionSignature;
  evidence: Evidence;
}

export type SteeringAssistanceKind =
  | 'electric'
  | 'hydraulic'
  | 'electro_hydraulic'
  | 'mechanical';

export interface RawPbevRecord {
  cycleYear: number;
  category: string;
  manufacturer: string;
  model: string;
  version: string;
  engineRaw: string | null;
  propulsion: string;
  transmissionRaw: string | null;
  hasAirConditioning: boolean | null;
  steeringType: SteeringAssistanceKind | null;
  fuelRaw: string;
  ethanolUrbanKmL: string | null;
  ethanolHighwayKmL: string | null;
  ethanolCombinedKmL: string | null;
  gasolineUrbanKmL: string | null;
  gasolineHighwayKmL: string | null;
  gasolineCombinedKmL: string | null;
  dieselUrbanKmL: string | null;
  dieselHighwayKmL: string | null;
  dieselCombinedKmL: string | null;
  electricUrbanKmLe: string | null;
  electricHighwayKmLe: string | null;
  electricCombinedKmLe: string | null;
  electricKwhPer100Km: string | null;
  energyConsumptionMjKm: string | null;
  electricRangeKm: string | null;
  co2EthanolGkm: string | null;
  co2GasolineOrDieselGkm: string | null;
  co2CombinedGkm: string | null;
  emissionsGrade: string | null;
  enceCategory: string | null;
  enceGeneral: string | null;
  conpetSeal: boolean | null;
  rawLine: string;
  evidence: Evidence;
}

export interface NormalizedPbevRecord extends RawPbevRecord {
  canonicalKey: string;
  manufacturerCanonical: string;
  manufacturerSlug: string;
  modelSlug: string;
  fuelType: CanonicalFuelType;
  dbFuelType: DbFuelType;
  engineSignature: EngineSignature;
  transmissionSignature: TransmissionSignature;
}

export interface CuratedSpecField {
  attributeKey: string;
  attributeGroup: 'motor' | 'desempenho' | 'consumo' | 'dimensoes' | 'seguranca' | 'custos';
  valueText: string | null;
  valueNumeric: string | null;
  unit: string | null;
  status: DataStatus;
  methodology: string;
  fuelContext: string;
  evidence: Evidence;
}

export interface CuratedEquipmentField {
  equipmentKey: string;
  equipmentGroup: string;
  label: string;
  status: EquipmentStatus;
  evidence: Evidence;
}

export interface CuratedVehicleSpecRecord {
  canonicalKey?: string;
  fipeCode?: string | null;
  manufacturer: string;
  model: string;
  generationCode: string;
  generationYearStart: number;
  generationYearEnd?: number | null;
  bodyStyle?: string | null;
  versionName: string;
  trim?: string | null;
  modelYear: number;
  fuelType: CanonicalFuelType;
  curbWeightKg?: number | null;
  engine?: {
    code: string;
    aspiration?: string | null;
    displacementCc?: number | null;
    cylinders?: number | null;
    powerCv?: string | null;
    powerFuelContext?: string | null;
    torqueNm?: string | null;
    torqueFuelContext?: string | null;
    evidence: Evidence;
  };
  transmission?: {
    code: string;
    type: 'manual' | 'automatic' | 'cvt' | 'dct' | 'automated' | 'single_speed';
    gears?: number | null;
    drivetrain?: string | null;
    evidence: Evidence;
  };
  specs: CuratedSpecField[];
  equipment: CuratedEquipmentField[];
  evidence: Evidence[];
}

export interface FipeFetchOptions {
  windowMonths: number;
  families?: string[];
  maxModelsPerFamily?: number;
  referenceMonth?: string;
}

export interface FipeBatchPayload {
  latestReferenceMonth: string | null;
  records: RawFipePriceRecord[];
  warnings: string[];
}

export interface FipeHistoryQuery {
  fipeCode?: string;
  externalModelId?: string;
  fuelId?: string;
  modelYear: number | null;
  isZeroKm: boolean;
  windowMonths?: number;
}

export interface FipeDataProvider {
  readonly providerId: string;
  readonly sourceMetadata: DataSourceRegistration;
  fetchReferencePeriods(): Promise<FipeReferencePeriod[]>;
  fetchCatalogPrices(options: FipeFetchOptions): Promise<FipeBatchPayload>;
  fetchPriceHistory?(query: FipeHistoryQuery): Promise<RawFipePriceRecord[]>;
}

export interface PbevFetchOptions {
  cycleYear: number;
  pdfBuffer?: Uint8Array;
  pdfPath?: string;
  pdfUrl?: string;
}

export interface PbevBatchPayload {
  cycleYear: number;
  records: RawPbevRecord[];
  rejectedLines: Array<{ lineNumber: number; rawLine: string; reason: string }>;
  contentHash: string;
  sourceUrl: string;
}

export interface ConsumptionDataProvider {
  readonly providerId: string;
  readonly sourceMetadata: DataSourceRegistration;
  fetchCycleRecords(options: PbevFetchOptions): Promise<PbevBatchPayload>;
}

export interface CuratedSpecsLoadOptions {
  directory?: string;
}

export interface CuratedSpecsBatchPayload {
  records: CuratedVehicleSpecRecord[];
  rejectedFiles: Array<{ file: string; errors: string[] }>;
}

export interface SpecsEnrichmentProvider {
  readonly providerId: string;
  readonly sourceMetadata: DataSourceRegistration;
  loadCuratedSpecs(options?: CuratedSpecsLoadOptions): Promise<CuratedSpecsBatchPayload>;
}

export type MatchClassification = 'exact' | 'reviewed_candidate' | 'ambiguous_blocked';

export interface MatchedPbevLink {
  pbevRecord: NormalizedPbevRecord;
  targetCanonicalKey: string;
  classification: MatchClassification;
  confidence: number;
  reasons: string[];
}

export interface MatchedCuratedLink {
  curatedRecord: CuratedVehicleSpecRecord;
  targetCanonicalKey: string | null;
  classification: MatchClassification;
  confidence: number;
  reasons: string[];
}

export interface StartImportRunInput {
  sourceId: string;
  parserVersion: string;
  referencePeriod: string | null;
}

export interface FinishImportRunInput {
  status: 'succeeded' | 'failed' | 'rolled_back';
  referencePeriod?: string | null;
  recordsProcessed: number;
  recordsInserted: number;
  recordsUpdated: number;
  recordsRejected: number;
  coverageReport?: Record<string, unknown>;
  errorSummary?: string | null;
}

export interface LatestImportRunInfo {
  id: string;
  sourceId: string;
  referencePeriod: string | null;
  finishedAt: Date | null;
}

export interface AtomicBatchPersistInput {
  importRunId: string;
  sources: DataSourceRegistration[];
  fipeRecords: NormalizedFipeRecord[];
  pbevMatches: MatchedPbevLink[];
  curatedRecords: CuratedVehicleSpecRecord[];
}

export interface PersistBatchResult {
  insertedCount: number;
  updatedCount: number;
  unchangedCount: number;
  snapshotsRefreshed: number;
}

export interface IngestionRepository {
  ensureDataSource(source: DataSourceRegistration): Promise<void>;
  startImportRun(input: StartImportRunInput): Promise<{ id: string }>;
  finishImportRun(id: string, input: FinishImportRunInput): Promise<void>;
  persistAtomicBatch(input: AtomicBatchPersistInput): Promise<PersistBatchResult>;
  refreshCurrentSnapshots(referenceMonth: string): Promise<{ updatedCount: number }>;
  getLatestSucceededRun(sourceId?: string): Promise<LatestImportRunInfo | null>;
}
