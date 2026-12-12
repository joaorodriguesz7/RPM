import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  calculateConsortium,
  calculateDepreciation,
  calculateExtraAmortization,
  calculateFinance,
  calculateFuelCost,
  calculateOwnershipCost,
} from '@/modules/simulations/domain';
import { DomainError, createApiErrorEnvelope, type FieldError } from '@/shared/errors';
import { CanonicalDecimalStringSchema } from '@/shared/provenance';

export const dynamic = 'force-dynamic';

const MAX_BODY_BYTES = 65_536;

const SUPPORTED_SIMULATION_TYPES = [
  'finance',
  'amortization',
  'consortium',
  'fuel',
  'ownership',
  'depreciation',
] as const;

type SimulationType = (typeof SUPPORTED_SIMULATION_TYPES)[number];

const DecimalPayloadSchema = z.union([
  CanonicalDecimalStringSchema,
  z
    .number()
    .finite('Valor numérico deve ser finito')
    .transform((n) => n.toString()),
]);

const OptionalNullableDecimalSchema = DecimalPayloadSchema.nullable().optional();

const FinanceRequestSchema = z.strictObject({
  vehiclePriceBrl: DecimalPayloadSchema,
  downPaymentBrl: DecimalPayloadSchema,
  financedFeesBrl: DecimalPayloadSchema.optional(),
  termMonths: z.number().finite(),
  monthlyInterestRatePercent: DecimalPayloadSchema,
  system: z.enum(['price', 'sac']),
});

const AmortizationRequestSchema = z.strictObject({
  currentBalanceBrl: DecimalPayloadSchema,
  remainingTermMonths: z.number().finite(),
  monthlyInterestRatePercent: DecimalPayloadSchema,
  extraPaymentBrl: DecimalPayloadSchema,
  system: z.enum(['price', 'sac']),
  mode: z.enum(['reduce_term', 'reduce_installment']),
  effectiveDate: z.string().min(1),
});

const ConsortiumRequestSchema = z.strictObject({
  creditAmountBrl: DecimalPayloadSchema,
  termMonths: z.number().finite(),
  adminFeeTotalPercent: DecimalPayloadSchema,
  reserveFundTotalPercent: DecimalPayloadSchema.optional(),
  monthlyInsurancePercent: DecimalPayloadSchema.optional(),
  ownBidBrl: DecimalPayloadSchema.optional(),
  embeddedBidBrl: DecimalPayloadSchema.optional(),
  maxEmbeddedBidPercent: DecimalPayloadSchema.optional(),
  bidMode: z.enum(['reduce_installment', 'reduce_term']),
});

const FuelRequestSchema = z.strictObject({
  distanceKm: DecimalPayloadSchema,
  consumptionValue: OptionalNullableDecimalSchema,
  consumptionUnit: z.enum(['km/l', 'kWh/100km']),
  energyPriceBrl: DecimalPayloadSchema,
  fuelType: z.enum(['gasoline', 'ethanol', 'flex', 'diesel', 'electric', 'hybrid']),
  cycleLabel: z.enum(['urban', 'highway', 'combined', 'user_custom']).optional(),
  periodLabel: z.string().max(64).optional(),
});

const OwnershipRequestSchema = z.strictObject({
  periodMonths: z.number().finite(),
  accountingMode: z.enum(['cashflow', 'economic']),
  acquisitionOutflowTotalBrl: OptionalNullableDecimalSchema,
  depreciationTotalBrl: OptionalNullableDecimalSchema,
  financingInterestTotalBrl: OptionalNullableDecimalSchema,
  opportunityCostTotalBrl: OptionalNullableDecimalSchema,
  fuelTotalBrl: OptionalNullableDecimalSchema,
  maintenanceTotalBrl: OptionalNullableDecimalSchema,
  insuranceTotalBrl: OptionalNullableDecimalSchema,
  taxesAndIpvaTotalBrl: OptionalNullableDecimalSchema,
  parkingAndTollsTotalBrl: OptionalNullableDecimalSchema,
  otherOperatingTotalBrl: OptionalNullableDecimalSchema,
  totalDistanceKm: OptionalNullableDecimalSchema,
});

const DepreciationRequestSchema = z.strictObject({
  currency: z.literal('BRL'),
  identityLabel: z.string().max(160).optional(),
  series: z
    .array(
      z.strictObject({
        referenceMonth: z.string().min(1),
        priceBrl: DecimalPayloadSchema.nullable(),
      }),
    )
    .max(600),
  hypotheticalScenario: z
    .strictObject({
      monthlyRatePercent: DecimalPayloadSchema,
      horizonMonths: z.number().finite(),
    })
    .optional(),
});

