import { DomainError } from '@/shared/errors';
import { centsToBrl } from '@/shared/money';
import type {
  AspirationKind,
  CanonicalFuelType,
  DbFuelType,
  EngineSignature,
  NormalizedFipeRecord,
  NormalizedPbevRecord,
  RawFipePriceRecord,
  RawPbevRecord,
  TransmissionKind,
  TransmissionSignature,
} from './ports';

const FIPE_CODE_REGEX = /^\d{6}-\d$/;
const REFERENCE_MONTH_REGEX = /^\d{4}-(0[1-9]|1[0-2])$/;

interface ManufacturerCanonicalEntry {
  canonicalName: string;
  slug: string;
  countryCode: string | null;
}

const MANUFACTURER_ALIASES: Record<string, ManufacturerCanonicalEntry> = {
  'vw - volkswagen': { canonicalName: 'Volkswagen', slug: 'volkswagen', countryCode: 'DE' },
  'vw volkswagen': { canonicalName: 'Volkswagen', slug: 'volkswagen', countryCode: 'DE' },
  volkswagen: { canonicalName: 'Volkswagen', slug: 'volkswagen', countryCode: 'DE' },
  vw: { canonicalName: 'Volkswagen', slug: 'volkswagen', countryCode: 'DE' },

  'gm - chevrolet': { canonicalName: 'Chevrolet', slug: 'chevrolet', countryCode: 'US' },
  'gm chevrolet': { canonicalName: 'Chevrolet', slug: 'chevrolet', countryCode: 'US' },
  chevrolet: { canonicalName: 'Chevrolet', slug: 'chevrolet', countryCode: 'US' },
  gm: { canonicalName: 'Chevrolet', slug: 'chevrolet', countryCode: 'US' },

  'mercedes-benz': { canonicalName: 'Mercedes-Benz', slug: 'mercedes-benz', countryCode: 'DE' },
  'mercedes benz': { canonicalName: 'Mercedes-Benz', slug: 'mercedes-benz', countryCode: 'DE' },
  'm.benz': { canonicalName: 'Mercedes-Benz', slug: 'mercedes-benz', countryCode: 'DE' },
  mercedes: { canonicalName: 'Mercedes-Benz', slug: 'mercedes-benz', countryCode: 'DE' },

  fiat: { canonicalName: 'Fiat', slug: 'fiat', countryCode: 'IT' },
  honda: { canonicalName: 'Honda', slug: 'honda', countryCode: 'JP' },
  toyota: { canonicalName: 'Toyota', slug: 'toyota', countryCode: 'JP' },
  hyundai: { canonicalName: 'Hyundai', slug: 'hyundai', countryCode: 'KR' },
  byd: { canonicalName: 'BYD', slug: 'byd', countryCode: 'CN' },
  renault: { canonicalName: 'Renault', slug: 'renault', countryCode: 'FR' },
  nissan: { canonicalName: 'Nissan', slug: 'nissan', countryCode: 'JP' },
  ford: { canonicalName: 'Ford', slug: 'ford', countryCode: 'US' },
  jeep: { canonicalName: 'Jeep', slug: 'jeep', countryCode: 'US' },
  peugeot: { canonicalName: 'Peugeot', slug: 'peugeot', countryCode: 'FR' },
  citroen: { canonicalName: 'Citroën', slug: 'citroen', countryCode: 'FR' },
  'caoa chery': { canonicalName: 'CAOA Chery', slug: 'caoa-chery', countryCode: 'CN' },
  'caoa chery/chery': { canonicalName: 'CAOA Chery', slug: 'caoa-chery', countryCode: 'CN' },
  chery: { canonicalName: 'CAOA Chery', slug: 'caoa-chery', countryCode: 'CN' },
  kia: { canonicalName: 'Kia', slug: 'kia', countryCode: 'KR' },
  'kia motors': { canonicalName: 'Kia', slug: 'kia', countryCode: 'KR' },
  mitsubishi: { canonicalName: 'Mitsubishi', slug: 'mitsubishi', countryCode: 'JP' },
  bmw: { canonicalName: 'BMW', slug: 'bmw', countryCode: 'DE' },
  audi: { canonicalName: 'Audi', slug: 'audi', countryCode: 'DE' },
  volvo: { canonicalName: 'Volvo', slug: 'volvo', countryCode: 'SE' },
  porsche: { canonicalName: 'Porsche', slug: 'porsche', countryCode: 'DE' },
  'land rover': { canonicalName: 'Land Rover', slug: 'land-rover', countryCode: 'GB' },
  ram: { canonicalName: 'RAM', slug: 'ram', countryCode: 'US' },
  gwm: { canonicalName: 'GWM', slug: 'gwm', countryCode: 'CN' },
  'great wall': { canonicalName: 'GWM', slug: 'gwm', countryCode: 'CN' },
  haval: { canonicalName: 'GWM', slug: 'gwm', countryCode: 'CN' },
  mini: { canonicalName: 'MINI', slug: 'mini', countryCode: 'GB' },
  suzuki: { canonicalName: 'Suzuki', slug: 'suzuki', countryCode: 'JP' },
  subaru: { canonicalName: 'Subaru', slug: 'subaru', countryCode: 'JP' },
  lexus: { canonicalName: 'Lexus', slug: 'lexus', countryCode: 'JP' },
  jaguar: { canonicalName: 'Jaguar', slug: 'jaguar', countryCode: 'GB' },
  jac: { canonicalName: 'JAC', slug: 'jac', countryCode: 'CN' },
  dodge: { canonicalName: 'Dodge', slug: 'dodge', countryCode: 'US' },
  chrysler: { canonicalName: 'Chrysler', slug: 'chrysler', countryCode: 'US' },
  'alfa romeo': { canonicalName: 'Alfa Romeo', slug: 'alfa-romeo', countryCode: 'IT' },
  ferrari: { canonicalName: 'Ferrari', slug: 'ferrari', countryCode: 'IT' },
  lamborghini: { canonicalName: 'Lamborghini', slug: 'lamborghini', countryCode: 'IT' },
  maserati: { canonicalName: 'Maserati', slug: 'maserati', countryCode: 'IT' },
  mclaren: { canonicalName: 'McLaren', slug: 'mclaren', countryCode: 'GB' },
  'aston martin': { canonicalName: 'Aston Martin', slug: 'aston-martin', countryCode: 'GB' },
  bentley: { canonicalName: 'Bentley', slug: 'bentley', countryCode: 'GB' },
  'rolls-royce': { canonicalName: 'Rolls-Royce', slug: 'rolls-royce', countryCode: 'GB' },
  tesla: { canonicalName: 'Tesla', slug: 'tesla', countryCode: 'US' },
  geely: { canonicalName: 'Geely', slug: 'geely', countryCode: 'CN' },
  zeekr: { canonicalName: 'Zeekr', slug: 'zeekr', countryCode: 'CN' },
  omoda: { canonicalName: 'Omoda', slug: 'omoda', countryCode: 'CN' },
  jaecoo: { canonicalName: 'Jaecoo', slug: 'jaecoo', countryCode: 'CN' },
  neta: { canonicalName: 'Neta', slug: 'neta', countryCode: 'CN' },
  seres: { canonicalName: 'Seres', slug: 'seres', countryCode: 'CN' },
  troller: { canonicalName: 'Troller', slug: 'troller', countryCode: 'BR' },
};

