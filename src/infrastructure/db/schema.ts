import { sql } from 'drizzle-orm';
import {
  bigint,
  bigserial,
  boolean,
  char,
  check,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

// ============================================================================
// 1. Provenance, Sources & Import Lineage
// ============================================================================

export const dataSources = pgTable(
  'data_sources',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    sourceTier: text('source_tier').notNull(),
    baseUrl: text('base_url').notNull(),
    licenseId: text('license_id').notNull(),
    termsUrl: text('terms_url'),
    attributionText: text('attribution_text'),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check(
      'data_sources_tier_chk',
      sql`${t.sourceTier} IN ('primary', 'intermediary', 'derived', 'user_assumption')`,
    ),
  ],
);

export const dataImports = pgTable(
  'data_imports',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    sourceId: text('source_id')
      .notNull()
      .references(() => dataSources.id, { onDelete: 'restrict' }),
    parserVersion: text('parser_version').notNull(),
    status: text('status').notNull(),
    referencePeriod: text('reference_period'),
    recordsProcessed: integer('records_processed').notNull().default(0),
    recordsInserted: integer('records_inserted').notNull().default(0),
    recordsUpdated: integer('records_updated').notNull().default(0),
    recordsRejected: integer('records_rejected').notNull().default(0),
    coverageReport: jsonb('coverage_report'),
    errorSummary: text('error_summary'),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
  },
  (t) => [
    check(
      'data_imports_status_chk',
      sql`${t.status} IN ('running', 'succeeded', 'failed', 'rolled_back')`,
    ),
    check(
      'data_imports_counts_nonneg_chk',
      sql`${t.recordsProcessed} >= 0 AND ${t.recordsInserted} >= 0 AND ${t.recordsUpdated} >= 0 AND ${t.recordsRejected} >= 0`,
    ),
    index('data_imports_source_started_idx').on(t.sourceId, t.startedAt),
  ],
);

export const sourceEvidence = pgTable(
  'source_evidence',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    sourceId: text('source_id')
      .notNull()
      .references(() => dataSources.id, { onDelete: 'restrict' }),
    originalSourceId: text('original_source_id').references(() => dataSources.id, {
      onDelete: 'set null',
    }),
    importRunId: uuid('import_run_id').references(() => dataImports.id, {
      onDelete: 'set null',
    }),
    url: text('url').notNull(),
    documentLocator: text('document_locator'),
    licenseId: text('license_id').notNull(),
    retrievedAt: timestamp('retrieved_at', { withTimezone: true }).notNull(),
    referencePeriod: text('reference_period'),
    methodology: text('methodology'),
    market: text('market').notNull().default('BR'),
    contentHash: text('content_hash').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('source_evidence_idempotency_uq').on(t.sourceId, t.url, t.contentHash),
    index('source_evidence_import_idx').on(t.importRunId),
  ],
);

// ============================================================================
// 2. Canonical Automotive Catalog
// ============================================================================