function isSimulationType(value: string): value is SimulationType {
  return (SUPPORTED_SIMULATION_TYPES as readonly string[]).includes(value);
}

function zodIssuesToFieldErrors(error: z.ZodError): FieldError[] {
  return error.issues.map((issue) => ({
    field: issue.path.length > 0 ? issue.path.join('.') : 'body',
    message: issue.message,
  }));
}

function buildErrorResponse(
  status: number,
  code: Parameters<typeof createApiErrorEnvelope>[0],
  message: string,
  requestId: string,
  fieldErrors?: FieldError[],
): NextResponse {
  return NextResponse.json(createApiErrorEnvelope(code, message, requestId, fieldErrors), {
    status,
    headers: {
      'Cache-Control': 'no-store',
      'X-Request-Id': requestId,
    },
  });
}

function executeSimulation(type: SimulationType, payload: unknown) {
  switch (type) {
    case 'finance': {
      const parsed = FinanceRequestSchema.safeParse(payload);
      if (!parsed.success) return { ok: false as const, zodError: parsed.error };
      return { ok: true as const, data: calculateFinance(parsed.data) };
    }
    case 'amortization': {
      const parsed = AmortizationRequestSchema.safeParse(payload);
      if (!parsed.success) return { ok: false as const, zodError: parsed.error };
      return { ok: true as const, data: calculateExtraAmortization(parsed.data) };
    }
    case 'consortium': {
      const parsed = ConsortiumRequestSchema.safeParse(payload);
      if (!parsed.success) return { ok: false as const, zodError: parsed.error };
      return { ok: true as const, data: calculateConsortium(parsed.data) };
    }
    case 'fuel': {
      const parsed = FuelRequestSchema.safeParse(payload);
      if (!parsed.success) return { ok: false as const, zodError: parsed.error };
      return { ok: true as const, data: calculateFuelCost(parsed.data) };
    }
    case 'ownership': {
      const parsed = OwnershipRequestSchema.safeParse(payload);
      if (!parsed.success) return { ok: false as const, zodError: parsed.error };
      return { ok: true as const, data: calculateOwnershipCost(parsed.data) };
    }
    case 'depreciation': {
      const parsed = DepreciationRequestSchema.safeParse(payload);
      if (!parsed.success) return { ok: false as const, zodError: parsed.error };
      return { ok: true as const, data: calculateDepreciation(parsed.data) };
    }
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ type: string }> },
): Promise<NextResponse> {
  const requestId = randomUUID();
  const { type } = await context.params;

  if (!isSimulationType(type)) {
    return buildErrorResponse(
      404,
      'NOT_FOUND',
      `Tipo de simulação desconhecido: "${type}". Tipos válidos: ${SUPPORTED_SIMULATION_TYPES.join(', ')}.`,
      requestId,
    );
  }

  let rawText: string;
  try {
    rawText = await request.text();
  } catch {
    return buildErrorResponse(
      400,
      'VALIDATION_ERROR',
      'Não foi possível ler o corpo da requisição.',
      requestId,
    );
  }

  if (Buffer.byteLength(rawText, 'utf8') > MAX_BODY_BYTES) {
    return buildErrorResponse(
      400,
      'VALIDATION_ERROR',
      `Payload excede o limite máximo permitido (${MAX_BODY_BYTES} bytes).`,
      requestId,
    );
  }

  let body: unknown;
  try {
    body = JSON.parse(rawText);
  } catch {
    return buildErrorResponse(
      400,
      'VALIDATION_ERROR',
      'Corpo JSON inválido ou malformado.',
      requestId,
    );
  }

  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return buildErrorResponse(
      400,
      'VALIDATION_ERROR',
      'O corpo da requisição deve ser um objeto JSON.',
      requestId,
    );
  }

  try {
    const execution = executeSimulation(type, body);
    if (!execution.ok) {
      return buildErrorResponse(
        400,
        'VALIDATION_ERROR',
        'Premissas de simulação inválidas.',
        requestId,
        zodIssuesToFieldErrors(execution.zodError),
      );
    }

    return NextResponse.json(
      {
        data: execution.data,
        meta: {
          requestId,
          simulationType: type,
          formulaVersion: execution.data.meta.formulaVersion,
          calculatedAt: new Date().toISOString(),
        },
      },
      {
        status: 200,
        headers: {
          'Cache-Control': 'no-store',
          'X-Request-Id': requestId,
        },
      },
    );
  } catch (error: unknown) {
    if (error instanceof DomainError) {
      return buildErrorResponse(
        error.status,
        error.code,
        error.message,
        requestId,
        error.fieldErrors,
      );
    }

    return buildErrorResponse(
      500,
      'INTERNAL_ERROR',
      'Erro interno ao executar a simulação.',
      requestId,
    );
  }
}
