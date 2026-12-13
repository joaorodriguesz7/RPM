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

const STOP_TOKENS = new Set([
  'flex',
  'gasolina',
  'etanol',
  'alcool',
  'diesel',
  'eletrico',
  'hibrido',
  'combustao',
  '4p',
  '2p',
  '5p',
  '3p',
  'aut',
  'aut.',
  'mec',
  'mec.',
  'manual',
  'automatico',
  'cvt',
  'de',
  'do',
  'da',
  'e',
  'p',
]);

function tokenizeVersion(value: string): Set<string> {
  const norm = normalizeSearchText(value)
    .replace(/[^a-z0-9.]+/g, ' ')
    .trim();
  const tokens = norm.split(/\s+/).filter((t) => t.length >= 2 && !STOP_TOKENS.has(t));
  return new Set(tokens);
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
  // Never mix electric, diesel, ethanol, or plug-in hybrid with incompatible fuels
  // Allow only FIPE 'gasoline' paired with 'hybrid' if NOT conflicting? No — strict safety:
  // fuels must match canonically (plug_in_hybrid vs hybrid is also distinct!)
  return false;
}

function areTransmissionsConflicting(
  a: TransmissionSignature,
  b: TransmissionSignature,
): boolean {
  if (a.type === 'unknown' || b.type === 'unknown') return false;
  if (a.type === b.type) return false;
  // In FIPE, CVT / DCT / Automated are frequently labeled simply "Aut."
  // Manual NEVER matches any automatic/CVT/DCT/automated/single_speed!
  if (a.type === 'manual' || b.type === 'manual') return true;
  if (a.type === 'single_speed' || b.type === 'single_speed') return true;
  // CVT vs DCT or CVT vs Automated when both are explicitly named is conflicting
  const nonGenericAuto = new Set(['cvt', 'dct', 'automated']);
  if (nonGenericAuto.has(a.type) && nonGenericAuto.has(b.type) && a.type !== b.type) {
    return true;
  }
  return false;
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

  // 2. Model year conflict check (NEVER match distinct concrete model years)
  if (source.modelYear !== null && candidate.modelYear !== null) {
    if (source.modelYear !== candidate.modelYear) {
      blockReasons.push(`model_year_conflict:${source.modelYear}!=${candidate.modelYear}`);
    } else {
      matchedSignals.push('model_year_exact');
    }
  } else if (Boolean(source.isZeroKm) !== Boolean(candidate.isZeroKm)) {
    blockReasons.push('zero_km_mismatch');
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

  if (areTransmissionsConflicting(srcTrans, candTrans)) {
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
  if (matchedSignals.includes('model_year_exact')) score += 0.04;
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
  const runnerUp = viable[1] ?? null;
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
