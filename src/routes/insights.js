import { Router } from 'express';
import Article from '../models/Article.js';
import { requireAuth } from '../middleware/auth.js';
import { slugify } from '../utils/slug.js';

const router = Router();

/* ------------------------------------------------------------------ *
 * Helpers
 * ------------------------------------------------------------------ */

/**
 * Promote any scheduled article whose scheduled time has passed to
 * "published". This is the server-side publishing mechanism used by the
 * CMS: an editor sets status=scheduled + scheduledAt and the article goes
 * live on the first read after that moment. Idempotent and cheap.
 */
async function promoteScheduled() {
  const now = new Date();
  await Article.updateMany(
    { status: 'scheduled', scheduledAt: { $type: 'date', $lte: now } },
    [{ $set: { status: 'published', publishedAt: { $ifNull: ['$publishedAt', now] } } }]
  );
}

/** Canonical URL must be empty or an absolute http(s) URL. */
const CANONICAL_RE = /^https?:\/\/[^\s]+$/i;

/** A slug is unique if it collides with no current slug or previous (redirect) slug. */
async function slugIsFree(slug, excludeId) {
  const query = { $or: [{ slug }, { previousSlugs: slug }] };
  if (excludeId) query._id = { $ne: excludeId };
  const clash = await Article.findOne(query).select('_id').lean();
  return !clash;
}

async function uniqueFreeSlug(base, excludeId) {
  let candidate = base || 'untitled';
  let n = 1;
  // eslint-disable-next-line no-constant-condition
  while (true) {
    if (await slugIsFree(candidate, excludeId)) return candidate;
    n += 1;
    candidate = `${base}-${n}`;
  }
}

/**
 * Sanitise the SEO portion of an incoming payload. Only keys that were sent
 * are copied, so omitted fields are never wiped. Returns { error } for an
 * invalid canonical URL, otherwise the cleaned SEO fields.
 */
function cleanSeo(data) {
  const canonical = typeof data.canonical === 'string' ? data.canonical.trim() : '';
  if (canonical && !CANONICAL_RE.test(canonical)) {
    return { error: 'Canonical URL must be a full http(s) URL or left empty.' };
  }
  const str = (v) => (typeof v === 'string' ? v.trim() : undefined);
  const out = {};
  const put = (key, value) => {
    if (value !== undefined) out[key] = value;
  };
  put('seoTitle', str(data.seoTitle));
  put('seoDescription', str(data.seoDescription));
  put('primaryKeyword', str(data.primaryKeyword));
  put('socialTitle', str(data.socialTitle));
  put('socialDescription', str(data.socialDescription));
  put('socialImage', str(data.socialImage));
  put('canonical', canonical);
  if (typeof data.noindex === 'boolean') out.noindex = data.noindex;
  if (Array.isArray(data.relatedKeywords)) {
    out.relatedKeywords = data.relatedKeywords
      .map((k) => String(k).trim())
      .filter(Boolean)
      .slice(0, 40);
  }
  return out;
}

/* ------------------------------------------------------------------ *
 * Admin routes (auth required) — declared before the public :slug
 * routes so /insights/admin is never captured as a slug.
 * ------------------------------------------------------------------ */

/** GET /api/insights/admin — every article (drafts included), newest first. */
router.get('/insights/admin', requireAuth, async (_req, res, next) => {
  try {
    await promoteScheduled();
    const articles = await Article.find({})
      .sort({ publishedAt: -1, createdAt: -1 })
      .lean();
    res.json(articles);
  } catch (err) {
    next(err);
  }
});

/** GET /api/insights/admin/:slug — a single article of any status. */
router.get('/insights/admin/:slug', requireAuth, async (req, res, next) => {
  try {
    await promoteScheduled();
    const article = await Article.findOne({ slug: req.params.slug }).lean();
    if (!article) return res.status(404).json({ error: 'Post not found.' });
    res.json(article);
  } catch (err) {
    next(err);
  }
});

/* ------------------------------------------------------------------ *
 * Public reads — published articles only. Drafts, scheduled-not-yet-due
 * and archived articles are never exposed.
 * ------------------------------------------------------------------ */

