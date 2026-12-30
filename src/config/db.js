import mongoose from 'mongoose';

/**
 * Connect to MongoDB. Exits the process if the initial connection fails so the
 * server never starts half-configured. Subsequent drops are handled by Mongoose reconnection.
 */
export async function connectDB(uri = process.env.MONGODB_URI) {
  if (!uri) {
    throw new Error('MONGODB_URI is not set. Copy .env.example to .env and fill it in.');
  }
  mongoose.set('strictQuery', true);
  await mongoose.connect(uri);
  // eslint-disable-next-line no-console
  console.log(`[db] connected to ${mongoose.connection.host}/${mongoose.connection.name}`);
  return mongoose.connection;
}

export default mongoose;
