import { Readable } from 'stream';
import mongoose from 'mongoose';
import { getGridFSBucket } from '../config/db.js';

export class GridFsStorageProvider {
  constructor() {
    this.mode = 'gridfs';
  }

  async putObject({ key, buffer, contentType, metadata = {} }) {
    const bucket = getGridFSBucket();
    const uploadStream = bucket.openUploadStream(key, {
      contentType,
      metadata: {
        ...metadata,
        storageKey: key,
      },
    });

    await new Promise((resolve, reject) => {
      const readable = Readable.from(buffer);
      readable
        .pipe(uploadStream)
        .on('error', reject)
        .on('finish', resolve);
    });

    return `gridfs:${uploadStream.id.toString()}`;
  }

  _extractObjectId(fileRef) {
    const raw = String(fileRef || '').replace(/^gridfs:/, '');
    if (!mongoose.Types.ObjectId.isValid(raw)) {
      throw new Error(`Invalid GridFS file reference: ${fileRef}`);
    }
    return new mongoose.Types.ObjectId(raw);
  }

  async getObjectInfo(fileRef) {
    const bucket = getGridFSBucket();
    const id = this._extractObjectId(fileRef);
    const files = await bucket.find({ _id: id }).limit(1).toArray();
    if (!files || files.length === 0) {
      return null;
    }
    return files[0];
  }

  async getObjectStream(fileRef) {
    const bucket = getGridFSBucket();
    const id = this._extractObjectId(fileRef);
    const info = await this.getObjectInfo(fileRef);
    if (!info) return null;
    return {
      stream: bucket.openDownloadStream(id),
      contentType: info.contentType || 'application/octet-stream',
      filename: info.filename,
      metadata: info.metadata || {},
      length: info.length,
    };
  }

  async getObjectBuffer(fileRef) {
    const result = await this.getObjectStream(fileRef);
    if (!result) return null;
    const chunks = [];
    for await (const chunk of result.stream) {
      chunks.push(chunk);
    }
    return {
      buffer: Buffer.concat(chunks),
      contentType: result.contentType,
      filename: result.filename,
      metadata: result.metadata,
    };
  }

  async deleteObject(fileRef) {
    if (!fileRef) return;
    try {
      const bucket = getGridFSBucket();
      const id = this._extractObjectId(fileRef);
      await bucket.delete(id);
    } catch {
      // Ignore missing files on delete
    }
  }
}
