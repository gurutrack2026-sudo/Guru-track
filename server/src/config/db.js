import mongoose from 'mongoose';
import { env } from './env.js';

let cachedConnection = null;
let connectionPromise = null;

/**
 * Safely reuse the Mongoose connection across server restarts / hot reloads.
 */
export async function connectDB(uriOverride) {
  const uri = uriOverride || env.mongoUri;
  if (!uri) {
    throw new Error('MONGODB_URI is not configured.');
  }

  if (cachedConnection && mongoose.connection.readyState === 1) {
    return cachedConnection;
  }

  if (!connectionPromise) {
    mongoose.set('strictQuery', true);
    connectionPromise = mongoose
      .connect(uri, {
        maxPoolSize: 10,
        serverSelectionTimeoutMS: 10000,
      })
      .then((conn) => {
        cachedConnection = conn;
        return conn;
      })
      .catch((err) => {
        connectionPromise = null;
        throw err;
      });
  }

  return connectionPromise;
}

export function getGridFSBucket() {
  if (mongoose.connection.readyState !== 1 || !mongoose.connection.db) {
    throw new Error('MongoDB connection is not active for GridFS.');
  }
  return new mongoose.mongo.GridFSBucket(mongoose.connection.db, {
    bucketName: 'identicard_files',
  });
}

export async function disconnectDB() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
  cachedConnection = null;
  connectionPromise = null;
}
