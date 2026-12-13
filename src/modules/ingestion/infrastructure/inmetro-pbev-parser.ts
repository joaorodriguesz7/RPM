import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { extractText } from 'unpdf';
import { DomainError } from '@/shared/errors';
import type { Evidence } from '@/shared/provenance';
import { normalizeSearchText } from '../domain/normalizer';
import type {
  ConsumptionDataProvider,
  DataSourceRegistration,
  PbevBatchPayload,
  PbevFetchOptions,
  RawPbevRecord,
  SteeringAssistanceKind,
} from '../domain/ports';
import { safeIngestionFetch, type IngestionFetcher } from './http-client';

export const INMETRO_PBEV_DEFAULT_URLS: Record<number, string> = {
  2026: 'https://www.gov.br/inmetro/pt-br/assuntos/regulamentacao/avaliacao-da-conformidade/programa-brasileiro-de-etiquetagem/tabelas-de-eficiencia-energetica/veiculos-automotivos-pbe-veicular/mascara-pbev-2026_19_jan-rev01.pdf/@@download/file',
  2025: 'https://www.gov.br/inmetro/pt-br/assuntos/regulamentacao/avaliacao-da-conformidade/programa-brasileiro-de-etiquetagem/tabelas-de-eficiencia-energetica/veiculos-automotivos-pbe-veicular/mascara-pbev-2025-mar-11.pdf/@@download/file',
  2024: 'https://www.gov.br/inmetro/pt-br/assuntos/regulamentacao/avaliacao-da-conformidade/programa-brasileiro-de-etiquetagem/tabelas-de-eficiencia-energetica/veiculos-automotivos-pbe-veicular/pbe-veicular-2024-1.pdf/@@download/file',
};

const KNOWN_CATEGORIES = [
  'Utilitário Esportivo Compacto',
  'Utilitário Esportivo Grande',
  'Utilitário Esportivo',
  'Picape Compacta',
  'Picape Média',
  'Picape Grande',
  'Fora-de-Estrada Compacto',
  'Fora de Estrada Compacto',
  'Fora-de-Estrada Grande',
  'Fora de Estrada Grande',
  'Fora-de-Estrada',
  'Fora de Estrada',
  'Extra Grande',
  'Sub Compacto',
  'Subcompacto',
  'Microcompacto',
  'Compacto',
  'Médio',
  'Grande',
  'Esportivo',
  'Minivan',
  'Comercial',
  'Picape',
] as const;

const KNOWN_BRANDS = [
  'VW - VOLKSWAGEN',
  'GM - CHEVROLET',
  'CAOA CHERY',
  'LAND ROVER',
  'MERCEDES-BENZ',
  'MERCEDES BENZ',
  'ASTON MARTIN',
  'ALFA ROMEO',
  'ROLLS-ROYCE',
  'GREAT WALL',
  'VOLKSWAGEN',
  'CHEVROLET',
  'MITSUBISHI',
  'LAMBORGHINI',
  'CITROEN',
  'CITROËN',
  'PEUGEOT',
  'RENAULT',
  'HYUNDAI',
  'PORSCHE',
  'FERRARI',
  'MASERATI',
  'MCLAREN',
  'BENTLEY',
  'CHRYSLER',
  'TOYOTA',
  'NISSAN',
  'SUBARU',
  'SUZUKI',
  'JAGUAR',
  'HONDA',
  'VOLVO',
  'LEXUS',
  'DODGE',
  'TESLA',
  'GEELY',
  'ZEEKR',
  'OMODA',
  'JAECOO',
  'SERES',
  'FIAT',
  'FORD',
  'JEEP',
  'AUDI',
  'MINI',
  'NETA',
  'BYD',
  'GWM',
  'BMW',
  'KIA',
  'RAM',
  'JAC',
  'VW',
  'GM',
] as const;

const MULTIWORD_MODELS = [
  'COROLLA CROSS',
  'SONG PLUS',
  'SONG PRO',
  'DOLPHIN MINI',
  'HAVAL H6',
  'ONIX PLUS',
  'GRAND SIENA',
  'TIGGO 5X',
  'TIGGO 7',
  'TIGGO 8',
  'TIGGO 3X',
  'C4 CACTUS',
  'C3 AIRCROSS',
  'FASTBACK ABARTH',
  'PULSE ABARTH',
  'YARIS SEDAN',
  'YARIS HATCH',
  'CITY HATCHBACK',
  'RANGE ROVER',
  'DEFENDER 110',
  'DEFENDER 90',
  'DISCOVERY SPORT',
  'CLASSE A',
  'CLASSE C',
  'CLASSE E',
  'MODEL 3',
  'MODEL Y',
  'ORA 03',
  'SEAL U',
  'YUAN PLUS',
  'YUAN PRO',
  'KING DM-I',
  'Q4 E-TRON',
  'E-TRON GT',
  'XC40 RECHARGE',
  'EX30',
] as const;

