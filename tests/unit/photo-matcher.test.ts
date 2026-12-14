import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import {
  computeDHash64,
  evaluateGenerationCompatibility,
  extractPhotoYearFromText,
  isExteriorFilenameValid,
  isLicenseAllowed,
  perceptualHashDistance,
  verifyAndOptimizeToWebp,
} from '../../scripts/media/photo-matcher';

describe('photo-matcher — license, generation guard, dHash & WebP optimization', () => {
  it('enforces strict open licenses and rejects NC/ND/ARR/unknown', () => {
    expect(isLicenseAllowed('cc-by-sa-4.0')).toBe(true);
    expect(isLicenseAllowed('CC0-1.0')).toBe(true);
    expect(isLicenseAllowed('pd')).toBe(true);
    expect(isLicenseAllowed('CC BY 2.0')).toBe(true);
    expect(isLicenseAllowed('cc-by-nc-4.0')).toBe(false);
    expect(isLicenseAllowed('cc-by-nd-4.0')).toBe(false);
    expect(isLicenseAllowed('All Rights Reserved')).toBe(false);
    expect(isLicenseAllowed('')).toBe(false);
  });

  it('rejects non-exterior, motorsport, interior, rear-only and tuned images', () => {
    expect(isExteriorFilenameValid('2023_Toyota_Corolla_Cross_Hybrid_front.jpg')).toBe(true);
    expect(isExteriorFilenameValid('2015_Mazda_MX-5_Motorraum.jpg')).toBe(false);
    expect(isExteriorFilenameValid('Fiat_Uno_armaturenbrett.jpg')).toBe(false);
    expect(isExteriorFilenameValid('2018_Montevideo_Karting_Grand_Prix_autocross_VW_Gol.jpg')).toBe(false);
    expect(isExteriorFilenameValid('Tuned_VW_Gol_Mk1.jpg')).toBe(false);
    expect(isExteriorFilenameValid('2016_Chevrolet_Onix_(rear).jpg')).toBe(false);
  });

  it('blocks cross-generation, cross-model, and submodel mismatches strictly', () => {
    // 1991 Fiat Uno MUST reject 2013 Uno Way
    expect(
      evaluateGenerationCompatibility({
        targetYear: 1991,
        photoYear: 2013,
        carimagesGenSlug: null,
        manufacturer: 'Fiat',
        model: 'Uno',
        subModel: 'Uno',
        versionName: 'Uno Mille 1.0',
        filename: 'Fiat_Uno_Way_2013.jpg',
      }),
    ).toBeNull();

    // 2004 Chevrolet Montana MUST reject 2023 Montana Mk3 and Pontiac Montana
    expect(
      evaluateGenerationCompatibility({
        targetYear: 2004,
        photoYear: 2023,
        carimagesGenSlug: null,
        manufacturer: 'Chevrolet',
        model: 'Montana',
        subModel: 'Montana',
        versionName: 'Montana 1.8',
        filename: 'Chevrolet_Montana_Mk3_2023.jpg',
      }),
    ).toBeNull();
    expect(
      evaluateGenerationCompatibility({
        targetYear: 2008,
        photoYear: 2008,
        carimagesGenSlug: null,
        manufacturer: 'Chevrolet',
        model: 'Montana',
        subModel: 'Montana',
        versionName: 'Montana 1.4',
        filename: '2008_Pontiac_Montana_SV6.jpg',
      }),
    ).toBeNull();

    // Corolla Cross MUST reject Corolla Sedan
    expect(
      evaluateGenerationCompatibility({
        targetYear: 2025,
        photoYear: 2024,
        carimagesGenSlug: null,
        manufacturer: 'Toyota',
        model: 'Corolla',
        subModel: 'Corolla Cross',
        versionName: 'Corolla Cross XR 2.0',
        filename: '2024_Toyota_Corolla_LE_Sedan.jpg',
      }),
    ).toBeNull();

    // Exact match classifies cleanly
    const exact = evaluateGenerationCompatibility({
      targetYear: 2025,
      photoYear: 2024,
      carimagesGenSlug: 'xg10',
      manufacturer: 'Toyota',
      model: 'Corolla',
      subModel: 'Corolla Cross',
      versionName: 'Corolla Cross XR 2.0',
      filename: '2024_Toyota_Corolla_Cross_Hybrid_front.jpg',
    });
    expect(exact?.matchLevel).toBe('exact_version_year');
    expect(exact?.isRepresentative).toBe(false);
    expect(extractPhotoYearFromText('Toyota_Corolla_2023-05-14_2020_model.jpg')).toBe(2020);
  });

  it('computes deterministic SHA-256, 64-bit perceptual dHash, and optimizes to WebP', async () => {
    // Build a synthetic patterned 1200x675 test image (gradient + bars, high variance)
    const width = 1200;
    const height = 675;
    const rawPixels = Buffer.alloc(width * height * 3);
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const idx = (y * width + x) * 3;
        rawPixels[idx] = Math.floor((x / width) * 255);
        rawPixels[idx + 1] = Math.floor((y / height) * 255);
        rawPixels[idx + 2] = ((x >> 4) ^ (y >> 4)) & 255;
      }
    }
    const pngBuf = await sharp(rawPixels, { raw: { width, height, channels: 3 } })
      .png()
      .toBuffer();
    const jpgBuf = await sharp(rawPixels, { raw: { width, height, channels: 3 } })
      .jpeg({ quality: 85 })
      .toBuffer();

    const processed = await verifyAndOptimizeToWebp(pngBuf);
    expect(processed.rawSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(processed.dhash64).toMatch(/^[0-9a-f]{16}$/);
    expect(processed.width).toBe(960);
    expect(processed.webpBytes).toBeGreaterThan(0);

    // Same visual image re-encoded as JPEG should have perceptual dHash distance <= 4
    const jpgHash = await computeDHash64(jpgBuf);
    expect(perceptualHashDistance(processed.dhash64, jpgHash)).toBeLessThanOrEqual(4);
  });
});
