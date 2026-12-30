import { MongoMemoryServer } from 'mongodb-memory-server';
import dotenv from 'dotenv';
import { fileURLToPath } from 'node:url';

dotenv.config();

// Point mongodb-memory-server to the pre-downloaded binary so it doesn't try to fetch a new one.
process.env.MONGOMS_VERSION = process.env.MONGOMS_VERSION || '7.0.5';
process.env.MONGOMS_DOWNLOAD_DIR = process.env.MONGOMS_DOWNLOAD_DIR || fileURLToPath(new URL('../.mongodb-bin', import.meta.url));

let mongoServer;

async function start() {
  console.log('[dev] starting in-memory MongoDB...');
  mongoServer = await MongoMemoryServer.create({
    instance: {
      port: 27017,
      dbName: 'eazivoolt',
    },
  });

  const uri = mongoServer.getUri();
  console.log(`[dev] MongoDB ready at ${uri}`);

  // Override MONGODB_URI so the app connects to the in-memory instance.
  process.env.MONGODB_URI = uri.replace(/\/$/, '') + '/eazivoolt';

  // Now start the Express app (it reads MONGODB_URI from process.env).
  await import('./index.js');
}

start().catch((err) => {
  console.error('[dev] failed to start:', err);
  process.exit(1);
});

async function shutdown() {
  if (mongoServer) {
    try { await mongoServer.stop(); } catch (_) {}
  }
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
