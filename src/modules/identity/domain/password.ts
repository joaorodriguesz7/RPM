import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

export const SCRYPT_PARAMS = {
  N: 16_384,
  r: 8,
  p: 1,
  keylen: 64,
  saltBytes: 16,
  maxmem: 64 * 1024 * 1024,
} as const;

const HEX_REGEX = /^[0-9a-f]+$/i;
const MAX_PASSWORD_BYTES = 1024;

/**
 * Valid static scrypt hash used for constant-work verification when an email does not exist,
 * mitigating user-enumeration timing leaks on login.
 */
export const DUMMY_PASSWORD_HASH =
  'scrypt$16384$8$1$0123456789abcdef0123456789abcdef$' +
  '00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff' +
  '00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff';

function deriveScryptKey(
  password: string,
  salt: Buffer,
  keylen: number,
  options: { N: number; r: number; p: number; maxmem: number },
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, keylen, options, (err, derivedKey) => {
      if (err) {
        reject(err);
        return;
      }
      resolve(derivedKey);
    });
  });
}

function isPowerOfTwo(n: number): boolean {
  return n > 0 && (n & (n - 1)) === 0;
}

/**
 * Hashes a plaintext password using Node's native `crypto.scrypt` with a 16-byte CSPRNG salt.
 * Output format: `scrypt$16384$8$1$<saltHex>$<hashHex>`.
 */
export async function hashPassword(password: string): Promise<string> {
  if (typeof password !== 'string' || password.length === 0) {
    throw new RangeError('Password must be a non-empty string.');
  }
  if (Buffer.byteLength(password, 'utf8') > MAX_PASSWORD_BYTES) {
    throw new RangeError('Password exceeds maximum supported byte length.');
  }

  const salt = randomBytes(SCRYPT_PARAMS.saltBytes);
  const derivedKey = await deriveScryptKey(password, salt, SCRYPT_PARAMS.keylen, {
    N: SCRYPT_PARAMS.N,
    r: SCRYPT_PARAMS.r,
    p: SCRYPT_PARAMS.p,
    maxmem: SCRYPT_PARAMS.maxmem,
  });

  return [
    'scrypt',
    String(SCRYPT_PARAMS.N),
    String(SCRYPT_PARAMS.r),
    String(SCRYPT_PARAMS.p),
    salt.toString('hex'),
    derivedKey.toString('hex'),
  ].join('$');
}

/**
 * Verifies a plaintext password against a stored `scrypt$N$r$p$saltHex$hashHex` string
 * using `crypto.timingSafeEqual`. Returns `false` for malformed or tampered hashes.
 */
export async function verifyPassword(password: string, encodedHash: string): Promise<boolean> {
  if (typeof password !== 'string' || typeof encodedHash !== 'string') {
    return false;
  }
  if (password.length === 0 || Buffer.byteLength(password, 'utf8') > MAX_PASSWORD_BYTES) {
    return false;
  }

  const parts = encodedHash.split('$');
  if (parts.length !== 6) {
    return false;
  }

  const [scheme, rawN, rawR, rawP, saltHex, hashHex] = parts;
  if (scheme !== 'scrypt' || !rawN || !rawR || !rawP || !saltHex || !hashHex) {
    return false;
  }

  if (!/^\d+$/.test(rawN) || !/^\d+$/.test(rawR) || !/^\d+$/.test(rawP)) {
    return false;
  }

  const N = Number.parseInt(rawN, 10);
  const r = Number.parseInt(rawR, 10);
  const p = Number.parseInt(rawP, 10);

  if (
    !isPowerOfTwo(N) ||
    N < 1024 ||
    N > 131_072 ||
    !Number.isInteger(r) ||
    r < 1 ||
    r > 32 ||
    !Number.isInteger(p) ||
    p < 1 ||
    p > 16
  ) {
    return false;
  }

  if (
    saltHex.length < 32 ||
    saltHex.length % 2 !== 0 ||
    !HEX_REGEX.test(saltHex) ||
    hashHex.length < 64 ||
    hashHex.length % 2 !== 0 ||
    !HEX_REGEX.test(hashHex)
  ) {
    return false;
  }

  const salt = Buffer.from(saltHex, 'hex');
  const expectedHash = Buffer.from(hashHex, 'hex');
  const requiredMem = 128 * N * r * 2;
  if (requiredMem > SCRYPT_PARAMS.maxmem) {
    return false;
  }

  try {
    const derivedKey = await deriveScryptKey(password, salt, expectedHash.length, {
      N,
      r,
      p,
      maxmem: SCRYPT_PARAMS.maxmem,
    });

    if (derivedKey.length !== expectedHash.length) {
      return false;
    }

    return timingSafeEqual(derivedKey, expectedHash);
  } catch {
    return false;
  }
}

/**
 * Always performs a full scrypt derivation even when `storedHash` is absent/invalid,
 * neutralizing timing side channels for missing accounts.
 */
export async function verifyPasswordTimingSafe(
  password: string,
  storedHash: string | null | undefined,
): Promise<boolean> {
  if (!storedHash) {
    await verifyPassword(password || 'dummy-password-placeholder', DUMMY_PASSWORD_HASH);
    return false;
  }
  const verified = await verifyPassword(password, storedHash);
  return verified;
}
