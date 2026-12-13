import { describe, expect, it } from 'vitest';
import { redactDatabaseUrl, validateDatabaseUrl } from '@/infrastructure/db/env';
import { deduplicateByCanonicalKey } from '@/modules/ingestion/domain/deduplicator';
import { matchVehicleRecord, tokenizeVersion, type MatchableVehicle } from '@/modules/ingestion/domain/matcher';
import {
  buildCanonicalKey,
  extractEngineSignature,
  extractTransmissionSignature,
  normalizeFipeRecord,
  normalizeFuelType,
  normalizeManufacturerName,
  normalizeModelYear,
  stripAccents,
  toDbFuelType,
} from '@/modules/ingestion/domain/normalizer';
import { CuratedVehicleSpecFileSchema } from '../../data/curated-specs/schema';
import { parseEtlCliArgs } from '../../scripts/db/run-etl';
import {
  isAcceptableVehiclePhotoCandidate,
  parseVerifiedWikimediaLicense,
} from '../../scripts/db/seed-verified-photos';

describe('Neon TLS Env Validation & Secret Redaction', () => {
  it('masks credentials in valid and malformed PostgreSQL URLs', () => {
    const masked = redactDatabaseUrl(
      'postgresql://neondb_owner:SuperSecretPass123!@ep-cool-host.us-east-2.aws.neon.tech/neondb?sslmode=require&token=abc',
    );
    expect(masked).not.toContain('SuperSecretPass123!');
    expect(masked).not.toContain('neondb_owner');
    expect(masked).not.toContain('token=abc');
    expect(masked).toContain('ep-cool-host.us-east-2.aws.neon.tech/neondb');
  });

  it('rejects remote Neon hosts without sslmode=require without leaking password', () => {
    const insecureUrl =
      'postgresql://user_x:TopSecret99@ep-demo.us-east-2.aws.neon.tech/neondb';
    let caughtMessage = '';
    try {
      validateDatabaseUrl(insecureUrl, 'DATABASE_URL');
    } catch (err) {
      caughtMessage = err instanceof Error ? err.message : String(err);
    }
    expect(caughtMessage).toContain('sslmode=require');
    expect(caughtMessage).not.toContain('TopSecret99');
  });

  it('accepts remote Neon host with sslmode=require and localhost without sslmode', () => {
    const neonOk = validateDatabaseUrl(
      'postgresql://user:pass@ep-demo.us-east-2.aws.neon.tech/neondb?sslmode=require',
    );
    expect(neonOk.isNeon).toBe(true);
    expect(neonOk.isRemote).toBe(true);
    expect(neonOk.sslMode).toBe('require');

    const localOk = validateDatabaseUrl('postgresql://postgres:postgres@localhost:5432/rpm_dev');
    expect(localOk.isRemote).toBe(false);
    expect(localOk.isNeon).toBe(false);
  });
});