const PROPULSION_SINGLES = new Set([
  'combustao',
  'eletrico',
  'eletrica',
  'hibrido',
  'hibrida',
  'plug-in',
  'plugin',
  'phev',
  'hev',
  'bev',
  'mhev',
]);

const PROPULSION_DOUBLES = new Set([
  'hibrido plug-in',
  'hibrido plugin',
  'hibrido leve',
  'hibrido paralelo',
  'hibrido serie',
  'eletrico (bev)',
  'hibrido (hev)',
  'plug-in (phev)',
]);

const FUEL_CODES = new Set(['F', 'G', 'D', 'E', 'H', 'VE', 'P', 'G/E', 'F/E', 'GNV', 'EHR', 'A']);
const AC_CODES = new Set(['S', 'N', '-', '\\']);
const STEERING_CODES = new Set(['E', 'H', 'EH', 'E-H', 'M', '-', '\\']);
const GRADE_CODES = new Set(['A', 'B', 'C', 'D', 'E', '-', '\\']);
const CONPET_CODES = new Set(['SIM', 'NÃO', 'NAO', 'S', 'N', '-', '\\']);

const HEADER_SKIP_PATTERNS = [
  /^programa brasileiro de etiquetagem/i,
  /^tabela.*efici[êe]ncia/i,
  /^categoria\s+marca\s+modelo/i,
  /^p[áa]gina\s+\d+/i,
  /^inmetro\b/i,
  /^nota[s]?:/i,
  /^observa[çc][õo]es/i,
  /^\*+/,
];

export interface PbevParseResult {
  cycleYear: number;
  records: RawPbevRecord[];
  rejectedLines: Array<{ lineNumber: number; rawLine: string; reason: string }>;
}

function isNullMarker(token: string | undefined): boolean {
  if (!token) return true;
  const trimmed = token.trim();
  const upper = trimmed.toUpperCase();
  return (
    trimmed === '' ||
    trimmed === '\\' ||
    trimmed === '-' ||
    trimmed === '--' ||
    upper === 'N/A' ||
    upper === 'N.A.' ||
    upper === 'N.A' ||
    upper === 'NA'
  );
}

function parseBrDecimalPositive(token: string | undefined): string | null {
  if (isNullMarker(token)) return null;
  const normalized = token!.trim().replace(',', '.');
  if (!/^\d+(?:\.\d+)?$/.test(normalized)) return null;
  const numeric = Number(normalized);
  if (!Number.isFinite(numeric) || numeric <= 0) return null;
  return normalized;
}

function parseBrDecimalNonNegative(token: string | undefined): string | null {
  if (isNullMarker(token)) return null;
  const normalized = token!.trim().replace(',', '.');
  if (!/^\d+(?:\.\d+)?$/.test(normalized)) return null;
  const numeric = Number(normalized);
  if (!Number.isFinite(numeric) || numeric < 0) return null;
  return normalized;
}

function parseBooleanAc(token: string): boolean | null {
  const upper = token.toUpperCase();
  if (upper === 'S') return true;
  if (upper === 'N') return false;
  return null;
}

function parseSteering(token: string): SteeringAssistanceKind | null {
  const upper = token.toUpperCase();
  if (upper === 'E') return 'electric';
  if (upper === 'H') return 'hydraulic';
  if (upper === 'EH' || upper === 'E-H') return 'electro_hydraulic';
  if (upper === 'M') return 'mechanical';
  return null;
}

function parseGrade(token: string | undefined): string | null {
  if (!token) return null;
  const upper = token.toUpperCase();
  return ['A', 'B', 'C', 'D', 'E'].includes(upper) ? upper : null;
}

function parseConpetSeal(token: string | undefined): boolean | null {
  if (!token) return null;
  const upper = normalizeSearchText(token).toUpperCase();
  if (upper === 'SIM' || upper === 'S') return true;
  if (upper === 'NAO' || upper === 'N') return false;
  return null;
}

