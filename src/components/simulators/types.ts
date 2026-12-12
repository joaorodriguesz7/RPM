import type { ConsumptionUnit, FuelType } from '@/shared/units';
import type { FormulaMetadata } from '@/shared/provenance';

export type SimulatorType = 'finance' | 'amortization' | 'consortium' | 'fuel' | 'ownership';

export interface FinancePayload {
  vehiclePriceBrl: string;
  downPaymentBrl: string;
  financedFeesBrl: string;
  termMonths: number;
  monthlyInterestRatePercent: string;
  system: 'price' | 'sac';
}

export interface AmortizationPayload {
  currentBalanceBrl: string;
  remainingTermMonths: number;
  monthlyInterestRatePercent: string;
  extraPaymentBrl: string;
  system: 'price' | 'sac';
  mode: 'reduce_term' | 'reduce_installment';
  effectiveDate: string;
}

export interface ConsortiumPayload {
  creditAmountBrl: string;
  termMonths: number;
  adminFeeTotalPercent: string;
  reserveFundTotalPercent: string;
  monthlyInsurancePercent: string;
  ownBidBrl: string;
  embeddedBidBrl: string;
  bidMode: 'reduce_installment' | 'reduce_term';
}

export interface FuelPayload {
  distanceKm: string;
  consumptionValue: string;
  consumptionUnit: ConsumptionUnit;
  energyPriceBrl: string;
  fuelType: FuelType;
  cycleLabel?: 'urban' | 'highway' | 'combined' | 'user_custom';
  periodLabel?: string;
}

export interface OwnershipPayload {
  periodMonths: number;
  accountingMode: 'cashflow' | 'economic';
  acquisitionOutflowTotalBrl?: string | null;
  depreciationTotalBrl?: string | null;
  financingInterestTotalBrl?: string | null;
  opportunityCostTotalBrl?: string | null;
  fuelTotalBrl?: string | null;
  maintenanceTotalBrl?: string | null;
  insuranceTotalBrl?: string | null;
  taxesAndIpvaTotalBrl?: string | null;
  parkingAndTollsTotalBrl?: string | null;
  otherOperatingTotalBrl?: string | null;
  totalDistanceKm?: string | null;
}

export interface ScheduleRowView {
  month: number;
  startingBalanceBrl: string;
  installmentBrl: string;
  amortizationBrl: string;
  interestBrl: string;
  endingBalanceBrl: string;
}

export interface BreakdownItemView {
  category: string;
  label: string;
  totalBrl: string;
  monthlyBrl: string;
  sharePercent: string;
}

export interface ExcludedItemView {
  category: string;
  label: string;
  reason: string;
}

export interface SummaryMetricView {
  key: string;
  label: string;
  value: string;
  highlight?: boolean;
  subtitle?: string;
}

export interface NormalizedSimulationResult {
  simulatorType: SimulatorType;
  meta: FormulaMetadata;
  headlineLabel: string;
  headlineValue: string;
  headlineSubtitle?: string;
  metrics: SummaryMetricView[];
  assumptions: string[];
  memoryLines: Array<{ label: string; value: string }>;
  schedule: ScheduleRowView[];
  breakdown: BreakdownItemView[];
  excludedItems: ExcludedItemView[];
}