describe('Ingestion Normalizer', () => {
  it('strips accents and normalizes Brazilian automaker aliases', () => {
    expect(stripAccents('Médio Sedã Elétrico Citroën Álcool')).toBe(
      'Medio Seda Eletrico Citroen Alcool',
    );
    expect(normalizeManufacturerName('VW - VolksWagen').canonicalName).toBe('Volkswagen');
    expect(normalizeManufacturerName('GM - Chevrolet').canonicalName).toBe('Chevrolet');
    expect(normalizeManufacturerName('MERCEDES-BENZ').canonicalName).toBe('Mercedes-Benz');
    expect(normalizeManufacturerName('CAOA CHERY/CHERY').canonicalName).toBe('CAOA Chery');
  });

  it('normalizes canonical fuel types including plug_in_hybrid and maps safely to DB CHECK set', () => {
    expect(normalizeFuelType('Gasolina')).toBe('gasoline');
    expect(normalizeFuelType('Álcool')).toBe('ethanol');
    expect(normalizeFuelType('F')).toBe('flex');
    expect(normalizeFuelType('Diesel')).toBe('diesel');
    expect(normalizeFuelType('VE', { propulsion: 'Elétrico' })).toBe('electric');
    expect(normalizeFuelType('E', { propulsion: 'Elétrico' })).toBe('electric');
    expect(normalizeFuelType('Híbrido')).toBe('hybrid');
    expect(normalizeFuelType('G/E', { propulsion: 'Plug-in' })).toBe('plug_in_hybrid');
    expect(toDbFuelType('plug_in_hybrid')).toBe('hybrid');
  });

  it('normalizes is_zero_km sentinels (null, "zero", 32000) and validates concrete model years', () => {
    expect(normalizeModelYear(null)).toEqual({ isZeroKm: true, modelYear: null });
    expect(normalizeModelYear('zero')).toEqual({ isZeroKm: true, modelYear: null });
    expect(normalizeModelYear(32000)).toEqual({ isZeroKm: true, modelYear: null });
    expect(normalizeModelYear('32000')).toEqual({ isZeroKm: true, modelYear: null });
    expect(normalizeModelYear(2026, true)).toEqual({ isZeroKm: true, modelYear: null });
    expect(normalizeModelYear(2024)).toEqual({ isZeroKm: false, modelYear: 2024 });
    expect(() => normalizeModelYear(1890)).toThrow();
  });

  it('builds deterministic accent-free canonical keys and rejects zero FIPE prices', () => {
    const key1 = buildCanonicalKey({
      manufacturer: 'VW - VolksWagen',
      model: 'Gol',
      versionName: 'Gol 1.6 Mi Power Total Flex 8V 4p',
      modelYear: 2003,
      isZeroKm: false,
      fuelType: 'flex',
    });
    const key2 = buildCanonicalKey({
      manufacturer: 'Volkswagen',
      model: 'Gól',
      versionName: 'Gol 1.6 Mi Power Total Flex 8V 4p',
      modelYear: 2003,
      isZeroKm: false,
      fuelType: 'flex',
    });
    expect(key1).toBe(key2);

    expect(() =>
      normalizeFipeRecord({
        fipeCode: '005190-0',
        manufacturer: 'VW - VolksWagen',
        model: 'Gol',
        versionName: 'Gol 1.6',
        modelYear: 2003,
        fuel: 'Flex',
        referenceMonth: '2026-12',
        priceCents: 0,
        evidence: {
          sourceId: 'fipex-api-v1',
          sourceName: 'fipeX',
          sourceTier: 'intermediary',
          url: 'https://api.fipex.com.br/v1/prices',
          licenseId: 'CC0-1.0',
          retrievedAt: '2026-12-12T00:00:00.000Z',
        },
      }),
    ).toThrow();
  });
});

describe('Deterministic Deduplicator', () => {
  it('skips identical duplicates and quarantines conflicting values without silent overwrite', () => {
    const items = [
      { key: '001054-5|1994|gasoline|2026-12', priceCents: 552200 },
      { key: '001054-5|1994|gasoline|2026-12', priceCents: 552200 }, // exact duplicate
      { key: '005190-0|2003|flex|2026-12', priceCents: 2157300 },
      { key: '005190-0|2003|flex|2026-12', priceCents: 2299900 }, // conflicting value!
    ];

    const res = deduplicateByCanonicalKey(items, {
      getKey: (item) => item.key,
      getFingerprint: (item) => String(item.priceCents),
    });

    expect(res.duplicatesSkipped).toBe(1);
    expect(res.uniqueItems).toHaveLength(1);
    expect(res.uniqueItems[0]?.key).toBe('001054-5|1994|gasoline|2026-12');
    expect(res.hasConflicts).toBe(true);
    expect(res.conflicts).toHaveLength(1);
    expect(res.conflicts[0]?.key).toBe('005190-0|2003|flex|2026-12');
    expect(res.conflicts[0]?.fingerprints).toEqual(['2157300', '2299900']);
  });
});

