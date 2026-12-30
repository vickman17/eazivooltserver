/**
 * Slugify a string into a URL-safe, lowercase, hyphenated slug.
 * Keeps a-z, 0-9 and hyphens; collapses repeated separators.
 */
export function slugify(value = '') {
  return String(value)
    .toLowerCase()
    .trim()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '') // strip diacritics
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

/**
 * Ensure a slug is unique within a collection by appending a numeric suffix
 * (e.g. "my-post", "my-post-2", "my-post-3"…).
 */
export async function uniqueSlug(Model, slug, excludeId) {
  const base = slug || 'untitled';
  let candidate = base;
  let n = 1;
  // eslint-disable-next-line no-constant-condition
  while (true) {
    const query = { slug: candidate };
    if (excludeId) query._id = { $ne: excludeId };
    const exists = await Model.findOne(query).select('_id').lean();
    if (!exists) return candidate;
    n += 1;
    candidate = `${base}-${n}`;
  }
}
