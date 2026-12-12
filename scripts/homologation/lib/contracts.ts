import { z } from 'zod';

/**
 * Conceptual provenance and quality contracts derived from docs/03-DADOS-E-HOMOLOGACAO.md.
 * Strict schemas used to validate real external samples during Phase 1 homologation.
 */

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

export const EvidenceSchema = z.object({
  sourceId: z.string().min(1),
  originalSourceId: z.string().min(1).optional(),
  url: z.string().url(),
  documentLocator: z.string().min(1).optional(),
  licenseId: z.string().min(1),
  retrievedAt: z.string().datetime(),
  referencePeriod: z.string().min(1).optional(),
  methodology: z.string().min(1).optional(),
  market: z.string().min(1).optional(),
  importRunId: z.string().min(1),
  contentHash: z.string().min(16).optional(),
});
export type Evidence = z.infer<typeof EvidenceSchema>;

export const DecimalStringSchema = z
  .string()
  .regex(/^-?\d+(\.\d+)?$/, 'Expected canonical decimal string without currency symbols');

export const SpecValueSchema = z.object({
  vehicleVersionId: z.string().min(1),
  field: z.string().min(1),
  value: z.union([z.string(), z.boolean(), z.null()]),
  unit: z.string().min(1).optional(),
  fuel: z.string().min(1).optional(),
  status: DataStatusSchema,
  evidence: z.array(EvidenceSchema).min(1),
});
export type SpecValue = z.infer<typeof SpecValueSchema>;

export const FipePointSchema = z.object({
  fipeCode: z.string().regex(/^\d{6}-\d$/, 'Expected FIPE code in NNNNNN-N format'),
  modelYear: z.string().min(1),
  fuel: z.string().min(1).optional(),
  referenceMonth: z.string().regex(/^\d{4}-\d{2}$/, 'Expected YYYY-MM'),
  priceBRL: DecimalStringSchema.refine((v) => Number(v) > 0, {
    message: 'FIPE price must be strictly positive; missing months must be omitted/null, never zero',
  }),
  evidence: EvidenceSchema,
});
export type FipePoint = z.infer<typeof FipePointSchema>;

/**
 * Mandatory 10-family test matrix from docs/03-DADOS-E-HOMOLOGACAO.md.
 */
export interface HomologationFamily {
  family: string;
  brand: string;
  query: string;
  expectedDecades: number[];
}

export const HOMOLOGATION_MATRIX: readonly HomologationFamily[] = [
  { family: 'Uno', brand: 'Fiat', query: 'Uno', expectedDecades: [1990, 2000, 2010, 2020] },
  { family: 'Gol', brand: 'VW - VolksWagen', query: 'Gol', expectedDecades: [1990, 2000, 2010, 2020] },
  { family: 'Celta', brand: 'GM - Chevrolet', query: 'Celta', expectedDecades: [2000, 2010] },
  { family: 'Prisma', brand: 'GM - Chevrolet', query: 'Prisma', expectedDecades: [2000, 2010] },
  { family: 'Civic', brand: 'Honda', query: 'Civic', expectedDecades: [1990, 2000, 2010, 2020] },
  { family: 'Corolla', brand: 'Toyota', query: 'Corolla', expectedDecades: [1990, 2000, 2010, 2020] },
  { family: 'Onix', brand: 'GM - Chevrolet', query: 'Onix', expectedDecades: [2010, 2020] },
  { family: 'HB20', brand: 'Hyundai', query: 'HB20', expectedDecades: [2010, 2020] },
  { family: 'Strada', brand: 'Fiat', query: 'Strada', expectedDecades: [1990, 2000, 2010, 2020] },
  { family: 'Dolphin', brand: 'BYD', query: 'Dolphin', expectedDecades: [2020] },
] as const;

export function parseBrlToCanonicalDecimal(raw: string): string {
  // Converts "R$ 85.432,00" or "85432.00" to "85432.00" without using floating point math.
  const cleaned = raw.replace(/R\$/gi, '').replace(/\s+/g, '').trim();
  if (/^\d{1,3}(\.\d{3})*,\d{2}$/.test(cleaned)) {
    const [intPart, decPart] = cleaned.split(',');
    return `${intPart!.replace(/\./g, '')}.${decPart!}`;
  }
  if (/^\d+,\d{2}$/.test(cleaned)) {
    return cleaned.replace(',', '.');
  }
  if (/^\d+(\.\d{1,2})?$/.test(cleaned)) {
    const [i, d = '00'] = cleaned.split('.');
    return `${i!}.${d.padEnd(2, '0')}`;
  }
  throw new Error(`Unsupported BRL format: ${raw}`);
}

export function centsToCanonicalDecimal(cents: number): string {
  if (!Number.isSafeInteger(cents) || cents <= 0) {
    throw new Error(`Invalid positive integer cents value: ${cents}`);
  }
  const intPart = Math.floor(cents / 100);
  const decPart = String(cents % 100).padStart(2, '0');
  return `${intPart}.${decPart}`;
}

export function computeMissingMonths(sortedMonths: string[]): string[] {
  if (sortedMonths.length < 2) return [];
  const present = new Set(sortedMonths);
  const first = sortedMonths[0]!;
  const last = sortedMonths[sortedMonths.length - 1]!;
  const [startY, startM] = first.split('-').map(Number);
  const [endY, endM] = last.split('-').map(Number);
  if (!startY || !startM || !endY || !endM) return [];

  const missing: string[] = [];
  let y = startY;
  let m = startM;
  while (y < endY || (y === endY && m <= endM)) {
    const ym = `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}`;
    if (!present.has(ym)) missing.push(ym);
    m++;
    if (m > 12) {
      m = 1;
      y++;
    }
  }
  return missing;
}
