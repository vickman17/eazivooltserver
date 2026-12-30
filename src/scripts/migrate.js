import 'dotenv/config';
import mongoose from 'mongoose';
import { connectDB } from '../config/db.js';
import Article from '../models/Article.js';

/**
 * Idempotent data migration for the editorial/SEO upgrade.
 *
 * MongoDB is schemaless, so adding the new SEO fields needs no schema change
 * and never touches existing article content. This script only backfills the
 * fields added in this release so older documents behave consistently with
 * freshly created ones. It is safe to run repeatedly.
 *
 *   npm run migrate
 */
async function migrate() {
  await connectDB();

  const result = await Article.updateMany(
    {
      $or: [
        { relatedKeywords: { $exists: false } },
        { relatedKeywords: null },
        { previousSlugs: { $exists: false } },
        { previousSlugs: null },
        { noindex: { $exists: false } },
        { noindex: null },
      ],
    },
    [
      {
        $set: {
          relatedKeywords: { $ifNull: ['$relatedKeywords', []] },
          previousSlugs: { $ifNull: ['$previousSlugs', []] },
          noindex: { $ifNull: ['$noindex', false] },
        },
      },
    ]
  );

  const total = await Article.countDocuments();
  console.log(
    `[migrate] articles scanned: ${total}, backfilled: ${result.modifiedCount ?? 0}`
  );
  await mongoose.connection.close();
}

migrate().catch((err) => {
  console.error('[migrate] failed:', err.message);
  process.exit(1);
});
