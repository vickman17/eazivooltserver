import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import { connectDB } from '../config/db.js';
import Article from '../models/Article.js';
import { isCloudinaryConfigured, uploadBuffer } from '../utils/cloudinary.js';

/**
 * One-time content migration: move every article that previously lived in the
 * web app's bundled data/insights.json into MongoDB (the CMS is now the single
 * source of truth) and re-host each article's featured image on Cloudinary.
 *
 * Idempotent:
 *   - articles are upserted by slug, so re-running refreshes them in place;
 *   - Cloudinary assets use a deterministic public_id (insights/<slug>) and are
 *     uploaded with overwrite, so re-running never duplicates media;
 *   - if an image cannot be fetched/uploaded it is kept as its original URL and
 *     a warning is logged, so a flaky network never blocks the content move.
 *
 * Usage:
 *   npm run seed:articles
 *
 * Optional overrides (auto-detected from the sibling EazivooltWeb folder):
 *   INSIGHTS_SOURCE=<path to insights.json>
 *   WEB_PUBLIC_DIR=<path to the web app's public/ folder>
 */
const __dirname = path.dirname(fileURLToPath(import.meta.url));

const firstExisting = (candidates) => candidates.find((c) => c && fs.existsSync(c)) || null;

const SOURCE_FILE = firstExisting([
  process.env.INSIGHTS_SOURCE,
  path.resolve(__dirname, '../../../EazivooltWeb/data/insights.json'),
  path.resolve(__dirname, '../../EazivooltWeb/data/insights.json'),
  path.resolve(__dirname, 'fixtures/insights.seed.json'),
]);

const PUBLIC_DIR = firstExisting([
  process.env.WEB_PUBLIC_DIR,
  path.resolve(__dirname, '../../../EazivooltWeb/public'),
  path.resolve(__dirname, '../../EazivooltWeb/public'),
]);

// Legacy local-disk uploads (from before Cloudinary was configured).
const UPLOADS_DIR = path.resolve(__dirname, '../../uploads');

const MIME_BY_EXT = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.avif': 'image/avif',
};
const EXT_BY_MIME = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/avif': '.avif',
};

/** Read an image from a remote URL, a legacy /uploads path, or public/. */
async function loadImage(imageUrl) {
  if (/^https?:\/\//i.test(imageUrl)) {
    const res = await fetch(imageUrl);
    if (!res.ok) throw new Error(`image request failed (HTTP ${res.status})`);
    const contentType = (res.headers.get('content-type') || '').split(';')[0].trim();
    const fromUrl = path.extname(new URL(imageUrl).pathname).toLowerCase();
    const ext = EXT_BY_MIME[contentType] || (MIME_BY_EXT[fromUrl] ? fromUrl : '') || '.jpg';
    return {
      buffer: Buffer.from(await res.arrayBuffer()),
      mimetype: MIME_BY_EXT[ext] || 'image/jpeg',
      ext,
    };
  }

  if (imageUrl.startsWith('/uploads/')) {
    return readLocal(path.join(UPLOADS_DIR, imageUrl.slice('/uploads/'.length)));
  }

  if (!PUBLIC_DIR) throw new Error('web public directory not found (set WEB_PUBLIC_DIR)');
  return readLocal(path.join(PUBLIC_DIR, imageUrl.replace(/^\/+/, '')));
}

/** Read an image file from disk into the shape uploadBuffer expects. */
function readLocal(file) {
  if (!fs.existsSync(file)) throw new Error(`local image not found: ${file}`);
  const ext = path.extname(file).toLowerCase();
  return { buffer: fs.readFileSync(file), mimetype: MIME_BY_EXT[ext] || 'image/jpeg', ext };
}

/** Upload an article's image to Cloudinary and return its secure URL. */
async function migrateImage(post) {
  const { buffer, mimetype, ext } = await loadImage(post.image);
  const uploaded = await uploadBuffer(buffer, {
    folder: 'insights',
    filename: `${post.slug}${ext}`,
    mimetype,
    overwrite: true,
  });
  return uploaded.url;
}

async function seed() {
  if (!SOURCE_FILE) {
    throw new Error('no insights.json found — set INSIGHTS_SOURCE to its path');
  }

  const posts = JSON.parse(fs.readFileSync(SOURCE_FILE, 'utf8'));
  if (!Array.isArray(posts) || !posts.length) {
    throw new Error(`no articles found in ${SOURCE_FILE}`);
  }
  console.log(`[seed] source: ${SOURCE_FILE} (${posts.length} articles)`);
  if (!isCloudinaryConfigured()) {
    console.warn('[seed] Cloudinary is not configured — images will keep their original URLs.');
  }

  await connectDB();

  const base = Date.now();
  const DAY = 24 * 60 * 60 * 1000;
  let images = 0;

  for (let i = 0; i < posts.length; i += 1) {
    const post = posts[i];
    if (!post?.slug) {
      console.warn('[seed] skipping an entry without a slug.');
      continue;
    }

    const doc = {
      slug: post.slug,
      title: post.title || post.slug,
      excerpt: post.excerpt || '',
      body: Array.isArray(post.body) ? post.body : [],
      category: post.category || '',
      readTime: post.readTime || '',
      author: post.author || 'Eazivoolt',
      imageAlt: post.imageAlt || post.title || post.slug,
      status: 'published',
      // Preserve the source order (newest first) for the public listing.
      publishedAt: post.publishedAt ? new Date(post.publishedAt) : new Date(base - i * DAY),
    };

    if (post.image && isCloudinaryConfigured()) {
      try {
        doc.image = await migrateImage(post);
        images += 1;
      } catch (err) {
        console.warn(`[seed] image for "${post.slug}" kept as-is (${err.message})`);
        doc.image = post.image;
      }
    } else {
      doc.image = post.image || '';
    }
    if (post.socialImage) doc.socialImage = post.socialImage;

    await Article.findOneAndUpdate(
      { slug: post.slug },
      { $set: doc },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
    console.log(`[seed] upserted "${post.slug}"`);
  }

  // Re-host any article still pointing at a local-disk image (/uploads/...),
  // so every published article is served from Cloudinary.
  const legacy = await Article.find({ image: /^\/uploads\// })
    .select('slug image')
    .lean();
  for (const article of legacy) {
    if (!isCloudinaryConfigured()) break;
    try {
      const url = await migrateImage(article);
      await Article.updateOne({ _id: article._id }, { $set: { image: url } });
      images += 1;
      console.log(`[seed] re-hosted local image for "${article.slug}"`);
    } catch (err) {
      console.warn(`[seed] could not re-host image for "${article.slug}" (${err.message})`);
    }
  }

  const total = await Article.countDocuments();
  console.log(`[seed] done — ${posts.length} article(s) processed, ${images} image(s) on Cloudinary.`);
  console.log(`[seed] collection now holds ${total} article(s).`);
  await mongoose.connection.close();
}

seed().catch((err) => {
  console.error('[seed] failed:', err.message);
  process.exit(1);
});
