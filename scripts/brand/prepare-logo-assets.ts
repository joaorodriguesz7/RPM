import { mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '../..');
const SRC_LOGO = resolve(ROOT, 'references/rpm-logo-oficial.webp');
const OUT_PNG = resolve(ROOT, 'public/brand/rpm-logo-mark.png');
const OUT_WEBP = resolve(ROOT, 'public/brand/rpm-logo-mark.webp');
const OUT_FAVICON = resolve(ROOT, 'src/app/icon.png');
const OUT_APPLE = resolve(ROOT, 'src/app/apple-icon.png');
const PREVIEW_OUT = process.env.LOGO_PREVIEW_PATH ?? null;

function colorDist(r: number, g: number, b: number, br: number, bg: number, bb: number): number {
  const dr = r - br;
  const dg = g - bg;
  const db = b - bb;
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

function clampByte(v: number): number {
  return Math.max(0, Math.min(255, Math.round(v)));
}

async function main(): Promise<void> {
  const { data, info } = await sharp(SRC_LOGO)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const { width, height } = info;
  const rgba = new Uint8ClampedArray(data);

  // Sample exact background color from the four corners
  const cornerIdx = [
    0,
    (width - 1) * 4,
    (height - 1) * width * 4,
    ((height - 1) * width + (width - 1)) * 4,
  ];
  let bgR = 0;
  let bgG = 0;
  let bgB = 0;
  for (const idx of cornerIdx) {
    bgR += rgba[idx]!;
    bgG += rgba[idx + 1]!;
    bgB += rgba[idx + 2]!;
  }
  bgR /= 4;
  bgG /= 4;
  bgB /= 4;

  // 1. Flood-fill from image borders to mark true exterior background pixels
  const total = width * height;
  const bgMask = new Uint8Array(total); // 1 = exterior background
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  const isBgLike = (p: number): boolean => {
    const i = p * 4;
    const r = rgba[i]!;
    const g = rgba[i + 1]!;
    const b = rgba[i + 2]!;
    const chroma = Math.max(r, g, b) - Math.min(r, g, b);
    const dist = colorDist(r, g, b, bgR, bgG, bgB);
    return dist <= 32 && chroma <= 18;
  };

  const enqueue = (x: number, y: number) => {
    const p = y * width + x;
    if (bgMask[p] === 0 && isBgLike(p)) {
      bgMask[p] = 1;
      queue[tail++] = p;
    }
  };

  for (let x = 0; x < width; x++) {
    enqueue(x, 0);
    enqueue(x, height - 1);
  }
  for (let y = 0; y < height; y++) {
    enqueue(0, y);
    enqueue(width - 1, y);
  }

  while (head < tail) {
    const p = queue[head++]!;
    const x = p % width;
    const y = (p - x) / width;
    if (x > 0) enqueue(x - 1, y);
    if (x + 1 < width) enqueue(x + 1, y);
    if (y > 0) enqueue(x, y - 1);
    if (y + 1 < height) enqueue(x, y + 1);
  }

  // Also clear enclosed light-gray gaps between gauge segments (same neutral off-white background)
  for (let p = 0; p < total; p++) {
    if (bgMask[p] === 1) continue;
    const i = p * 4;
    const r = rgba[i]!;
    const g = rgba[i + 1]!;
    const b = rgba[i + 2]!;
    const chroma = Math.max(r, g, b) - Math.min(r, g, b);
    const dist = colorDist(r, g, b, bgR, bgG, bgB);
    if (dist <= 22 && chroma <= 12) {
      bgMask[p] = 1;
    }
  }

  // 2. Apply alpha = 0 on background and smooth un-premultiplied de-fringing on 2px boundary
  const boundary = new Uint8Array(total);
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const p = y * width + x;
      if (bgMask[p] === 1) continue;
      if (
        bgMask[p - 1] === 1 ||
        bgMask[p + 1] === 1 ||
        bgMask[p - width] === 1 ||
        bgMask[p + width] === 1
      ) {
        boundary[p] = 1;
      }
    }
  }

  // Expand boundary by 1 extra pixel for ultra-clean dark-theme anti-aliasing
  const boundary2 = new Uint8Array(boundary);
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const p = y * width + x;
      if (bgMask[p] === 1 || boundary[p] === 1) continue;
      if (
        boundary[p - 1] === 1 ||
        boundary[p + 1] === 1 ||
        boundary[p - width] === 1 ||
        boundary[p + width] === 1
      ) {
        boundary2[p] = 1;
      }
    }
  }

  let minX = width;
  let minY = height;
  let maxX = 0;
  let maxY = 0;

  for (let p = 0; p < total; p++) {
    const i = p * 4;
    if (bgMask[p] === 1) {
      rgba[i + 3] = 0;
      continue;
    }
    const r = rgba[i]!;
    const g = rgba[i + 1]!;
    const b = rgba[i + 2]!;

    if (boundary2[p] === 1) {
      const dist = colorDist(r, g, b, bgR, bgG, bgB);
      const maxEdgeDist = 140;
      if (dist < maxEdgeDist) {
        const alpha = Math.max(0, Math.min(1, (dist - 14) / (maxEdgeDist - 14)));
        if (alpha <= 0.04) {
          rgba[i + 3] = 0;
          continue;
        }
        // Color un-matting: remove white background contribution from edge pixels
        rgba[i] = clampByte((r - (1 - alpha) * bgR) / alpha);
        rgba[i + 1] = clampByte((g - (1 - alpha) * bgG) / alpha);
        rgba[i + 2] = clampByte((b - (1 - alpha) * bgB) / alpha);
        rgba[i + 3] = clampByte(alpha * 255);
      }
    }

    if (rgba[i + 3]! > 10) {
      const x = p % width;
      const y = (p - x) / width;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }

  const cropW = maxX - minX + 1;
  const cropH = maxY - minY + 1;
  const squareSide = Math.ceil(Math.max(cropW, cropH) * 1.12);
  const padLeft = Math.floor((squareSide - cropW) / 2);
  const padTop = Math.floor((squareSide - cropH) / 2);

  const trimmedBuffer = await sharp(Buffer.from(rgba), {
    raw: { width, height, channels: 4 },
  })
    .extract({ left: minX, top: minY, width: cropW, height: cropH })
    .extend({
      top: padTop,
      bottom: squareSide - cropH - padTop,
      left: padLeft,
      right: squareSide - cropW - padLeft,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .png()
    .toBuffer();

  await mkdir(dirname(OUT_PNG), { recursive: true });
  await mkdir(dirname(OUT_FAVICON), { recursive: true });

  await sharp(trimmedBuffer).resize(512, 512).png({ compressionLevel: 9 }).toFile(OUT_PNG);
  await sharp(trimmedBuffer).resize(512, 512).webp({ quality: 92, alphaQuality: 100 }).toFile(OUT_WEBP);
  await sharp(trimmedBuffer).resize(64, 64).png({ compressionLevel: 9 }).toFile(OUT_FAVICON);

  // Apple touch icon on official surface #111316 with subtle safe padding
  const appleMark = await sharp(trimmedBuffer).resize(140, 140).png().toBuffer();
  await sharp({
    create: { width: 180, height: 180, channels: 4, background: { r: 17, g: 19, b: 22, alpha: 1 } },
  })
    .composite([{ input: appleMark, gravity: 'center' }])
    .png()
    .toFile(OUT_APPLE);

  if (PREVIEW_OUT) {
    await mkdir(dirname(PREVIEW_OUT), { recursive: true });
    const mark240 = await sharp(trimmedBuffer).resize(240, 240).png().toBuffer();
    const mark44 = await sharp(trimmedBuffer).resize(44, 44).png().toBuffer();
    await sharp({
      create: { width: 640, height: 320, channels: 4, background: { r: 9, g: 10, b: 12, alpha: 1 } },
    })
      .composite([
        { input: mark240, left: 60, top: 40 },
        { input: mark44, left: 420, top: 138 },
      ])
      .png()
      .toFile(PREVIEW_OUT);
  }

  console.log(
    `[brand] Prepared faithful transparent logo assets from ${SRC_LOGO} | bg=(${Math.round(bgR)},${Math.round(bgG)},${Math.round(bgB)}) | crop=${cropW}x${cropH}`,
  );
}

main().catch((err) => {
  console.error('[brand] Failed to prepare logo assets:', err);
  process.exitCode = 1;
});
