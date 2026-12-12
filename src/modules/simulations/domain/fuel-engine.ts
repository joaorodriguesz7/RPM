import type Decimal from 'decimal.js';
import { DomainError } from '@/shared/errors';
import {
  HUNDRED,
  MoneyDecimal,
  ZERO,
  roundBrl,
  roundDecimal,
  toDecimal,
  type DecimalInput,
} from '@/shared/money';
import { FINANCIAL_DISCLAIMER, type FormulaMetadata } from '@/shared/provenance';
import type { ConsumptionUnit, FuelType } from '@/shared/units';

export const FUEL_FORMULA_VERSION = 'fuel-v1.0' as const;

export const FUEL_LIMITS = {
  maxDistanceKm: new MoneyDecimal('1000000'),
  maxConsumptionKmPerL: new MoneyDecimal('200'),
  maxConsumptionKwhPer100Km: new MoneyDecimal('200'),
  maxEnergyPriceBrl: new MoneyDecimal('1000'),
} as const;

export type ConsumptionCycleLabel = 'urban' | 'highway' | 'combined' | 'user_custom';

export interface FuelInput {
  distanceKm: DecimalInput;
  consumptionValue?: DecimalInput | null;
  consumptionUnit: ConsumptionUnit;
  energyPriceBrl: DecimalInput;
  fuelType: FuelType;
  cycleLabel?: ConsumptionCycleLabel;
  periodLabel?: string;
}

export interface FuelSummary {
  distanceKm: string;
  fuelType: FuelType;
  cycleLabel: ConsumptionCycleLabel;
  periodLabel: string;
  consumptionValue: string;
  consumptionUnit: ConsumptionUnit;
  energyPriceBrl: string;
  energyPriceUnit: 'BRL/L' | 'BRL/kWh';
  energyConsumed: string;
  energyUnit: 'L' | 'kWh';
  totalCostBrl: string;
  costPerKmBrl: string;
  costPerKmExactBrl: string;
}

export interface FuelResult {
  meta: FormulaMetadata;
  summary: FuelSummary;
  assumptions: string[];
  calculationMemory: {
    energyFormula: string;
    costFormula: string;
    costPerKmFormula: string;
  };
}

function parseSafeDecimal(value: DecimalInput, field: string): Decimal {
  try {
    return toDecimal(value);
  } catch {
    throw new DomainError('VALIDATION_ERROR', `Valor numérico inválido no campo "${field}".`, 400, [
      { field, message: 'Deve ser um número decimal finito válido.' },
    ]);
  }
}

