import {
  extractEngineSignature,
  extractTransmissionSignature,
  normalizeManufacturerName,
  normalizeSearchText,
} from './normalizer';
import type {
  CanonicalFuelType,
  EngineSignature,
  MatchClassification,
  TransmissionSignature,
} from './ports';

export interface MatchableVehicle {
  canonicalKey: string;
  fipeCode?: string | null;
  manufacturer: string;
  model: string;
  versionName: string;
  modelYear: number | null;
  isZeroKm?: boolean;
  allowZeroKmMatch?: boolean;
  fuelType: CanonicalFuelType;
  engineSignature?: EngineSignature;
  transmissionSignature?: TransmissionSignature;
}

export interface CandidateEvaluation {
  candidateKey: string;
  score: number;
  blocked: boolean;
  blockReasons: string[];
  matchedSignals: string[];
}

export interface MatchDecision {
  classification: MatchClassification;
  matchedCandidateKey: string | null;
  confidence: number;
  reasons: string[];
  evaluations: CandidateEvaluation[];
}

const TOKEN_SYNONYMS: Record<string, string> = {
  tb: 'turbo',
  tgdi: 'turbo',
  hb: 'hatch',
  hatchback: 'hatch',
  nb: 'sedan',
  sd: 'sedan',
  sed: 'sedan',
  seda: 'sedan',
  prem: 'premium',
  premiu: 'premium',
  lt1: 'lt',
  lt2: 'lt',
  pr2: 'premier',
  hev: 'hybrid',
  hibrid: 'hybrid',
  hibrido: 'hybrid',
  hibrida: 'hybrid',
  phev: 'hybrid',
};

const STOP_TOKENS = new Set([
  'flex',
  'flexone',
  'totalflex',
  'bicombustivel',
  'gasolina',
  'gas',
  'etanol',
  'alcool',
  'alc',
  'diesel',
  'eletrico',
  'eletrica',
  'ev',
  'bev',
  'combustao',
  '8v',
  '12v',
  '16v',
  '20v',
  '24v',
  '32v',
  '4p',
  '2p',
  '5p',
  '3p',
  'aut',
  'mec',
  'manual',
  'automatico',
  'automatica',
  'cvt',
  'ecvt',
  'at',
  'mt',
  'dct',
  'dtc',
  'dsg',
  'de',
  'do',
  'da',
  'e',
  'p',
]);

/**
 * Normalizes Brazilian FIPE / PBEV version strings for textual similarity scoring only.
 * Never strips engine/transmission tokens before `extractEngineSignature` / `extractTransmissionSignature`.
 */
export function tokenizeVersion(value: string): Set<string> {
  const expanded = normalizeSearchText(value)
    // Expand compact displacement + turbo/transmission codes before stripping punctuation
    .replace(/\b([1-6]\.\d)t(?:b)?\b/g, '$1 turbo')
    .replace(/\b10t(?:at|mt)?\b/g, '1.0 turbo')
    .replace(/\b10(?:mt|at)\b/g, '1.0')
    .replace(/\b12t(?:at|mt)?\b/g, '1.2 turbo')
    .replace(/\b13t(?:at|mt)?\b/g, '1.3 turbo')
    .replace(/\b14t(?:at|mt)?\b/g, '1.4 turbo')
    .replace(/\b15t(?:at|mt)?\b/g, '1.5 turbo')
    .replace(/\b20t(?:at|mt)?\b/g, '2.0 turbo')
    .replace(/\bt200\b/g, '1.0 turbo')
    .replace(/\bt270\b/g, '1.3 turbo')
    .replace(/\bt-gdi\b/g, 'turbo')
    .replace(/\b\d{2,3}ev\b/g, 'ev')
    .replace(/[^a-z0-9.]+/g, ' ')
    // Strip abbreviation dots (e.g. "prem.", "premiu.", "aut.") while preserving decimal displacements ("1.0")
    .replace(/(?<!\d)\.(?!\d)|(?<=\d)\.(?!\d)|(?<!\d)\.(?=\d)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const out = new Set<string>();
  for (const rawToken of expanded.split(' ')) {
    if (!rawToken) continue;
    const mapped = TOKEN_SYNONYMS[rawToken] ?? rawToken;
    if (mapped.length < 2) continue;
    if (STOP_TOKENS.has(mapped)) continue;
    out.add(mapped);
  }
  return out;
}

function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 && b.size === 0) return 0;
  let intersection = 0;
  for (const token of a) {
    if (b.has(token)) intersection++;
  }
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

