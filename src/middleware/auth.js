import jwt from 'jsonwebtoken';
import Admin from '../models/Admin.js';

const SECRET = process.env.JWT_SECRET;

/**
 * Express middleware that verifies the Bearer JWT and attaches the admin user
 * document (without the password hash) to req.admin.
 * Returns 401 if missing or invalid.
 */
export async function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Authentication required.' });

  try {
    const payload = jwt.verify(token, SECRET);
    const admin = await Admin.findById(payload.sub).select('-passwordHash').lean();
    if (!admin) return res.status(401).json({ error: 'Account no longer exists.' });
    req.admin = admin;
    next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired session.' });
  }
}

/**
 * Role gate: requires req.admin.role must be one of the allowed roles.
 */
export function requireRole(...roles) {
  return (req, _res, next) => {
    if (!req.admin) return next(new Error('requireRole used without requireAuth'));
    if (!roles.includes(req.admin.role)) {
      const err = new Error('You do not have permission for this action.');
      err.status = 403;
      return next(err);
    }
    next();
  };
}

/** Sign a JWT for an admin user. */
export function signToken(admin) {
  return jwt.sign({ sub: admin._id.toString(), role: admin.role, email: admin.email }, SECRET, {
    expiresIn: process.env.JWT_EXPIRES_IN || '7d',
  });
}