function looksLikeTransmission(token: string): boolean {
  if (!token) return false;
  const upper = token.toUpperCase();
  if (
    upper === '-' ||
    upper === '--' ||
    upper === '\\' ||
    upper === 'N.A.' ||
    upper === 'N.A' ||
    upper === 'NA' ||
    upper === 'N/A'
  ) {
    return true;
  }
  return /^(?:CVT(?:-\d{1,2})?|E-?CVT|M(?:-\d{1,2})?|A(?:-\d{1,2})?|AT(?:-\d{1,2})?|MT(?:-\d{1,2})?|DCT(?:-\d{1,2})?|DTC(?:-\d{1,2})?|DSG(?:-\d{1,2})?|AMT(?:-\d{1,2})?|DHT(?:-\d{1,2})?|REDUTOR|\d{1,2})$/.test(
    upper,
  );
}

function looksLikeEngineToken(token: string): boolean {
  const norm = normalizeSearchText(token);
  if (norm === '-' || norm === '\\') return true;
  if (norm === 'eletrico' || norm === 'eletrica') return true;
  if (/^\d\.\d/.test(norm)) return true;
  if (/^\d+v$/i.test(norm)) return true;
  return false;
}

function findPropulsionAnchor(tokens: string[]): {
  propulsionStart: number;
  propulsionEnd: number;
  propulsion: string;
  transmissionRaw: string;
  acToken: string;
  steeringToken: string;
  fuelToken: string;
} | null {
  // Scan from right to left (within plausible bounds) so e.g. "Elétrico Elétrico A-1 S E VE"
  // picks the actual propulsion token right before transmission/AC/steering/fuel!
  for (let i = tokens.length - 10; i >= 3; i--) {
    // Try 2-token propulsion first
    if (i + 5 < tokens.length) {
      const twoWord = normalizeSearchText(`${tokens[i]} ${tokens[i + 1]}`);
      if (PROPULSION_DOUBLES.has(twoWord)) {
        const trans = tokens[i + 2]!;
        const ac = tokens[i + 3]!.toUpperCase();
        const steer = tokens[i + 4]!.toUpperCase();
        const fuel = tokens[i + 5]!.toUpperCase();
        if (
          looksLikeTransmission(trans) &&
          AC_CODES.has(ac) &&
          STEERING_CODES.has(steer) &&
          FUEL_CODES.has(fuel)
        ) {
          return {
            propulsionStart: i,
            propulsionEnd: i + 2,
            propulsion: `${tokens[i]} ${tokens[i + 1]}`,
            transmissionRaw: trans,
            acToken: ac,
            steeringToken: steer,
            fuelToken: fuel,
          };
        }
      }
    }

    // Try 1-token propulsion
    if (i + 4 < tokens.length) {
      const oneWord = normalizeSearchText(tokens[i]!);
      if (PROPULSION_SINGLES.has(oneWord)) {
        const trans = tokens[i + 1]!;
        const ac = tokens[i + 2]!.toUpperCase();
        const steer = tokens[i + 3]!.toUpperCase();
        const fuel = tokens[i + 4]!.toUpperCase();
        if (
          looksLikeTransmission(trans) &&
          AC_CODES.has(ac) &&
          STEERING_CODES.has(steer) &&
          FUEL_CODES.has(fuel)
        ) {
          return {
            propulsionStart: i,
            propulsionEnd: i + 1,
            propulsion: tokens[i]!,
            transmissionRaw: trans,
            acToken: ac,
            steeringToken: steer,
            fuelToken: fuel,
          };
        }
      }
    }
  }

  return null;
}