const BODY_TYPE_ALIASES: Record<string, string> = {
  hatch: 'Hatch',
  hatchback: 'Hatch',
  compacto: 'Hatch',
  subcompacto: 'Hatch',
  microcompacto: 'Hatch',
  seda: 'Sedan',
  sedan: 'Sedan',
  medio: 'Sedan',
  grande: 'Sedan',
  suv: 'SUV',
  'utilitario esportivo': 'SUV',
  'utilitario esportivo compacto': 'SUV',
  'utilitario esportivo grande': 'SUV',
  'fora de estrada': 'SUV',
  picape: 'Picape',
  'pick-up': 'Picape',
  pickup: 'Picape',
  'picape compacta': 'Picape',
  'picape media': 'Picape',
  'picape grande': 'Picape',
  coupe: 'Coupé',
  cupe: 'Coupé',
  esportivo: 'Coupé',
  conversivel: 'Conversível',
  perua: 'Perua',
  sw: 'Perua',
  'station wagon': 'Perua',
  minivan: 'Minivan',
  monovolume: 'Minivan',
  van: 'Van',
  furgao: 'Van',
  comercial: 'Comercial',
};

/**
 * Removes Unicode diacritics (accents) and normalizes whitespace.
 */
export function stripAccents(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeSearchText(value: string): string {
  return stripAccents(value).toLowerCase();
}

export function slugify(value: string): string {
  const cleaned = stripAccents(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || 'unknown';
}

function toTitleCaseWord(word: string): string {
  if (!word) return word;
  if (word.length <= 3 && word === word.toUpperCase() && /^[A-Z0-9]+$/.test(word)) {
    return word;
  }
  return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
}

export function normalizeManufacturerName(raw: string): ManufacturerCanonicalEntry {
  const cleaned = stripAccents(raw);
  const key = cleaned.toLowerCase();

  const direct = MANUFACTURER_ALIASES[key];
  if (direct) return direct;

  // Try matching removing extra punctuation around hyphens/slashes
  const simplifiedKey = key.replace(/\s*[-/]\s*/g, ' ').replace(/\s+/g, ' ').trim();
  const simplified = MANUFACTURER_ALIASES[simplifiedKey];
  if (simplified) return simplified;

  const fallbackName = raw
    .trim()
    .replace(/\s+/g, ' ')
    .split(' ')
    .map(toTitleCaseWord)
    .join(' ');

  return {
    canonicalName: fallbackName || 'Desconhecido',
    slug: slugify(fallbackName || raw),
    countryCode: null,
  };
}

export function normalizeBodyType(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const key = normalizeSearchText(raw);
  if (!key || key === '-' || key === '\\') return null;
  return BODY_TYPE_ALIASES[key] ?? raw.trim();
}

/**
 * Normalizes FIPE, PBEV, and general BR fuel strings to canonical fuel types.
 */
export function normalizeFuelType(
  raw: string,
  hints?: { propulsion?: string | null; versionName?: string | null },
): CanonicalFuelType {
  const token = normalizeSearchText(raw);
  const propulsion = normalizeSearchText(hints?.propulsion ?? '');
  const version = normalizeSearchText(hints?.versionName ?? '');
  const combined = `${token} ${propulsion} ${version}`.trim();

  // 1. Plug-in Hybrid (PHEV)
  if (
    /plug[\s-]?in|\bphev\b|\bdm-i\b|\bprime\b.*hibrid|\be-hybrid\b/.test(combined) ||
    token === 'plug_in_hybrid' ||
    token === 'p' ||
    token === 'g/e' ||
    token === 'f/e'
  ) {
    return 'plug_in_hybrid';
  }

  // 2. Electric (BEV / VE)
  if (
    token === 've' ||
    token === 'electric' ||
    token === 'eletrico' ||
    token === 'eletrica' ||
    /\bbev\b|\b100%\s*eletric/.test(combined) ||
    (propulsion.includes('eletric') && !propulsion.includes('hibrid')) ||
    (token === 'e' && (propulsion.includes('eletric') || /\bev\b|\b\d{2,3}ev\b|eletric/.test(version)))
  ) {
    return 'electric';
  }

  // 3. Hybrid (HEV / MHEV)
  if (
    token === 'hybrid' ||
    token === 'hibrido' ||
    token === 'hibrida' ||
    token === 'h' ||
    /\bhev\b|\bmhev\b|hibrid|hybrid/.test(combined)
  ) {
    return 'hybrid';
  }

  // 4. Flex
  if (
    token === 'flex' ||
    token === 'f' ||
    token === 'flexfuel' ||
    token === 'bicombustivel' ||
    /\bflex\b|total\s*flex|flexpower|econoflex/.test(combined)
  ) {
    return 'flex';
  }

  // 5. Diesel
  if (token === 'diesel' || token === 'd' || /\bdiesel\b|\btdi\b/.test(combined)) {
    return 'diesel';
  }

  // 6. Ethanol / Alcohol (including Inmetro PBEV 2026 "EHR" — Etanol Hidratado Referência)
  if (
    token === 'ethanol' ||
    token === 'etanol' ||
    token === 'alcool' ||
    token === 'a' ||
    token === 'e' ||
    token === 'ehr'
  ) {
    return 'ethanol';
  }

  // 7. Gasoline
  if (token === 'gasoline' || token === 'gasolina' || token === 'g' || /\bgasolin/.test(token)) {
    return 'gasoline';
  }

  throw new DomainError(
    'VALIDATION_ERROR',
    `Tipo de combustível não reconhecido: "${raw}".`,
    400,
    [{ field: 'fuel', message: `Combustível inválido: "${raw}".` }],
  );
}

/**
 * Maps CanonicalFuelType to the exact CHECK-constrained set of `vehicle_versions.fuel_type`.
 */
export function toDbFuelType(fuel: CanonicalFuelType): DbFuelType {
  if (fuel === 'plug_in_hybrid') return 'hybrid';
  return fuel;
}

/**
 * Normalizes FIPE/PBEV model year representations including zero-km sentinels:
 * `null`, `undefined`, `'zero'`, `'0km'`, `0`, `32000`, `'32000'`, or `isZeroKmHint: true`.
 */
export function normalizeModelYear(
  rawYear: number | string | null | undefined,
  isZeroKmHint = false,
): { isZeroKm: boolean; modelYear: number | null } {
  if (isZeroKmHint) {
    return { isZeroKm: true, modelYear: null };
  }

  if (rawYear === null || rawYear === undefined) {
    return { isZeroKm: true, modelYear: null };
  }

  if (typeof rawYear === 'string') {
    const cleaned = normalizeSearchText(rawYear);
    if (
      cleaned === '' ||
      cleaned === 'zero' ||
      cleaned === '0' ||
      cleaned === '0km' ||
      cleaned === '0 km' ||
      cleaned === 'zero km' ||
      cleaned === 'zero-km' ||
      cleaned === '32000'
    ) {
      return { isZeroKm: true, modelYear: null };
    }
    if (!/^\d{4}$/.test(cleaned)) {
      throw new DomainError(
        'VALIDATION_ERROR',
        `Ano-modelo inválido: "${rawYear}".`,
        400,
        [{ field: 'modelYear', message: 'Informe um ano entre 1950 e 2100 ou indicador zero-km.' }],
      );
    }
    const parsed = Number.parseInt(cleaned, 10);
    if (parsed < 1950 || parsed > 2100) {
      throw new DomainError(
        'VALIDATION_ERROR',
        `Ano-modelo fora do intervalo suportado (1950–2100): ${parsed}.`,
        400,
        [{ field: 'modelYear', message: 'Ano-modelo fora do intervalo 1950–2100.' }],
      );
    }
    return { isZeroKm: false, modelYear: parsed };
  }

  if (!Number.isInteger(rawYear)) {
    throw new DomainError(
      'VALIDATION_ERROR',
      `Ano-modelo numérico inválido: ${String(rawYear)}.`,
      400,
      [{ field: 'modelYear', message: 'Ano-modelo deve ser um inteiro.' }],
    );
  }

  if (rawYear === 0 || rawYear === 32000) {
    return { isZeroKm: true, modelYear: null };
  }

  if (rawYear < 1950 || rawYear > 2100) {
    throw new DomainError(
      'VALIDATION_ERROR',
      `Ano-modelo fora do intervalo suportado (1950–2100): ${rawYear}.`,
      400,
      [{ field: 'modelYear', message: 'Ano-modelo fora do intervalo 1950–2100.' }],
    );
  }

  return { isZeroKm: false, modelYear: rawYear };
}

/**
 * Extracts engine displacement, forced induction (turbo vs aspirated), and valve count
 * from FIPE version names or PBEV engine descriptors.
 */
export function extractEngineSignature(
  text: string,
  fuelHint?: CanonicalFuelType,
): EngineSignature {
  const norm = normalizeSearchText(text);

  if (fuelHint === 'electric' || /\b100%\s*eletric|\bbev\b|\b\d{2,3}ev\b/.test(norm)) {
    return {
      displacementLiters: null,
      isTurbo: false,
      aspiration: 'electric',
      valves: null,
      rawToken: 'eletrico',
    };
  }

  const dispMatch = /(?:^|[^0-9.])([1-6]\.\d)(?:\s*(?:l|t|tb|v|tsi|tfsi|tgdi|turbo|flex|mpi|mpfi|16v|12v|8v|24v|\b)|-|\b)/i.exec(
    norm,
  );
  let displacementLiters = dispMatch?.[1] ?? null;

  // Recognize compact BR/GM PBEV engine codes (e.g. 10TAT -> 1.0 turbo, 10MT -> 1.0, 12TAT -> 1.2 turbo)
  const compactCodeMatch = /\b(10|12|13|14|15|16|18|20)(t)?(at|mt)\b|\b(10|12|13|14|15|20)t\b/i.exec(
    norm,
  );
  const compactDigits = compactCodeMatch?.[1] ?? compactCodeMatch?.[4] ?? null;
  const compactHasTurbo = Boolean(compactCodeMatch?.[2] || compactCodeMatch?.[4]);

  if (!displacementLiters && compactDigits) {
    displacementLiters = `${compactDigits[0]}.${compactDigits[1]}`;
  }
  if (!displacementLiters) {
    if (/\bt200\b|\b(?:170|200)\s*tsi\b/i.test(norm)) {
      displacementLiters = '1.0';
    } else if (/\bt270\b/i.test(norm)) {
      displacementLiters = '1.3';
    } else if (/\b250\s*tsi\b/i.test(norm)) {
      displacementLiters = '1.4';
    }
  }

  const valvesMatch = /\b(8|12|16|20|24|32)v\b/i.exec(norm);
  const valves = valvesMatch?.[1] ? Number.parseInt(valvesMatch[1], 10) : null;

  const isTurbo =
    compactHasTurbo ||
    /\bturbo\b|\bt\.?b\.?\b|\btsi\b|\btfsi\b|\bt-?gdi\b|\bt200\b|\bt270\b|\becoboost\b|\bthp\b|\bbiturbo\b|\btce\b|\b\d\.\dt(?:b)?\b/i.test(
      norm,
    );

  const isExplicitAspirated =
    !isTurbo &&
    /\baspirad[oa]\b|\bmpi\b|\bmpfi\b|\bfire\b|\bfirefly\b|\bvhc\b|\bspe\/4\b|\bi-?vtec\b|\bvvt-?i\b/i.test(
      norm,
    );

  let aspiration: AspirationKind = 'unknown';
  if (isTurbo) aspiration = 'turbo';
  else if (isExplicitAspirated) aspiration = 'aspirated';

  const rawToken =
    [displacementLiters, isTurbo ? 'turbo' : null, valves ? `${valves}v` : null]
      .filter(Boolean)
      .join(' ') || null;

  return {
    displacementLiters,
    isTurbo,
    aspiration,
    valves,
    rawToken,
  };
}

/**
 * Extracts transmission type and gear count from FIPE version labels or PBEV transmission codes.
 */
export function extractTransmissionSignature(text: string | null | undefined): TransmissionSignature {
  if (!text) {
    return { type: 'unknown', gears: null, rawToken: null };
  }
  const raw = text.trim();
  const norm = normalizeSearchText(raw);
  if (!norm || norm === '-' || norm === '\\') {
    return { type: 'unknown', gears: null, rawToken: null };
  }

  // Parse gear count patterns like M-5, A-6, DCT-7, CVT-7, 6M, 6 marchas
  const codeGearMatch = /\b(?:m|a|at|mt|dct|dtc|cvt|amt|dsg)[- ]?(\d{1,2})\b/i.exec(norm);
  const wordGearMatch = /\b(\d{1,2})\s*(?:marchas|vel|velocidades|m)\b/i.exec(norm);
  const gearsRaw = codeGearMatch?.[1] ?? wordGearMatch?.[1] ?? null;
  const gears = gearsRaw ? Number.parseInt(gearsRaw, 10) : null;

  let type: TransmissionKind = 'unknown';
  if (/\be-?cvt\b|\bcvt\b|multidrive|xtronic/.test(norm)) {
    type = 'cvt';
  } else if (/\bdct\b|\bdtc\b|\bdsg\b|powershift|s-?tronic|\bpdk\b/.test(norm)) {
    type = 'dct';
  } else if (/\bamt\b|dualogic|i-?motion|easytronic|automatizad/.test(norm)) {
    type = 'automated';
  } else if (/redutor|single[_ -]?speed|\ba-?1\b|^1$/.test(norm)) {
    type = 'single_speed';
  } else if (
    /\baut\.?\b|automatic[oa]?|\bat\b|\ba-\d+\b|tiptronic|steptronic|\bdht\b|\b(?:10|12|13|14|15|16|18|20)t?at\b/.test(
      norm,
    )
  ) {
    type = 'automatic';
  } else if (
    /\bmec\.?\b|\bmanual\b|\bmt\b|\bm-\d+\b|\b(?:10|12|13|14|15|16|18|20)t?mt\b/.test(norm)
  ) {
    type = 'manual';
  }

  return {
    type,
    gears: gears && gears > 0 && gears <= 12 ? gears : null,
    rawToken: raw,
  };
}

/**
 * Generates a stable, deterministic, accent-free canonical key for a vehicle version/year/fuel.
 */
export function buildCanonicalKey(input: {
  manufacturer: string;
  model: string;
  versionName: string;
  modelYear: number | null;
  isZeroKm: boolean;
  fuelType: CanonicalFuelType;
}): string {
  const mfg = normalizeManufacturerName(input.manufacturer).slug;
  const modelSlug = slugify(input.model);
  const versionSlug = slugify(input.versionName);
  const yearSegment = input.isZeroKm || input.modelYear === null ? 'zero-km' : String(input.modelYear);
  return `${mfg}::${modelSlug}::${versionSlug}::${yearSegment}::${input.fuelType}`;
}

/**
 * Validates and normalizes a raw FIPE price record into canonical domain form.
 */
export function normalizeFipeRecord(raw: RawFipePriceRecord): NormalizedFipeRecord {
  const fipeCode = raw.fipeCode.trim();
  if (!FIPE_CODE_REGEX.test(fipeCode)) {
    throw new DomainError(
      'VALIDATION_ERROR',
      `Código FIPE inválido: "${raw.fipeCode}". Esperado NNNNNN-N.`,
      400,
    );
  }

  const referenceMonth = raw.referenceMonth.trim();
  if (!REFERENCE_MONTH_REGEX.test(referenceMonth)) {
    throw new DomainError(
      'VALIDATION_ERROR',
      `Mês de referência FIPE inválido: "${raw.referenceMonth}". Esperado YYYY-MM.`,
      400,
    );
  }

  if (!Number.isSafeInteger(raw.priceCents) || raw.priceCents <= 0) {
    throw new DomainError(
      'DOMAIN_RULE_VIOLATION',
      `Preço FIPE em centavos deve ser inteiro estritamente positivo (recebido: ${String(raw.priceCents)}).`,
      422,
    );
  }

  const mfg = normalizeManufacturerName(raw.manufacturer);
  const model = raw.model.trim().replace(/\s+/g, ' ');
  const versionName = raw.versionName.trim().replace(/\s+/g, ' ');
  if (!model || !versionName) {
    throw new DomainError('VALIDATION_ERROR', 'Modelo e versão FIPE são obrigatórios.', 400);
  }

  const { isZeroKm, modelYear } = normalizeModelYear(raw.modelYear, Boolean(raw.isZeroKm));
  const fuelType = normalizeFuelType(raw.fuel, { versionName });
  const dbFuelType = toDbFuelType(fuelType);
  const bodyType = normalizeBodyType(raw.bodyType);
  const priceCents = BigInt(raw.priceCents);

  return {
    canonicalKey: buildCanonicalKey({
      manufacturer: mfg.canonicalName,
      model,
      versionName,
      modelYear,
      isZeroKm,
      fuelType,
    }),
    fipeCode,
    manufacturer: mfg.canonicalName,
    manufacturerSlug: mfg.slug,
    countryCode: mfg.countryCode,
    model,
    modelSlug: slugify(model),
    versionName,
    modelYear,
    isZeroKm,
    fuelType,
    dbFuelType,
    bodyType,
    vehicleCategory: raw.vehicleCategory ?? 'cars',
    referenceMonth,
    priceCents,
    priceBrl: centsToBrl(priceCents),
    engineSignature: extractEngineSignature(`${model} ${versionName}`, fuelType),
    transmissionSignature: extractTransmissionSignature(versionName),
    evidence: raw.evidence,
  };
}

/**
 * Normalizes a parsed Inmetro PBEV record into canonical form for matching & persistence.
 */
export function normalizePbevRecord(raw: RawPbevRecord): NormalizedPbevRecord {
  const mfg = normalizeManufacturerName(raw.manufacturer);
  const fuelType = normalizeFuelType(raw.fuelRaw, {
    propulsion: raw.propulsion,
    versionName: `${raw.model} ${raw.version} ${raw.engineRaw ?? ''}`,
  });
  const dbFuelType = toDbFuelType(fuelType);
  const combinedEngineText = `${raw.version} ${raw.engineRaw ?? ''}`.trim();

  return {
    ...raw,
    canonicalKey: buildCanonicalKey({
      manufacturer: mfg.canonicalName,
      model: raw.model,
      versionName: `${raw.version} ${raw.engineRaw ?? ''} ${raw.transmissionRaw ?? ''}`.trim(),
      modelYear: raw.cycleYear,
      isZeroKm: false,
      fuelType,
    }),
    manufacturerCanonical: mfg.canonicalName,
    manufacturerSlug: mfg.slug,
    modelSlug: slugify(raw.model),
    fuelType,
    dbFuelType,
    engineSignature: extractEngineSignature(combinedEngineText, fuelType),
    transmissionSignature: extractTransmissionSignature(raw.transmissionRaw),
  };
}
