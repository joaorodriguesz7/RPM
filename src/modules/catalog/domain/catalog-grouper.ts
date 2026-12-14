import type {
  CatalogRelatedTrim,
  CatalogSort,
  CatalogVariantOption,
  CatalogVehicleSummary,
  CatalogViewMode,
  CoverageTier,
} from '@/shared/api-contracts';

/**
 * Pure, deterministic catalog grouping & curation engine.
 *
 * Strictly zero data deletion and zero fictional popularity/price data:
 * - Groups raw canonical FIPE/curated versions by (manufacturer, model, subModel, generationEra, commercialTrim).
 * - Never creates separate cards exclusively for model-year differences.
 * - Preserves every single real active version inside `variants[]` for dynamic year/transmission/powertrain selection.
 * - Prioritizes representative versions with verified FIPE, verified photos, and richer technical coverage.
 */

export interface RawCatalogGroupCandidate extends CatalogVehicleSummary {
  generationCode?: string | null;
  dbTransmissionType?: string | null;
  dbEngineSummary?: string | null;
}

export interface TransmissionInfo {
  label: string | null;
  category: 'manual' | 'automatic' | null;
}

export interface GroupedCatalogResult {
  items: CatalogVehicleSummary[];
  totalCuratedGroups: number;
  totalAllGroups: number;
  totalRawVersions: number;
}

export const MAX_CURATED_GROUPS_PER_FAMILY = 3;