describe('Semi-Automated FIPE ↔ PBEV ↔ Curated Matcher', () => {
  const fipeCatalog: MatchableVehicle[] = [
    {
      canonicalKey: 'honda::city::city-sedan-lx-1-5-flex-16v-4p-aut::2026::flex',
      fipeCode: '014109-7',
      manufacturer: 'Honda',
      model: 'City',
      versionName: 'City Sedan LX 1.5 Flex 16V 4p Aut.',
      modelYear: 2026,
      fuelType: 'flex',
    },
    {
      canonicalKey: 'chevrolet::onix::onix-hatch-1-0-12v-flex-5p-mec::2026::flex',
      fipeCode: '004519-5',
      manufacturer: 'GM - Chevrolet',
      model: 'Onix',
      versionName: 'Onix Hatch 1.0 12V Flex 5p Mec.',
      modelYear: 2026,
      fuelType: 'flex',
    },
    {
      canonicalKey: 'chevrolet::onix::onix-hatch-ltz-1-0-12v-tb-flex-5p-aut::2026::flex',
      fipeCode: '004523-3',
      manufacturer: 'GM - Chevrolet',
      model: 'Onix',
      versionName: 'Onix Hatch LTZ 1.0 12V TB Flex 5p Aut.',
      modelYear: 2026,
      fuelType: 'flex',
    },
  ];

  it('classifies matching Honda City LX 1.5 Flex 2026 CVT ↔ Aut. as exact', () => {
    const decision = matchVehicleRecord(
      {
        canonicalKey: 'honda::city::lx-1-5-16v-cvt::2026::flex',
        manufacturer: 'HONDA',
        model: 'CITY',
        versionName: 'LX 1.5-16V',
        modelYear: 2026,
        fuelType: 'flex',
        engineSignature: extractEngineSignature('LX 1.5-16V', 'flex'),
        transmissionSignature: extractTransmissionSignature('CVT'),
      },
      fipeCatalog,
    );

    expect(decision.classification).toBe('exact');
    expect(decision.matchedCandidateKey).toBe(
      'honda::city::city-sedan-lx-1-5-flex-16v-4p-aut::2026::flex',
    );
    expect(decision.confidence).toBeGreaterThanOrEqual(0.8);
  });

  it('NEVER associates 1.0 Turbo with 1.0 Aspirated even on identical model, year, and fuel', () => {
    const aspiratedOnlyCatalog: MatchableVehicle[] = [fipeCatalog[1]!];

    const turboQuery: MatchableVehicle = {
      canonicalKey: 'chevrolet::onix::onix-1-0-turbo-lt-mec::2026::flex',
      manufacturer: 'Chevrolet',
      model: 'Onix',
      versionName: 'Onix Hatch 1.0 Turbo 12V Flex 5p Mec.',
      modelYear: 2026,
      fuelType: 'flex',
    };

    const decision = matchVehicleRecord(turboQuery, aspiratedOnlyCatalog);
    expect(decision.classification).toBe('ambiguous_blocked');
    expect(decision.matchedCandidateKey).toBeNull();
    expect(decision.reasons.some((r) => r.startsWith('aspiration_conflict'))).toBe(true);
  });

  it('NEVER associates distinct model years, transmissions, or fuels', () => {
    // Distinct model year (2025 vs 2026)
    const wrongYear = matchVehicleRecord(
      {
        canonicalKey: 'honda::city::lx-1-5-16v::2025::flex',
        manufacturer: 'Honda',
        model: 'City',
        versionName: 'City Sedan LX 1.5 Flex 16V Aut.',
        modelYear: 2025,
        fuelType: 'flex',
      },
      fipeCatalog,
    );
    expect(wrongYear.classification).toBe('ambiguous_blocked');
    expect(wrongYear.reasons.some((r) => r.startsWith('model_year_conflict'))).toBe(true);

    // Conflicting transmission (Manual vs Aut.)
    const wrongTrans = matchVehicleRecord(
      {
        canonicalKey: 'honda::city::lx-1-5-16v-manual::2026::flex',
        manufacturer: 'Honda',
        model: 'City',
        versionName: 'City Sedan LX 1.5 Flex 16V Mec.',
        modelYear: 2026,
        fuelType: 'flex',
      },
      fipeCatalog,
    );
    expect(wrongTrans.classification).toBe('ambiguous_blocked');
    expect(wrongTrans.reasons.some((r) => r.startsWith('transmission_conflict'))).toBe(true);

    // Conflicting fuel (Diesel vs Flex)
    const wrongFuel = matchVehicleRecord(
      {
        canonicalKey: 'honda::city::lx-1-5-diesel::2026::diesel',
        manufacturer: 'Honda',
        model: 'City',
        versionName: 'City Sedan LX 1.5 Diesel Aut.',
        modelYear: 2026,
        fuelType: 'diesel',
      },
      fipeCatalog,
    );
    expect(wrongFuel.classification).toBe('ambiguous_blocked');
    expect(wrongFuel.reasons.some((r) => r.startsWith('fuel_conflict'))).toBe(true);
  });

  it('blocks ambiguous ties when two trims score identically', () => {
    const tieCatalog: MatchableVehicle[] = [
      {
        canonicalKey: 'honda::city::ex-1-5-flex-aut::2026::flex',
        manufacturer: 'Honda',
        model: 'City',
        versionName: 'City Sedan EX 1.5 16V Flex Aut.',
        modelYear: 2026,
        fuelType: 'flex',
      },
      {
        canonicalKey: 'honda::city::exl-1-5-flex-aut::2026::flex',
        manufacturer: 'Honda',
        model: 'City',
        versionName: 'City Sedan EXL 1.5 16V Flex Aut.',
        modelYear: 2026,
        fuelType: 'flex',
      },
    ];

    const decision = matchVehicleRecord(
      {
        canonicalKey: 'honda::city::touring-1-5::2026::flex',
        manufacturer: 'Honda',
        model: 'City',
        versionName: 'City Sedan 1.5 16V Flex Aut.',
        modelYear: 2026,
        fuelType: 'flex',
      },
      tieCatalog,
    );
    expect(decision.classification).toBe('ambiguous_blocked');
    expect(decision.matchedCandidateKey).toBeNull();
  });

  it('allows current-cycle PBEV (2026) to match FIPE 0 km while still blocking distinct concrete years (2025/2027) and historical years vs 0 km', () => {
    const zeroKmOnlyCatalog: MatchableVehicle[] = [
      {
        canonicalKey: 'chevrolet::onix::onix-hatch-1-0-12v-flex-5p-mec::zero-km::flex',
        fipeCode: '004519-5',
        manufacturer: 'GM - Chevrolet',
        model: 'Onix',
        versionName: 'Onix Hatch 1.0 12V Flex 5p Mec.',
        modelYear: null,
        isZeroKm: true,
        fuelType: 'flex',
      },
      {
        canonicalKey: 'chevrolet::onix::onix-hatch-1-0-12v-flex-5p-mec::2027::flex',
        fipeCode: '004519-5',
        manufacturer: 'GM - Chevrolet',
        model: 'Onix',
        versionName: 'Onix Hatch 1.0 12V Flex 5p Mec.',
        modelYear: 2027,
        isZeroKm: false,
        fuelType: 'flex',
      },
    ];

    const pbev2026 = matchVehicleRecord(
      {
        canonicalKey: 'chevrolet::onix::10mt-lt1::2026::flex',
        manufacturer: 'CHEVROLET',
        model: 'ONIX',
        versionName: 'ONIX HB 10MT',
        modelYear: 2026,
        isZeroKm: false,
        fuelType: 'flex',
      },
      zeroKmOnlyCatalog,
    );
    expect(pbev2026.classification).toBe('exact');
    expect(pbev2026.matchedCandidateKey).toBe(
      'chevrolet::onix::onix-hatch-1-0-12v-flex-5p-mec::zero-km::flex',
    );
    // Concrete 2027 candidate MUST remain blocked against PBEV 2026
    const eval2027 = pbev2026.evaluations.find((e) => e.candidateKey.includes('::2027::'));
    expect(eval2027?.blocked).toBe(true);
    expect(eval2027?.blockReasons.some((r) => r.startsWith('model_year_conflict:2026!=2027'))).toBe(
      true,
    );

    // Historical 2020 vehicle MUST NOT match 0 km
    const historical2020 = matchVehicleRecord(
      {
        canonicalKey: 'chevrolet::onix::onix-hatch-1-0-12v-flex-5p-mec::2020::flex',
        manufacturer: 'Chevrolet',
        model: 'Onix',
        versionName: 'Onix Hatch 1.0 12V Flex 5p Mec.',
        modelYear: 2020,
        isZeroKm: false,
        fuelType: 'flex',
      },
      [zeroKmOnlyCatalog[0]!],
    );
    expect(historical2020.classification).toBe('ambiguous_blocked');
    expect(historical2020.reasons).toContain('zero_km_mismatch');
  });

  it('does not trigger a false ambiguous_tie when 2026 and 0 km siblings share the exact same fipeCode', () => {
    const siblingsCatalog: MatchableVehicle[] = [
      {
        canonicalKey: 'chevrolet::onix::onix-hatch-1-0-12v-flex-5p-mec::2026::flex',
        fipeCode: '004519-5',
        manufacturer: 'GM - Chevrolet',
        model: 'Onix',
        versionName: 'Onix Hatch 1.0 12V Flex 5p Mec.',
        modelYear: 2026,
        isZeroKm: false,
        fuelType: 'flex',
      },
      {
        canonicalKey: 'chevrolet::onix::onix-hatch-1-0-12v-flex-5p-mec::zero-km::flex',
        fipeCode: '004519-5',
        manufacturer: 'GM - Chevrolet',
        model: 'Onix',
        versionName: 'Onix Hatch 1.0 12V Flex 5p Mec.',
        modelYear: null,
        isZeroKm: true,
        fuelType: 'flex',
      },
    ];

    const decision = matchVehicleRecord(
      {
        canonicalKey: 'chevrolet::onix::hb-10mt::2026::flex',
        manufacturer: 'Chevrolet',
        model: 'Onix',
        versionName: 'Onix HB 10MT Flex',
        modelYear: 2026,
        isZeroKm: false,
        fuelType: 'flex',
      },
      siblingsCatalog,
    );
    expect(decision.classification).toBe('exact');
    expect(decision.matchedCandidateKey).toBe(
      'chevrolet::onix::onix-hatch-1-0-12v-flex-5p-mec::2026::flex',
    );
  });

  it('normalizes Brazilian FIPE/PBEV abbreviations (10TAT, PR2, LT1, HB, NB, Prem., TGDI, 180EV) while keeping turbo/aspirated safety intact', () => {
    const tokens1 = tokenizeVersion('Onix HB 10TAT PR2 12V 5p Alc.');
    expect(tokens1.has('hatch')).toBe(true);
    expect(tokens1.has('1.0')).toBe(true);
    expect(tokens1.has('turbo')).toBe(true);
    expect(tokens1.has('premier')).toBe(true);
    expect(tokens1.has('12v')).toBe(false);
    expect(tokens1.has('5p')).toBe(false);
    expect(tokens1.has('alc')).toBe(false);

    const tokens2 = tokenizeVersion('Onix Plus NB 1.0T Premiu. 16V 4p');
    expect(tokens2.has('sedan')).toBe(true);
    expect(tokens2.has('1.0')).toBe(true);
    expect(tokens2.has('turbo')).toBe(true);
    expect(tokens2.has('premium')).toBe(true);

    const engine10Tat = extractEngineSignature('ONIX 10TAT PR2', 'flex');
    expect(engine10Tat.displacementLiters).toBe('1.0');
    expect(engine10Tat.isTurbo).toBe(true);
    expect(extractTransmissionSignature('ONIX 10TAT PR2').type).toBe('automatic');
    expect(extractTransmissionSignature('ONIX 10MT LT1').type).toBe('manual');

    const brCatalog: MatchableVehicle[] = [
      {
        canonicalKey: 'chevrolet::onix::onix-hatch-premier-1-0-12v-tb-flex-5p-aut::2026::flex',
        fipeCode: '004524-1',
        manufacturer: 'GM - Chevrolet',
        model: 'Onix',
        versionName: 'Onix Hatch Premier 1.0 12V TB Flex 5p Aut.',
        modelYear: 2026,
        fuelType: 'flex',
      },
      {
        canonicalKey: 'hyundai::hb20::hb20-platinum-1-0-tb-flex-12v-aut::zero-km::flex',
        fipeCode: '015239-0',
        manufacturer: 'Hyundai',
        model: 'HB20',
        versionName: 'HB20 Platinum 1.0 TB Flex 12V Aut.',
        modelYear: null,
        isZeroKm: true,
        fuelType: 'flex',
      },
      {
        canonicalKey: 'byd::dolphin::dolphin-ev-eletrico::zero-km::electric',
        fipeCode: '095007-6',
        manufacturer: 'BYD',
        model: 'Dolphin',
        versionName: 'Dolphin EV Aut. (Elétrico)',
        modelYear: null,
        isZeroKm: true,
        fuelType: 'electric',
      },
      {
        canonicalKey: 'toyota::corolla::corolla-altis-premium-hybrid-1-8-16v-flex-aut::2026::hybrid',
        fipeCode: '002182-2',
        manufacturer: 'Toyota',
        model: 'Corolla',
        versionName: 'Corolla Altis Premium Hybrid 1.8 16V Flex Aut.',
        modelYear: 2026,
        fuelType: 'hybrid',
      },
    ];

    const onixMatch = matchVehicleRecord(
      {
        canonicalKey: 'pbev::onix-10tat-pr2',
        manufacturer: 'CHEVROLET',
        model: 'ONIX',
        versionName: 'ONIX HB 10TAT PR2',
        modelYear: 2026,
        fuelType: 'flex',
      },
      brCatalog,
    );
    expect(onixMatch.classification).toBe('exact');
    expect(onixMatch.matchedCandidateKey).toBe(brCatalog[0]!.canonicalKey);

    const hb20Match = matchVehicleRecord(
      {
        canonicalKey: 'pbev::hb20-platinum-tgdi',
        manufacturer: 'HYUNDAI',
        model: 'HB20',
        versionName: 'PLATINUM 1.0 TGDI',
        modelYear: 2026,
        fuelType: 'flex',
        transmissionSignature: extractTransmissionSignature('A-6'),
      },
      brCatalog,
    );
    expect(hb20Match.classification).toBe('exact');
    expect(hb20Match.matchedCandidateKey).toBe(brCatalog[1]!.canonicalKey);

    const dolphinMatch = matchVehicleRecord(
      {
        canonicalKey: 'pbev::byd-dolphin-180ev',
        manufacturer: 'BYD',
        model: 'DOLPHIN',
        versionName: '180EV',
        modelYear: 2026,
        fuelType: 'electric',
        transmissionSignature: extractTransmissionSignature('A-1'),
      },
      brCatalog,
    );
    expect(dolphinMatch.classification).toBe('exact');
    expect(dolphinMatch.matchedCandidateKey).toBe(brCatalog[2]!.canonicalKey);

    const corollaHevMatch = matchVehicleRecord(
      {
        canonicalKey: 'pbev::corolla-altis-prem-hev',
        manufacturer: 'TOYOTA',
        model: 'COROLLA',
        versionName: 'ALTIS PREM. HEV 1.8',
        modelYear: 2026,
        fuelType: 'hybrid',
        transmissionSignature: extractTransmissionSignature('CVT'),
      },
      brCatalog,
    );
    expect(corollaHevMatch.classification).toBe('exact');
    expect(corollaHevMatch.matchedCandidateKey).toBe(brCatalog[3]!.canonicalKey);
  });
});

