import { Router } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import Media from '../models/Media.js';
import { requireAuth } from '../middleware/auth.js';
import { upload, readImageDimensions, uniqueFilename, VALID_KINDS } from '../middleware/upload.js';
import { isCloudinaryConfigured, uploadBuffer, destroyObject } from '../utils/cloudinary.js';

const router = Router();

const KIND_DIR = (kind) => path.resolve('uploads', kind);

/**
 * GET /api/media/:kind
 * List all media for a given kind ("products", "projects" or "insights").
 */
router.get('/:kind', async (req, res, next) => {
  try {
    const { kind } = req.params;
    if (!VALID_KINDS.includes(kind)) {
      return res.status(400).json({ error: `Invalid media kind. Use one of: ${VALID_KINDS.join(', ')}.` });
    }
    const items = await Media.find({ kind }).sort({ createdAt: -1 }).lean();
    res.json(items);
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/media/:kind  (auth required)
 * Upload a single file under the multipart field name "file". Optional text
 * fields "alt" and "description" are stored with the media record.
 *
 * Files are sent to Cloudinary when it is configured, otherwise they are
 * written to local disk (development). Returns the created Media document,
 * including its served URL.
 */
router.post('/:kind', requireAuth, upload.single('file'), async (req, res, next) => {
  try {
    const { kind } = req.params;
    if (!VALID_KINDS.includes(kind)) {
      return res.status(400).json({ error: `Invalid media kind. Use one of: ${VALID_KINDS.join(', ')}.` });
    }
    if (!req.file) return res.status(400).json({ error: 'No file uploaded.' });

    const file = req.file;
    const filename = uniqueFilename(file.originalname);

    let provider = 'local';
    let publicId = '';
    let url;
    if (isCloudinaryConfigured()) {
      const uploaded = await uploadBuffer(file.buffer, {
        folder: kind,
        filename,
        mimetype: file.mimetype,
      });
      provider = 'cloudinary';
      publicId = uploaded.publicId;
      url = uploaded.url;
    } else {
      const dir = KIND_DIR(kind);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, filename), file.buffer);
      url = `/uploads/${kind}/${filename}`;
    }

    const { width, height } = await readImageDimensions(file.buffer);

    const media = new Media({
      kind,
      filename,
      url,
      provider,
      publicId,
      mimeType: file.mimetype,
      size: file.size,
      width,
      height,
      alt: req.body.alt || '',
      description: req.body.description || '',
      uploadedBy: req.admin?._id,
    });
    await media.save();
    res.status(201).json(media);
  } catch (err) {
    next(err);
  }
});

/**
 * DELETE /api/media/:kind/:filename  (auth required)
 * Delete a media record and remove its file from Cloudinary and/or local disk.
 * Both removals are best-effort so a missing object never blocks the DB cleanup.
 */
router.delete('/:kind/:filename', requireAuth, async (req, res, next) => {
  try {
    const { kind, filename } = req.params;
    const media = await Media.findOne({ kind, filename });
    if (!media) return res.status(404).json({ error: 'Media not found.' });

    if (media.provider === 'cloudinary' && media.publicId) {
      try {
        await destroyObject(media.publicId, media.mimeType);
      } catch {
        // ignore Cloudinary removal errors; the DB record is still removed below
      }
    }

    const filePath = path.join(KIND_DIR(kind), filename);
    try {
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    } catch {
      // ignore file-removal errors; the DB record is still removed below
    }

    await Media.deleteOne({ _id: media._id });
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});

export default router;