function stripDiacritics(input: string): string {
  return input
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim();
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function extractTransmissionInfo(
  versionName: string,
  dbTransmissionType?: string | null,
  fuelType?: string | null,
): TransmissionInfo {
  const dbNorm = dbTransmissionType ? stripDiacritics(dbTransmissionType) : '';
  if (dbNorm === 'manual') {
    return { label: 'Manual', category: 'manual' };
  }
  if (dbNorm === 'cvt') {
    return { label: 'CVT', category: 'automatic' };
  }
  if (dbNorm === 'automatic') {
    return { label: 'Automático', category: 'automatic' };
  }
  if (dbNorm === 'dct' || dbNorm === 'automated_manual') {
    return { label: 'Automatizado', category: 'automatic' };
  }
  if (dbNorm === 'single_speed') {
    return { label: 'Automático', category: 'automatic' };
  }

  const norm = stripDiacritics(versionName);
  if (/\b(e-?cvt|cvt|direct\s*shift|multidrive)\b/.test(norm)) {
    return { label: 'CVT', category: 'automatic' };
  }
  if (/\b(aut\.?|automatic[oa]|tiptronic|dsg|powershift|s-?tronic|at\b|at6|at8)\b/.test(norm)) {
    return { label: 'Automático', category: 'automatic' };
  }
  if (/\b(mec\.?|manual|mt\b|mt5|mt6)\b/.test(norm)) {
    return { label: 'Manual', category: 'manual' };
  }

  const fuelNorm = stripDiacritics(fuelType ?? '');
  if (fuelNorm === 'electric' || fuelNorm === 'eletrico' || /\b(eletric[oa]|ev)\b/.test(norm)) {
    return { label: 'Automático', category: 'automatic' };
  }

  return { label: null, category: null };
}

function formatFuelDisplay(fuelType: string, versionName: string): string {
  const normFuel = stripDiacritics(fuelType);
  const normName = stripDiacritics(versionName);
  if (normFuel === 'electric' || normFuel === 'eletrico' || /\b(eletric[oa])\b/.test(normName)) {
    return 'Elétrico';
  }
  if (
    normFuel === 'plug_in_hybrid' ||
    normFuel === 'hybrid' ||
    normFuel === 'hibrido' ||
    /\b(hibrid[oa]|hybrid|dm-i|e:hev)\b/.test(normName)
  ) {
    return 'Híbrido';
  }
  if (normFuel === 'diesel' || /\bdiesel\b/.test(normName)) {
    return 'Diesel';
  }
  if (normFuel === 'flex' || /\b(flex|bi-?fuel|total\s*flex|econoflex|flexpower)\b/.test(normName)) {
    return 'Flex';
  }
  if (normFuel === 'gasoline' || normFuel === 'gasolina') {
    return 'Gasolina';
  }
  if (normFuel === 'ethanol' || normFuel === 'etanol') {
    return 'Etanol';
  }
  return '';
}

export function extractPowertrainLabel(
  versionName: string,
  fuelType: string,
  dbEngineSummary?: string | null,
): string | null {
  const fuelLabel = formatFuelDisplay(fuelType, versionName);
  const normName = stripDiacritics(versionName);
  const normEngine = stripDiacritics(dbEngineSummary ?? '');

  if (fuelLabel === 'Elétrico') {
    return 'Elétrico';
  }

  const dispMatch = /\b([1-6]\.\d)\b/.exec(versionName) ?? /\b([1-6]\.\d)\b/.exec(dbEngineSummary ?? '');
  const displacement = dispMatch?.[1] ?? null;

  const isTurbo =
    /\b(turbo|tb|tgdi|tsi|t-?gdi|t200|t270|ecoboost|thp|tce)\b/.test(normName) ||
    /\b(turbo|tgdi|tsi)\b/.test(normEngine);

  const valveMatch = /\b(6v|8v|12v|16v|24v)\b/i.exec(versionName);
  const valves = valveMatch?.[1]?.toUpperCase() ?? null;

  const parts: string[] = [];
  if (displacement) parts.push(displacement);
  if (isTurbo) parts.push('Turbo');
  if (!isTurbo && valves && displacement && /\bmsi\b/.test(normName)) {
    // Disambiguates e.g. Gol 1.6 MSI 8V (Manual) vs 1.6 MSI 16V (Automático)
    parts.push(valves);
  }
  if (fuelLabel) parts.push(fuelLabel);

  if (parts.length > 0) {
    return parts.join(' ');
  }

  return fuelLabel || null;
}

/**
 * Separates distinct submodels/body variants that FIPE sometimes stores under one model family
 * (e.g., BYD Dolphin Mini vs BYD Dolphin; BYD Song Pro vs BYD Song Plus; Toyota Corolla Cross vs Corolla;
 * Honda Civic Coupe vs Civic Sedan; Chevrolet Onix Plus vs Onix Hatch).
 */
export function extractSubModel(model: string, versionName: string): string {
  const normModel = stripDiacritics(model);
  const normVer = stripDiacritics(versionName);

  if (normModel === 'dolphin' && /\bdolphin\s+mini\b/.test(normVer)) {
    return 'Dolphin Mini';
  }
  if (normModel === 'song plus' && /\bsong\s+pro\b/.test(normVer)) {
    return 'Song Pro';
  }
  if (normModel === 'corolla' && /\bcorolla\s+cross\b/.test(normVer)) {
    return 'Corolla Cross';
  }
  if (normModel === 'civic' && /\bcoupe\b/.test(normVer)) {
    return 'Civic Coupe';
  }
  if (normModel === 'onix' && /\b(plus|sed\.?|sedan)\b/.test(normVer)) {
    return 'Onix Plus';
  }
  if (normModel === 'hb20' && /\bhb20s\b/.test(normVer)) {
    return 'HB20S';
  }
  if (normModel === 'hb20' && /\bhb20x\b/.test(normVer)) {
    return 'HB20X';
  }
  if (normModel === 'yaris' && /\b(sed\.?|sedan)\b/.test(normVer)) {
    return 'Yaris Sedan';
  }
  if (normModel === 'city' && /\bhatch(back)?\b/.test(normVer)) {
    return 'City Hatchback';
  }
  if (normModel === 'gol' && /\(novo\)/.test(normVer)) {
    return 'Gol (novo)';
  }
  if (normModel === 'polo' && /\btrack\b/.test(normVer)) {
    return 'Polo Track';
  }

  return model;
}

interface GenerationDescriptor {
  key: string;
  label: string;
}

/**
 * Assigns truthful generation/facelift eras using known automotive generation breaks
 * for core BR models + automatic year-gap clustering (>= 4 years gap = new era).
 */
function resolveKnownGenerationEra(
  manufacturer: string,
  subModel: string,
  year: number | null,
  isZeroKm: boolean,
  versionName: string,
): GenerationDescriptor | null {
  const effYear = year ?? (isZeroKm ? 2026 : null);
  if (effYear === null) return null;

  const key = `${stripDiacritics(manufacturer)}::${stripDiacritics(subModel)}`;
  const normVer = stripDiacritics(versionName);

  if (key === 'honda::civic' || key === 'honda::civic coupe') {
    if (effYear >= 2023) return { key: 'g11', label: '11ª geração (2023+)' };
    if (effYear >= 2017) return { key: 'g10', label: '10ª geração (2017–2021)' };
    if (effYear >= 2012) return { key: 'g9', label: '9ª geração (2012–2016)' };
    if (effYear >= 2007) return { key: 'g8', label: '8ª geração (2007–2011)' };
    if (effYear >= 2001) return { key: 'g7', label: '7ª geração (2001–2006)' };
    return { key: 'g6', label: '6ª geração (1995–2000)' };
  }

  if (key === 'chevrolet::prisma') {
    if (effYear >= 2013) return { key: 'g2', label: '2ª geração (2013–2019)' };
    return { key: 'g1', label: '1ª geração (2007–2012)' };
  }

  if (key === 'volkswagen::gol' || key === 'volkswagen::gol (novo)') {
    if (/\(novo\)/.test(normVer) || (effYear >= 2009 && effYear <= 2016)) {
      return { key: 'g5-g6', label: 'Gol Novo · G5/G6 (2012–2015)' };
    }
    if (effYear >= 2017) return { key: 'g7-g8', label: 'Fase final · G7/G8 (2017–2022)' };
    return { key: 'classic', label: `Geração anterior (${effYear})` };
  }

  if (key === 'hyundai::hb20' || key === 'hyundai::hb20s') {
    if (effYear >= 2023) return { key: 'g2-fl', label: '2ª geração Facelift (2023+)' };
    if (effYear >= 2020) return { key: 'g2', label: '2ª geração (2020–2022)' };
    return { key: 'g1', label: '1ª geração (2013–2019)' };
  }

  if (key === 'chevrolet::onix' || key === 'chevrolet::onix plus') {
    if (effYear >= 2020) return { key: 'g2', label: '2ª geração (2020+)' };
    return { key: 'g1', label: '1ª geração (2013–2019)' };
  }

  if (key === 'toyota::corolla') {
    if (effYear >= 2020) return { key: 'e210', label: '12ª geração (2020+)' };
    if (effYear >= 2015) return { key: 'e170', label: '11ª geração (2015–2019)' };
    return { key: 'prev', label: `Geração anterior (${effYear})` };
  }

  if (key === 'fiat::strada') {
    if (effYear >= 2021) return { key: 'g2', label: '2ª geração (2021+)' };
    return { key: 'g1', label: '1ª geração (até 2020)' };
  }

  return null;
}

/**
 * Clusters years with gaps >= 4 years into separate contiguous generation eras
 * for models without explicit generation rules.
 */
function buildAutomaticEraMap(
  items: readonly RawCatalogGroupCandidate[],
): Map<string, GenerationDescriptor> {
  const bySubModel = new Map<string, RawCatalogGroupCandidate[]>();
  for (const item of items) {
    const subModel = extractSubModel(item.model, item.versionName);
    const key = `${stripDiacritics(item.manufacturer)}::${stripDiacritics(subModel)}`;
    const bucket = bySubModel.get(key);
    if (bucket) bucket.push(item);
    else bySubModel.set(key, [item]);
  }

  const eraById = new Map<string, GenerationDescriptor>();

  for (const [, subItems] of bySubModel) {
    const years = Array.from(
      new Set(
        subItems
          .map((i) => i.modelYear)
          .filter((y): y is number => typeof y === 'number'),
      ),
    ).sort((a, b) => a - b);

    // Split years whenever gap >= 4 years
    const clusters: number[][] = [];
    for (const yr of years) {
      const last = clusters[clusters.length - 1];
      if (!last || yr - last[last.length - 1]! >= 4) {
        clusters.push([yr]);
      } else {
        last.push(yr);
      }
    }

    const latestCluster = clusters[clusters.length - 1] ?? [];
    for (const item of subItems) {
      const subModel = extractSubModel(item.model, item.versionName);
      const known = resolveKnownGenerationEra(
        item.manufacturer,
        subModel,
        item.modelYear,
        item.isZeroKm,
        item.versionName,
      );
      if (known) {
        eraById.set(item.id, known);
        continue;
      }

      if (clusters.length <= 1) {
        const minY = latestCluster[0];
        const maxY = latestCluster[latestCluster.length - 1];
        const label =
          minY && maxY ? (minY === maxY ? String(minY) : `${minY}–${maxY}`) : 'Linha atual';
        eraById.set(item.id, { key: 'era-0', label });
        continue;
      }

      const targetYear = item.modelYear ?? latestCluster[latestCluster.length - 1];
      const clusterIdx = clusters.findIndex(
        (c) => targetYear !== undefined && targetYear >= c[0]! && targetYear <= c[c.length - 1]!,
      );
      const resolvedIdx = clusterIdx >= 0 ? clusterIdx : clusters.length - 1;
      const cluster = clusters[resolvedIdx]!;
      const minY = cluster[0]!;
      const maxY = cluster[cluster.length - 1]!;
      const label = minY === maxY ? `Linha ${minY}` : `Linha ${minY}–${maxY}`;
      eraById.set(item.id, { key: `era-${resolvedIdx}`, label });
    }
  }

  return eraById;
}

function titleCaseTrim(raw: string): string {
  const UPPER_TOKENS = new Set([
    'EV',
    'GS',
    'GL',
    'GLX',
    'GLS',
    'LT',
    'LTZ',
    'LS',
    'RS',
    'SS',
    'EX',
    'EXL',
    'EXS',
    'LX',
    'DX',
    'XR',
    'XRE',
    'XRX',
    'XEI',
    'SE',
    'SEL',
    'SL',
    'SV',
    'SR',
    'SI',
    'GT',
    'GTS',
    'GTI',
    'MSI',
    'TSI',
    'MPI',
    'PRO',
    'MAX',
    'PCD',
    'SUV',
    'CD',
    'CS',
    'CE',
    'CP',
    'LXS',
    'LXL',
    'GRS',
    'PHEV',
    'PHEV19',
    'PHEV34',
    'HEV',
  ]);
  const MIXED_MAP: Record<string, string> = {
    xei: 'XEi',
    si: 'Si',
    altis: 'Altis',
    'gr-s': 'GR-S',
    'evolut.': 'Evolution',
    evolut: 'Evolution',
    'a.premiu.': 'Altis Premium',
    'a.premiu': 'Altis Premium',
    'prem.': 'Premium',
    prem: 'Premium',
    'plat.': 'Platinum',
    plat: 'Platinum',
    'advant.': 'Advantage',
    advant: 'Advantage',
    'exec.': 'Executive',
    'tour.': 'Touring',
    'sed.': 'Sedan',
    'hat.': 'Hatch',
  };

  return raw
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => {
      const low = word.toLowerCase();
      if (MIXED_MAP[low]) return MIXED_MAP[low];
      const cleanUpper = word.toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (UPPER_TOKENS.has(cleanUpper)) return word.toUpperCase();
      if (/^\d+\.\d+$/.test(word)) return word;
      if (/^[0-9]+p$/i.test(word)) return word.toLowerCase();
      return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
    })
    .join(' ');
}