function splitIdentityPrefix(prefixTokens: string[]): {
  category: string;
  manufacturer: string;
  model: string;
  version: string;
  engineRaw: string | null;
} | null {
  if (prefixTokens.length < 3) return null;

  let cursor = 0;

  // 1. Match longest known category prefix
  let category = prefixTokens[0]!;
  let matchedCatLen = 1;
  for (const knownCat of KNOWN_CATEGORIES) {
    const catWords = knownCat.split(' ');
    if (prefixTokens.length > catWords.length) {
      const candidate = prefixTokens.slice(0, catWords.length).join(' ');
      if (normalizeSearchText(candidate) === normalizeSearchText(knownCat)) {
        category = knownCat;
        matchedCatLen = catWords.length;
        break;
      }
    }
  }
  cursor += matchedCatLen;

  // 2. Match longest known brand
  const afterCat = prefixTokens.slice(cursor);
  if (afterCat.length < 2) return null;

  let manufacturer = afterCat[0]!;
  let matchedBrandLen = 1;
  for (const knownBrand of KNOWN_BRANDS) {
    const brandWords = knownBrand.split(' ');
    if (afterCat.length > brandWords.length) {
      const candidate = afterCat.slice(0, brandWords.length).join(' ');
      if (normalizeSearchText(candidate) === normalizeSearchText(knownBrand)) {
        manufacturer = candidate;
        matchedBrandLen = brandWords.length;
        break;
      }
    }
  }
  cursor += matchedBrandLen;

  // 3. Remaining tokens: [Model, ...Version, Engine?]
  const remainder = prefixTokens.slice(cursor);
  if (remainder.length === 0) return null;

  let engineRaw: string | null = null;
  let modelVersionTokens = [...remainder];
  const lastTok = modelVersionTokens[modelVersionTokens.length - 1];
  if (modelVersionTokens.length >= 2 && lastTok && looksLikeEngineToken(lastTok)) {
    engineRaw = isNullMarker(lastTok) ? null : lastTok;
    modelVersionTokens = modelVersionTokens.slice(0, -1);
  }

  // Match known multi-word model names
  let model = modelVersionTokens[0]!;
  let modelWordCount = 1;
  for (const knownModel of MULTIWORD_MODELS) {
    const words = knownModel.split(' ');
    if (modelVersionTokens.length >= words.length) {
      const candidate = modelVersionTokens.slice(0, words.length).join(' ');
      if (normalizeSearchText(candidate) === normalizeSearchText(knownModel)) {
        model = candidate;
        modelWordCount = words.length;
        break;
      }
    }
  }

  const versionTokens = modelVersionTokens.slice(modelWordCount);
  const version = versionTokens.length > 0 ? versionTokens.join(' ') : model;

  return {
    category,
    manufacturer,
    model,
    version,
    engineRaw,
  };
}

interface ParsedMetricsTail {
  co2EthanolGkm: string | null;
  co2GasolineOrDieselGkm: string | null;
  co2CombinedGkm: string | null;
  emissionsGrade: string | null;
  ethanolUrbanKmL: string | null;
  ethanolHighwayKmL: string | null;
  ethanolCombinedKmL: string | null;
  gasolineUrbanKmL: string | null;
  gasolineHighwayKmL: string | null;
  gasolineCombinedKmL: string | null;
  dieselUrbanKmL: string | null;
  dieselHighwayKmL: string | null;
  dieselCombinedKmL: string | null;
  electricUrbanKmLe: string | null;
  electricHighwayKmLe: string | null;
  electricCombinedKmLe: string | null;
  electricKwhPer100Km: string | null;
  energyConsumptionMjKm: string | null;
  electricRangeKm: string | null;
  enceCategory: string | null;
  enceGeneral: string | null;
  conpetSeal: boolean | null;
}