function areFuelsCompatible(a: CanonicalFuelType, b: CanonicalFuelType): boolean {
  if (a === b) return true;
  // Strict safety: never mix incompatible fuels (plug_in_hybrid vs hybrid is also distinct)
  return false;
}

function areTransmissionsConflicting(
  a: TransmissionSignature,
  b: TransmissionSignature,
  fuelType: CanonicalFuelType,
): boolean {
  if (a.type === 'unknown' || b.type === 'unknown') return false;
  if (a.type === b.type) return false;
  // Manual NEVER matches any automatic/CVT/DCT/automated/single_speed!
  if (a.type === 'manual' || b.type === 'manual') return true;
  // On 100% electric vehicles, FIPE often labels single-speed reducers as "Aut." while PBEV writes "A-1"
  if (a.type === 'single_speed' || b.type === 'single_speed') {
    const other = a.type === 'single_speed' ? b.type : a.type;
    if (fuelType === 'electric' && other === 'automatic') {
      return false;
    }
    return true;
  }
  // CVT vs DCT or CVT vs Automated when both are explicitly named is conflicting
  const nonGenericAuto = new Set(['cvt', 'dct', 'automated']);
  if (nonGenericAuto.has(a.type) && nonGenericAuto.has(b.type) && a.type !== b.type) {
    return true;
  }
  return false;
}

function isSameVehicleZeroKmSibling(a: MatchableVehicle, b: MatchableVehicle): boolean {
  if (Boolean(a.isZeroKm) === Boolean(b.isZeroKm)) return false;
  if (a.fuelType !== b.fuelType) return false;
  if (a.fipeCode && b.fipeCode && a.fipeCode === b.fipeCode) {
    return true;
  }
  return (
    normalizeManufacturerName(a.manufacturer).slug ===
      normalizeManufacturerName(b.manufacturer).slug &&
    normalizeSearchText(a.model) === normalizeSearchText(b.model) &&
    normalizeSearchText(a.versionName) === normalizeSearchText(b.versionName)
  );
}