/**
 * Extracts a clean, deterministic commercial trim key + display label from a raw FIPE version name,
 * collapsing year/transmission/powertrain variations of the same commercial trim into one card
 * while preserving genuinely distinct trims (e.g., Corolla XEi vs Altis vs Altis Premium vs Cross XR;
 * Onix Hatch vs Onix Hatch LT; Dolphin EV GS vs Plus vs Mini GL vs Mini GS).
 */
export function extractCommercialTrim(
  manufacturer: string,
  model: string,
  subModel: string,
  versionName: string,
): { trimKey: string; trimLabel: string } {
  let working = versionName.trim();

  // Normalize known FIPE abbreviations before stripping technical tokens
  working = working
    .replace(/\bALTIS\s*\/\s*A\.?\s*Premiu\.?/gi, 'Altis')
    .replace(/\bAltis\s+Prem\.?/gi, 'Altis Premium')
    .replace(/\bPlat\.?\s+Safety\b/gi, 'Platinum Safety')
    .replace(/\bADVANT\.?/gi, 'Advantage')
    .replace(/\bEvolut\.?\b/gi, 'Evolution')
    .replace(/\bSed\.?\s*Touring\b/gi, 'Touring')
    .replace(/\bSedan\s+Touring\b/gi, 'Touring')
    .replace(/\bSedan\s+EXL\b/gi, 'EXL')
    .replace(/\bJoy\s*\/\s*LS\b/gi, 'Joy / LS')
    .replace(/\bEX\s*\/\s*EXS\b/gi, 'EX / EXS');

  // Remove leading manufacturer / subModel / model tokens
  const prefixes = [
    `${manufacturer} ${subModel}`,
    `${manufacturer} ${model}`,
    subModel,
    model,
    manufacturer,
  ]
    .filter((p) => p.length > 0)
    .sort((a, b) => b.length - a.length);

  for (const prefix of prefixes) {
    const rx = new RegExp(`^${escapeRegExp(prefix)}(?:\\s+|$)`, 'i');
    if (rx.test(working)) {
      working = working.replace(rx, '').trim();
    }
  }

  // Keep 2p vs 4p distinction for Gol (novo) where 2p and 4p are genuinely different body configs
  const keepDoorsForGol =
    stripDiacritics(model) === 'gol' && /\b2p\b/i.test(versionName);

  // Strip technical engine / gearbox / fuel / valve tokens that belong to selectors, NOT separate trim cards
  let cleaned = working
    .replace(/\(novo\)/gi, ' ')
    .replace(/\((h[ií]brido|el[eé]trico|hybrid|electric|flex|gasolina|diesel)\)/gi, ' ')
    .replace(/\b\d\.\d\b/g, ' ')
    .replace(/\b(6v|8v|12v|16v|24v)\b/gi, ' ')
    .replace(/\b\d{2,3}\s*cv\b/gi, ' ')
    .replace(
      /\b(total\s*flex|flexpower|f\.?\s*power|econoflex|flex|gasolina|diesel|etanol|h[ií]brido|el[eé]trico|bi-?fuel)\b/gi,
      ' ',
    )
    .replace(
      /\b(aut\.?|automatic[oa]|mec\.?|manual|cvt|e-?cvt|tiptronic|dsg|powershift|s-?tronic|at|mt)\b/gi,
      ' ',
    )
    .replace(/\b(turbo|tb|tgdi|kappa|mi)\b/gi, ' ')
    .replace(/\b(sed\.?|sedan)\b/gi, ' ');

  if (!keepDoorsForGol) {
    cleaned = cleaned.replace(/\b[2345]p\b/gi, ' ');
  }

  cleaned = cleaned
    .replace(/[.,]+/g, ' ')
    .replace(/\s*\/\s*/g, ' / ')
    .replace(/\s+/g, ' ')
    .trim();

  // Keep Gol 1.6 MSI unified across 8V Mec and 16V Aut, while distinct from Gol 1.0 and Gol (novo)
  if (stripDiacritics(model) === 'gol' && /\bmsi\b/i.test(versionName)) {
    return { trimKey: '1-6-msi', trimLabel: '1.6 MSI' };
  }
  if (stripDiacritics(model) === 'gol' && /\(novo\)/i.test(versionName)) {
    const doors = /\b2p\b/i.test(versionName) ? '2p' : '4p';
    return { trimKey: `1-0-mi-${doors}`, trimLabel: `1.0 Mi ${doors}` };
  }

  // If the entire version name was technical (e.g. "Song Plus 1.5 16V Aut." or "Argo 1.0 6V Flex" or "Gol 1.0 Flex 12V 5p"),
  // preserve a clear, truthful commercial trim label!
  if (!cleaned || cleaned === '/' || /^\d{1,2}$/.test(cleaned)) {
    if (/^\d{1,2}$/.test(cleaned) && /\bphev\s*19\b/i.test(versionName)) {
      return { trimKey: 'phev19', trimLabel: 'PHEV19' };
    }
    if (/^\d{1,2}$/.test(cleaned) && /\bphev\s*34\b/i.test(versionName)) {
      return { trimKey: 'phev34', trimLabel: 'PHEV34' };
    }
    const normSub = stripDiacritics(subModel);
    if (normSub === 'gol') {
      const disp = /\b([12]\.\d)\b/.exec(versionName)?.[1];
      const finalLabel = disp ? `${disp} Flex` : 'Versão padrão';
      return { trimKey: stripDiacritics(finalLabel).replace(/[^a-z0-9]+/g, '-'), trimLabel: finalLabel };
    }
    return { trimKey: 'base', trimLabel: 'Versão padrão' };
  }

  const formatted = titleCaseTrim(cleaned);
  let trimKey = stripDiacritics(formatted).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

  if (!trimKey) {
    trimKey = 'base';
  }

  return { trimKey, trimLabel: formatted };
}