function parseMetricsTail(tailTokens: string[], fuelToken: string): ParsedMetricsTail | null {
  if (tailTokens.length < 9) return null;

  // Validate last 3 tokens: ENCE Category, ENCE General, Conpet Seal
  const lastThree = tailTokens.slice(-3);
  const enceCatTok = lastThree[0]!.toUpperCase();
  const enceGenTok = lastThree[1]!.toUpperCase();
  const conpetTok = normalizeSearchText(lastThree[2]!).toUpperCase();

  let hasConpet = false;
  let bodyEnd = tailTokens.length;
  let enceCategory: string | null = null;
  let enceGeneral: string | null = null;
  let conpetSeal: boolean | null = null;

  if (GRADE_CODES.has(enceCatTok) && GRADE_CODES.has(enceGenTok) && CONPET_CODES.has(conpetTok)) {
    hasConpet = true;
    bodyEnd = tailTokens.length - 3;
    enceCategory = parseGrade(enceCatTok);
    enceGeneral = parseGrade(enceGenTok);
    conpetSeal = parseConpetSeal(lastThree[2]);
  } else {
    // Fallback for lines where Conpet column was omitted (only ENCE Cat + ENCE Gen at end)
    const lastTwo = tailTokens.slice(-2);
    const c2 = lastTwo[0]!.toUpperCase();
    const g2 = lastTwo[1]!.toUpperCase();
    if (GRADE_CODES.has(c2) && GRADE_CODES.has(g2)) {
      bodyEnd = tailTokens.length - 2;
      enceCategory = parseGrade(c2);
      enceGeneral = parseGrade(g2);
    } else {
      return null;
    }
  }

  const body = tailTokens.slice(0, bodyEnd);
  if (body.length < 7) return null;

  // First 4 tokens are pollutants: NMOG+NOx, CO, CHO, Pollutant Grade (A-E / \ / -)
  const emissionsGrade = parseGrade(body[3]);
  const metrics = body.slice(4);
  const isDiesel = fuelToken.toUpperCase() === 'D';

  const result: ParsedMetricsTail = {
    co2EthanolGkm: null,
    co2GasolineOrDieselGkm: null,
    co2CombinedGkm: null,
    emissionsGrade,
    ethanolUrbanKmL: null,
    ethanolHighwayKmL: null,
    ethanolCombinedKmL: null,
    gasolineUrbanKmL: null,
    gasolineHighwayKmL: null,
    gasolineCombinedKmL: null,
    dieselUrbanKmL: null,
    dieselHighwayKmL: null,
    dieselCombinedKmL: null,
    electricUrbanKmLe: null,
    electricHighwayKmLe: null,
    electricCombinedKmLe: null,
    electricKwhPer100Km: null,
    energyConsumptionMjKm: null,
    electricRangeKm: null,
    enceCategory,
    enceGeneral,
    conpetSeal: hasConpet ? conpetSeal : null,
  };

  // Layout A (PBEV 2026 official 16-column metrics block):
  // [0..3]: CO2 (ethanol, gas/diesel, combined, aux)
  // [4..6]: Ethanol (urban, highway, combined)
  // [7..9]: Gasoline or Diesel (urban, highway, combined)
  // [10..12]: Electric km/le (urban, highway, combined)
  // [13]: Electric kWh/100km (or auxiliary)
  // [14]: Energy MJ/km
  // [15]: Electric Range km
  if (metrics.length === 16) {
    result.co2EthanolGkm = parseBrDecimalNonNegative(metrics[0]);
    result.co2GasolineOrDieselGkm = parseBrDecimalNonNegative(metrics[1]);
    result.co2CombinedGkm = parseBrDecimalNonNegative(metrics[2]);
    result.ethanolUrbanKmL = parseBrDecimalPositive(metrics[4]);
    result.ethanolHighwayKmL = parseBrDecimalPositive(metrics[5]);
    result.ethanolCombinedKmL = parseBrDecimalPositive(metrics[6]);

    if (isDiesel) {
      result.dieselUrbanKmL = parseBrDecimalPositive(metrics[7]);
      result.dieselHighwayKmL = parseBrDecimalPositive(metrics[8]);
      result.dieselCombinedKmL = parseBrDecimalPositive(metrics[9]);
    } else {
      result.gasolineUrbanKmL = parseBrDecimalPositive(metrics[7]);
      result.gasolineHighwayKmL = parseBrDecimalPositive(metrics[8]);
      result.gasolineCombinedKmL = parseBrDecimalPositive(metrics[9]);
    }

    result.electricUrbanKmLe = parseBrDecimalPositive(metrics[10]);
    result.electricHighwayKmLe = parseBrDecimalPositive(metrics[11]);
    result.electricCombinedKmLe = parseBrDecimalPositive(metrics[12]);
    result.electricKwhPer100Km = parseBrDecimalPositive(metrics[13]);
    result.energyConsumptionMjKm = parseBrDecimalPositive(metrics[14]);
    result.electricRangeKm = parseBrDecimalPositive(metrics[15]);
    return result;
  }

  // Layout B (15-column variant: 3 CO2 cols + 3 eth + 3 gas/diesel + 4 elec + 1 MJ + 1 range,
  // OR 4 CO2 cols + 3 eth + 3 gas/diesel + 3 elec + 1 MJ + 1 range)
  if (metrics.length === 15) {
    result.co2EthanolGkm = parseBrDecimalNonNegative(metrics[0]);
    result.co2GasolineOrDieselGkm = parseBrDecimalNonNegative(metrics[1]);
    result.co2CombinedGkm = parseBrDecimalNonNegative(metrics[2]);
    result.ethanolUrbanKmL = parseBrDecimalPositive(metrics[4]);
    result.ethanolHighwayKmL = parseBrDecimalPositive(metrics[5]);
    result.ethanolCombinedKmL = parseBrDecimalPositive(metrics[6]);

    if (isDiesel) {
      result.dieselUrbanKmL = parseBrDecimalPositive(metrics[7]);
      result.dieselHighwayKmL = parseBrDecimalPositive(metrics[8]);
      result.dieselCombinedKmL = parseBrDecimalPositive(metrics[9]);
    } else {
      result.gasolineUrbanKmL = parseBrDecimalPositive(metrics[7]);
      result.gasolineHighwayKmL = parseBrDecimalPositive(metrics[8]);
      result.gasolineCombinedKmL = parseBrDecimalPositive(metrics[9]);
    }

    result.electricUrbanKmLe = parseBrDecimalPositive(metrics[10]);
    result.electricHighwayKmLe = parseBrDecimalPositive(metrics[11]);
    result.electricCombinedKmLe = parseBrDecimalPositive(metrics[12]);
    result.energyConsumptionMjKm = parseBrDecimalPositive(metrics[13]);
    result.electricRangeKm = parseBrDecimalPositive(metrics[14]);
    return result;
  }

  // Layout C (Legacy 2022–2024 PBEV: urban + highway only, no combined column):
  // 10 or 11 tokens: [CO2 (2-3)] [Eth (2)] [Gas/Diesel (2)] [Elec (2)] [MJ/km] [Range]
  if (metrics.length === 10 || metrics.length === 11) {
    const offset = metrics.length === 11 ? 3 : 2;
    result.co2EthanolGkm = parseBrDecimalNonNegative(metrics[0]);
    result.co2GasolineOrDieselGkm = parseBrDecimalNonNegative(metrics[1]);
    if (offset === 3) {
      result.co2CombinedGkm = parseBrDecimalNonNegative(metrics[2]);
    }
    result.ethanolUrbanKmL = parseBrDecimalPositive(metrics[offset]);
    result.ethanolHighwayKmL = parseBrDecimalPositive(metrics[offset + 1]);
    if (isDiesel) {
      result.dieselUrbanKmL = parseBrDecimalPositive(metrics[offset + 2]);
      result.dieselHighwayKmL = parseBrDecimalPositive(metrics[offset + 3]);
    } else {
      result.gasolineUrbanKmL = parseBrDecimalPositive(metrics[offset + 2]);
      result.gasolineHighwayKmL = parseBrDecimalPositive(metrics[offset + 3]);
    }
    result.electricUrbanKmLe = parseBrDecimalPositive(metrics[offset + 4]);
    result.electricHighwayKmLe = parseBrDecimalPositive(metrics[offset + 5]);
    result.energyConsumptionMjKm = parseBrDecimalPositive(metrics[offset + 6]);
    result.electricRangeKm = parseBrDecimalPositive(metrics[offset + 7]);
    return result;
  }

  // Layout D (Legacy 2015–2021 PBEV: 8 or 9 tokens without electric columns)
  if (metrics.length === 8 || metrics.length === 9) {
    const offset = metrics.length === 9 ? 3 : 2;
    result.co2EthanolGkm = parseBrDecimalNonNegative(metrics[0]);
    result.co2GasolineOrDieselGkm = parseBrDecimalNonNegative(metrics[1]);
    result.ethanolUrbanKmL = parseBrDecimalPositive(metrics[offset]);
    result.ethanolHighwayKmL = parseBrDecimalPositive(metrics[offset + 1]);
    if (isDiesel) {
      result.dieselUrbanKmL = parseBrDecimalPositive(metrics[offset + 2]);
      result.dieselHighwayKmL = parseBrDecimalPositive(metrics[offset + 3]);
    } else {
      result.gasolineUrbanKmL = parseBrDecimalPositive(metrics[offset + 2]);
      result.gasolineHighwayKmL = parseBrDecimalPositive(metrics[offset + 3]);
    }
    result.energyConsumptionMjKm = parseBrDecimalPositive(metrics[offset + 4]);
    result.electricRangeKm = parseBrDecimalPositive(metrics[offset + 5]);
    return result;
  }

  return null;
}