export const manufacturers = pgTable('manufacturers', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull(),
  slug: text('slug').notNull().unique(),
  countryCode: char('country_code', { length: 2 }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const vehicleModels = pgTable(
  'vehicle_models',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    manufacturerId: uuid('manufacturer_id')
      .notNull()
      .references(() => manufacturers.id, { onDelete: 'restrict' }),
    name: text('name').notNull(),
    slug: text('slug').notNull(),
    aliases: text('aliases')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    segment: text('segment'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique('vehicle_models_manufacturer_slug_uq').on(t.manufacturerId, t.slug)],
);

export const vehicleGenerations = pgTable(
  'vehicle_generations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    modelId: uuid('model_id')
      .notNull()
      .references(() => vehicleModels.id, { onDelete: 'restrict' }),
    market: text('market').notNull().default('BR'),
    generationCode: text('generation_code').notNull(),
    yearStart: smallint('year_start').notNull(),
    yearEnd: smallint('year_end'),
    bodyStyle: text('body_style'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('vehicle_generations_model_market_code_uq').on(t.modelId, t.market, t.generationCode),
    check(
      'vehicle_generations_years_chk',
      sql`${t.yearStart} BETWEEN 1950 AND 2100 AND (${t.yearEnd} IS NULL OR ${t.yearEnd} >= ${t.yearStart})`,
    ),
  ],
);

export const engines = pgTable(
  'engines',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    manufacturerId: uuid('manufacturer_id').references(() => manufacturers.id, {
      onDelete: 'set null',
    }),
    code: text('code').notNull(),
    aspiration: text('aspiration'),
    displacementCc: integer('displacement_cc'),
    cylinders: smallint('cylinders'),
    fuelType: text('fuel_type').notNull(),
    powerCv: numeric('power_cv', { precision: 8, scale: 2 }),
    powerFuelContext: text('power_fuel_context'),
    torqueNm: numeric('torque_nm', { precision: 8, scale: 2 }),
    torqueFuelContext: text('torque_fuel_context'),
    evidenceId: uuid('evidence_id').references(() => sourceEvidence.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check(
      'engines_fuel_type_chk',
      sql`${t.fuelType} IN ('gasoline', 'ethanol', 'flex', 'diesel', 'electric', 'hybrid')`,
    ),
    check(
      'engines_positive_metrics_chk',
      sql`(${t.displacementCc} IS NULL OR ${t.displacementCc} >= 0) AND (${t.cylinders} IS NULL OR ${t.cylinders} > 0) AND (${t.powerCv} IS NULL OR ${t.powerCv} > 0) AND (${t.torqueNm} IS NULL OR ${t.torqueNm} > 0)`,
    ),
    unique('engines_code_fuel_uq').on(t.code, t.fuelType),
  ],
);

export const transmissions = pgTable(
  'transmissions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    code: text('code').notNull().unique(),
    type: text('type').notNull(),
    gears: smallint('gears'),
    drivetrain: text('drivetrain'),
    evidenceId: uuid('evidence_id').references(() => sourceEvidence.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check(
      'transmissions_type_chk',
      sql`${t.type} IN ('manual', 'automatic', 'cvt', 'dct', 'automated', 'single_speed')`,
    ),
    check('transmissions_gears_chk', sql`${t.gears} IS NULL OR ${t.gears} > 0`),
  ],
);

export const vehicleVersions = pgTable(
  'vehicle_versions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    generationId: uuid('generation_id')
      .notNull()
      .references(() => vehicleGenerations.id, { onDelete: 'restrict' }),
    modelYear: smallint('model_year').notNull(),
    name: text('name').notNull(),
    canonicalSlug: text('canonical_slug').notNull().unique(),
    trim: text('trim'),
    engineId: uuid('engine_id').references(() => engines.id, { onDelete: 'set null' }),
    transmissionId: uuid('transmission_id').references(() => transmissions.id, {
      onDelete: 'set null',
    }),
    fuelType: text('fuel_type').notNull(),
    curbWeightKg: integer('curb_weight_kg'),
    status: text('status').notNull().default('active'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('vehicle_versions_identity_uq').on(t.generationId, t.modelYear, t.name, t.fuelType),
    check('vehicle_versions_year_chk', sql`${t.modelYear} BETWEEN 1950 AND 2100`),
    check(
      'vehicle_versions_fuel_chk',
      sql`${t.fuelType} IN ('gasoline', 'ethanol', 'flex', 'diesel', 'electric', 'hybrid')`,
    ),
    check(
      'vehicle_versions_weight_chk',
      sql`${t.curbWeightKg} IS NULL OR ${t.curbWeightKg} > 0`,
    ),
    index('vehicle_versions_fuel_idx').on(t.fuelType),
  ],
);

export const vehicleSpecs = pgTable(
  'vehicle_specs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    versionId: uuid('version_id')
      .notNull()
      .references(() => vehicleVersions.id, { onDelete: 'cascade' }),
    attributeKey: text('attribute_key').notNull(),
    attributeGroup: text('attribute_group').notNull(),
    valueText: text('value_text'),
    valueNumeric: numeric('value_numeric', { precision: 14, scale: 4 }),
    unit: text('unit'),
    status: text('status').notNull(),
    methodology: text('methodology').notNull().default('default'),
    fuelContext: text('fuel_context').notNull().default('default'),
    evidenceId: uuid('evidence_id').references(() => sourceEvidence.id, {
      onDelete: 'set null',
    }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('vehicle_specs_version_attr_method_fuel_uq').on(
      t.versionId,
      t.attributeKey,
      t.methodology,
      t.fuelContext,
    ),
    check(
      'vehicle_specs_status_chk',
      sql`${t.status} IN ('verified', 'unknown', 'not_applicable', 'conflict', 'stale')`,
    ),
    index('vehicle_specs_version_group_idx').on(t.versionId, t.attributeGroup),
  ],
);

export const vehicleEquipment = pgTable(
  'vehicle_equipment',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    versionId: uuid('version_id')
      .notNull()
      .references(() => vehicleVersions.id, { onDelete: 'cascade' }),
    equipmentKey: text('equipment_key').notNull(),
    equipmentGroup: text('equipment_group').notNull(),
    label: text('label').notNull(),
    status: text('status').notNull(),
    evidenceId: uuid('evidence_id').references(() => sourceEvidence.id, {
      onDelete: 'set null',
    }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('vehicle_equipment_version_key_uq').on(t.versionId, t.equipmentKey),
    check(
      'vehicle_equipment_status_chk',
      sql`${t.status} IN ('standard', 'optional', 'absent', 'unknown', 'not_applicable', 'conflict')`,
    ),
    index('vehicle_equipment_version_group_idx').on(t.versionId, t.equipmentGroup),
  ],
);

export const fuelConsumption = pgTable(
  'fuel_consumption',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    versionId: uuid('version_id')
      .notNull()
      .references(() => vehicleVersions.id, { onDelete: 'cascade' }),
    fuelType: text('fuel_type').notNull(),
    cycle: text('cycle').notNull(),
    consumptionValue: numeric('consumption_value', { precision: 8, scale: 3 }),
    unit: text('unit').notNull(),
    methodology: text('methodology').notNull(),
    status: text('status').notNull(),
    evidenceId: uuid('evidence_id').references(() => sourceEvidence.id, {
      onDelete: 'set null',
    }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('fuel_consumption_version_fuel_cycle_method_uq').on(
      t.versionId,
      t.fuelType,
      t.cycle,
      t.methodology,
    ),
    check('fuel_consumption_unit_chk', sql`${t.unit} IN ('km/l', 'kWh/100km')`),
    check('fuel_consumption_cycle_chk', sql`${t.cycle} IN ('urban', 'highway', 'combined')`),
    check(
      'fuel_consumption_status_chk',
      sql`${t.status} IN ('verified', 'unknown', 'not_applicable', 'conflict', 'stale')`,
    ),
    check(
      'fuel_consumption_positive_chk',
      sql`${t.consumptionValue} IS NULL OR ${t.consumptionValue} > 0`,
    ),
  ],
);

export const vehicleAssets = pgTable(
  'vehicle_assets',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    versionId: uuid('version_id').references(() => vehicleVersions.id, {
      onDelete: 'cascade',
    }),
    generationId: uuid('generation_id').references(() => vehicleGenerations.id, {
      onDelete: 'cascade',
    }),
    assetType: text('asset_type').notNull(),
    storageKey: text('storage_key').notNull(),
    url: text('url').notNull(),
    licenseId: text('license_id').notNull(),
    authorAttribution: text('author_attribution'),
    checksumSha256: char('checksum_sha256', { length: 64 }).notNull(),
    variants: jsonb('variants'),
    status: text('status').notNull().default('active'),
    evidenceId: uuid('evidence_id').references(() => sourceEvidence.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check(
      'vehicle_assets_target_chk',
      sql`${t.versionId} IS NOT NULL OR ${t.generationId} IS NOT NULL`,
    ),
    check(
      'vehicle_assets_type_chk',
      sql`${t.assetType} IN ('photo', '3d_glb', 'diagram', 'brochure')`,
    ),
    unique('vehicle_assets_storage_checksum_uq').on(t.storageKey, t.checksumSha256),
    index('vehicle_assets_version_idx').on(t.versionId),
    index('vehicle_assets_generation_idx').on(t.generationId),
  ],
);

// ============================================================================
// 3. FIPE Market Data (ADR-0001 D3: Neon Free Hot Window + Explicit is_zero_km)
// ============================================================================

export const fipeCodes = pgTable(
  'fipe_codes',
  {
    fipeCode: varchar('fipe_code', { length: 16 }).primaryKey(),
    vehicleCategory: text('vehicle_category').notNull(),
    manufacturerName: text('manufacturer_name').notNull(),
    modelName: text('model_name').notNull(),
    aliases: text('aliases')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check(
      'fipe_codes_category_chk',
      sql`${t.vehicleCategory} IN ('cars', 'motorcycles', 'trucks')`,
    ),
    index('fipe_codes_manufacturer_model_idx').on(t.manufacturerName, t.modelName),
  ],
);

export const fipeVersionLinks = pgTable(
  'fipe_version_links',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    fipeCode: varchar('fipe_code', { length: 16 })
      .notNull()
      .references(() => fipeCodes.fipeCode, { onDelete: 'cascade' }),
    isZeroKm: boolean('is_zero_km').notNull().default(false),
    modelYear: smallint('model_year'),
    fuelCode: text('fuel_code').notNull(),
    versionId: uuid('version_id')
      .notNull()
      .references(() => vehicleVersions.id, { onDelete: 'cascade' }),
    confidence: numeric('confidence', { precision: 4, scale: 3 }).notNull(),
    matchStatus: text('match_status').notNull(),
    evidenceId: uuid('evidence_id').references(() => sourceEvidence.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('fipe_version_links_identity_uq')
      .on(t.fipeCode, t.isZeroKm, t.modelYear, t.fuelCode, t.versionId)
      .nullsNotDistinct(),
    check(
      'fipe_version_links_zero_km_year_chk',
      sql`(${t.isZeroKm} = true AND ${t.modelYear} IS NULL) OR (${t.isZeroKm} = false AND ${t.modelYear} BETWEEN 1950 AND 2100)`,
    ),
    check(
      'fipe_version_links_confidence_chk',
      sql`${t.confidence} >= 0 AND ${t.confidence} <= 1`,
    ),
    check(
      'fipe_version_links_status_chk',
      sql`${t.matchStatus} IN ('verified', 'candidate', 'rejected')`,
    ),
    index('fipe_version_links_version_idx').on(t.versionId),
  ],
);

/**
 * Compact hot-window FIPE monthly price table (36-60 months on Neon Free per ADR-0001 D3).
 * Uses bigserial PK + NULLS NOT DISTINCT composite unique constraint for zero-km safety
 * without fragile sentinel years (e.g. 32000).
 */
export const fipePrices = pgTable(
  'fipe_prices',
  {
    id: bigserial('id', { mode: 'bigint' }).primaryKey(),
    fipeCode: varchar('fipe_code', { length: 16 })
      .notNull()
      .references(() => fipeCodes.fipeCode, { onDelete: 'cascade' }),
    isZeroKm: boolean('is_zero_km').notNull().default(false),
    modelYear: smallint('model_year'),
    fuelCode: text('fuel_code').notNull(),
    referenceMonth: char('reference_month', { length: 7 }).notNull(),
    currency: char('currency', { length: 3 }).notNull().default('BRL'),
    priceCents: bigint('price_cents', { mode: 'bigint' }).notNull(),
    importRunId: uuid('import_run_id').references(() => dataImports.id, {
      onDelete: 'set null',
    }),
  },
  (t) => [
    unique('fipe_prices_identity_month_uq')
      .on(t.fipeCode, t.isZeroKm, t.modelYear, t.fuelCode, t.referenceMonth)
      .nullsNotDistinct(),
    check('fipe_prices_positive_chk', sql`${t.priceCents} > 0`),
    check('fipe_prices_currency_chk', sql`${t.currency} = 'BRL'`),
    check(
      'fipe_prices_ref_month_chk',
      sql`${t.referenceMonth} ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'`,
    ),
    check(
      'fipe_prices_zero_km_year_chk',
      sql`(${t.isZeroKm} = true AND ${t.modelYear} IS NULL) OR (${t.isZeroKm} = false AND ${t.modelYear} BETWEEN 1950 AND 2100)`,
    ),
    index('fipe_prices_ref_month_code_idx').on(t.referenceMonth, t.fipeCode),
  ],
);

/**
 * Latest-month materialized snapshot for sub-50ms market rankings without scanning full history.
 */
export const fipeCurrentSnapshots = pgTable(
  'fipe_current_snapshots',
  {
    id: bigserial('id', { mode: 'bigint' }).primaryKey(),
    fipeCode: varchar('fipe_code', { length: 16 })
      .notNull()
      .references(() => fipeCodes.fipeCode, { onDelete: 'cascade' }),
    isZeroKm: boolean('is_zero_km').notNull().default(false),
    modelYear: smallint('model_year'),
    fuelCode: text('fuel_code').notNull(),
    referenceMonth: char('reference_month', { length: 7 }).notNull(),
    priceCents: bigint('price_cents', { mode: 'bigint' }).notNull(),
    momVariationPct: numeric('mom_variation_pct', { precision: 8, scale: 4 }),
    yoy12mVariationPct: numeric('yoy_12m_variation_pct', { precision: 8, scale: 4 }),
    variation36mPct: numeric('variation_36m_pct', { precision: 8, scale: 4 }),
    versionId: uuid('version_id').references(() => vehicleVersions.id, {
      onDelete: 'set null',
    }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('fipe_current_snapshots_identity_uq')
      .on(t.fipeCode, t.isZeroKm, t.modelYear, t.fuelCode)
      .nullsNotDistinct(),
    check('fipe_current_snapshots_price_chk', sql`${t.priceCents} > 0`),
    check(
      'fipe_current_snapshots_ref_month_chk',
      sql`${t.referenceMonth} ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'`,
    ),
    check(
      'fipe_current_snapshots_zero_km_year_chk',
      sql`(${t.isZeroKm} = true AND ${t.modelYear} IS NULL) OR (${t.isZeroKm} = false AND ${t.modelYear} BETWEEN 1950 AND 2100)`,
    ),
    index('fipe_current_snapshots_price_rank_idx').on(t.referenceMonth, t.priceCents),
    index('fipe_current_snapshots_yoy_rank_idx').on(t.referenceMonth, t.yoy12mVariationPct),
    index('fipe_current_snapshots_version_idx').on(t.versionId),
  ],
);

// ============================================================================
// 4. Identity & Sessions (Auth.js Compatible)
// ============================================================================

export const users = pgTable(
  'users',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    name: text('name'),
    email: text('email').notNull().unique(),
    emailVerified: timestamp('email_verified', { withTimezone: true }),
    image: text('image'),
    role: text('role').notNull().default('user'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [check('users_role_chk', sql`${t.role} IN ('user', 'curator', 'admin')`)],
);

export const accounts = pgTable(
  'accounts',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    type: text('type').notNull(),
    provider: text('provider').notNull(),
    providerAccountId: text('provider_account_id').notNull(),
    refreshToken: text('refresh_token'),
    accessToken: text('access_token'),
    expiresAt: integer('expires_at'),
    tokenType: text('token_type'),
    scope: text('scope'),
    idToken: text('id_token'),
    sessionState: text('session_state'),
  },
  (t) => [
    primaryKey({ columns: [t.provider, t.providerAccountId] }),
    index('accounts_user_idx').on(t.userId),
  ],
);

export const sessions = pgTable(
  'sessions',
  {
    sessionToken: text('session_token').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    expires: timestamp('expires', { withTimezone: true }).notNull(),
  },
  (t) => [index('sessions_user_idx').on(t.userId)],
);

export const verificationTokens = pgTable(
  'verification_tokens',
  {
    identifier: text('identifier').notNull(),
    token: text('token').notNull(),
    expires: timestamp('expires', { withTimezone: true }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.identifier, t.token] })],
);

// ============================================================================
// 5. User Workspace: Favorites, Comparisons & Saved Simulations
// ============================================================================

export const favorites = pgTable(
  'favorites',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    versionId: uuid('version_id')
      .notNull()
      .references(() => vehicleVersions.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('favorites_owner_version_uq').on(t.ownerId, t.versionId)],
);

export const comparisons = pgTable(
  'comparisons',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    title: text('title'),
    versionIds: uuid('version_ids').array().notNull(),
    onlyDifferences: boolean('only_differences').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check(
      'comparisons_version_count_chk',
      sql`cardinality(${t.versionIds}) BETWEEN 2 AND 4`,
    ),
    index('comparisons_owner_created_idx').on(t.ownerId, t.createdAt),
  ],
);