function coverageWeight(tier: CoverageTier): number {
  switch (tier) {
    case 'curated_complete':
      return 36;
    case 'fipe_pbev':
      return 20;
    case 'fipe_only':
      return 0;
  }
}

/**
 * Pure factual score for choosing the default representative variant inside a group
 * (zero invented metrics: strictly FIPE presence, photo presence, coverage tier, recency).
 */
function scoreVariantAsDefault(
  v: RawCatalogGroupCandidate,
  queryTokens: readonly string[],
): number {
  let score = 0;

  // If user typed a specific year / gearbox / engine token in search, prefer the variant matching it!
  if (queryTokens.length > 0) {
    const hay = stripDiacritics(
      `${v.versionName} ${v.modelYear ?? ''} ${v.isZeroKm ? '0km zero km' : ''} ${v.fipeCode ?? ''}`,
    );
    let tokenHits = 0;
    for (const token of queryTokens) {
      if (hay.includes(token)) tokenHits += 1;
    }
    score += tokenHits * 150;
  }

  if (v.latestFipePriceBrl !== null) score += 100;
  if (v.photoUrl !== null) score += 50;
  score += coverageWeight(v.coverageTier);
  score += Math.min(v.verifiedSpecsCount, 12) * 1.5;

  // Prefer recent concrete model years (2025/2026) slightly over 0km placeholder when both have FIPE,
  // while keeping 0km above much older years
  if (v.isZeroKm) {
    score += 14;
  } else if (v.modelYear !== null) {
    if (v.modelYear >= 2025 && v.modelYear <= 2026) score += 18;
    else if (v.modelYear === 2027) score += 16;
    else if (v.modelYear >= 2022) score += 13;
    else if (v.modelYear >= 2018) score += 9;
    else score += Math.max(0, (v.modelYear - 1995) * 0.25);
  }

  return score;
}

