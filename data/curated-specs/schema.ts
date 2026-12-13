import { z } from 'zod';
import {
  DataStatusSchema,
  EquipmentStatusSchema,
  EvidenceSchema,
  PositiveDecimalStringSchema,
} from '@/shared/provenance';

/**
 * Layer 3 — Audited Curated Specs Schema (ADR-0003 D2).
 *
 * Non-negotiable governance rules:
 * 1. Every curated vehicle entry, engine/transmission block, spec item, equipment item,
 *    and safety record MUST attach primary verifiable Evidence (sourceTier = 'primary', HTTPS URL).
 * 2. Numeric measurements with `status: 'verified'` MUST be strictly positive canonical decimals
 *    (never 0 or fabricated estimates). Missing values MUST use `status: 'unknown' | 'not_applicable'`
 *    with `valueNumeric: null` and `valueText: null`.
 * 3. Zero prices or unattributed claims are rejected at parse time.
 */

export const PrimaryEvidenceSchema = EvidenceSchema.extend({
  sourceTier: z.literal('primary'),
  url: z
    .string()
    .url()
    .refine((u) => u.startsWith('https://'), 'URL de evidência primária deve utilizar HTTPS.'),
  documentLocator: z.string().min(1, 'documentLocator obrigatório para rastreabilidade auditável.'),
});

export type PrimaryEvidence = z.infer<typeof PrimaryEvidenceSchema>;

export const CuratedFuelTypeSchema = z.enum([
  'gasoline',
  'ethanol',
  'flex',
  'diesel',
  'electric',
  'hybrid',
  'plug_in_hybrid',
]);

export const CuratedSpecGroupSchema = z.enum([
  'motor',
  'desempenho',
  'consumo',
  'dimensoes',
  'seguranca',
  'custos',
]);

export const CuratedSpecItemSchema = z
  .strictObject({
    attributeKey: z.string().min(1).max(100),
    attributeGroup: CuratedSpecGroupSchema,
    valueText: z.string().min(1).max(240).nullable(),
    valueNumeric: PositiveDecimalStringSchema.nullable(),
    unit: z.string().min(1).max(32).nullable(),
    status: DataStatusSchema,
    methodology: z.string().min(1).max(160).default('ficha_tecnica_montadora'),
    fuelContext: z.string().min(1).max(64).default('default'),
    evidence: PrimaryEvidenceSchema,
  })
  .superRefine((item, ctx) => {
    if (item.status === 'verified' && item.valueText === null && item.valueNumeric === null) {
      ctx.addIssue({
        code: 'custom',
        path: ['valueNumeric'],
        message: 'Campo com status "verified" deve informar valueNumeric ou valueText.',
      });
    }
    if (
      (item.status === 'unknown' || item.status === 'not_applicable') &&
      (item.valueText !== null || item.valueNumeric !== null)
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['status'],
        message: 'Campos "unknown" ou "not_applicable" devem manter valueNumeric=null e valueText=null.',
      });
    }
    if (
      item.attributeGroup === 'custos' &&
      item.valueNumeric !== null &&
      Number(item.valueNumeric) <= 0
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['valueNumeric'],
        message: 'Preços/custos curados devem ser estritamente positivos (nunca zero).',
      });
    }
  });

export const CuratedEquipmentItemSchema = z.strictObject({
  equipmentKey: z.string().min(1).max(100),
  equipmentGroup: z.string().min(1).max(64),
  label: z.string().min(1).max(160),
  status: EquipmentStatusSchema,
  evidence: PrimaryEvidenceSchema,
});

export const CuratedEngineBlockSchema = z.strictObject({
  code: z.string().min(1).max(80),
  aspiration: z.string().min(1).max(40).nullable().optional(),
  displacementCc: z.number().int().nonnegative().max(12000).nullable().optional(),
  cylinders: z.number().int().positive().max(16).nullable().optional(),
  powerCv: PositiveDecimalStringSchema.nullable().optional(),
  powerFuelContext: z.string().min(1).max(40).nullable().optional(),
  torqueNm: PositiveDecimalStringSchema.nullable().optional(),
  torqueFuelContext: z.string().min(1).max(40).nullable().optional(),
  evidence: PrimaryEvidenceSchema,
});

export const CuratedTransmissionBlockSchema = z.strictObject({
  code: z.string().min(1).max(80),
  type: z.enum(['manual', 'automatic', 'cvt', 'dct', 'automated', 'single_speed']),
  gears: z.number().int().positive().max(12).nullable().optional(),
  drivetrain: z.string().min(1).max(40).nullable().optional(),
  evidence: PrimaryEvidenceSchema,
});

export const CuratedLatinNcapBlockSchema = z.strictObject({
  starsAdult: z.number().int().min(0).max(5),
  starsChild: z.number().int().min(0).max(5).nullable().optional(),
  protocolYear: z.number().int().min(2010).max(2100),
  testYear: z.number().int().min(2010).max(2100),
  notes: z.string().max(300).optional(),
  evidence: PrimaryEvidenceSchema,
});

export const CuratedVehicleSpecEntrySchema = z.strictObject({
  canonicalKey: z.string().min(3).max(200).optional(),
  fipeCode: z
    .string()
    .regex(/^\d{6}-\d$/, 'Código FIPE deve seguir o formato NNNNNN-N.')
    .nullable()
    .optional(),
  manufacturer: z.string().min(1).max(80),
  model: z.string().min(1).max(120),
  generationCode: z.string().min(1).max(60),
  generationYearStart: z.number().int().min(1950).max(2100),
  generationYearEnd: z.number().int().min(1950).max(2100).nullable().optional(),
  bodyStyle: z.string().min(1).max(60).nullable().optional(),
  versionName: z.string().min(1).max(160),
  trim: z.string().min(1).max(80).nullable().optional(),
  modelYear: z.number().int().min(1950).max(2100),
  fuelType: CuratedFuelTypeSchema,
  curbWeightKg: z.number().int().positive().max(6000).nullable().optional(),
  engine: CuratedEngineBlockSchema.optional(),
  transmission: CuratedTransmissionBlockSchema.optional(),
  latinNcap: CuratedLatinNcapBlockSchema.optional(),
  specs: z.array(CuratedSpecItemSchema).min(1, 'Ao menos um atributo técnico com evidência é obrigatório.'),
  equipment: z.array(CuratedEquipmentItemSchema).default([]),
  evidence: z.array(PrimaryEvidenceSchema).min(1, 'Ao menos uma evidência primária do documento oficial é obrigatória.'),
});

export const CuratedVehicleSpecFileSchema = z.strictObject({
  schemaVersion: z.literal('1.0'),
  market: z.literal('BR'),
  batchLabel: z.string().min(1).max(120),
  entries: z.array(CuratedVehicleSpecEntrySchema).min(1),
});

export type CuratedVehicleSpecEntry = z.infer<typeof CuratedVehicleSpecEntrySchema>;
export type CuratedVehicleSpecFile = z.infer<typeof CuratedVehicleSpecFileSchema>;