export const savedSimulations = pgTable(
  'saved_simulations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    simulationType: text('simulation_type').notNull(),
    formulaVersion: text('formula_version').notNull(),
    title: text('title'),
    versionId: uuid('version_id').references(() => vehicleVersions.id, {
      onDelete: 'set null',
    }),
    assumptionsSnapshot: jsonb('assumptions_snapshot').notNull(),
    resultSummarySnapshot: jsonb('result_summary_snapshot').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check(
      'saved_simulations_type_chk',
      sql`${t.simulationType} IN ('finance', 'amortization', 'consortium', 'fuel', 'ownership', 'depreciation')`,
    ),
    index('saved_simulations_owner_type_idx').on(t.ownerId, t.simulationType, t.createdAt),
  ],
);

// ============================================================================
// 6. Personal Garage (Owner-Scoped, Exact Monetary BigInt Centavos)
// ============================================================================

export const garageVehicles = pgTable(
  'garage_vehicles',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    versionId: uuid('version_id').references(() => vehicleVersions.id, {
      onDelete: 'set null',
    }),
    fipeCode: varchar('fipe_code', { length: 16 }).references(() => fipeCodes.fipeCode, {
      onDelete: 'set null',
    }),
    nickname: text('nickname').notNull(),
    modelYear: smallint('model_year'),
    purchaseDate: date('purchase_date'),
    purchasePriceCents: bigint('purchase_price_cents', { mode: 'bigint' }),
    currentOdometerKm: integer('current_odometer_km'),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check(
      'garage_vehicles_nonneg_chk',
      sql`(${t.purchasePriceCents} IS NULL OR ${t.purchasePriceCents} >= 0) AND (${t.currentOdometerKm} IS NULL OR ${t.currentOdometerKm} >= 0)`,
    ),
    index('garage_vehicles_owner_idx').on(t.ownerId),
  ],
);