/**
 * Pure factual curation score for ranking commercial groups within a model family and across catalog.
 * Strictly based on real data coverage, FIPE availability, photo availability, recency, and richness.
 */
function scoreGroupForCuration(
  rep: RawCatalogGroupCandidate,
  variants: readonly RawCatalogGroupCandidate[],
): number {
  let score = 0;

  const anyFipe = variants.some((v) => v.latestFipePriceBrl !== null);
  const anyPhoto = variants.some((v) => v.photoUrl !== null);
  const bestCoverage = Math.max(...variants.map((v) => coverageWeight(v.coverageTier)));
  const maxSpecs = Math.max(...variants.map((v) => v.verifiedSpecsCount));
  const latestYear = Math.max(
    ...variants.map((v) => (v.isZeroKm ? 2026 : (v.modelYear ?? 0))),
  );

  if (rep.latestFipePriceBrl !== null) score += 60;
  else if (anyFipe) score += 35;

  if (rep.photoUrl !== null) score += 25;
  else if (anyPhoto) score += 15;

  score += bestCoverage;
  score += Math.min(maxSpecs, 12) * 1.5;

  // Multi-year / multi-config richness reflects broader real catalog usefulness
  score += Math.min(variants.length, 6) * 2.5;

  // Recency
  if (latestYear >= 2024) score += 18;
  else if (latestYear >= 2020) score += 12;
  else if (latestYear >= 2015) score += 6;
  else if (latestYear >= 2010) score += 2;

  // Mild structural preference for 4p/5p mainstream body over 2p niche when scores tie
  if (/\b2p\b/i.test(rep.versionName) && !/\bcoupe\b/i.test(rep.versionName)) {
    score -= 6;
  }

  return score;
}

function sortVariantOptions(variants: CatalogVariantOption[]): CatalogVariantOption[] {
  return [...variants].sort((a, b) => {
    // 0 km first, then descending modelYear, then Manual before Automático, then powertrain
    if (a.isZeroKm !== b.isZeroKm) return a.isZeroKm ? -1 : 1;
    const yearDiff = (b.modelYear ?? 0) - (a.modelYear ?? 0);
    if (yearDiff !== 0) return yearDiff;
    const txA = a.transmissionLabel ?? '';
    const txB = b.transmissionLabel ?? '';
    if (txA !== txB) return txA.localeCompare(txB, 'pt-BR');
    return (a.powertrainLabel ?? '').localeCompare(b.powertrainLabel ?? '', 'pt-BR');
  });
}

