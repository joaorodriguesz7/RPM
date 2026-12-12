import { describe, expect, it } from 'vitest';
import {
  FipePointSchema,
  HOMOLOGATION_MATRIX,
  centsToCanonicalDecimal,
  computeMissingMonths,
  parseBrlToCanonicalDecimal,
} from '../../scripts/homologation/lib/contracts.ts';
import { assertAllowedUrl } from '../../scripts/homologation/lib/http.ts';

describe('Homologation SSRF guard', () => {
  it('allows explicitly allowlisted HTTPS sources', () => {
    expect(assertAllowedUrl('https://api.fipex.com.br/v1/makes').hostname).toBe('api.fipex.com.br');
    expect(assertAllowedUrl('https://automoveisbrasil.com.br/metodologia').hostname).toBe(
      'automoveisbrasil.com.br',
    );
  });

  it('rejects non-HTTPS, private IPs, metadata hosts, credentials and unlisted domains', () => {
    expect(() => assertAllowedUrl('http://api.fipex.com.br/v1/makes')).toThrow(/Non-HTTPS/);
    expect(() => assertAllowedUrl('https://127.0.0.1/admin')).toThrow(/not in allowlist/);
    expect(() => assertAllowedUrl('https://169.254.169.254/latest/meta-data/')).toThrow(
      /not in allowlist/,
    );
    expect(() => assertAllowedUrl('https://user:pass@api.fipex.com.br/v1/makes')).toThrow(
      /Credentials/,
    );
    expect(() => assertAllowedUrl('https://carpedia.com.br/ficha')).toThrow(/not in allowlist/);
  });
});

describe('Homologation monetary and provenance contracts', () => {
  it('parses Brazilian currency strings into exact canonical decimal strings without float drift', () => {
    expect(parseBrlToCanonicalDecimal('R$ 85.432,00')).toBe('85432.00');
    expect(parseBrlToCanonicalDecimal('R$ 1.234.567,89')).toBe('1234567.89');
    expect(parseBrlToCanonicalDecimal('12990,50')).toBe('12990.50');
    expect(() => parseBrlToCanonicalDecimal('gratuito')).toThrow(/Unsupported BRL format/);
  });

  it('converts integer cents to exact decimal strings and rejects non-positive values', () => {
    expect(centsToCanonicalDecimal(8543200)).toBe('85432.00');
    expect(centsToCanonicalDecimal(105)).toBe('1.05');
    expect(() => centsToCanonicalDecimal(0)).toThrow(/Invalid positive integer/);
    expect(() => centsToCanonicalDecimal(-100)).toThrow(/Invalid positive integer/);
    expect(() => centsToCanonicalDecimal(10.5)).toThrow(/Invalid positive integer/);
  });

  it('detects calendar gaps in monthly FIPE series without filling them with zero', () => {
    expect(computeMissingMonths(['2025-11', '2025-12', '2026-03'])).toEqual([
      '2026-01',
      '2026-02',
    ]);
    expect(computeMissingMonths(['2026-01', '2026-02'])).toEqual([]);
  });

  it('enforces positive FIPE price and YYYY-MM reference month on FipePointSchema', () => {
    const valid = FipePointSchema.safeParse({
      fipeCode: '004519-5',
      modelYear: '2024',
      fuel: 'Flex',
      referenceMonth: '2026-11',
      priceBRL: '85432.00',
      evidence: {
        sourceId: 'fipex-api-v1',
        url: 'https://api.fipex.com.br/v1/prices/history',
        licenseId: 'CC0-1.0',
        retrievedAt: '2026-12-11T21:00:00.000Z',
        importRunId: 'run-1',
      },
    });
    expect(valid.success).toBe(true);

    const zeroPrice = FipePointSchema.safeParse({
      fipeCode: '004519-5',
      modelYear: '2024',
      referenceMonth: '2026-11',
      priceBRL: '0.00',
      evidence: {
        sourceId: 'fipex-api-v1',
        url: 'https://api.fipex.com.br/v1/prices/history',
        licenseId: 'CC0-1.0',
        retrievedAt: '2026-12-11T21:00:00.000Z',
        importRunId: 'run-1',
      },
    });
    expect(zeroPrice.success).toBe(false);
  });

  it('includes all 10 mandatory homologation families', () => {
    expect(HOMOLOGATION_MATRIX.map((f) => f.family)).toEqual([
      'Uno',
      'Gol',
      'Celta',
      'Prisma',
      'Civic',
      'Corolla',
      'Onix',
      'HB20',
      'Strada',
      'Dolphin',
    ]);
  });
});