function evaluatePair(source: MatchableVehicle, candidate: MatchableVehicle): CandidateEvaluation {
  const blockReasons: string[] = [];
  const matchedSignals: string[] = [];

  const sourceMfg = normalizeManufacturerName(source.manufacturer).slug;
  const candMfg = normalizeManufacturerName(candidate.manufacturer).slug;

  // 1. Manufacturer must match
  if (sourceMfg !== candMfg) {
    return {
      candidateKey: candidate.canonicalKey,
      score: 0,
      blocked: true,
      blockReasons: [`manufacturer_mismatch:${sourceMfg}!=${candMfg}`],
      matchedSignals,
    };
  }
  matchedSignals.push('manufacturer_match');

  // 2. Model year & zero-km check:
  //    - Distinct concrete model years (e.g. 2025 vs 2026, 2027 vs 2026) are ALWAYS blocked.
  //    - Current PBEV cycle year (e.g. 2026) MAY match FIPE 0 km (`isZeroKm: true`, `modelYear: null`).
  if (source.modelYear !== null && candidate.modelYear !== null) {
    if (source.modelYear !== candidate.modelYear) {
      blockReasons.push(`model_year_conflict:${source.modelYear}!=${candidate.modelYear}`);
    } else {
      matchedSignals.push('model_year_exact');
    }
  } else if (Boolean(source.isZeroKm) && Boolean(candidate.isZeroKm)) {
    matchedSignals.push('zero_km_exact');
  } else if (Boolean(source.isZeroKm) !== Boolean(candidate.isZeroKm)) {
    const concreteYear = source.modelYear ?? candidate.modelYear;
    const explicitAllow = source.allowZeroKmMatch === true || candidate.allowZeroKmMatch === true;
    const explicitDeny = source.allowZeroKmMatch === false || candidate.allowZeroKmMatch === false;
    const currentCycleFloor = Math.min(2026, new Date().getUTCFullYear());

    if (!explicitDeny && (explicitAllow || (concreteYear !== null && concreteYear >= currentCycleFloor))) {
      matchedSignals.push('zero_km_current_cycle_match');
    } else {
      blockReasons.push('zero_km_mismatch');
    }
  }

  // 3. Fuel compatibility check (NEVER mix incompatible fuels)
  if (!areFuelsCompatible(source.fuelType, candidate.fuelType)) {
    blockReasons.push(`fuel_conflict:${source.fuelType}!=${candidate.fuelType}`);
  } else {
    matchedSignals.push('fuel_exact');
  }

  // 4. Engine displacement & forced induction (turbo vs aspirated) conflict check
  const srcEngine =
    source.engineSignature ??
    extractEngineSignature(`${source.model} ${source.versionName}`, source.fuelType);
  const candEngine =
    candidate.engineSignature ??
    extractEngineSignature(`${candidate.model} ${candidate.versionName}`, candidate.fuelType);

  if (
    srcEngine.displacementLiters !== null &&
    candEngine.displacementLiters !== null &&
    srcEngine.displacementLiters !== candEngine.displacementLiters
  ) {
    blockReasons.push(
      `engine_displacement_conflict:${srcEngine.displacementLiters}!=${candEngine.displacementLiters}`,
    );
  } else if (
    srcEngine.displacementLiters !== null &&
    srcEngine.displacementLiters === candEngine.displacementLiters
  ) {
    matchedSignals.push('engine_displacement_exact');
  }

  // Critical BR invariant: NEVER match 1.0 Turbo with 1.0 Aspirated (even when "aspirado" is omitted)
  if (srcEngine.isTurbo !== candEngine.isTurbo) {
    blockReasons.push(
      `aspiration_conflict:turbo=${String(srcEngine.isTurbo)}!=turbo=${String(candEngine.isTurbo)}`,
    );
  } else if (srcEngine.aspiration !== 'unknown' && srcEngine.aspiration === candEngine.aspiration) {
    matchedSignals.push(`aspiration_exact:${srcEngine.aspiration}`);
  }

  // 5. Transmission conflict check
  const srcTrans =
    source.transmissionSignature ?? extractTransmissionSignature(source.versionName);
  const candTrans =
    candidate.transmissionSignature ?? extractTransmissionSignature(candidate.versionName);

  if (areTransmissionsConflicting(srcTrans, candTrans, source.fuelType)) {
    blockReasons.push(`transmission_conflict:${srcTrans.type}!=${candTrans.type}`);
  } else if (srcTrans.type !== 'unknown' && srcTrans.type === candTrans.type) {
    matchedSignals.push(`transmission_exact:${srcTrans.type}`);
  }

  if (blockReasons.length > 0) {
    return {
      candidateKey: candidate.canonicalKey,
      score: 0,
      blocked: true,
      blockReasons,
      matchedSignals,
    };
  }

  // Fast-path: exact FIPE code match with zero conflicts
  if (source.fipeCode && candidate.fipeCode && source.fipeCode === candidate.fipeCode) {
    return {
      candidateKey: candidate.canonicalKey,
      score: 1,
      blocked: false,
      blockReasons: [],
      matchedSignals: [...matchedSignals, 'fipe_code_exact'],
    };
  }

  // Model token containment / similarity check
  const srcModelNorm = normalizeSearchText(source.model);
  const candModelNorm = normalizeSearchText(candidate.model);
  const srcModelTokens = tokenizeVersion(source.model);
  const candModelTokens = tokenizeVersion(candidate.model);
  const modelSim =
    srcModelNorm === candModelNorm
      ? 1
      : candModelNorm.includes(srcModelNorm) || srcModelNorm.includes(candModelNorm)
        ? 0.85
        : jaccardSimilarity(srcModelTokens, candModelTokens);

  if (modelSim < 0.4) {
    return {
      candidateKey: candidate.canonicalKey,
      score: 0,
      blocked: true,
      blockReasons: [`model_family_mismatch:${source.model}!=${candidate.model}`],
      matchedSignals,
    };
  }

  const srcVersionTokens = tokenizeVersion(`${source.model} ${source.versionName}`);
  const candVersionTokens = tokenizeVersion(`${candidate.model} ${candidate.versionName}`);
  const versionSim = jaccardSimilarity(srcVersionTokens, candVersionTokens);

  // Weighted composite confidence score in [0, 1]
  let score = modelSim * 0.38 + versionSim * 0.42;
  if (matchedSignals.includes('engine_displacement_exact')) score += 0.1;
  if (matchedSignals.some((s) => s.startsWith('transmission_exact'))) score += 0.06;
  if (matchedSignals.includes('model_year_exact') || matchedSignals.includes('zero_km_exact')) {
    score += 0.04;
  } else if (matchedSignals.includes('zero_km_current_cycle_match')) {
    score += 0.03;
  }
  score = Math.min(1, Math.round(score * 1000) / 1000);

  return {
    candidateKey: candidate.canonicalKey,
    score,
    blocked: false,
    blockReasons: [],
    matchedSignals,
  };
}