function toVariantOption(item: RawCatalogGroupCandidate): CatalogVariantOption {
  const tx = extractTransmissionInfo(item.versionName, item.dbTransmissionType, item.fuelType);
  const powertrain = extractPowertrainLabel(
    item.versionName,
    item.fuelType,
    item.dbEngineSummary,
  );
  return {
    id: item.id,
    canonicalKey: item.canonicalKey,
    versionName: item.versionName,
    modelYear: item.modelYear,
    isZeroKm: item.isZeroKm,
    fuelType: item.fuelType,
    transmissionLabel: tx.label,
    transmissionCategory: tx.category,
    powertrainLabel: powertrain,
    fipeCode: item.fipeCode,
    latestFipePriceBrl: item.latestFipePriceBrl,
    latestFipeReferenceMonth: item.latestFipeReferenceMonth,
    fipeStatus: item.fipeStatus,
    pbevUrbanKmL: item.pbevUrbanKmL,
    pbevHighwayKmL: item.pbevHighwayKmL,
    pbevEnergyMjKm: item.pbevEnergyMjKm,
    pbevFuelLabel: item.pbevFuelLabel,
    coverageTier: item.coverageTier,
    verifiedSpecsCount: item.verifiedSpecsCount,
    photoUrl: item.photoUrl,
    photoAttribution: item.photoAttribution,
  };
}

interface InternalGroup {
  groupKey: string;
  familyKey: string;
  manufacturer: string;
  model: string;
  subModel: string;
  commercialTrim: string;
  generationLabel: string;
  generationKey: string;
  members: RawCatalogGroupCandidate[];
  representative: RawCatalogGroupCandidate;
  variants: CatalogVariantOption[];
  curationScore: number;
  summary: CatalogVehicleSummary;
}

function buildInternalGroups(
  rawItems: readonly RawCatalogGroupCandidate[],
  queryTokens: readonly string[],
): InternalGroup[] {
  const eraById = buildAutomaticEraMap(rawItems);
  const buckets = new Map<
    string,
    {
      familyKey: string;
      manufacturer: string;
      model: string;
      subModel: string;
      commercialTrim: string;
      generationLabel: string;
      generationKey: string;
      members: RawCatalogGroupCandidate[];
    }
  >();

  for (const item of rawItems) {
    const subModel = extractSubModel(item.model, item.versionName);
    const era = eraById.get(item.id) ?? { key: 'era-0', label: 'Linha atual' };
    const { trimKey, trimLabel } = extractCommercialTrim(
      item.manufacturer,
      item.model,
      subModel,
      item.versionName,
    );
    const familyKey = `${stripDiacritics(item.manufacturer)}::${stripDiacritics(item.model)}`;
    const groupKey = `${stripDiacritics(item.manufacturer)}::${stripDiacritics(subModel)}::${era.key}::${trimKey}`;

    const existing = buckets.get(groupKey);
    if (existing) {
      existing.members.push(item);
    } else {
      buckets.set(groupKey, {
        familyKey,
        manufacturer: item.manufacturer,
        model: item.model,
        subModel,
        commercialTrim: trimLabel,
        generationLabel: era.label,
        generationKey: era.key,
        members: [item],
      });
    }
  }

  const groups: InternalGroup[] = [];
  for (const [groupKey, bucket] of buckets) {
    const sortedMembers = [...bucket.members].sort(
      (a, b) => scoreVariantAsDefault(b, queryTokens) - scoreVariantAsDefault(a, queryTokens),
    );
    const representative = sortedMembers[0]!;

    // Propagate verified transmission info across identical FIPE codes within the same group
    // (same FIPE code = same mechanical gearbox across model years, e.g., Prisma LTZ 004434-2 Manual 2018 & 2019).
    const txByFipeCode = new Map<string, TransmissionInfo>();
    for (const m of sortedMembers) {
      if (m.fipeCode) {
        const info = extractTransmissionInfo(m.versionName, m.dbTransmissionType, m.fuelType);
        if (info.label && (!txByFipeCode.has(m.fipeCode) || m.dbTransmissionType)) {
          txByFipeCode.set(m.fipeCode, info);
        }
      }
    }

    const resolvedMembers = sortedMembers.map((m) => {
      const ownTx = extractTransmissionInfo(m.versionName, m.dbTransmissionType, m.fuelType);
      const propagatedTx = m.fipeCode ? txByFipeCode.get(m.fipeCode) : undefined;
      const finalTx =
        m.dbTransmissionType
          ? ownTx
          : propagatedTx?.label
            ? propagatedTx
            : ownTx;
      const option = toVariantOption(m);
      return {
        ...option,
        transmissionLabel: finalTx.label,
        transmissionCategory: finalTx.category,
      };
    });

    const repOption = resolvedMembers[0]!;
    const variants = sortVariantOptions(resolvedMembers);
    const curationScore = scoreGroupForCuration(representative, sortedMembers);

    const summary: CatalogVehicleSummary = {
      id: representative.id,
      canonicalKey: representative.canonicalKey,
      manufacturer: representative.manufacturer,
      manufacturerSlug: representative.manufacturerSlug,
      model: representative.model,
      versionName: representative.versionName,
      modelYear: representative.modelYear,
      isZeroKm: representative.isZeroKm,
      bodyType: representative.bodyType,
      fuelType: representative.fuelType,
      fipeCode: representative.fipeCode,
      latestFipePriceBrl: representative.latestFipePriceBrl,
      latestFipeReferenceMonth: representative.latestFipeReferenceMonth,
      fipeStatus: representative.fipeStatus,
      pbevUrbanKmL: representative.pbevUrbanKmL,
      pbevHighwayKmL: representative.pbevHighwayKmL,
      pbevEnergyMjKm: representative.pbevEnergyMjKm,
      pbevFuelLabel: representative.pbevFuelLabel,
      coverageTier: representative.coverageTier,
      verifiedSpecsCount: representative.verifiedSpecsCount,
      photoUrl: representative.photoUrl,
      photoAttribution: representative.photoAttribution,
      subModel: bucket.subModel,
      commercialTrim: bucket.commercialTrim,
      generationLabel: bucket.generationLabel,
      transmissionLabel: repOption.transmissionLabel,
      transmissionCategory: repOption.transmissionCategory,
      powertrainLabel: repOption.powertrainLabel,
      groupKey,
      variants,
    };

    groups.push({
      groupKey,
      familyKey: bucket.familyKey,
      manufacturer: bucket.manufacturer,
      model: bucket.model,
      subModel: bucket.subModel,
      commercialTrim: bucket.commercialTrim,
      generationLabel: bucket.generationLabel,
      generationKey: bucket.generationKey,
      members: sortedMembers,
      representative,
      variants,
      curationScore,
      summary,
    });
  }

  return groups;
}

