import mongoose from 'mongoose';

const BLOCK_TYPES = [
  'p',
  'h1',
  'h2',
  'h3',
  'h4',
  'ul',
  'ol',
  'callout',
  'quote',
  'hr',
  'image',
  'youtube',
  'video-description',
  'cta',
  'table',
];

// A content block — kept as a Mixed shape so the editor can evolve the block model
// without schema churn. The public renderer is expected to render only whitelisted fields.
const blockSchema = new mongoose.Schema(
  {
    type: { type: String, enum: BLOCK_TYPES, required: true },
    text: String,
    items: [String],
    // image: String,
    imageAlt: String,
    caption: String,
    href: String,
    videoId: String,
    youtubeUrl: String,
    head: [String],
    rows: [[String]],
    html: String,
  },
  { _id: false }
);

const articleSchema = new mongoose.Schema(
  {
    slug: { type: String, required: true, unique: true, index: true },
    title: { type: String, required: true, trim: true },
    excerpt: { type: String, trim: true },
    body: { type: [blockSchema], default: [] },
    category: { type: String, trim: true, index: true },
    tags: [{ type: String, trim: true }],
    author: { type: String, trim: true },
    readTime: { type: String, trim: true },
    image: { type: String, trim: true }, // featured image url
    imageAlt: { type: String, trim: true },
    status: {
      type: String,
      enum: ['draft', 'scheduled', 'published', 'archived'],
      default: 'draft',
      index: true,
    },
    publishedAt: { type: Date },
    scheduledAt: { type: Date, index: true },
    // SEO overrides
    seoTitle: { type: String, trim: true },
    seoDescription: { type: String, trim: true },
    // Editorial keyword guidance (not inserted mechanically into the copy)
    primaryKeyword: { type: String, trim: true },
    relatedKeywords: [{ type: String, trim: true }],
    socialImage: { type: String, trim: true },
    socialTitle: { type: String, trim: true },
    socialDescription: { type: String, trim: true },
    canonical: { type: String, trim: true },
    // When true the article is published but asks crawlers not to index it.
    noindex: { type: Boolean, default: false },
    // Optional YouTube video
    youtubeUrl: { type: String, trim: true },
    videoId: { type: String, trim: true },
    videoTitle: { type: String, trim: true },
    videoDescription: { type: String, trim: true },
    videoTranscript: { type: String, trim: true },
    videoCta: { type: String, trim: true },
    // Extra videos for articles that carry more than one
    videos: [
      new mongoose.Schema(
        {
          youtubeUrl: String,
          videoId: String,
          title: String,
          description: String,
        },
        { _id: false }
      ),
    ],
    featured: { type: Boolean, default: false },
    previousSlugs: [{ type: String }],
  },
  { timestamps: true }
);

articleSchema.index({ status: 1, publishedAt: -1 });
articleSchema.index({ category: 1, status: 1 });

export default mongoose.model('Article', articleSchema);