export const garageServices = pgTable(
  'garage_services',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    garageVehicleId: uuid('garage_vehicle_id')
      .notNull()
      .references(() => garageVehicles.id, { onDelete: 'cascade' }),
    serviceDate: date('service_date').notNull(),
    odometerKm: integer('odometer_km'),
    category: text('category').notNull(),
    description: text('description').notNull(),
    costCents: bigint('cost_cents', { mode: 'bigint' }).notNull(),
    nextServiceDate: date('next_service_date'),
    nextServiceKm: integer('next_service_km'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check(
      'garage_services_nonneg_chk',
      sql`${t.costCents} >= 0 AND (${t.odometerKm} IS NULL OR ${t.odometerKm} >= 0) AND (${t.nextServiceKm} IS NULL OR ${t.nextServiceKm} >= 0)`,
    ),
    index('garage_services_owner_vehicle_date_idx').on(
      t.ownerId,
      t.garageVehicleId,
      t.serviceDate,
    ),
  ],
);

export const garageExpenses = pgTable(
  'garage_expenses',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    garageVehicleId: uuid('garage_vehicle_id')
      .notNull()
      .references(() => garageVehicles.id, { onDelete: 'cascade' }),
    expenseDate: date('expense_date').notNull(),
    category: text('category').notNull(),
    description: text('description'),
    amountCents: bigint('amount_cents', { mode: 'bigint' }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('garage_expenses_amount_chk', sql`${t.amountCents} >= 0`),
    check(
      'garage_expenses_category_chk',
      sql`${t.category} IN ('insurance', 'ipva', 'licensing', 'parking', 'toll', 'fine', 'wash', 'other')`,
    ),
    index('garage_expenses_owner_vehicle_date_idx').on(
      t.ownerId,
      t.garageVehicleId,
      t.expenseDate,
    ),
  ],
);