function compareGroupsBySort(a: InternalGroup, b: InternalGroup, sort: CatalogSort): number {
  switch (sort) {
    case 'relevance':
      return (
        b.curationScore - a.curationScore ||
        a.manufacturer.localeCompare(b.manufacturer, 'pt-BR') ||
        a.subModel.localeCompare(b.subModel, 'pt-BR') ||
        a.commercialTrim.localeCompare(b.commercialTrim, 'pt-BR')
      );
    case 'name_asc':
      return (
        a.manufacturer.localeCompare(b.manufacturer, 'pt-BR') ||
        a.subModel.localeCompare(b.subModel, 'pt-BR') ||
        a.commercialTrim.localeCompare(b.commercialTrim, 'pt-BR') ||
        a.representative.id.localeCompare(b.representative.id)
      );
    case 'name_desc':
      return (
        b.manufacturer.localeCompare(a.manufacturer, 'pt-BR') ||
        b.subModel.localeCompare(a.subModel, 'pt-BR') ||
        b.commercialTrim.localeCompare(a.commercialTrim, 'pt-BR') ||
        a.representative.id.localeCompare(b.representative.id)
      );
    case 'year_desc': {
      const ya = a.representative.isZeroKm ? 9999 : (a.representative.modelYear ?? 0);
      const yb = b.representative.isZeroKm ? 9999 : (b.representative.modelYear ?? 0);
      return yb - ya || b.curationScore - a.curationScore;
    }
    case 'year_asc': {
      const ya = a.representative.isZeroKm ? 9999 : (a.representative.modelYear ?? 9998);
      const yb = b.representative.isZeroKm ? 9999 : (b.representative.modelYear ?? 9998);
      return ya - yb || b.curationScore - a.curationScore;
    }
    case 'fipe_desc': {
      const pa = a.representative.latestFipePriceBrl
        ? Number.parseFloat(a.representative.latestFipePriceBrl)
        : -1;
      const pb = b.representative.latestFipePriceBrl
        ? Number.parseFloat(b.representative.latestFipePriceBrl)
        : -1;
      return pb - pa || b.curationScore - a.curationScore;
    }
    case 'fipe_asc': {
      const pa = a.representative.latestFipePriceBrl
        ? Number.parseFloat(a.representative.latestFipePriceBrl)
        : Number.MAX_SAFE_INTEGER;
      const pb = b.representative.latestFipePriceBrl
        ? Number.parseFloat(b.representative.latestFipePriceBrl)
        : Number.MAX_SAFE_INTEGER;
      return pa - pb || b.curationScore - a.curationScore;
    }
  }
}

/**
 * Interleaves groups across model families for `sort === 'relevance'` so page 1 showcases
 * diverse manufacturers/models instead of repeating the same family 3 times in a row.
 */
function interleaveByFamilyRelevance(groups: readonly InternalGroup[]): InternalGroup[] {
  const byFamily = new Map<string, InternalGroup[]>();
  for (const g of groups) {
    const bucket = byFamily.get(g.familyKey);
    if (bucket) bucket.push(g);
    else byFamily.set(g.familyKey, [g]);
  }

  for (const bucket of byFamily.values()) {
    bucket.sort((a, b) => compareGroupsBySort(a, b, 'relevance'));
  }

  const orderedFamilies = Array.from(byFamily.values()).sort(
    (a, b) => compareGroupsBySort(a[0]!, b[0]!, 'relevance'),
  );

  const result: InternalGroup[] = [];
  const maxDepth = Math.max(0, ...orderedFamilies.map((f) => f.length));
  for (let depth = 0; depth < maxDepth; depth += 1) {
    for (const familyGroups of orderedFamilies) {
      const candidate = familyGroups[depth];
      if (candidate) {
        result.push(candidate);
      }
    }
  }
  return result;
}

