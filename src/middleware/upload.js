import multer from 'multer';
import path from 'node:path';

const MAX_BYTES = Number(process.env.MAX_UPLOAD_BYTES) || 10 * 1024 * 1024; // 10 MB

/** Upload kinds the CMS accepts. */
export const VALID_KINDS = ['products', 'projects', 'insights'];

/** Turn an original filename into a safe, lowercase, hyphenated name + extension. */
export function sanitizeFilename(originalname = '') {
  const rawExt = path.extname(originalname);
  const ext = rawExt.toLowerCase();
  const base = path
    .basename(originalname, rawExt)
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return `${base || 'file'}${ext}`;
}

/**
 * Unique, collision-resistant filename that keeps the readable base name
 * (e.g. "lz4x9k-solar-battery.jpg"). The uniqueness matters because object
 * names are permanent once uploaded to the CDN.
 */
export function uniqueFilename(originalname = '') {
  const safe = sanitizeFilename(originalname);
  const ext = path.extname(safe);
  const base = path.basename(safe, ext);
  return `${Date.now().toString(36)}-${base}${ext}`;
}

/**
 * Multer in-memory storage. Keeping the file as a buffer lets the route send
 * it straight to Cloudinary (or, when Cloudinary is not configured, write it
 * to local disk) without an intermediate temp file.
 */
const storage = multer.memoryStorage();

/** Allow images, videos and PDFs only. */
const fileFilter = (_req, file, cb) => {
  const allowed = /^image\/|^video\/|^application\/pdf$/;
  if (allowed.test(file.mimetype)) cb(null, true);
  else cb(new Error(`Unsupported file type: ${file.mimetype}`));
};

export const upload = multer({
  storage,
  fileFilter,
  limits: { fileSize: MAX_BYTES },
});

/**
 * Read image dimensions with sharp. Accepts a Buffer (memory storage) or a
 * file path. Returns { width, height } or {} if the file is not a processable
 * image (e.g. video, PDF) or sharp is unavailable.
 */
export async function readImageDimensions(input) {
  try {
    const sharp = (await import('sharp')).default;
    const meta = await sharp(input).metadata();
    return { width: meta.width, height: meta.height };
  } catch {
    return {};
  }
}
