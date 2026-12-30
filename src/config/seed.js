import bcrypt from 'bcryptjs';
import Admin from '../models/Admin.js';

/**
 * Seed the default admin account from environment variables on first boot.
 * If the account already exists, this is a no-op so passwords are never overwritten.
 */
export async function seedAdmin() {
  const email = process.env.ADMIN_EMAIL;
  const password = process.env.ADMIN_PASSWORD;

  if (!email || !password) {
    console.warn('[seed] ADMIN_EMAIL or ADMIN_PASSWORD not set — skipping admin seed.');
    return;
  }

  const existing = await Admin.findOne({ email: email.toLowerCase() }).lean();
  if (existing) {
    console.log('[seed] admin account already exists.');
    return;
  }

  const passwordHash = await bcrypt.hash(password, 10);
  await Admin.create({
    email: email.toLowerCase(),
    passwordHash,
    role: 'admin',
    name: 'Administrator',
  });
  console.log(`[seed] created default admin: ${email}`);
}
