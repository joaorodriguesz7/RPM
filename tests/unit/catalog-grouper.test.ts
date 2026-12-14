import { describe, expect, it } from 'vitest';
import {
  groupAndCurateCatalogItems,
  resolveDetailSiblingContext,
  type RawCatalogGroupCandidate,
} from '@/modules/catalog/domain/catalog-grouper';

function makeCandidate(overrides: Partial<RawCatalogGroupCandidate> & { id: string }): RawCatalogGroupCandidate {
  return {
    canonicalKey: `canon::${overrides.id}`,
    manufacturer: 'BYD',
    manufacturerSlug: 'byd',
    model: 'Dolphin',
    versionName: 'Dolphin EV GS (Elétrico)',
    modelYear: 2025,
    isZeroKm: false,
    bodyType: 'Hatch',
    fuelType: 'electric',
    fipeCode: '095007-6',
    latestFipePriceBrl: '118955.00',
    latestFipeReferenceMonth: '2026-12',
    fipeStatus: 'verified',
    pbevUrbanKmL: null,
    pbevHighwayKmL: null,
    pbevEnergyMjKm: null,
    pbevFuelLabel: null,
    coverageTier: 'fipe_only',
    verifiedSpecsCount: 0,
    photoUrl: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/a/a0/car.jpg/960px-car.jpg',
    photoAttribution: 'Wikimedia Commons',
    ...overrides,
  };
}

