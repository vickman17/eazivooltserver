import { Router } from 'express';
import Admin from '../models/Admin.js';
import { signToken } from '../middleware/auth.js';

const router = Router();

/**
 * POST /api/login
 * Body: { email?, password }
 *
 * If an email is supplied, that specific admin account is verified. Otherwise
 * the first (seeded) admin account is used, matching the password-only login
 * flow used by the existing admin UI.
 *
 * Returns { token, admin } on success, 401 on failure.
 */
router.post('/login', async (req, res, next) => {
  try {
    const { email, password } = req.body || {};

    if (!password) {
      return res.status(400).json({ error: 'Password is required.' });
    }

    let admin;
    if (email) {
      admin = await Admin.findOne({ email: String(email).toLowerCase() });
    } else {
      admin = await Admin.findOne({});
    }

    if (!admin) {
      return res.status(401).json({ error: 'Invalid credentials.' });
    }

    const ok = await admin.verifyPassword(password);
    if (!ok) {
      return res.status(401).json({ error: 'Invalid credentials.' });
    }

    const token = signToken(admin);
    res.json({
      token,
      admin: { email: admin.email, role: admin.role, name: admin.name },
    });
  } catch (err) {
    next(err);
  }
});

export default router;
