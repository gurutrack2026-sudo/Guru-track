import crypto from 'crypto';
import mongoose from 'mongoose';
import sharp from 'sharp';
import { AppError } from '../middleware/errorHandler.js';

const ALLOWED_IMAGE_FORMATS = new Set(['jpeg', 'png', 'webp']);

/**
 * Inspects file magic bytes to verify the real binary image format
 * instead of trusting client-supplied MIME types or extensions.
 */
export function detectImageSignature(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'jpeg';
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'png';
  }
  // WebP: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'webp';
  }
  return null;
}

export function isZipSignature(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 4) return false;
  return (
    buffer[0] === 0x50 &&
    buffer[1] === 0x4b &&
    ((buffer[2] === 0x03 && buffer[3] === 0x04) ||
      (buffer[2] === 0x05 && buffer[3] === 0x06) ||
      (buffer[2] === 0x07 && buffer[3] === 0x08))
  );
}

export function assertValidSpreadsheetSignature(buffer, ext) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new AppError(400, 'Uploaded spreadsheet file is empty.', 'EMPTY_FILE');
  }
  if (ext === '.xlsx') {
    if (!isZipSignature(buffer)) {
      throw new AppError(
        400,
        'Invalid .xlsx file signature. Upload a genuine Excel (.xlsx) workbook.',
        'INVALID_FILE_SIGNATURE'
      );
    }
    return;
  }
  if (ext === '.csv') {
    if (buffer.includes(0x00)) {
      throw new AppError(
        400,
        'Invalid CSV file content (binary data detected).',
        'INVALID_FILE_SIGNATURE'
      );
    }
    const prefix = buffer.subarray(0, 64).toString('utf8').trimStart().toLowerCase();
    if (
      prefix.startsWith('<!doctype') ||
      prefix.startsWith('<html') ||
      prefix.startsWith('<script') ||
      prefix.startsWith('<svg')
    ) {
      throw new AppError(
        400,
        'Invalid CSV file content.',
        'INVALID_FILE_SIGNATURE'
      );
    }
  }
}

/**
 * Validates magic bytes, MIME type, image decoder metadata, and strips EXIF/GPS
 * metadata while re-encoding safely.
 */
export async function validateAndNormalizeImage(
  buffer,
  {
    claimedMimeType,
    allowedMimes = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'],
    maxInputPixels = 25_000_000,
    width,
    height,
    fit = 'inside',
    withoutEnlargement = false,
    outputFormat = 'jpeg',
    flattenWhite = false,
    quality = 92,
  } = {}
) {
  if (claimedMimeType && !allowedMimes.includes(claimedMimeType.toLowerCase())) {
    throw new AppError(
      400,
      'Unsupported image type. Only JPG, PNG, or WebP images are allowed.',
      'INVALID_IMAGE_TYPE'
    );
  }

  const detected = detectImageSignature(buffer);
  if (!detected || !ALLOWED_IMAGE_FORMATS.has(detected)) {
    throw new AppError(
      400,
      'Invalid image file signature. Upload a valid JPG, PNG, or WebP image.',
      'INVALID_IMAGE_SIGNATURE'
    );
  }

  let metadata;
  try {
    metadata = await sharp(buffer, { limitInputPixels: maxInputPixels }).metadata();
  } catch {
    throw new AppError(
      400,
      'Corrupted or unsupported image file.',
      'INVALID_IMAGE_CONTENT'
    );
  }

  if (!metadata.format || !ALLOWED_IMAGE_FORMATS.has(metadata.format)) {
    throw new AppError(
      400,
      'Decoded image format is not permitted.',
      'INVALID_IMAGE_FORMAT'
    );
  }

  // sharp strips EXIF/IPTC/XMP metadata automatically when .withMetadata() is not called
  let pipeline = sharp(buffer, { limitInputPixels: maxInputPixels }).rotate();
  if (width || height) {
    pipeline = pipeline.resize({ width, height, fit, withoutEnlargement });
  }
  if (flattenWhite) {
    pipeline = pipeline.flatten({ background: '#ffffff' });
  }
  if (outputFormat === 'png') {
    pipeline = pipeline.png();
  } else {
    pipeline = pipeline.jpeg({ quality });
  }

  const output = await pipeline.toBuffer();
  const outMeta = await sharp(output).metadata();
  return {
    buffer: output,
    width: outMeta.width || width || null,
    height: outMeta.height || height || null,
    contentType: outputFormat === 'png' ? 'image/png' : 'image/jpeg',
  };
}

export function generateSafeStorageKey(prefix, ext) {
  const safeExt = String(ext || '').replace(/[^a-z0-9]/gi, '').toLowerCase();
  const id = crypto.randomUUID();
  return `${prefix}/${id}${safeExt ? `.${safeExt}` : ''}`;
}

export function assertValidObjectId(value, label = 'identifier') {
  if (typeof value !== 'string' || !mongoose.Types.ObjectId.isValid(value)) {
    throw new AppError(400, `Invalid ${label}`, 'INVALID_ID');
  }
  return value;
}

export function isPlainString(value) {
  return typeof value === 'string';
}

export function isSafeHttpUrl(url) {
  if (!url) return true;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function isSafeHexColor(value) {
  if (!value) return true;
  return /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(value);
}