describe('ETL CLI Preset Parsing & Wikimedia License Guard', () => {
  it('parses scalable ETL presets, years-per-model, curated-fipe-codes, and all-cars-pages', () => {
    const defaults = parseEtlCliArgs([]);
    expect(defaults.source).toBe('all');
    expect(defaults.preset).toBe('br-market');
    expect(defaults.yearsPerModel).toBe(4);
    expect(defaults.curatedFipeCodes).toBe(true);
    expect(defaults.allCarsPages).toBe(0);

    const custom = parseEtlCliArgs([
      '--source=fipe',
      '--preset=matrix10',
      '--max-models=5',
      '--years-per-model=6',
      '--curated-fipe-codes',
      '--all-cars-pages=2',
      '--dry-run',
    ]);
    expect(custom.source).toBe('fipe');
    expect(custom.preset).toBe('matrix10');
    expect(custom.maxModelsPerFamily).toBe(5);
    expect(custom.yearsPerModel).toBe(6);
    expect(custom.curatedFipeCodes).toBe(true);
    expect(custom.allCarsPages).toBe(2);
    expect(custom.dryRun).toBe(true);
  });

  it('enforces verified Wikimedia Commons licenses, attribution, and anti-watermark filters', () => {
    expect(parseVerifiedWikimediaLicense('CC BY-SA 4.0')).toBe('CC-BY-SA-4.0');
    expect(parseVerifiedWikimediaLicense('CC0')).toBe('CC0-1.0');
    expect(parseVerifiedWikimediaLicense('Public domain')).toBe('Public Domain');
    expect(parseVerifiedWikimediaLicense('CC BY-NC-SA 4.0')).toBeNull();
    expect(parseVerifiedWikimediaLicense('CC BY-ND 4.0')).toBeNull();
    expect(parseVerifiedWikimediaLicense('Fair use')).toBeNull();

    const accepted = isAcceptableVehiclePhotoCandidate({
      title: 'File:2024 Chevrolet Onix Premier front.jpg',
      imageUrl: 'https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Onix.jpg/1200px-Onix.jpg',
      sourcePageUrl: 'https://commons.wikimedia.org/wiki/File:2024_Chevrolet_Onix_Premier_front.jpg',
      mime: 'image/jpeg',
      width: 1200,
      height: 800,
      licenseShortName: 'CC BY-SA 4.0',
      artistHtml: '<a href="https://commons.wikimedia.org/wiki/User:AutoFan">AutoFan</a>',
      manufacturer: 'Chevrolet',
      model: 'Onix',
    });
    expect(accepted).not.toBeNull();
    expect(accepted?.licenseId).toBe('CC-BY-SA-4.0');
    expect(accepted?.authorAttribution).toContain('AutoFan');

    // Reject missing attribution for CC-BY-SA
    const noAttr = isAcceptableVehiclePhotoCandidate({
      title: 'File:2024 Chevrolet Onix front.jpg',
      imageUrl: 'https://upload.wikimedia.org/wikipedia/commons/a/ab/Onix.jpg',
      sourcePageUrl: 'https://commons.wikimedia.org/wiki/File:2024_Chevrolet_Onix_front.jpg',
      mime: 'image/jpeg',
      width: 1200,
      height: 800,
      licenseShortName: 'CC BY-SA 4.0',
      manufacturer: 'Chevrolet',
      model: 'Onix',
    });
    expect(noAttr).toBeNull();

    // Reject watermark/interior/non-wikimedia domain
    const badHost = isAcceptableVehiclePhotoCandidate({
      title: 'File:Chevrolet Onix interior.jpg',
      imageUrl: 'https://evil.example.com/onix.jpg',
      sourcePageUrl: 'https://commons.wikimedia.org/wiki/File:Chevrolet_Onix_interior.jpg',
      mime: 'image/jpeg',
      width: 1200,
      height: 800,
      licenseShortName: 'CC0',
      manufacturer: 'Chevrolet',
      model: 'Onix',
    });
    expect(badHost).toBeNull();
  });
});

