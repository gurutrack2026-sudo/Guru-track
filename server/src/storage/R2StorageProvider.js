import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { env } from '../config/env.js';

export class R2StorageProvider {
  constructor() {
    this.mode = 'r2';
    const endpoint =
      env.r2.endpoint ||
      `https://${env.r2.accountId}.r2.cloudflarestorage.com`;
    this.bucket = env.r2.bucketName;
    this.client = new S3Client({
      region: 'auto',
      endpoint,
      credentials: {
        accessKeyId: env.r2.accessKeyId,
        secretAccessKey: env.r2.secretAccessKey,
      },
    });
  }

  _extractKey(fileRef) {
    return String(fileRef || '').replace(/^r2:/, '');
  }

  async putObject({ key, buffer, contentType, metadata = {} }) {
    const cleanMeta = {};
    for (const [k, v] of Object.entries(metadata)) {
      if (v !== undefined && v !== null) {
        cleanMeta[k.toLowerCase()] = String(v);
      }
    }
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: buffer,
        ContentType: contentType,
        Metadata: cleanMeta,
      })
    );
    return `r2:${key}`;
  }

  async getSignedReadUrl(fileRef, expiresSeconds = 300) {
    const key = this._extractKey(fileRef);
    const command = new GetObjectCommand({
      Bucket: this.bucket,
      Key: key,
    });
    return getSignedUrl(this.client, command, { expiresIn: expiresSeconds });
  }

  async getObjectStream(fileRef) {
    const key = this._extractKey(fileRef);
    const res = await this.client.send(
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: key,
      })
    );
    return {
      stream: res.Body,
      contentType: res.ContentType || 'application/octet-stream',
      filename: key.split('/').pop(),
      metadata: res.Metadata || {},
      length: res.ContentLength || 0,
    };
  }

  async getObjectBuffer(fileRef) {
    const res = await this.getObjectStream(fileRef);
    const chunks = [];
    for await (const chunk of res.stream) {
      chunks.push(chunk);
    }
    return {
      buffer: Buffer.concat(chunks),
      contentType: res.contentType,
      filename: res.filename,
      metadata: res.metadata,
    };
  }

  async deleteObject(fileRef) {
    if (!fileRef) return;
    const key = this._extractKey(fileRef);
    await this.client.send(
      new DeleteObjectCommand({
        Bucket: this.bucket,
        Key: key,
      })
    );
  }
}