/**
 * Semi-automated matching engine across FIPE ↔ PBEV ↔ Curated records.
 * Returns explicit classification:
 * - `exact`: high confidence (>= 0.80), zero hard conflicts, unambiguous lead (>= 0.10 over runner-up).
 * - `reviewed_candidate`: plausible match (0.58..0.80) without conflicts; requires human review.
 * - `ambiguous_blocked`: no viable candidate, hard conflict (year/engine/turbo/transmission/fuel), or tie.
 */
export function matchVehicleRecord(
  source: MatchableVehicle,
  candidates: readonly MatchableVehicle[],
): MatchDecision {
  const candidateByKey = new Map<string, MatchableVehicle>();
  for (const cand of candidates) {
    candidateByKey.set(cand.canonicalKey, cand);
  }

  const evaluations = candidates.map((candidate) => evaluatePair(source, candidate));
  const viable = evaluations
    .filter((e) => !e.blocked && e.score > 0)
    .sort((a, b) => b.score - a.score);

  if (viable.length === 0) {
    const blockedReasons = evaluations
      .flatMap((e) => e.blockReasons)
      .filter((r) => !r.startsWith('manufacturer_mismatch'));
    return {
      classification: 'ambiguous_blocked',
      matchedCandidateKey: null,
      confidence: 0,
      reasons:
        blockedReasons.length > 0
          ? [...new Set(blockedReasons)]
          : ['no_compatible_candidate_found'],
      evaluations,
    };
  }

  const best = viable[0]!;
  const bestCandidate = candidateByKey.get(best.candidateKey);
  const runnerUp =
    viable.slice(1).find((evalItem) => {
      const ruCandidate = candidateByKey.get(evalItem.candidateKey);
      if (!bestCandidate || !ruCandidate) return true;
      // Same exact FIPE vehicle differing solely by current year vs 0 km is NOT a trim ambiguity tie
      return !isSameVehicleZeroKmSibling(bestCandidate, ruCandidate);
    }) ?? null;
  const margin = runnerUp ? best.score - runnerUp.score : 1;

  // Ambiguity tie guard: if two distinct candidates score almost identically, never auto-associate!
  if (runnerUp && margin < 0.1 && best.score < 1) {
    return {
      classification: 'ambiguous_blocked',
      matchedCandidateKey: null,
      confidence: best.score,
      reasons: [
        `ambiguous_tie:${best.candidateKey}(${best.score})_vs_${runnerUp.candidateKey}(${runnerUp.score})`,
      ],
      evaluations,
    };
  }

  if (best.score >= 0.8) {
    return {
      classification: 'exact',
      matchedCandidateKey: best.candidateKey,
      confidence: best.score,
      reasons: best.matchedSignals,
      evaluations,
    };
  }

  if (best.score >= 0.58) {
    return {
      classification: 'reviewed_candidate',
      matchedCandidateKey: best.candidateKey,
      confidence: best.score,
      reasons: [...best.matchedSignals, 'requires_human_review_threshold'],
      evaluations,
    };
  }

  return {
    classification: 'ambiguous_blocked',
    matchedCandidateKey: null,
    confidence: best.score,
    reasons: [`below_confidence_threshold:${best.score}`],
    evaluations,
  };
}
