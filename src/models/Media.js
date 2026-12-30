import mongoose from 'mongoose';

const mediaSchema = new mongoose.Schema(
  {
    // "products", "projects" or "insights"
    kind: { type: String, enum: ['products', 'projects', 'insights'], required: true, index: true },
    // Original filename (sanitised), used as the stored file name
    filename: { type: String, required: true },
    // Where the file lives: local disk or Cloudinary
    provider: { type: String, enum: ['local', 'cloudinary'], default: 'local' },
    // Cloudinary public_id (required to delete/transform the asset)
    publicId: { type: String, default: '' },
    // Absolute URL served by this server (or CDN)
    url: { type: String, required: true },
    mimeType: String,
    size: Number,
    width: Number,
    height: Number,
    alt: { type: String, trim: true },
    description: { type: String, trim: true },
    uploadedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin' },
  },
  { timestamps: true }
);

mediaSchema.index({ kind: 1, filename: 1 }, { unique: true });

export default mongoose.model('Media', mediaSchema);
