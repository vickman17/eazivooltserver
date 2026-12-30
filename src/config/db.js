import mongoose from 'mongoose';

const DEFAULT_DB_NAME = 'eazivoolt';

// Anything that looks like an unfilled template (e.g. <db_password>) means the
// URI was copied from Atlas docs and the real password was never substituted.
const PLACEHOLDER = /<[^>]*>|your[_-]?password|db[_-]?password|real[_-]?password|password123/i;

/** Trim whitespace and any surrounding quotes a copied value often carries. */
const stripValue = (value) => String(value || '').replace(/^["']|["']$/g, '').trim();

/**
 * Percent-encode a password only when it is still raw. If it is already valid
 * percent-encoding we leave it untouched, so `@ : / ? #` in a password can never
 * break the URI and a pre-encoded password is never double-encoded.
 */
function normalizePassword(password) {
  if (!password) return password;
  try {
    if (decodeURIComponent(password) !== password) return password; // already encoded
  } catch {
    // Not valid encoding — treat as raw.
  }
  return encodeURIComponent(password);
}

/**
 * Accept the many shapes a MongoDB connection string arrives in — quotes,
 * placeholder text, special characters in the password, a missing database name —
 * and return a URI Mongoose can always connect with.
 *
 * Intended behaviour: paste your Atlas (or local) URI into MONGODB_URI and it works.
 */
export function normalizeMongoUri(raw) {
  const uri = stripValue(raw);

  if (!uri) {
    throw new Error(
      'MONGODB_URI is not set. Add your MongoDB connection string to .env (local) and to the server environment variables (Render).'
    );
  }
  if (!/^mongodb(\+srv)?:\/\//i.test(uri)) {
    throw new Error('MONGODB_URI must start with "mongodb://" or "mongodb+srv://".');
  }
  if (PLACEHOLDER.test(uri)) {
    throw new Error(
      'MONGODB_URI still contains a placeholder (for example <db_password>). Replace it with the real database user password from Atlas → Database Access.'
    );
  }

  const scheme = uri.slice(0, uri.indexOf('://'));
  const rest = uri.slice(uri.indexOf('://') + 3);

  // Credentials, if present, end at the LAST "@" so passwords containing
  // special characters (even "@" or "/") are still parsed correctly.
  const at = rest.lastIndexOf('@');
  let credentials = '';
  let hostAndPath = rest;
  if (at !== -1) {
    const userInfo = rest.slice(0, at);
    hostAndPath = rest.slice(at + 1);
    const colon = userInfo.indexOf(':');
    if (colon === -1) {
      credentials = `${userInfo}@`;
    } else {
      credentials = `${userInfo.slice(0, colon)}:${normalizePassword(userInfo.slice(colon + 1))}@`;
    }
  }

  // Split the host from the "/database?options" tail.
  const slash = hostAndPath.indexOf('/');
  const host = slash === -1 ? hostAndPath : hostAndPath.slice(0, slash);
  const tail = slash === -1 ? '' : hostAndPath.slice(slash);

  const queryIndex = tail.indexOf('?');
  const dbPath = queryIndex === -1 ? tail : tail.slice(0, queryIndex);
  const query = queryIndex === -1 ? '' : tail.slice(queryIndex);

  // Always connect to a named database so articles/admins land in one place.
  const dbName = dbPath.replace(/^\/+/, '') || DEFAULT_DB_NAME;

  return `${scheme}://${credentials}${host}/${dbName}${query}`;
}

/** Turn opaque driver errors into something that tells the user what to fix. */
function describeConnectionError(error) {
  const message = error?.message || String(error);
  const text = message.toLowerCase();

  if (text.includes('bad auth') || text.includes('authentication failed') || text.includes('auth failed')) {
    return 'MongoDB rejected the credentials. Check the username and password in MONGODB_URI (special characters like @ : / ? # are handled automatically; make sure the password itself is correct).';
  }
  if (text.includes('querysrv') || text.includes('enotfound') || text.includes('eai_again') || text.includes('dns')) {
    return 'Could not resolve the MongoDB host. Verify the cluster hostname in MONGODB_URI and your internet/DNS connection.';
  }
  if (text.includes('whitelist') || text.includes('not allowed') || text.includes('ip address')) {
    return 'This IP is not allowed to reach the cluster. In Atlas → Network Access, add your current IP (or 0.0.0.0/0 to allow all).';
  }
  if (text.includes('econnrefused')) {
    return 'No MongoDB server is reachable at that address. For local development start MongoDB, or use an Atlas "mongodb+srv://" URI.';
  }
  if (text.includes('timed out') || text.includes('serverselection') || text.includes('timeout')) {
    return 'Timed out reaching MongoDB. Confirm the cluster is running and that Network Access allows this IP.';
  }
  return message;
}

/**
 * Connect to MongoDB using MONGODB_URI (or an explicit uri). Throws with a
 * friendly message on failure so the caller can stop cleanly instead of running
 * half-configured.
 */
export async function connectDB(uri = process.env.MONGODB_URI) {
  const target = normalizeMongoUri(uri);
  mongoose.set('strictQuery', true);

  try {
    await mongoose.connect(target, { serverSelectionTimeoutMS: 15000 });
  } catch (error) {
    throw new Error(describeConnectionError(error));
  }

  console.log(`[db] connected to ${mongoose.connection.host}/${mongoose.connection.name}`);
  return mongoose.connection;
}

export default mongoose;