describe('Curated Specs Layer 3 Zod Governance Schema', () => {
  it('enforces primary HTTPS Evidence and forbids zero numeric metrics', () => {
    const invalidZero = CuratedVehicleSpecFileSchema.safeParse({
      schemaVersion: '1.0',
      market: 'BR',
      batchLabel: 'test-batch',
      entries: [
        {
          manufacturer: 'Honda',
          model: 'City',
          generationCode: 'GN2',
          generationYearStart: 2022,
          versionName: 'City LX 1.5',
          modelYear: 2026,
          fuelType: 'flex',
          specs: [
            {
              attributeKey: 'power_cv',
              attributeGroup: 'motor',
              valueText: null,
              valueNumeric: '0',
              unit: 'cv',
              status: 'verified',
              evidence: {
                sourceId: 'honda-br',
                sourceName: 'Honda Automóveis Brasil',
                sourceTier: 'primary',
                url: 'https://www.honda.com.br/automoveis/city',
                documentLocator: 'Ficha Técnica 2026 p. 1',
                licenseId: 'factual-oem-spec',
                retrievedAt: '2026-12-12T00:00:00.000Z',
              },
            },
          ],
          evidence: [
            {
              sourceId: 'honda-br',
              sourceName: 'Honda Automóveis Brasil',
              sourceTier: 'primary',
              url: 'https://www.honda.com.br/automoveis/city',
              documentLocator: 'Ficha Técnica 2026 p. 1',
              licenseId: 'factual-oem-spec',
              retrievedAt: '2026-12-12T00:00:00.000Z',
            },
          ],
        },
      ],
    });

    expect(invalidZero.success).toBe(false);
  });
});
