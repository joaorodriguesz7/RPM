import { describe, expect, it } from 'vitest';
import { normalizePbevRecord } from '@/modules/ingestion/domain/normalizer';
import { parsePbevTextLines } from '@/modules/ingestion/infrastructure/inmetro-pbev-parser';

const SAMPLE_PBEV_2026_TEXT = `
PROGRAMA BRASILEIRO DE ETIQUETAGEM VEICULAR - PBEV 2026
TABELA DE EFICIÊNCIA ENERGÉTICA - VEÍCULOS LEVES
Categoria Marca Modelo Versão Motor Propulsão Transmissão A/C Direção Combustível
Médio HONDA CITY LX 1.5-16V Combustão CVT S E F 20 202 1 A 0 116 95 \\ 9,3 10,4 9,8 12,8 15,5 13,9 \\ \\ \\ \\ 1,53 \\ C C -
Compacto BYD DOLPHIN GS Elétrico Elétrico A-1 S E VE \\ \\ \\ A 0 0 0 \\ \\ \\ \\ \\ \\ \\ 51,9 43,5 47,7 \\ 0,42 291 A A SIM
Médio TOYOTA COROLLA ALTIS HYBRID 1.8-16V Híbrido CVT S E F 10 115 1 A 0 74 60 \\ 12,8 11,1 12,0 18,5 15,7 17,1 \\ \\ \\ \\ 1,18 \\ A A SIM
Utilitário Esportivo Grande BYD SONG PLUS DM-i 1.5-16V Plug-in E-CVT S E G/E 12 108 1 A \\ 46 46 \\ \\ \\ \\ 15,1 13,2 14,2 39,4 32,8 36,1 18,4 0,68 68 A A SIM
Picape Grande TOYOTA HILUX SRX 2.8-16V Combustão A-6 S H D 35 180 2 B \\ 210 210 \\ \\ \\ \\ 10,1 11,3 10,6 \\ \\ \\ \\ 2,52 \\ C D -
Utilitário Esportivo Compacto CAOA CHERY TIGGO 5X SPORT 1.5-16V Combustão CVT S E F 18 190 1 A 0 135 112 \\ 6,9 8,1 7,4 9,9 11,5 10,6 \\ \\ \\ \\ 1,98 \\ D D -
Página 1 de 42
`;

