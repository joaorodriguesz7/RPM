CREATE TABLE "accounts" (
	"user_id" uuid NOT NULL,
	"type" text NOT NULL,
	"provider" text NOT NULL,
	"provider_account_id" text NOT NULL,
	"refresh_token" text,
	"access_token" text,
	"expires_at" integer,
	"token_type" text,
	"scope" text,
	"id_token" text,
	"session_state" text,
	CONSTRAINT "accounts_provider_provider_account_id_pk" PRIMARY KEY("provider","provider_account_id")
);
--> statement-breakpoint
CREATE TABLE "comparisons" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" uuid NOT NULL,
	"title" text,
	"version_ids" uuid[] NOT NULL,
	"only_differences" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "comparisons_version_count_chk" CHECK (cardinality("comparisons"."version_ids") BETWEEN 2 AND 4)
);
--> statement-breakpoint
CREATE TABLE "data_imports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source_id" text NOT NULL,
	"parser_version" text NOT NULL,
	"status" text NOT NULL,
	"reference_period" text,
	"records_processed" integer DEFAULT 0 NOT NULL,
	"records_inserted" integer DEFAULT 0 NOT NULL,
	"records_updated" integer DEFAULT 0 NOT NULL,
	"records_rejected" integer DEFAULT 0 NOT NULL,
	"coverage_report" jsonb,
	"error_summary" text,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	CONSTRAINT "data_imports_status_chk" CHECK ("data_imports"."status" IN ('running', 'succeeded', 'failed', 'rolled_back')),
	CONSTRAINT "data_imports_counts_nonneg_chk" CHECK ("data_imports"."records_processed" >= 0 AND "data_imports"."records_inserted" >= 0 AND "data_imports"."records_updated" >= 0 AND "data_imports"."records_rejected" >= 0)
);
--> statement-breakpoint
CREATE TABLE "data_sources" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"source_tier" text NOT NULL,
	"base_url" text NOT NULL,
	"license_id" text NOT NULL,
	"terms_url" text,
	"attribution_text" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "data_sources_tier_chk" CHECK ("data_sources"."source_tier" IN ('primary', 'intermediary', 'derived', 'user_assumption'))
);
--> statement-breakpoint
CREATE TABLE "engines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"manufacturer_id" uuid,
	"code" text NOT NULL,
	"aspiration" text,
	"displacement_cc" integer,
	"cylinders" smallint,
	"fuel_type" text NOT NULL,
	"power_cv" numeric(8, 2),
	"power_fuel_context" text,
	"torque_nm" numeric(8, 2),
	"torque_fuel_context" text,
	"evidence_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "engines_code_fuel_uq" UNIQUE("code","fuel_type"),
	CONSTRAINT "engines_fuel_type_chk" CHECK ("engines"."fuel_type" IN ('gasoline', 'ethanol', 'flex', 'diesel', 'electric', 'hybrid')),
	CONSTRAINT "engines_positive_metrics_chk" CHECK (("engines"."displacement_cc" IS NULL OR "engines"."displacement_cc" >= 0) AND ("engines"."cylinders" IS NULL OR "engines"."cylinders" > 0) AND ("engines"."power_cv" IS NULL OR "engines"."power_cv" > 0) AND ("engines"."torque_nm" IS NULL OR "engines"."torque_nm" > 0))
);
--> statement-breakpoint
CREATE TABLE "favorites" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" uuid NOT NULL,
	"version_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "fipe_codes" (
	"fipe_code" varchar(16) PRIMARY KEY NOT NULL,
	"vehicle_category" text NOT NULL,
	"manufacturer_name" text NOT NULL,
	"model_name" text NOT NULL,
	"aliases" text[] DEFAULT '{}'::text[] NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "fipe_codes_category_chk" CHECK ("fipe_codes"."vehicle_category" IN ('cars', 'motorcycles', 'trucks'))
);
--> statement-breakpoint
CREATE TABLE "fipe_current_snapshots" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"fipe_code" varchar(16) NOT NULL,
	"is_zero_km" boolean DEFAULT false NOT NULL,
	"model_year" smallint,
	"fuel_code" text NOT NULL,
	"reference_month" char(7) NOT NULL,
	"price_cents" bigint NOT NULL,
	"mom_variation_pct" numeric(8, 4),
	"yoy_12m_variation_pct" numeric(8, 4),
	"variation_36m_pct" numeric(8, 4),
	"version_id" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "fipe_current_snapshots_identity_uq" UNIQUE NULLS NOT DISTINCT("fipe_code","is_zero_km","model_year","fuel_code"),
	CONSTRAINT "fipe_current_snapshots_price_chk" CHECK ("fipe_current_snapshots"."price_cents" > 0),
	CONSTRAINT "fipe_current_snapshots_ref_month_chk" CHECK ("fipe_current_snapshots"."reference_month" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
	CONSTRAINT "fipe_current_snapshots_zero_km_year_chk" CHECK (("fipe_current_snapshots"."is_zero_km" = true AND "fipe_current_snapshots"."model_year" IS NULL) OR ("fipe_current_snapshots"."is_zero_km" = false AND "fipe_current_snapshots"."model_year" BETWEEN 1950 AND 2100))
);
--> statement-breakpoint
CREATE TABLE "fipe_prices" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"fipe_code" varchar(16) NOT NULL,
	"is_zero_km" boolean DEFAULT false NOT NULL,
	"model_year" smallint,
	"fuel_code" text NOT NULL,
	"reference_month" char(7) NOT NULL,
	"currency" char(3) DEFAULT 'BRL' NOT NULL,
	"price_cents" bigint NOT NULL,
	"import_run_id" uuid,
	CONSTRAINT "fipe_prices_identity_month_uq" UNIQUE NULLS NOT DISTINCT("fipe_code","is_zero_km","model_year","fuel_code","reference_month"),
	CONSTRAINT "fipe_prices_positive_chk" CHECK ("fipe_prices"."price_cents" > 0),
	CONSTRAINT "fipe_prices_currency_chk" CHECK ("fipe_prices"."currency" = 'BRL'),
	CONSTRAINT "fipe_prices_ref_month_chk" CHECK ("fipe_prices"."reference_month" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
	CONSTRAINT "fipe_prices_zero_km_year_chk" CHECK (("fipe_prices"."is_zero_km" = true AND "fipe_prices"."model_year" IS NULL) OR ("fipe_prices"."is_zero_km" = false AND "fipe_prices"."model_year" BETWEEN 1950 AND 2100))
);
--> statement-breakpoint
CREATE TABLE "fipe_version_links" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"fipe_code" varchar(16) NOT NULL,
	"is_zero_km" boolean DEFAULT false NOT NULL,
	"model_year" smallint,
	"fuel_code" text NOT NULL,
	"version_id" uuid NOT NULL,
	"confidence" numeric(4, 3) NOT NULL,
	"match_status" text NOT NULL,
	"evidence_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "fipe_version_links_identity_uq" UNIQUE NULLS NOT DISTINCT("fipe_code","is_zero_km","model_year","fuel_code","version_id"),
	CONSTRAINT "fipe_version_links_zero_km_year_chk" CHECK (("fipe_version_links"."is_zero_km" = true AND "fipe_version_links"."model_year" IS NULL) OR ("fipe_version_links"."is_zero_km" = false AND "fipe_version_links"."model_year" BETWEEN 1950 AND 2100)),
	CONSTRAINT "fipe_version_links_confidence_chk" CHECK ("fipe_version_links"."confidence" >= 0 AND "fipe_version_links"."confidence" <= 1),
	CONSTRAINT "fipe_version_links_status_chk" CHECK ("fipe_version_links"."match_status" IN ('verified', 'candidate', 'rejected'))
);
--> statement-breakpoint
CREATE TABLE "fuel_consumption" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"version_id" uuid NOT NULL,
	"fuel_type" text NOT NULL,
	"cycle" text NOT NULL,
	"consumption_value" numeric(8, 3),
	"unit" text NOT NULL,
	"methodology" text NOT NULL,
	"status" text NOT NULL,
	"evidence_id" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "fuel_consumption_version_fuel_cycle_method_uq" UNIQUE("version_id","fuel_type","cycle","methodology"),
	CONSTRAINT "fuel_consumption_unit_chk" CHECK ("fuel_consumption"."unit" IN ('km/l', 'kWh/100km')),
	CONSTRAINT "fuel_consumption_cycle_chk" CHECK ("fuel_consumption"."cycle" IN ('urban', 'highway', 'combined')),
	CONSTRAINT "fuel_consumption_status_chk" CHECK ("fuel_consumption"."status" IN ('verified', 'unknown', 'not_applicable', 'conflict', 'stale')),
	CONSTRAINT "fuel_consumption_positive_chk" CHECK ("fuel_consumption"."consumption_value" IS NULL OR "fuel_consumption"."consumption_value" > 0)
);
--> statement-breakpoint
CREATE TABLE "garage_expenses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" uuid NOT NULL,
	"garage_vehicle_id" uuid NOT NULL,
	"expense_date" date NOT NULL,
	"category" text NOT NULL,
	"description" text,
	"amount_cents" bigint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "garage_expenses_amount_chk" CHECK ("garage_expenses"."amount_cents" >= 0),
	CONSTRAINT "garage_expenses_category_chk" CHECK ("garage_expenses"."category" IN ('insurance', 'ipva', 'licensing', 'parking', 'toll', 'fine', 'wash', 'other'))
);
--> statement-breakpoint
CREATE TABLE "garage_odometer" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" uuid NOT NULL,
	"garage_vehicle_id" uuid NOT NULL,
	"recorded_date" date NOT NULL,
	"odometer_km" integer NOT NULL,
	"source" text DEFAULT 'manual' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "garage_odometer_nonneg_chk" CHECK ("garage_odometer"."odometer_km" >= 0),
	CONSTRAINT "garage_odometer_source_chk" CHECK ("garage_odometer"."source" IN ('manual', 'service', 'refuel', 'inspection'))
);
--> statement-breakpoint
CREATE TABLE "garage_refuels" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" uuid NOT NULL,
	"garage_vehicle_id" uuid NOT NULL,
	"refuel_date" date NOT NULL,
	"odometer_km" integer NOT NULL,
	"fuel_type" text NOT NULL,
	"quantity" numeric(10, 3) NOT NULL,
	"quantity_unit" text DEFAULT 'L' NOT NULL,
	"unit_price_cents" bigint NOT NULL,
	"total_cost_cents" bigint NOT NULL,
	"full_tank" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "garage_refuels_positive_chk" CHECK ("garage_refuels"."odometer_km" >= 0 AND "garage_refuels"."quantity" > 0 AND "garage_refuels"."unit_price_cents" > 0 AND "garage_refuels"."total_cost_cents" > 0),
	CONSTRAINT "garage_refuels_unit_chk" CHECK ("garage_refuels"."quantity_unit" IN ('L', 'kWh'))
);
--> statement-breakpoint
CREATE TABLE "garage_services" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" uuid NOT NULL,
	"garage_vehicle_id" uuid NOT NULL,
	"service_date" date NOT NULL,
	"odometer_km" integer,
	"category" text NOT NULL,
	"description" text NOT NULL,
	"cost_cents" bigint NOT NULL,
	"next_service_date" date,
	"next_service_km" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "garage_services_nonneg_chk" CHECK ("garage_services"."cost_cents" >= 0 AND ("garage_services"."odometer_km" IS NULL OR "garage_services"."odometer_km" >= 0) AND ("garage_services"."next_service_km" IS NULL OR "garage_services"."next_service_km" >= 0))
);
--> statement-breakpoint
CREATE TABLE "garage_vehicles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" uuid NOT NULL,
	"version_id" uuid,
	"fipe_code" varchar(16),
	"nickname" text NOT NULL,
	"model_year" smallint,
	"purchase_date" date,
	"purchase_price_cents" bigint,
	"current_odometer_km" integer,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "garage_vehicles_nonneg_chk" CHECK (("garage_vehicles"."purchase_price_cents" IS NULL OR "garage_vehicles"."purchase_price_cents" >= 0) AND ("garage_vehicles"."current_odometer_km" IS NULL OR "garage_vehicles"."current_odometer_km" >= 0))
);
--> statement-breakpoint
CREATE TABLE "manufacturers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"country_code" char(2),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "manufacturers_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "saved_simulations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" uuid NOT NULL,
	"simulation_type" text NOT NULL,
	"formula_version" text NOT NULL,
	"title" text,
	"version_id" uuid,
	"assumptions_snapshot" jsonb NOT NULL,
	"result_summary_snapshot" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "saved_simulations_type_chk" CHECK ("saved_simulations"."simulation_type" IN ('finance', 'amortization', 'consortium', 'fuel', 'ownership', 'depreciation'))
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"session_token" text PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"expires" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "source_evidence" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source_id" text NOT NULL,
	"original_source_id" text,
	"import_run_id" uuid,
	"url" text NOT NULL,
	"document_locator" text,
	"license_id" text NOT NULL,
	"retrieved_at" timestamp with time zone NOT NULL,
	"reference_period" text,
	"methodology" text,
	"market" text DEFAULT 'BR' NOT NULL,
	"content_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "source_evidence_idempotency_uq" UNIQUE("source_id","url","content_hash")
);
--> statement-breakpoint
CREATE TABLE "transmissions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL,
	"type" text NOT NULL,
	"gears" smallint,
	"drivetrain" text,
	"evidence_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "transmissions_code_unique" UNIQUE("code"),
	CONSTRAINT "transmissions_type_chk" CHECK ("transmissions"."type" IN ('manual', 'automatic', 'cvt', 'dct', 'automated', 'single_speed')),
	CONSTRAINT "transmissions_gears_chk" CHECK ("transmissions"."gears" IS NULL OR "transmissions"."gears" > 0)
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text,
	"email" text NOT NULL,
	"email_verified" timestamp with time zone,
	"image" text,
	"role" text DEFAULT 'user' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_email_unique" UNIQUE("email"),
	CONSTRAINT "users_role_chk" CHECK ("users"."role" IN ('user', 'curator', 'admin'))
);
--> statement-breakpoint
CREATE TABLE "vehicle_assets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"version_id" uuid,
	"generation_id" uuid,
	"asset_type" text NOT NULL,
	"storage_key" text NOT NULL,
	"url" text NOT NULL,
	"license_id" text NOT NULL,
	"author_attribution" text,
	"checksum_sha256" char(64) NOT NULL,
	"variants" jsonb,
	"status" text DEFAULT 'active' NOT NULL,
	"evidence_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "vehicle_assets_storage_checksum_uq" UNIQUE("storage_key","checksum_sha256"),
	CONSTRAINT "vehicle_assets_target_chk" CHECK ("vehicle_assets"."version_id" IS NOT NULL OR "vehicle_assets"."generation_id" IS NOT NULL),
	CONSTRAINT "vehicle_assets_type_chk" CHECK ("vehicle_assets"."asset_type" IN ('photo', '3d_glb', 'diagram', 'brochure'))
);
--> statement-breakpoint
CREATE TABLE "vehicle_equipment" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"version_id" uuid NOT NULL,
	"equipment_key" text NOT NULL,
	"equipment_group" text NOT NULL,
	"label" text NOT NULL,
	"status" text NOT NULL,
	"evidence_id" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "vehicle_equipment_version_key_uq" UNIQUE("version_id","equipment_key"),
	CONSTRAINT "vehicle_equipment_status_chk" CHECK ("vehicle_equipment"."status" IN ('standard', 'optional', 'absent', 'unknown', 'not_applicable', 'conflict'))
);
--> statement-breakpoint
CREATE TABLE "vehicle_generations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"model_id" uuid NOT NULL,
	"market" text DEFAULT 'BR' NOT NULL,
	"generation_code" text NOT NULL,
	"year_start" smallint NOT NULL,
	"year_end" smallint,
	"body_style" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "vehicle_generations_model_market_code_uq" UNIQUE("model_id","market","generation_code"),
	CONSTRAINT "vehicle_generations_years_chk" CHECK ("vehicle_generations"."year_start" BETWEEN 1950 AND 2100 AND ("vehicle_generations"."year_end" IS NULL OR "vehicle_generations"."year_end" >= "vehicle_generations"."year_start"))
);
--> statement-breakpoint
CREATE TABLE "vehicle_models" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"manufacturer_id" uuid NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"aliases" text[] DEFAULT '{}'::text[] NOT NULL,
	"segment" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "vehicle_models_manufacturer_slug_uq" UNIQUE("manufacturer_id","slug")
);
--> statement-breakpoint
CREATE TABLE "vehicle_specs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"version_id" uuid NOT NULL,
	"attribute_key" text NOT NULL,
	"attribute_group" text NOT NULL,
	"value_text" text,
	"value_numeric" numeric(14, 4),
	"unit" text,
	"status" text NOT NULL,
	"methodology" text DEFAULT 'default' NOT NULL,
	"fuel_context" text DEFAULT 'default' NOT NULL,
	"evidence_id" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "vehicle_specs_version_attr_method_fuel_uq" UNIQUE("version_id","attribute_key","methodology","fuel_context"),
	CONSTRAINT "vehicle_specs_status_chk" CHECK ("vehicle_specs"."status" IN ('verified', 'unknown', 'not_applicable', 'conflict', 'stale'))
);
--> statement-breakpoint
CREATE TABLE "vehicle_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"generation_id" uuid NOT NULL,
	"model_year" smallint NOT NULL,
	"name" text NOT NULL,
	"canonical_slug" text NOT NULL,
	"trim" text,
	"engine_id" uuid,
	"transmission_id" uuid,
	"fuel_type" text NOT NULL,
	"curb_weight_kg" integer,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "vehicle_versions_canonical_slug_unique" UNIQUE("canonical_slug"),
	CONSTRAINT "vehicle_versions_identity_uq" UNIQUE("generation_id","model_year","name","fuel_type"),
	CONSTRAINT "vehicle_versions_year_chk" CHECK ("vehicle_versions"."model_year" BETWEEN 1950 AND 2100),
	CONSTRAINT "vehicle_versions_fuel_chk" CHECK ("vehicle_versions"."fuel_type" IN ('gasoline', 'ethanol', 'flex', 'diesel', 'electric', 'hybrid')),
	CONSTRAINT "vehicle_versions_weight_chk" CHECK ("vehicle_versions"."curb_weight_kg" IS NULL OR "vehicle_versions"."curb_weight_kg" > 0)
);
--> statement-breakpoint
CREATE TABLE "verification_tokens" (
	"identifier" text NOT NULL,
	"token" text NOT NULL,
	"expires" timestamp with time zone NOT NULL,
	CONSTRAINT "verification_tokens_identifier_token_pk" PRIMARY KEY("identifier","token")
);
--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "comparisons" ADD CONSTRAINT "comparisons_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "data_imports" ADD CONSTRAINT "data_imports_source_id_data_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."data_sources"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "engines" ADD CONSTRAINT "engines_manufacturer_id_manufacturers_id_fk" FOREIGN KEY ("manufacturer_id") REFERENCES "public"."manufacturers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "engines" ADD CONSTRAINT "engines_evidence_id_source_evidence_id_fk" FOREIGN KEY ("evidence_id") REFERENCES "public"."source_evidence"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "favorites" ADD CONSTRAINT "favorites_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "favorites" ADD CONSTRAINT "favorites_version_id_vehicle_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."vehicle_versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fipe_current_snapshots" ADD CONSTRAINT "fipe_current_snapshots_fipe_code_fipe_codes_fipe_code_fk" FOREIGN KEY ("fipe_code") REFERENCES "public"."fipe_codes"("fipe_code") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fipe_current_snapshots" ADD CONSTRAINT "fipe_current_snapshots_version_id_vehicle_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."vehicle_versions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fipe_prices" ADD CONSTRAINT "fipe_prices_fipe_code_fipe_codes_fipe_code_fk" FOREIGN KEY ("fipe_code") REFERENCES "public"."fipe_codes"("fipe_code") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fipe_prices" ADD CONSTRAINT "fipe_prices_import_run_id_data_imports_id_fk" FOREIGN KEY ("import_run_id") REFERENCES "public"."data_imports"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fipe_version_links" ADD CONSTRAINT "fipe_version_links_fipe_code_fipe_codes_fipe_code_fk" FOREIGN KEY ("fipe_code") REFERENCES "public"."fipe_codes"("fipe_code") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fipe_version_links" ADD CONSTRAINT "fipe_version_links_version_id_vehicle_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."vehicle_versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fipe_version_links" ADD CONSTRAINT "fipe_version_links_evidence_id_source_evidence_id_fk" FOREIGN KEY ("evidence_id") REFERENCES "public"."source_evidence"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fuel_consumption" ADD CONSTRAINT "fuel_consumption_version_id_vehicle_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."vehicle_versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fuel_consumption" ADD CONSTRAINT "fuel_consumption_evidence_id_source_evidence_id_fk" FOREIGN KEY ("evidence_id") REFERENCES "public"."source_evidence"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "garage_expenses" ADD CONSTRAINT "garage_expenses_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "garage_expenses" ADD CONSTRAINT "garage_expenses_garage_vehicle_id_garage_vehicles_id_fk" FOREIGN KEY ("garage_vehicle_id") REFERENCES "public"."garage_vehicles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "garage_odometer" ADD CONSTRAINT "garage_odometer_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "garage_odometer" ADD CONSTRAINT "garage_odometer_garage_vehicle_id_garage_vehicles_id_fk" FOREIGN KEY ("garage_vehicle_id") REFERENCES "public"."garage_vehicles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "garage_refuels" ADD CONSTRAINT "garage_refuels_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "garage_refuels" ADD CONSTRAINT "garage_refuels_garage_vehicle_id_garage_vehicles_id_fk" FOREIGN KEY ("garage_vehicle_id") REFERENCES "public"."garage_vehicles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "garage_services" ADD CONSTRAINT "garage_services_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "garage_services" ADD CONSTRAINT "garage_services_garage_vehicle_id_garage_vehicles_id_fk" FOREIGN KEY ("garage_vehicle_id") REFERENCES "public"."garage_vehicles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "garage_vehicles" ADD CONSTRAINT "garage_vehicles_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "garage_vehicles" ADD CONSTRAINT "garage_vehicles_version_id_vehicle_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."vehicle_versions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "garage_vehicles" ADD CONSTRAINT "garage_vehicles_fipe_code_fipe_codes_fipe_code_fk" FOREIGN KEY ("fipe_code") REFERENCES "public"."fipe_codes"("fipe_code") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "saved_simulations" ADD CONSTRAINT "saved_simulations_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "saved_simulations" ADD CONSTRAINT "saved_simulations_version_id_vehicle_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."vehicle_versions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "source_evidence" ADD CONSTRAINT "source_evidence_source_id_data_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."data_sources"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "source_evidence" ADD CONSTRAINT "source_evidence_original_source_id_data_sources_id_fk" FOREIGN KEY ("original_source_id") REFERENCES "public"."data_sources"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "source_evidence" ADD CONSTRAINT "source_evidence_import_run_id_data_imports_id_fk" FOREIGN KEY ("import_run_id") REFERENCES "public"."data_imports"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transmissions" ADD CONSTRAINT "transmissions_evidence_id_source_evidence_id_fk" FOREIGN KEY ("evidence_id") REFERENCES "public"."source_evidence"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vehicle_assets" ADD CONSTRAINT "vehicle_assets_version_id_vehicle_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."vehicle_versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vehicle_assets" ADD CONSTRAINT "vehicle_assets_generation_id_vehicle_generations_id_fk" FOREIGN KEY ("generation_id") REFERENCES "public"."vehicle_generations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vehicle_assets" ADD CONSTRAINT "vehicle_assets_evidence_id_source_evidence_id_fk" FOREIGN KEY ("evidence_id") REFERENCES "public"."source_evidence"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vehicle_equipment" ADD CONSTRAINT "vehicle_equipment_version_id_vehicle_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."vehicle_versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vehicle_equipment" ADD CONSTRAINT "vehicle_equipment_evidence_id_source_evidence_id_fk" FOREIGN KEY ("evidence_id") REFERENCES "public"."source_evidence"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vehicle_generations" ADD CONSTRAINT "vehicle_generations_model_id_vehicle_models_id_fk" FOREIGN KEY ("model_id") REFERENCES "public"."vehicle_models"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vehicle_models" ADD CONSTRAINT "vehicle_models_manufacturer_id_manufacturers_id_fk" FOREIGN KEY ("manufacturer_id") REFERENCES "public"."manufacturers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vehicle_specs" ADD CONSTRAINT "vehicle_specs_version_id_vehicle_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."vehicle_versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vehicle_specs" ADD CONSTRAINT "vehicle_specs_evidence_id_source_evidence_id_fk" FOREIGN KEY ("evidence_id") REFERENCES "public"."source_evidence"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vehicle_versions" ADD CONSTRAINT "vehicle_versions_generation_id_vehicle_generations_id_fk" FOREIGN KEY ("generation_id") REFERENCES "public"."vehicle_generations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vehicle_versions" ADD CONSTRAINT "vehicle_versions_engine_id_engines_id_fk" FOREIGN KEY ("engine_id") REFERENCES "public"."engines"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vehicle_versions" ADD CONSTRAINT "vehicle_versions_transmission_id_transmissions_id_fk" FOREIGN KEY ("transmission_id") REFERENCES "public"."transmissions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "accounts_user_idx" ON "accounts" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "comparisons_owner_created_idx" ON "comparisons" USING btree ("owner_id","created_at");--> statement-breakpoint
CREATE INDEX "data_imports_source_started_idx" ON "data_imports" USING btree ("source_id","started_at");--> statement-breakpoint
CREATE UNIQUE INDEX "favorites_owner_version_uq" ON "favorites" USING btree ("owner_id","version_id");--> statement-breakpoint
CREATE INDEX "fipe_codes_manufacturer_model_idx" ON "fipe_codes" USING btree ("manufacturer_name","model_name");--> statement-breakpoint
CREATE INDEX "fipe_current_snapshots_price_rank_idx" ON "fipe_current_snapshots" USING btree ("reference_month","price_cents");--> statement-breakpoint
CREATE INDEX "fipe_current_snapshots_yoy_rank_idx" ON "fipe_current_snapshots" USING btree ("reference_month","yoy_12m_variation_pct");--> statement-breakpoint
CREATE INDEX "fipe_current_snapshots_version_idx" ON "fipe_current_snapshots" USING btree ("version_id");--> statement-breakpoint
CREATE INDEX "fipe_prices_ref_month_code_idx" ON "fipe_prices" USING btree ("reference_month","fipe_code");--> statement-breakpoint
CREATE INDEX "fipe_version_links_version_idx" ON "fipe_version_links" USING btree ("version_id");--> statement-breakpoint
CREATE INDEX "garage_expenses_owner_vehicle_date_idx" ON "garage_expenses" USING btree ("owner_id","garage_vehicle_id","expense_date");--> statement-breakpoint
CREATE INDEX "garage_odometer_owner_vehicle_date_idx" ON "garage_odometer" USING btree ("owner_id","garage_vehicle_id","recorded_date");--> statement-breakpoint
CREATE INDEX "garage_refuels_owner_vehicle_date_idx" ON "garage_refuels" USING btree ("owner_id","garage_vehicle_id","refuel_date");--> statement-breakpoint
CREATE INDEX "garage_services_owner_vehicle_date_idx" ON "garage_services" USING btree ("owner_id","garage_vehicle_id","service_date");--> statement-breakpoint
CREATE INDEX "garage_vehicles_owner_idx" ON "garage_vehicles" USING btree ("owner_id");--> statement-breakpoint
CREATE INDEX "saved_simulations_owner_type_idx" ON "saved_simulations" USING btree ("owner_id","simulation_type","created_at");--> statement-breakpoint
CREATE INDEX "sessions_user_idx" ON "sessions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "source_evidence_import_idx" ON "source_evidence" USING btree ("import_run_id");--> statement-breakpoint
CREATE INDEX "vehicle_assets_version_idx" ON "vehicle_assets" USING btree ("version_id");--> statement-breakpoint
CREATE INDEX "vehicle_assets_generation_idx" ON "vehicle_assets" USING btree ("generation_id");--> statement-breakpoint
CREATE INDEX "vehicle_equipment_version_group_idx" ON "vehicle_equipment" USING btree ("version_id","equipment_group");--> statement-breakpoint
CREATE INDEX "vehicle_specs_version_group_idx" ON "vehicle_specs" USING btree ("version_id","attribute_group");--> statement-breakpoint
CREATE INDEX "vehicle_versions_fuel_idx" ON "vehicle_versions" USING btree ("fuel_type");