/**
 * GET /api/insights
 * Public list of published articles (newest first). This is also the source
 * consumed by the static build to pre-render article pages and the sitemap.
 */
router.get('/insights', async (_req, res, next) => {
  try {
    await promoteScheduled();
    const articles = await Article.find({ status: 'published' })
      .sort({ publishedAt: -1, createdAt: -1 })
      .lean();
    res.json(articles);
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/insights/:slug
 * Public single article. Published only. If the slug is a previous slug of a
 * published article (after a title/slug change) the article is returned so the
 * client can serve the canonical URL instead of a 404.
 */
router.get('/insights/:slug', async (req, res, next) => {
  try {
    await promoteScheduled();
    const { slug } = req.params;
    const article =
      (await Article.findOne({ slug, status: 'published' }).lean()) ||
      (await Article.findOne({ previousSlugs: slug, status: 'published' }).lean());
    if (!article) return res.status(404).json({ error: 'Post not found.' });
    res.json(article);
  } catch (err) {
    next(err);
  }
});

/* ------------------------------------------------------------------ *
 * Writes (auth required)
 * ------------------------------------------------------------------ */

/**
 * POST /api/insights
 * Create a new article. Slug is derived from the title if not provided and
 * guaranteed unique. Defaults to published with the current date.
 */
router.post('/insights', requireAuth, async (req, res, next) => {
  try {
    const data = req.body || {};
    if (!data.title) return res.status(400).json({ error: 'Title is required.' });

    const seo = cleanSeo(data);
    if (seo.error) return res.status(400).json({ error: seo.error });

    const slug = await uniqueFreeSlug(slugify(data.slug || data.title));
    const status = data.status || 'published';
    const article = new Article({
      ...data,
      ...seo,
      slug,
      status,
      publishedAt:
        data.publishedAt || (status === 'published' ? new Date() : undefined),
      scheduledAt: status === 'scheduled' ? data.scheduledAt : data.scheduledAt || undefined,
    });
    await article.save();
    res.status(201).json(article);
  } catch (err) {
    if (err.code === 11000) {
      return res.status(409).json({ error: 'A post with this slug already exists.' });
    }
    next(err);
  }
});

/**
 * PUT /api/insights/:slug
 * Update an existing article. A changed slug is re-validated for uniqueness.
 * If a published article's slug changes, the old slug is recorded so the old
 * URL can redirect to the new one (a redirect workflow the editor surfaces).
 */
router.put('/insights/:slug', requireAuth, async (req, res, next) => {
  try {
    const data = req.body || {};
    const existing = await Article.findOne({ slug: req.params.slug });
    if (!existing) return res.status(404).json({ error: 'Post not found.' });

    const seo = cleanSeo(data);
    if (seo.error) return res.status(400).json({ error: seo.error });

    // Resolve the next slug up front so Object.assign cannot reintroduce an
    // unvalidated value, and record the old slug for redirects when it changes.
    let nextSlug = existing.slug;
    if (data.slug && slugify(data.slug) !== existing.slug) {
      nextSlug = await uniqueFreeSlug(slugify(data.slug), existing._id);
      if (existing.slug && !existing.previousSlugs.includes(existing.slug)) {
        existing.previousSlugs.push(existing.slug);
      }
    }

    Object.assign(existing, data, seo);
    existing.slug = nextSlug;
    if (existing.status === 'published' && !existing.publishedAt) {
      existing.publishedAt = new Date();
    }
    await existing.save();
    res.json(existing);
  } catch (err) {
    if (err.code === 11000) {
      return res.status(409).json({ error: 'A post with this slug already exists.' });
    }
    next(err);
  }
});

/**
 * DELETE /api/insights/:slug
 * Permanently delete an article.
 */
router.delete('/insights/:slug', requireAuth, async (req, res, next) => {
  try {
    const article = await Article.findOneAndDelete({ slug: req.params.slug });
    if (!article) return res.status(404).json({ error: 'Post not found.' });
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});

export default router;