describe('Inmetro PBEV 2026 Deterministic Text Parser', () => {
  it('parses the official Honda City LX 1.5-16V Flex 2026 line with exact decimals and null slashes', () => {
    const parsed = parsePbevTextLines(SAMPLE_PBEV_2026_TEXT, 2026);
    expect(parsed.rejectedLines).toHaveLength(0);
    expect(parsed.records).toHaveLength(6);

    const city = parsed.records[0]!;
    expect(city.category).toBe('Médio');
    expect(city.manufacturer).toBe('HONDA');
    expect(city.model).toBe('CITY');
    expect(city.version).toBe('LX');
    expect(city.engineRaw).toBe('1.5-16V');
    expect(city.propulsion).toBe('Combustão');
    expect(city.transmissionRaw).toBe('CVT');
    expect(city.hasAirConditioning).toBe(true);
    expect(city.steeringType).toBe('electric');
    expect(city.fuelRaw).toBe('F');

    // Exact decimal conversions from BR comma notation
    expect(city.ethanolUrbanKmL).toBe('9.3');
    expect(city.ethanolHighwayKmL).toBe('10.4');
    expect(city.ethanolCombinedKmL).toBe('9.8');
    expect(city.gasolineUrbanKmL).toBe('12.8');
    expect(city.gasolineHighwayKmL).toBe('15.5');
    expect(city.gasolineCombinedKmL).toBe('13.9');

    // Slash fields explicitly null (never zero)
    expect(city.dieselUrbanKmL).toBeNull();
    expect(city.electricUrbanKmLe).toBeNull();
    expect(city.electricRangeKm).toBeNull();

    // Energy, CO2, and ENCE classifications
    expect(city.energyConsumptionMjKm).toBe('1.53');
    expect(city.co2EthanolGkm).toBe('0');
    expect(city.co2GasolineOrDieselGkm).toBe('116');
    expect(city.co2CombinedGkm).toBe('95');
    expect(city.emissionsGrade).toBe('A');
    expect(city.enceCategory).toBe('C');
    expect(city.enceGeneral).toBe('C');
    expect(city.conpetSeal).toBeNull();
    expect(city.evidence.sourceTier).toBe('primary');
    expect(city.evidence.licenseId).toBe('dados-abertos-gov-br');
  });

  it('parses pure Electric (VE), Hybrid Flex (HEV), Plug-in Hybrid (PHEV), Diesel, and multi-word brands', () => {
    const parsed = parsePbevTextLines(SAMPLE_PBEV_2026_TEXT, 2026);

    // 1. BYD Dolphin GS (VE)
    const dolphin = parsed.records[1]!;
    expect(dolphin.manufacturer).toBe('BYD');
    expect(dolphin.model).toBe('DOLPHIN');
    expect(dolphin.version).toBe('GS');
    expect(dolphin.propulsion).toBe('Elétrico');
    expect(dolphin.fuelRaw).toBe('VE');
    expect(dolphin.ethanolUrbanKmL).toBeNull();
    expect(dolphin.gasolineUrbanKmL).toBeNull();
    expect(dolphin.electricUrbanKmLe).toBe('51.9');
    expect(dolphin.electricHighwayKmLe).toBe('43.5');
    expect(dolphin.electricCombinedKmLe).toBe('47.7');
    expect(dolphin.energyConsumptionMjKm).toBe('0.42');
    expect(dolphin.electricRangeKm).toBe('291');
    expect(dolphin.enceCategory).toBe('A');
    expect(dolphin.enceGeneral).toBe('A');
    expect(dolphin.conpetSeal).toBe(true);
    expect(normalizePbevRecord(dolphin).fuelType).toBe('electric');

    // 2. Toyota Corolla Altis Hybrid (HEV Flex)
    const corolla = parsed.records[2]!;
    expect(corolla.manufacturer).toBe('TOYOTA');
    expect(corolla.model).toBe('COROLLA');
    expect(corolla.version).toBe('ALTIS HYBRID');
    expect(corolla.ethanolUrbanKmL).toBe('12.8');
    expect(corolla.gasolineUrbanKmL).toBe('18.5');
    expect(corolla.energyConsumptionMjKm).toBe('1.18');
    expect(corolla.electricRangeKm).toBeNull();
    expect(normalizePbevRecord(corolla).fuelType).toBe('hybrid');

    // 3. BYD Song Plus DM-i (PHEV)
    const songPlus = parsed.records[3]!;
    expect(songPlus.category).toBe('Utilitário Esportivo Grande');
    expect(songPlus.model).toBe('SONG PLUS');
    expect(songPlus.gasolineUrbanKmL).toBe('15.1');
    expect(songPlus.electricUrbanKmLe).toBe('39.4');
    expect(songPlus.electricKwhPer100Km).toBe('18.4');
    expect(songPlus.energyConsumptionMjKm).toBe('0.68');
    expect(songPlus.electricRangeKm).toBe('68');
    expect(normalizePbevRecord(songPlus).fuelType).toBe('plug_in_hybrid');

    // 4. Toyota Hilux Diesel (steering H)
    const hilux = parsed.records[4]!;
    expect(hilux.steeringType).toBe('hydraulic');
    expect(hilux.dieselUrbanKmL).toBe('10.1');
    expect(hilux.dieselHighwayKmL).toBe('11.3');
    expect(hilux.dieselCombinedKmL).toBe('10.6');
    expect(hilux.gasolineUrbanKmL).toBeNull();
    expect(normalizePbevRecord(hilux).fuelType).toBe('diesel');

    // 5. Multi-word category + multi-word brand (CAOA CHERY TIGGO 5X)
    const tiggo = parsed.records[5]!;
    expect(tiggo.category).toBe('Utilitário Esportivo Compacto');
    expect(tiggo.manufacturer).toBe('CAOA CHERY');
    expect(tiggo.model).toBe('TIGGO 5X');
    expect(tiggo.version).toBe('SPORT');
    expect(normalizePbevRecord(tiggo).manufacturerCanonical).toBe('CAOA Chery');
  });

  it('captures malformed data lines in rejectedLines without aborting valid rows', () => {
    const mixed = [
      'Médio HONDA CITY LX 1.5-16V Combustão CVT S E F 20 202 1 A 0 116 95 \\ 9,3 10,4 9,8 12,8 15,5 13,9 \\ \\ \\ \\ 1,53 \\ C C -',
      'Compacto LINHA CORROMPIDA SEM ANCORA VALIDA 12345 67890',
    ].join('\n');

    const parsed = parsePbevTextLines(mixed, 2026);
    expect(parsed.records).toHaveLength(1);
    expect(parsed.rejectedLines).toHaveLength(1);
    expect(parsed.rejectedLines[0]?.lineNumber).toBe(2);
  });

  it('handles real PBEV 2026 PDF edge cases: "Sub Compacto" with space and EV "N.A." transmission', () => {
    const realPdfLines = [
      'Sub Compacto BYD DOLPHIN MINI GS 2 EV Elétrico Elétrico A-1 S E E ND ND ND A \\ - \\ \\ \\ \\ \\ \\ \\ \\ 58,35 41,5 \\ \\ 0,41 281 A A -',
      'Médio BYD DOLPHIN GS 180EV Elétrico Elétrico N.A. S E E 0 0 0 A \\ - \\ \\ \\ \\ \\ \\ \\ \\ 51,9 43,5 \\ \\ 0,42 291 A A -',
    ].join('\n');

    const parsed = parsePbevTextLines(realPdfLines, 2026);
    expect(parsed.rejectedLines).toEqual([]);
    expect(parsed.records).toHaveLength(2);

    const mini = parsed.records[0]!;
    expect(mini.category).toBe('Sub Compacto');
    expect(mini.manufacturer).toBe('BYD');
    expect(mini.model).toBe('DOLPHIN MINI');
    expect(mini.electricRangeKm).toBe('281');

    const gs = parsed.records[1]!;
    expect(gs.category).toBe('Médio');
    expect(gs.manufacturer).toBe('BYD');
    expect(gs.model).toBe('DOLPHIN');
    expect(gs.transmissionRaw).toBeNull();
    expect(gs.electricRangeKm).toBe('291');
  });

  it('parses real PBEV 2026 Chevrolet Onix EHR (Etanol Hidratado Referência) rows cleanly', () => {
    const ehrLines = [
      'Médio CHEVROLET ONIX 10TAT HB ALC 1.0T - 12V Combustão A-6 S E EHR 46 152 4 B \\ - \\ \\ 9,1 11,0 9,9 \\ \\ \\ \\ \\ \\ \\ 1,55 \\ C C -',
      'Médio CHEVROLET ONIX PLUS 10TAT NB ALC 1.0T - 12V Combustão A-6 S E EHR 47 115 5 B \\ - \\ \\ 9,1 11,1 9,9 \\ \\ \\ \\ \\ \\ \\ 1,54 \\ C C -',
    ].join('\n');

    const parsed = parsePbevTextLines(ehrLines, 2026);
    expect(parsed.rejectedLines).toEqual([]);
    expect(parsed.records).toHaveLength(2);

    const onixHb = parsed.records[0]!;
    expect(onixHb.manufacturer).toBe('CHEVROLET');
    expect(onixHb.model).toBe('ONIX');
    expect(onixHb.fuelRaw).toBe('EHR');
    expect(onixHb.ethanolUrbanKmL).toBe('9.1');
    expect(onixHb.ethanolHighwayKmL).toBe('11.0');
    expect(onixHb.ethanolCombinedKmL).toBe('9.9');
    expect(onixHb.gasolineUrbanKmL).toBeNull();
    expect(onixHb.energyConsumptionMjKm).toBe('1.55');
    expect(onixHb.enceCategory).toBe('C');
    expect(normalizePbevRecord(onixHb).fuelType).toBe('ethanol');

    const onixPlus = parsed.records[1]!;
    expect(onixPlus.model).toBe('ONIX PLUS');
    expect(onixPlus.ethanolHighwayKmL).toBe('11.1');
    expect(normalizePbevRecord(onixPlus).fuelType).toBe('ethanol');
  });

  it('handles "Fora de Estrada Compacto" category and spaced VW transmission tokens (A - 6, DTC - 7)', () => {
    const lines = [
      'Fora de Estrada Compacto JEEP RENEGADE WILLYS 4x4 1.3T-16V Combustão A-9 S E F 34 197 5 B 0 172 142 \\ 6,3 7,4 6,8 9,2 10,1 9,5 \\ \\ \\ \\ 2,28 \\ D D -',
      'Médio VW VIRTUS HIGHLINE 200TSI AUT 1.0-12V Combustão A - 6 S E F 19 97 1 A 0 123 101 \\ 8,3 10,2 9,1 12,1 14,7 13,2 \\ \\ \\ \\ 1,64 \\ C C -',
      'Médio VW GOLF GOLF GTI 2.0-16V Combustão DTC - 7 S E G 33 141 0 A \\ 155 127 \\ \\ \\ \\ 9,8 12,8 10,9 \\ \\ \\ \\ 2,00 \\ E C -',
    ].join('\n');

    const parsed = parsePbevTextLines(lines, 2026);
    expect(parsed.rejectedLines).toEqual([]);
    expect(parsed.records).toHaveLength(3);

    expect(parsed.records[0]?.category).toBe('Fora de Estrada Compacto');
    expect(parsed.records[0]?.manufacturer).toBe('JEEP');
    expect(parsed.records[0]?.model).toBe('RENEGADE');

    expect(parsed.records[1]?.manufacturer).toBe('VW');
    expect(parsed.records[1]?.transmissionRaw).toBe('A-6');
    expect(parsed.records[1]?.gasolineHighwayKmL).toBe('14.7');

    expect(parsed.records[2]?.transmissionRaw).toBe('DTC-7');
    expect(parsed.records[2]?.gasolineCombinedKmL).toBe('10.9');
  });
});