/**
 * Pure, deterministic, network-free parser for official Inmetro PBEV (2015–2026) text lines.
 * Preserves exact Brazilian decimal strings converted to canonical dot notation (`9,3` -> `9.3`)
 * and treats `\` / `-` markers explicitly as `null` (never zero).
 */
export function parsePbevTextLines(
  text: string,
  cycleYear: number,
  evidenceDefaults?: Partial<Evidence>,
): PbevParseResult {
  const records: RawPbevRecord[] = [];
  const rejectedLines: Array<{ lineNumber: number; rawLine: string; reason: string }> = [];

  const sourceUrl =
    evidenceDefaults?.url ??
    INMETRO_PBEV_DEFAULT_URLS[cycleYear] ??
    'https://www.gov.br/inmetro/pt-br/assuntos/regulamentacao/avaliacao-da-conformidade/programa-brasileiro-de-etiquetagem/tabelas-de-eficiencia-energetica/veiculos-automotivos-pbe-veicular';
  const retrievedAt = evidenceDefaults?.retrievedAt ?? new Date().toISOString();
  const contentHash =
    evidenceDefaults?.contentHash ?? createHash('sha256').update(text).digest('hex');

  const lines = text.split(/\r?\n/);

  for (let idx = 0; idx < lines.length; idx++) {
    const rawLine = lines[idx]?.replace(/\s+/g, ' ').trim() ?? '';
    const lineNumber = idx + 1;

    if (!rawLine || rawLine.length < 25) continue;
    if (HEADER_SKIP_PATTERNS.some((rx) => rx.test(rawLine))) continue;

    const normalizedLine = rawLine
      .replace(/\b(CVT|E-?CVT|M|A|AT|MT|DCT|DTC|DSG|AMT|DHT)\s+-\s+(\d{1,2})\b/gi, '$1-$2')
      .replace(/\bAutom[áa]tica\s*\(A\)/gi, 'A')
      .replace(/\bManual\s*\(M\)/gi, 'M');
    const tokens = normalizedLine.split(' ');
    const anchor = findPropulsionAnchor(tokens);
    if (!anchor) {
      // Only log as rejected if it looks like a data row (starts with a known category)
      const normLine = normalizeSearchText(rawLine);
      const startsWithCategory = KNOWN_CATEGORIES.some((cat) =>
        normLine.startsWith(normalizeSearchText(cat) + ' '),
      );
      if (startsWithCategory) {
        rejectedLines.push({
          lineNumber,
          rawLine,
          reason: 'Âncora propulsão/câmbio/A-C/direção/combustível não reconhecida.',
        });
      }
      continue;
    }

    const prefixTokens = tokens.slice(0, anchor.propulsionStart);
    const identity = splitIdentityPrefix(prefixTokens);
    if (!identity) {
      rejectedLines.push({
        lineNumber,
        rawLine,
        reason: 'Prefixo de identidade (categoria/marca/modelo/versão) incompleto.',
      });
      continue;
    }

    const fuelIndex = anchor.propulsionEnd + 3;
    const tailTokens = tokens.slice(fuelIndex + 1);
    const parsedTail = parseMetricsTail(tailTokens, anchor.fuelToken);
    if (!parsedTail) {
      rejectedLines.push({
        lineNumber,
        rawLine,
        reason: `Bloco numérico/ENCE incompatível (${tailTokens.length} tokens após combustível).`,
      });
      continue;
    }

    const evidence: Evidence = {
      sourceId: evidenceDefaults?.sourceId ?? 'inmetro-pbev',
      sourceName: evidenceDefaults?.sourceName ?? `Inmetro PBEV ${cycleYear}`,
      sourceTier: 'primary',
      url: sourceUrl,
      documentLocator: `PBEV ${cycleYear} · linha ${lineNumber}`,
      licenseId: evidenceDefaults?.licenseId ?? 'dados-abertos-gov-br',
      retrievedAt,
      referencePeriod: String(cycleYear),
      methodology: `Inmetro PBE Veicular Ciclo ${cycleYear} (NBR 7024 / ciclo urbano-estrada)`,
      market: 'BR',
      contentHash,
    };

    records.push({
      cycleYear,
      category: identity.category,
      manufacturer: identity.manufacturer,
      model: identity.model,
      version: identity.version,
      engineRaw: identity.engineRaw,
      propulsion: anchor.propulsion,
      transmissionRaw: isNullMarker(anchor.transmissionRaw) ? null : anchor.transmissionRaw,
      hasAirConditioning: parseBooleanAc(anchor.acToken),
      steeringType: parseSteering(anchor.steeringToken),
      fuelRaw: anchor.fuelToken,
      ethanolUrbanKmL: parsedTail.ethanolUrbanKmL,
      ethanolHighwayKmL: parsedTail.ethanolHighwayKmL,
      ethanolCombinedKmL: parsedTail.ethanolCombinedKmL,
      gasolineUrbanKmL: parsedTail.gasolineUrbanKmL,
      gasolineHighwayKmL: parsedTail.gasolineHighwayKmL,
      gasolineCombinedKmL: parsedTail.gasolineCombinedKmL,
      dieselUrbanKmL: parsedTail.dieselUrbanKmL,
      dieselHighwayKmL: parsedTail.dieselHighwayKmL,
      dieselCombinedKmL: parsedTail.dieselCombinedKmL,
      electricUrbanKmLe: parsedTail.electricUrbanKmLe,
      electricHighwayKmLe: parsedTail.electricHighwayKmLe,
      electricCombinedKmLe: parsedTail.electricCombinedKmLe,
      electricKwhPer100Km: parsedTail.electricKwhPer100Km,
      energyConsumptionMjKm: parsedTail.energyConsumptionMjKm,
      electricRangeKm: parsedTail.electricRangeKm,
      co2EthanolGkm: parsedTail.co2EthanolGkm,
      co2GasolineOrDieselGkm: parsedTail.co2GasolineOrDieselGkm,
      co2CombinedGkm: parsedTail.co2CombinedGkm,
      emissionsGrade: parsedTail.emissionsGrade,
      enceCategory: parsedTail.enceCategory,
      enceGeneral: parsedTail.enceGeneral,
      conpetSeal: parsedTail.conpetSeal,
      rawLine,
      evidence,
    });
  }

  return {
    cycleYear,
    records,
    rejectedLines,
  };
}

