import { z } from 'zod';

export const DataStatusSchema = z.enum([
  'verified',
  'unknown',
  'not_applicable',
  'conflict',
  'stale',
]);
export type DataStatus = z.infer<typeof DataStatusSchema>;

export const EquipmentStatusSchema = z.enum([
  'standard',
  'optional',
  'absent',
  'unknown',
  'not_applicable',
  'conflict',
]);
export type EquipmentStatus = z.infer<typeof EquipmentStatusSchema>;

export const SourceTierSchema = z.enum([
  'primary',
  'intermediary',
  'derived',
  'user_assumption',
]);
export type SourceTier = z.infer<typeof SourceTierSchema>;

export const EvidenceSchema = z.object({
  sourceId: z.string().min(1),
  sourceName: z.string().min(1),
  sourceTier: SourceTierSchema,
  originalSourceId: z.string().min(1).optional(),
  url: z.string().url(),
  documentLocator: z.string().min(1).optional(),
  licenseId: z.string().min(1),
  retrievedAt: z.string().datetime(),
  referencePeriod: z.string().min(1).optional(),
  methodology: z.string().min(1).optional(),
  market: z.string().min(1).optional(),
  importRunId: z.string().min(1).optional(),
  contentHash: z.string().min(16).optional(),
});
export type Evidence = z.infer<typeof EvidenceSchema>;

export const CanonicalDecimalStringSchema = z
  .string()
  .trim()
  .regex(/^-?\d+(?:\.\d+)?$/, 'Valor numérico decimal inválido');

export const NonNegativeDecimalStringSchema = z
  .string()
  .trim()
  .regex(/^\d+(?:\.\d+)?$/, 'Valor numérico deve ser maior ou igual a zero');

export const PositiveDecimalStringSchema = NonNegativeDecimalStringSchema.refine(
  (v) => Number(v) > 0,
  'Valor numérico deve ser estritamente positivo',
);

export interface FormulaMetadata {
  engine: string;
  formulaVersion: string;
  roundingPolicy: 'ROUND_HALF_UP_2DP';
  disclaimer: string;
}

export const FINANCIAL_DISCLAIMER =
  'Simulação matemática determinística baseada exclusivamente nas premissas informadas. Não constitui proposta de crédito, oferta comercial, garantia de contemplação nem aconselhamento financeiro.';
