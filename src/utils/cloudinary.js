/* ============================================================
   Cloudinary storage adapter.

   Uploads are stored on Cloudinary and served from its global CDN, which
   keeps blog media fast to deliver and removes the upload/disk cost from
   the app server.

   Driven entirely by environment variables, so the CMS falls back to local
   disk (development) when Cloudinary is not configured:

     CLOUDINARY_CLOUD_NAME
     CLOUDINARY_API_KEY
     CLOUDINARY_API_SECRET
   ============================================================ */

import path from 'node:path';
import { v2 as cloudinary } from 'cloudinary';

const readConfig = () => ({
  cloudName: (process.env.CLOUDINARY_CLOUD_NAME || '').trim(),
  apiKey: (process.env.CLOUDINARY_API_KEY || '').trim(),
  apiSecret: (process.env.CLOUDINARY_API_SECRET || '').trim(),
});

let configDone = false;
function ensureConfig() {
  if (configDone) return;
  const c = readConfig();
  cloudinary.config({
    cloud_name: c.cloudName,
    api_key: c.apiKey,
    api_secret: c.apiSecret,
    secure: true,
  });
  configDone = true;
}

/** True when every Cloudinary variable is set and the adapter can be used. */
export const isCloudinaryConfigured = () => {
  const c = readConfig();
  return Boolean(c.cloudName && c.apiKey && c.apiSecret);
};

/** Map an upload MIME type to a Cloudinary resource type. */
const resourceTypeFor = (mimeType = '') => {
  if (mimeType.startsWith('video/')) return 'video';
  if (mimeType.startsWith('image/')) return 'image';
  return 'raw'; // PDFs and other documents
};

/**
 * Upload a buffer to Cloudinary.
 * @param {Buffer} buffer
 * @param {{ folder: string, filename: string, mimetype: string, overwrite?: boolean }} opts
 *   `overwrite` defaults to false so routine uploads never clobber an existing
 *   asset; migration/seed scripts set it to true to keep re-runs idempotent.
 * @returns {Promise<{ url: string, publicId: string, resourceType: string }>}
 */
export async function uploadBuffer(buffer, { folder, filename, mimetype, overwrite = false }) {
  if (!isCloudinaryConfigured()) throw new Error('Cloudinary is not configured.');
  ensureConfig();

  const ext = path.extname(filename);
  const publicId = path.basename(filename, ext);
  const resourceType = resourceTypeFor(mimetype);

  const result = await new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        folder,
        public_id: publicId,
        resource_type: resourceType,
        overwrite,
        unique_filename: false,
        use_filename: false,
      },
      (err, res) => (err ? reject(err) : resolve(res))
    );
    stream.end(buffer);
  });

  return { url: result.secure_url, publicId: result.public_id, resourceType };
}

/** Remove an asset from Cloudinary. */
export async function destroyObject(publicId, mimeType) {
  if (!isCloudinaryConfigured()) return;
  ensureConfig();
  await cloudinary.uploader.destroy(publicId, {
    resource_type: resourceTypeFor(mimeType),
    invalidate: true,
  });
}
