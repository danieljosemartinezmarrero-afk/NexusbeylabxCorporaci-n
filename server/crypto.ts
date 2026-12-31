import crypto from 'node:crypto';

let cachedKey: Buffer | null = null;
let ephemeralKeyWarningLogged = false;

function getEncryptionKey(): Buffer {
  if (cachedKey) return cachedKey;

  const rawKey = process.env.DATA_ENCRYPTION_KEY?.trim() || '';
  if (rawKey) {
    if (/^[0-9a-fA-F]{64}$/.test(rawKey)) {
      cachedKey = Buffer.from(rawKey, 'hex');
      return cachedKey;
    }
    const decoded = Buffer.from(rawKey, 'base64');
    if (decoded.length === 32) {
      cachedKey = decoded;
      return cachedKey;
    }
    cachedKey = crypto.createHash('sha256').update(rawKey, 'utf8').digest();
    return cachedKey;
  }

  if (!ephemeralKeyWarningLogged) {
    console.warn(
      '[BEYLAB X] DATA_ENCRYPTION_KEY no está configurada; usando clave efímera en memoria para esta sesión. Configúrala en Settings > Secrets para descifrar bóvedas tras reinicios.'
    );
    ephemeralKeyWarningLogged = true;
  }
  cachedKey = crypto.randomBytes(32);
  return cachedKey;
}

export interface EncryptedEnvelope {
  ciphertext: string;
  iv: string;
  tag: string;
  alg: 'aes-256-gcm';
}

export function encryptSensitiveData(plaintext: string, ownerUid: string): EncryptedEnvelope {
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(`beylabx:uid:${ownerUid}`, 'utf8'));

  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();

  return {
    ciphertext: encrypted.toString('base64'),
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    alg: 'aes-256-gcm',
  };
}

export function decryptSensitiveData(envelope: EncryptedEnvelope, ownerUid: string): string {
  if (envelope.alg !== 'aes-256-gcm') {
    throw new Error('Algoritmo de cifrado no soportado.');
  }
  const key = getEncryptionKey();
  const iv = Buffer.from(envelope.iv, 'base64');
  const tag = Buffer.from(envelope.tag, 'base64');
  const ciphertext = Buffer.from(envelope.ciphertext, 'base64');

  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAAD(Buffer.from(`beylabx:uid:${ownerUid}`, 'utf8'));
  decipher.setAuthTag(tag);

  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return decrypted.toString('utf8');
}

export function hashModerationFingerprint(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex').slice(0, 24);
}
