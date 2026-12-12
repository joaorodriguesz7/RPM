export {
  FINANCE_FORMULA_VERSION,
  FINANCE_LIMITS,
  buildAmortizationSchedule,
  calculateFinance,
  type AmortizationSystem,
  type FinanceCalculationMemory,
  type FinanceInput,
  type FinanceInstallmentRow,
  type FinanceResult,
  type FinanceSummary,
} from './finance-engine';

export {
  AMORTIZATION_FORMULA_VERSION,
  calculateExtraAmortization,
  type AmortizationComparisonSummary,
  type AmortizationInput,
  type AmortizationResult,
  type AmortizationScenarioSnapshot,
  type ExtraAmortizationMode,
} from './amortization-engine';

export {
  CONSORTIUM_FORMULA_VERSION,
  CONSORTIUM_LIMITS,
  calculateConsortium,
  type ConsortiumBidMode,
  type ConsortiumInput,
  type ConsortiumResult,
  type ConsortiumSummary,
} from './consortium-engine';

export {
  FUEL_FORMULA_VERSION,
  FUEL_LIMITS,
  calculateFuelCost,
  type ConsumptionCycleLabel,
  type FuelInput,
  type FuelResult,
  type FuelSummary,
} from './fuel-engine';

export {
  OWNERSHIP_FORMULA_VERSION,
  OWNERSHIP_LIMITS,
  calculateOwnershipCost,
  type OwnershipAccountingMode,
  type OwnershipBreakdownItem,
  type OwnershipExcludedItem,
  type OwnershipInput,
  type OwnershipResult,
} from './ownership-engine';

export {
  DEPRECIATION_FORMULA_VERSION,
  calculateDepreciation,
  type DepreciationExtremePoint,
  type DepreciationInput,
  type DepreciationObservedSummary,
  type DepreciationPointResult,
  type DepreciationResult,
  type DepreciationScenarioInput,
  type DepreciationScenarioProjection,
  type DepreciationSeriesPointInput,
} from './depreciation-engine';
