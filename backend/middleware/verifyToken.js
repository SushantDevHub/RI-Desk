import jwt from 'jsonwebtoken';
import { findUserById } from '../utils/userStore.js';

/**
 * Verifies JWT signature & expiry using HS256 and checks that the user still exists
 * and is active in MySQL / store (so deactivated or deleted accounts are rejected immediately).
 */
export async function authenticate(req, res, next) {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    return res.status(500).json({ error: 'Server authentication configuration error.' });
  }

  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : null;

  if (!token) {
    return res.status(401).json({ error: 'Authentication required.' });
  }

  try {
    const decoded = jwt.verify(token, secret, { algorithms: ['HS256'] });
    if (decoded?.scope && decoded.scope !== 'staff') {
      return res.status(401).json({ error: 'Invalid token scope.' });
    }
    const currentUser = await findUserById(decoded.id);

    if (!currentUser) {
      return res.status(401).json({ error: 'Account no longer exists.' });
    }

    if (currentUser.role !== 'admin' && currentUser.status === 'inactive') {
      return res.status(403).json({
        error: 'Your account is currently inactive. Please contact your administrator.',
      });
    }

    req.user = {
      id: currentUser.id,
      name: currentUser.name,
      email: currentUser.email || '',
      mobileNumber: currentUser.mobileNumber,
      role: currentUser.role,
      status: currentUser.status || 'active',
    };

    next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired token.' });
  }
}

export function requireAdmin(req, res, next) {
  authenticate(req, res, () => {
    if (req.user?.role !== 'admin') {
      return res.status(403).json({ error: 'Admin access required.' });
    }
    next();
  });
}

export default authenticate;
