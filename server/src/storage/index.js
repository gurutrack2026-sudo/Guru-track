import crypto from 'crypto';
import { env, isR2Configured } from '../config/env.js';
import { GridFsStorageProvider } from './GridFsStorageProvider.js';
import { R2StorageProvider } from './R2StorageProvider.js';

let activeProvider = null;

function requireFileSigningSecret() {
  if (!env.fileSigningSecret) {
    throw new Error('FILE_SIGNING_SECRET must be configured before signing or verifying file URLs.');
  }
  return env.fileSigningSecret;
}

export function getStorageProvider() {
  if (!activeProvider) {
    activeProvider = isR2Configured()
      ? new R2StorageProvider()
      : new GridFsStorageProvider();
  }
  return activeProvider;
}

export function getStorageMode() {
  return isR2Configured() ? 'r2' : 'gridfs';
}

/**
 * Generates a short-lived HMAC token for reading a file from the API when using GridFS,
 * matching the short-lived signed URL behavior of R2 presigned URLs.
 */
export function signGridFsFileToken(fileRef, schoolId, expiresSeconds = 300, { bucketSeconds = 0 } = {}) {
  if (!schoolId) {
    throw new Error('schoolId is required when signing tenant-scoped file URLs.');
  }
  const secret = requireFileSigningSecret();
  const nowSec = Math.floor(Date.now() / 1000);
  // Bucket expiry into fixed time windows so browsers reuse cached images instead of
  // re-downloading every photo/background on each request!
  const exp =
    bucketSeconds > 0
      ? Math.floor(nowSec / bucketSeconds) * bucketSeconds + bucketSeconds * 2
      : nowSec + expiresSeconds;
  const payload = `${fileRef}|${String(schoolId)}|${exp}`;
  const sig = crypto
    .createHmac('sha256', secret)
    .update(payload)
    .digest('hex');
  return { exp, sig };
}

export function verifyGridFsFileToken(fileRef, schoolId, expStr, sig) {
  if (!schoolId || typeof sig !== 'string' || sig.length !== 64) {
    return false;
  }
  const exp = Number(expStr);
  if (!Number.isInteger(exp) || exp < Math.floor(Date.now() / 1000)) {
    return false;
  }
  const secret = requireFileSigningSecret();
  const payload = `${fileRef}|${String(schoolId)}|${exp}`;
  const expectedSig = crypto
    .createHmac('sha256', secret)
    .update(payload)
    .digest('hex');
  try {
    return crypto.timingSafeEqual(
      Buffer.from(sig, 'utf8'),
      Buffer.from(expectedSig, 'utf8')
    );
  } catch {
    return false;
  }
}

export async function resolveAccessibleFileUrl(fileRef, schoolId) {
  if (!fileRef || !schoolId) return null;
  const provider = getStorageProvider();
  if (provider.mode === 'r2') {
    return provider.getSignedReadUrl(fileRef, 300);
  }
  const { exp, sig } = signGridFsFileToken(fileRef, schoolId, 1200, { bucketSeconds: 600 });
  const encodedRef = encodeURIComponent(fileRef);
  const schoolParam = `&schoolId=${encodeURIComponent(String(schoolId))}`;
  return `/api/files/${encodedRef}?exp=${exp}&sig=${sig}${schoolParam}`;
}