describe('catalog-grouper — smart catalog organization & curation', () => {
  it('collapses BYD Dolphin and Song Plus year duplicates into commercial cards with year selectors', () => {
    const raw: RawCatalogGroupCandidate[] = [
      makeCandidate({ id: 'd-gs-25', modelYear: 2025, latestFipePriceBrl: '118955.00', coverageTier: 'curated_complete', verifiedSpecsCount: 8 }),
      makeCandidate({ id: 'd-gs-26', modelYear: 2026, latestFipePriceBrl: '125997.00', coverageTier: 'fipe_pbev', verifiedSpecsCount: 7 }),
      makeCandidate({ id: 'd-gs-27', modelYear: 2027, latestFipePriceBrl: '129837.00' }),
      makeCandidate({ id: 'd-gs-0k', modelYear: null, isZeroKm: true, latestFipePriceBrl: '147634.00' }),
      makeCandidate({ id: 'd-mini-gl-25', versionName: 'Dolphin Mini GL', fipeCode: '095022-0', modelYear: 2025, latestFipePriceBrl: '98562.00' }),
      makeCandidate({ id: 'd-mini-gl-26', versionName: 'Dolphin Mini GL', fipeCode: '095022-0', modelYear: 2026, latestFipePriceBrl: '104528.00' }),
      makeCandidate({ id: 'd-mini-gs-26', versionName: 'Dolphin Mini GS (Elétrico)', fipeCode: '095010-6', modelYear: 2026, latestFipePriceBrl: '108823.00' }),
      makeCandidate({ id: 'd-plus-25', versionName: 'Dolphin Plus (Elétrico)', fipeCode: '095009-2', modelYear: 2025, latestFipePriceBrl: '143418.00', coverageTier: 'curated_complete', verifiedSpecsCount: 6 }),
      makeCandidate({ id: 'sp-25', model: 'Song Plus', versionName: 'Song Plus 1.5 16V Aut. (Hibrido)', fuelType: 'hybrid', fipeCode: '095005-0', modelYear: 2025, latestFipePriceBrl: '172221.00' }),
      makeCandidate({ id: 'sp-26', model: 'Song Plus', versionName: 'Song Plus 1.5 16V Aut. (Hibrido)', fuelType: 'hybrid', fipeCode: '095005-0', modelYear: 2026, latestFipePriceBrl: '209028.00' }),
      makeCandidate({ id: 'sp-prem-26', model: 'Song Plus', versionName: 'Song Plus Premium 1.5 16V Aut. (Hibrido)', fuelType: 'hybrid', fipeCode: '095017-3', modelYear: 2026, latestFipePriceBrl: '231525.00' }),
      makeCandidate({ id: 'spro-gl-26', model: 'Song Plus', versionName: 'Song Pro GL 1.5 16V Aut. (Hibrido)', fuelType: 'hybrid', fipeCode: '095013-0', modelYear: 2026, latestFipePriceBrl: '157534.00' }),
    ];

    // Scoped search shows all 4 Dolphin commercial cards without year duplication
    const dolphinSearch = groupAndCurateCatalogItems(
      raw.filter((r) => r.model === 'Dolphin'),
      { viewMode: 'curated', sort: 'relevance', isScopedQuery: true },
    );
    expect(dolphinSearch.items).toHaveLength(4);
    expect(dolphinSearch.totalRawVersions).toBe(8);

    const evGs = dolphinSearch.items.find((i) => i.commercialTrim === 'EV GS');
    expect(evGs?.variants).toHaveLength(4);
    expect(evGs?.variants?.map((v) => (v.isZeroKm ? '0km' : v.modelYear))).toEqual([
      '0km',
      2027,
      2026,
      2025,
    ]);
    // Submodel separation: Dolphin Mini is cleanly distinct from Dolphin
    expect(dolphinSearch.items.some((i) => i.subModel === 'Dolphin Mini' && i.commercialTrim === 'GL')).toBe(true);

    // Default curated view caps each family to MAX_CURATED_GROUPS_PER_FAMILY (3) and records hidden groups
    const curated = groupAndCurateCatalogItems(raw, {
      viewMode: 'curated',
      sort: 'relevance',
      isScopedQuery: false,
    });
    const dolphinCurated = curated.items.filter((i) => i.model === 'Dolphin');
    expect(dolphinCurated).toHaveLength(3);
    expect(dolphinCurated[0]?.familyHiddenGroups).toBe(1);

    const songCurated = curated.items.filter((i) => i.model === 'Song Plus');
    expect(songCurated).toHaveLength(3);
    expect(songCurated.some((i) => i.subModel === 'Song Pro')).toBe(true);
  });

  it('unifies transmission (Manual/Automático) and powertrain selectors on Onix, Prisma, Gol, HB20 and Corolla while keeping distinct generations separate', () => {
    const raw: RawCatalogGroupCandidate[] = [
      // Onix Hatch: 1.0 Flex Mec + 1.0 Turbo Mec + 1.0 Turbo Aut
      makeCandidate({ id: 'onix-10-mec-25', manufacturer: 'Chevrolet', model: 'Onix', versionName: 'ONIX HATCH 1.0 12V Flex 5p Mec.', fuelType: 'flex', fipeCode: '004519-5', modelYear: 2025, dbTransmissionType: 'manual', latestFipePriceBrl: '68331.00' }),
      makeCandidate({ id: 'onix-tb-mec-26', manufacturer: 'Chevrolet', model: 'Onix', versionName: 'ONIX HATCH 1.0 12V TB 5p Mec.', fuelType: 'flex', fipeCode: '004559-4', modelYear: 2026, latestFipePriceBrl: '83192.00' }),
      makeCandidate({ id: 'onix-tb-aut-26', manufacturer: 'Chevrolet', model: 'Onix', versionName: 'ONIX HATCH 1.0 12V TB Flex 5p Aut.', fuelType: 'flex', fipeCode: '004511-0', modelYear: 2026, dbTransmissionType: 'automatic', latestFipePriceBrl: '86670.00' }),
      // Prisma: G1 (2010) vs G2 LTZ (Manual 2018/2019 + Automático 2019)
      makeCandidate({ id: 'prisma-g1-10', manufacturer: 'Chevrolet', model: 'Prisma', versionName: 'PRISMA Sed. Joy 1.4 8V ECONOFLEX 4p', fuelType: 'flex', fipeCode: '004332-0', modelYear: 2010, latestFipePriceBrl: '26563.00' }),
      makeCandidate({ id: 'prisma-ltz-mec-18', manufacturer: 'Chevrolet', model: 'Prisma', versionName: 'PRISMA Sed. LTZ 1.4 8V FlexPower 4p', fuelType: 'flex', fipeCode: '004434-2', modelYear: 2018, dbTransmissionType: 'manual', latestFipePriceBrl: '59953.00' }),
      makeCandidate({ id: 'prisma-ltz-mec-19', manufacturer: 'Chevrolet', model: 'Prisma', versionName: 'PRISMA Sed. LTZ 1.4 8V FlexPower 4p', fuelType: 'flex', fipeCode: '004434-2', modelYear: 2019, latestFipePriceBrl: '62556.00' }),
      makeCandidate({ id: 'prisma-ltz-aut-19', manufacturer: 'Chevrolet', model: 'Prisma', versionName: 'PRISMA Sed. LTZ 1.4 8V FlexPower 4p Aut.', fuelType: 'flex', fipeCode: '004437-7', modelYear: 2019, dbTransmissionType: 'automatic', latestFipePriceBrl: '64123.00' }),
      // Civic: G11 (2024) vs G10 (2021) vs G6 (1998)
      makeCandidate({ id: 'civic-g11-24', manufacturer: 'Honda', model: 'Civic', versionName: 'Civic Sed.Touring 2.0 16V Aut. (Híbrido)', fuelType: 'hybrid', fipeCode: '014112-7', modelYear: 2024, dbTransmissionType: 'cvt', latestFipePriceBrl: '186482.00' }),
      makeCandidate({ id: 'civic-g10-21', manufacturer: 'Honda', model: 'Civic', versionName: 'Civic Sedan TOURING 1.5 Turbo 16V Aut.4p', fuelType: 'gasoline', fipeCode: '014089-9', modelYear: 2021, dbTransmissionType: 'cvt', latestFipePriceBrl: '146163.00' }),
      makeCandidate({ id: 'civic-g6-98', manufacturer: 'Honda', model: 'Civic', versionName: 'Civic Coupe EX/ EXS 1.6 16V 2p', fuelType: 'gasoline', fipeCode: '014019-8', modelYear: 1998, latestFipePriceBrl: '37008.00' }),
      // HB20: Comfort Plus (1.0 Mec vs 1.0 Turbo Aut) + Sense Plus 2026 (no FIPE)
      makeCandidate({ id: 'hb20-cp-mec', manufacturer: 'Hyundai', model: 'HB20', versionName: 'HB20 Comfort Plus 1.0 Flex 12V Mec.', fuelType: 'flex', fipeCode: '015245-5', modelYear: 2025, dbTransmissionType: 'manual', latestFipePriceBrl: '72728.00', coverageTier: 'curated_complete', verifiedSpecsCount: 6 }),
      makeCandidate({ id: 'hb20-cp-aut', manufacturer: 'Hyundai', model: 'HB20', versionName: 'HB20 Comfort Plus 1.0 TB Flex 12V Aut.', fuelType: 'flex', fipeCode: '015236-6', modelYear: 2025, latestFipePriceBrl: '87979.00' }),
      makeCandidate({ id: 'hb20-sense-nofipe', manufacturer: 'Hyundai', model: 'HB20', versionName: 'HB20 Sense Plus 1.0 Kappa 12V Flex Mec.', fuelType: 'flex', fipeCode: null, modelYear: 2026, latestFipePriceBrl: null, fipeStatus: 'unknown', coverageTier: 'curated_complete', verifiedSpecsCount: 7 }),
    ];

    const grouped = groupAndCurateCatalogItems(raw, {
      viewMode: 'all_groups',
      sort: 'relevance',
      isScopedQuery: true,
    });

    // Onix Hatch combines 1.0 Flex & 1.0 Turbo Flex + Manual & Automático inside ONE card
    const onixHatch = grouped.items.find((i) => i.model === 'Onix');
    expect(onixHatch?.variants).toHaveLength(3);
    expect(new Set(onixHatch?.variants?.map((v) => v.transmissionCategory))).toEqual(
      new Set(['manual', 'automatic']),
    );
    expect(new Set(onixHatch?.variants?.map((v) => v.powertrainLabel))).toEqual(
      new Set(['1.0 Flex', '1.0 Turbo Flex']),
    );

    // Prisma differentiates 1ª geração (2007–2012) from 2ª geração (2013–2019), and propagates Manual to 2019 LTZ same FIPE code
    const prismaCards = grouped.items.filter((i) => i.model === 'Prisma');
    expect(prismaCards).toHaveLength(2);
    const prismaLtz = prismaCards.find((i) => i.commercialTrim === 'LTZ');
    expect(prismaLtz?.generationLabel).toContain('2ª geração');
    const ltz2019Manual = prismaLtz?.variants?.find((v) => v.id === 'prisma-ltz-mec-19');
    expect(ltz2019Manual?.transmissionCategory).toBe('manual');
    const ltz2019Auto = prismaLtz?.variants?.find((v) => v.id === 'prisma-ltz-aut-19');
    expect(ltz2019Auto?.transmissionCategory).toBe('automatic');

    // Civic keeps Touring G11 (2024) separate from Touring G10 (2021) and Coupe G6 (1998)
    const civicCards = grouped.items.filter((i) => i.model === 'Civic');
    expect(civicCards).toHaveLength(3);
    expect(new Set(civicCards.map((c) => c.generationLabel))).toEqual(
      new Set(['11ª geração (2023+)', '10ª geração (2017–2021)', '6ª geração (1995–2000)']),
    );

    // HB20 ranks verified-FIPE Comfort Plus above FIPE-less Sense Plus, never copying FIPE price!
    const hb20Cards = grouped.items.filter((i) => i.model === 'HB20');
    expect(hb20Cards[0]?.commercialTrim).toBe('Comfort Plus');
    expect(hb20Cards[0]?.variants).toHaveLength(2);
    const sense = hb20Cards.find((c) => c.commercialTrim === 'Sense Plus');
    expect(sense?.latestFipePriceBrl).toBeNull();
    expect(sense?.fipeStatus).toBe('unknown');

    // Detail sibling resolution preserves all variants in same group + related trims
    const detailCtx = resolveDetailSiblingContext(
      'prisma-ltz-aut-19',
      raw.filter((r) => r.model === 'Prisma'),
    );
    expect(detailCtx.siblingVariants).toHaveLength(3);
    expect(detailCtx.relatedTrims).toHaveLength(1);
    expect(detailCtx.relatedTrims[0]?.id).toBe('prisma-g1-10');
  });
});
