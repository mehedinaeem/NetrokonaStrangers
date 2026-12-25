import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  scrypt,
  timingSafeEqual,
} from 'node:crypto';
import { promisify } from 'node:util';
const derive = promisify(scrypt);
export const tokenHash = (token: string) =>
  createHash('sha256').update(token).digest('hex');
export function encryptContent(text: string, key: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', Buffer.from(key, 'hex'), iv);
  const encrypted = Buffer.concat([
    cipher.update(text, 'utf8'),
    cipher.final(),
  ]);
  return {
    ciphertext: Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString(
      'base64',
    ),
    keyId: tokenHash(key),
  };
}
export function decryptContent(ciphertext: string, keyId: string, key: string) {
  if (tokenHash(key) !== keyId)
    throw new Error('Retained content key unavailable');
  const data = Buffer.from(ciphertext, 'base64');
  const decipher = createDecipheriv(
    'aes-256-gcm',
    Buffer.from(key, 'hex'),
    data.subarray(0, 12),
  );
  decipher.setAuthTag(data.subarray(12, 28));
  return Buffer.concat([
    decipher.update(data.subarray(28)),
    decipher.final(),
  ]).toString('utf8');
}
export async function hashPassword(password: string) {
  if (password.length < 16 || password.length > 128)
    throw new Error('Administrator password must be 16–128 characters');
  const salt = randomBytes(16).toString('hex');
  const hash = await strongDerive(password, salt);
  return `scrypt-v2:${salt}:${hash.toString('hex')}`;
}
export async function verifyPassword(password: string, encoded: string) {
  if (password.length > 128) return false;
  const [algorithm, salt, hash] = encoded.split(':');
  if (
    !['scrypt', 'scrypt-v2'].includes(algorithm ?? '') ||
    !salt ||
    !/^[a-f0-9]{32}$/.test(salt) ||
    !hash ||
    !/^[a-f0-9]{128}$/.test(hash)
  )
    return false;
  const expected = Buffer.from(hash, 'hex');
  const actual =
    algorithm === 'scrypt-v2'
      ? await strongDerive(password, salt)
      : ((await derive(password, salt, 64)) as Buffer);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

function strongDerive(password: string, salt: string): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scrypt(
      password,
      salt,
      64,
      { N: 131072, r: 8, p: 1, maxmem: 160 * 1024 * 1024 },
      (error, key) => (error ? reject(error) : resolve(key)),
    ),
  );
}