export function groupAndCurateCatalogItems(
  rawItems: readonly RawCatalogGroupCandidate[],
  options: {
    viewMode: CatalogViewMode;
    sort: CatalogSort;
    queryTokens?: readonly string[];
    isScopedQuery?: boolean;
    maxPerFamily?: number;
  },
): GroupedCatalogResult {
  const queryTokens = options.queryTokens ?? [];
  const maxPerFamily = options.maxPerFamily ?? MAX_CURATED_GROUPS_PER_FAMILY;
  const allGroups = buildInternalGroups(rawItems, queryTokens);

  // Compute family totals across ALL groups (before curation cap) so UI always knows hidden counts
  const familyGroupsMap = new Map<string, InternalGroup[]>();
  for (const g of allGroups) {
    const bucket = familyGroupsMap.get(g.familyKey);
    if (bucket) bucket.push(g);
    else familyGroupsMap.set(g.familyKey, [g]);
  }

  const selectedGroups: InternalGroup[] = [];
  const applyFamilyCap = options.viewMode === 'curated' && !options.isScopedQuery;

  for (const [, familyGroups] of familyGroupsMap) {
    familyGroups.sort((a, b) => compareGroupsBySort(a, b, 'relevance'));
    const familyTotalGroups = familyGroups.length;
    const familyTotalVersions = familyGroups.reduce((acc, g) => acc + g.members.length, 0);

    const visibleForFamily = applyFamilyCap
      ? familyGroups.slice(0, maxPerFamily)
      : familyGroups;
    const hiddenCount = Math.max(0, familyTotalGroups - visibleForFamily.length);

    for (const g of visibleForFamily) {
      g.summary.familyTotalGroups = familyTotalGroups;
      g.summary.familyTotalVersions = familyTotalVersions;
      g.summary.familyHiddenGroups = hiddenCount;
      selectedGroups.push(g);
    }
  }

  const ordered =
    options.sort === 'relevance' && !options.isScopedQuery
      ? interleaveByFamilyRelevance(selectedGroups)
      : [...selectedGroups].sort((a, b) => compareGroupsBySort(a, b, options.sort));

  return {
    items: ordered.map((g) => g.summary),
    totalCuratedGroups: ordered.length,
    totalAllGroups: allGroups.length,
    totalRawVersions: rawItems.length,
  };
}

/**
 * Resolves sibling variants (same commercial group) and related trims (same model family)
 * for `/api/v1/vehicles/[id]` so the detail page & market page support live Year/Gearbox/Engine switching.
 */
export function resolveDetailSiblingContext(
  targetId: string,
  sameModelRawItems: readonly RawCatalogGroupCandidate[],
): {
  subModel: string | null;
  commercialTrim: string | null;
  generationLabel: string | null;
  transmissionLabel: string | null;
  transmissionCategory: 'manual' | 'automatic' | null;
  powertrainLabel: string | null;
  groupKey: string | null;
  siblingVariants: CatalogVariantOption[];
  relatedTrims: CatalogRelatedTrim[];
} {
  const groups = buildInternalGroups(sameModelRawItems, []);
  const targetGroup = groups.find((g) => g.members.some((m) => m.id === targetId));
  const targetMember = sameModelRawItems.find((m) => m.id === targetId);

  if (!targetGroup || !targetMember) {
    return {
      subModel: null,
      commercialTrim: null,
      generationLabel: null,
      transmissionLabel: null,
      transmissionCategory: null,
      powertrainLabel: null,
      groupKey: null,
      siblingVariants: [],
      relatedTrims: [],
    };
  }

  const tx = extractTransmissionInfo(
    targetMember.versionName,
    targetMember.dbTransmissionType,
    targetMember.fuelType,
  );
  const powertrain = extractPowertrainLabel(
    targetMember.versionName,
    targetMember.fuelType,
    targetMember.dbEngineSummary,
  );

  const relatedTrims: CatalogRelatedTrim[] = groups
    .filter((g) => g.groupKey !== targetGroup.groupKey)
    .sort((a, b) => compareGroupsBySort(a, b, 'relevance'))
    .map((g) => {
      const years = g.variants
        .map((v) => v.modelYear)
        .filter((y): y is number => y !== null)
        .sort((a, b) => a - b);
      const hasZero = g.variants.some((v) => v.isZeroKm);
      const minY = years[0];
      const maxY = years[years.length - 1];
      const yearRangeLabel =
        minY && maxY
          ? minY === maxY
            ? `${minY}${hasZero ? ' · 0 km' : ''}`
            : `${minY}–${maxY}${hasZero ? ' · 0 km' : ''}`
          : hasZero
            ? '0 km'
            : null;
      return {
        id: g.representative.id,
        label:
          g.commercialTrim === 'Versão padrão'
            ? g.subModel
            : `${g.subModel} ${g.commercialTrim}`,
        generationLabel: g.generationLabel,
        subModel: g.subModel,
        yearRangeLabel,
        latestFipePriceBrl: g.representative.latestFipePriceBrl,
        variantCount: g.variants.length,
      };
    });

  return {
    subModel: targetGroup.subModel,
    commercialTrim: targetGroup.commercialTrim,
    generationLabel: targetGroup.generationLabel,
    transmissionLabel: tx.label,
    transmissionCategory: tx.category,
    powertrainLabel: powertrain,
    groupKey: targetGroup.groupKey,
    siblingVariants: targetGroup.variants,
    relatedTrims,
  };
}