/**
 * Multi-platform PDF text extractor built on `unpdf` (`extractText`).
 * Zero native binary dependencies (works across macOS, Linux, Windows, and serverless runtimes).
 */
export async function extractPbevTextFromPdfBuffer(pdfBuffer: Uint8Array): Promise<string> {
  const { text } = await extractText(new Uint8Array(pdfBuffer), { mergePages: false });
  return Array.isArray(text) ? text.join('\n') : String(text);
}

export interface InmetroPbevProviderConfig {
  fetcher?: IngestionFetcher;
}

/**
 * Concrete adapter implementing `ConsumptionDataProvider` for official Inmetro PBEV PDFs (2015–2026).
 */
export class InmetroPbevProvider implements ConsumptionDataProvider {
  readonly providerId = 'inmetro-pbev';
  readonly sourceMetadata: DataSourceRegistration = {
    id: 'inmetro-pbev',
    name: 'Inmetro — Programa Brasileiro de Etiquetagem Veicular (PBEV)',
    sourceTier: 'primary',
    baseUrl:
      'https://www.gov.br/inmetro/pt-br/assuntos/regulamentacao/avaliacao-da-conformidade/programa-brasileiro-de-etiquetagem/tabelas-de-eficiencia-energetica/veiculos-automotivos-pbe-veicular',
    licenseId: 'dados-abertos-gov-br',
    termsUrl: 'https://www.gov.br/inmetro/pt-br',
    attributionText: 'Dados oficiais de eficiência energética e consumo — Inmetro PBEV (Dados Abertos Federais).',
  };