export function calculateFuelCost(input: FuelInput): FuelResult {
  if (input.consumptionValue === null || input.consumptionValue === undefined) {
    throw new DomainError(
      'DOMAIN_RULE_VIOLATION',
      'Dado de consumo ausente. Informe um valor estritamente positivo em km/l ou kWh/100km.',
      422,
      [{ field: 'consumptionValue', message: 'Consumo é obrigatório e deve ser maior que zero.' }],
    );
  }

  if (input.consumptionUnit !== 'km/l' && input.consumptionUnit !== 'kWh/100km') {
    throw new DomainError(
      'VALIDATION_ERROR',
      'Unidade de consumo não suportada. Utilize estritamente "km/l" ou "kWh/100km".',
      400,
      [{ field: 'consumptionUnit', message: 'Valores permitidos: "km/l" ou "kWh/100km".' }],
    );
  }

  // Strictly prevent mixing liquid fuel units with pure electric vehicles or vice versa
  if (input.fuelType === 'electric' && input.consumptionUnit !== 'kWh/100km') {
    throw new DomainError(
      'DOMAIN_RULE_VIOLATION',
      'Veículos elétricos devem utilizar exclusivamente a unidade "kWh/100km" sem misturar ciclos de combustão.',
      422,
      [{ field: 'consumptionUnit', message: 'Para fuelType="electric", use "kWh/100km".' }],
    );
  }

  if (
    (input.fuelType === 'gasoline' ||
      input.fuelType === 'ethanol' ||
      input.fuelType === 'flex' ||
      input.fuelType === 'diesel') &&
    input.consumptionUnit !== 'km/l'
  ) {
    throw new DomainError(
      'DOMAIN_RULE_VIOLATION',
      `Combustível "${input.fuelType}" requer consumo em "km/l"; não é permitido misturar com "kWh/100km".`,
      422,
      [{ field: 'consumptionUnit', message: 'Para combustão/flex/diesel, use "km/l".' }],
    );
  }

  const distance = parseSafeDecimal(input.distanceKm, 'distanceKm');
  const consumption = parseSafeDecimal(input.consumptionValue, 'consumptionValue');
  const energyPrice = parseSafeDecimal(input.energyPriceBrl, 'energyPriceBrl');

  if (distance.lte(ZERO) || distance.gt(FUEL_LIMITS.maxDistanceKm)) {
    throw new DomainError(
      'DOMAIN_RULE_VIOLATION',
      'A distância deve ser estritamente positiva e respeitar o limite máximo (1.000.000 km).',
      422,
      [{ field: 'distanceKm', message: 'Deve ser > 0 e <= 1000000.' }],
    );
  }

  const maxConsumption =
    input.consumptionUnit === 'km/l'
      ? FUEL_LIMITS.maxConsumptionKmPerL
      : FUEL_LIMITS.maxConsumptionKwhPer100Km;

  if (consumption.lte(ZERO) || consumption.gt(maxConsumption)) {
    throw new DomainError(
      'DOMAIN_RULE_VIOLATION',
      `O consumo informado em ${input.consumptionUnit} deve ser estritamente positivo e dentro do limite técnico.`,
      422,
      [{ field: 'consumptionValue', message: `Deve ser > 0 e <= ${maxConsumption.toFixed(0)}.` }],
    );
  }

  if (energyPrice.lte(ZERO) || energyPrice.gt(FUEL_LIMITS.maxEnergyPriceBrl)) {
    throw new DomainError(
      'DOMAIN_RULE_VIOLATION',
      'O preço do combustível/energia deve ser estritamente positivo.',
      422,
      [{ field: 'energyPriceBrl', message: 'Deve ser > 0 e <= 1000.00.' }],
    );
  }

  const cycleLabel: ConsumptionCycleLabel = input.cycleLabel ?? 'user_custom';
  const periodLabel = input.periodLabel?.trim() || 'custom';

  const isLiquid = input.consumptionUnit === 'km/l';
  const energyConsumedExact = isLiquid
    ? distance.div(consumption)
    : distance.mul(consumption).div(HUNDRED);
  const totalCostExact = energyConsumedExact.mul(energyPrice);
  const costPerKmExact = totalCostExact.div(distance);

  const energyUnit = isLiquid ? 'L' : 'kWh';
  const energyPriceUnit = isLiquid ? 'BRL/L' : 'BRL/kWh';

  return {
    meta: {
      engine: 'FuelEngine',
      formulaVersion: FUEL_FORMULA_VERSION,
      roundingPolicy: 'ROUND_HALF_UP_2DP',
      disclaimer: FINANCIAL_DISCLAIMER,
    },
    summary: {
      distanceKm: roundDecimal(distance, 2),
      fuelType: input.fuelType,
      cycleLabel,
      periodLabel,
      consumptionValue: roundDecimal(consumption, 2),
      consumptionUnit: input.consumptionUnit,
      energyPriceBrl: roundDecimal(energyPrice, 3),
      energyPriceUnit,
      energyConsumed: roundDecimal(energyConsumedExact, 2),
      energyUnit,
      totalCostBrl: roundBrl(totalCostExact),
      costPerKmBrl: roundBrl(costPerKmExact),
      costPerKmExactBrl: roundDecimal(costPerKmExact, 4),
    },
    assumptions: [
      `Cálculo exclusivo para o ciclo "${cycleLabel}" na unidade "${input.consumptionUnit}" (${input.fuelType}), sem mistura com outros ciclos ou combustíveis.`,
      'O consumo real varia conforme relevo, carga, calibração de pneus, ar-condicionado, estilo de condução e temperatura ambiente.',
    ],
    calculationMemory: {
      energyFormula: isLiquid
        ? `Litros = ${roundDecimal(distance, 2)} km / ${roundDecimal(consumption, 2)} km/l = ${roundDecimal(energyConsumedExact, 4)} L`
        : `Energia = ${roundDecimal(distance, 2)} km * ${roundDecimal(consumption, 2)} kWh/100km / 100 = ${roundDecimal(energyConsumedExact, 4)} kWh`,
      costFormula: `Custo total = ${roundDecimal(energyConsumedExact, 4)} ${energyUnit} * R$ ${roundDecimal(energyPrice, 3)} = R$ ${roundBrl(totalCostExact)}`,
      costPerKmFormula: `Custo/km = R$ ${roundDecimal(totalCostExact, 4)} / ${roundDecimal(distance, 2)} km = R$ ${roundDecimal(costPerKmExact, 4)}/km`,
    },
  };
}