export const garageRefuels = pgTable(
  'garage_refuels',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    garageVehicleId: uuid('garage_vehicle_id')
      .notNull()
      .references(() => garageVehicles.id, { onDelete: 'cascade' }),
    refuelDate: date('refuel_date').notNull(),
    odometerKm: integer('odometer_km').notNull(),
    fuelType: text('fuel_type').notNull(),
    quantity: numeric('quantity', { precision: 10, scale: 3 }).notNull(),
    quantityUnit: text('quantity_unit').notNull().default('L'),
    unitPriceCents: bigint('unit_price_cents', { mode: 'bigint' }).notNull(),
    totalCostCents: bigint('total_cost_cents', { mode: 'bigint' }).notNull(),
    fullTank: boolean('full_tank').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check(
      'garage_refuels_positive_chk',
      sql`${t.odometerKm} >= 0 AND ${t.quantity} > 0 AND ${t.unitPriceCents} > 0 AND ${t.totalCostCents} > 0`,
    ),
    check('garage_refuels_unit_chk', sql`${t.quantityUnit} IN ('L', 'kWh')`),
    index('garage_refuels_owner_vehicle_date_idx').on(
      t.ownerId,
      t.garageVehicleId,
      t.refuelDate,
    ),
  ],
);

export const garageOdometer = pgTable(
  'garage_odometer',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    garageVehicleId: uuid('garage_vehicle_id')
      .notNull()
      .references(() => garageVehicles.id, { onDelete: 'cascade' }),
    recordedDate: date('recorded_date').notNull(),
    odometerKm: integer('odometer_km').notNull(),
    source: text('source').notNull().default('manual'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('garage_odometer_nonneg_chk', sql`${t.odometerKm} >= 0`),
    check(
      'garage_odometer_source_chk',
      sql`${t.source} IN ('manual', 'service', 'refuel', 'inspection')`,
    ),
    index('garage_odometer_owner_vehicle_date_idx').on(
      t.ownerId,
      t.garageVehicleId,
      t.recordedDate,
    ),
  ],
);

export const dbSchema = {
  dataSources,
  dataImports,
  sourceEvidence,
  manufacturers,
  vehicleModels,
  vehicleGenerations,
  engines,
  transmissions,
  vehicleVersions,
  vehicleSpecs,
  vehicleEquipment,
  fuelConsumption,
  vehicleAssets,
  fipeCodes,
  fipeVersionLinks,
  fipePrices,
  fipeCurrentSnapshots,
  users,
  accounts,
  sessions,
  verificationTokens,
  favorites,
  comparisons,
  savedSimulations,
  garageVehicles,
  garageServices,
  garageExpenses,
  garageRefuels,
  garageOdometer,
};

export type DbSchema = typeof dbSchema;