  private readonly fetcher: IngestionFetcher;

  constructor(config: InmetroPbevProviderConfig = {}) {
    this.fetcher = config.fetcher ?? safeIngestionFetch;
  }

  async fetchCycleRecords(options: PbevFetchOptions): Promise<PbevBatchPayload> {
    let buffer: Uint8Array;
    let sourceUrl =
      options.pdfUrl ??
      INMETRO_PBEV_DEFAULT_URLS[options.cycleYear] ??
      this.sourceMetadata.baseUrl;

    if (options.pdfBuffer) {
      buffer = options.pdfBuffer;
    } else if (options.pdfPath) {
      const fileBytes = await readFile(options.pdfPath);
      buffer = new Uint8Array(fileBytes);
    } else {
      const targetUrl = options.pdfUrl ?? INMETRO_PBEV_DEFAULT_URLS[options.cycleYear];
      if (!targetUrl) {
        throw new DomainError(
          'VALIDATION_ERROR',
          `URL padrão do ciclo PBEV ${options.cycleYear} não mapeada. Informe pdfUrl ou pdfPath.`,
          400,
        );
      }
      const res = await this.fetcher(targetUrl, {
        timeoutMs: 30_000,
        maxBytes: 25_000_000,
        retries: 2,
      });
      if (!res.ok) {
        throw new DomainError(
          'SERVICE_UNAVAILABLE',
          `Inmetro PBEV retornou HTTP ${res.status} ao baixar ciclo ${options.cycleYear}.`,
          502,
        );
      }
      buffer = res.buffer;
      sourceUrl = res.finalUrl;
    }

    const contentHash = createHash('sha256').update(buffer).digest('hex');
    const extractedText = await extractPbevTextFromPdfBuffer(buffer);
    const parsed = parsePbevTextLines(extractedText, options.cycleYear, {
      sourceId: this.providerId,
      sourceName: `Inmetro PBEV ${options.cycleYear}`,
      url: sourceUrl,
      licenseId: this.sourceMetadata.licenseId,
      contentHash,
      retrievedAt: new Date().toISOString(),
    });

    return {
      cycleYear: options.cycleYear,
      records: parsed.records,
      rejectedLines: parsed.rejectedLines,
      contentHash,
      sourceUrl,
    };
  }
}
