import { Router } from 'express';
import {
  findActiveOwnerPinHashes,
  findPasswordHash,
  updateName,
  updateOwnerPinHash,
  updatePassword,
} from '../models/userModel.js';
import { hashPassword, verifyPassword } from '../services/authService.js';
import { verifyOwnerPin } from '../services/orderCancellationAuthorization.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { wrap, httpError, isBlank } from '../utils/http.js';
import { publicUser } from '../utils/publicUser.js';

const router = Router();
router.get('/me', requireAuth, (req, res) => res.json({ user: publicUser(req.user) }));

router.put(
  '/profile',
  requireAuth,
  wrap(async (req, res) => {
    const name = String(req.body?.full_name || '').trim();
    if (name.length < 2) throw httpError(400, 'Enter your full name.');
    await updateName(req.user.id, name);
    res.json({ user: { ...publicUser(req.user), full_name: name } });
  })
);

router.put(
  '/password',
  requireAuth,
  wrap(async (req, res) => {
    const { current_password, new_password } = req.body || {};
    if (isBlank(new_password) || String(new_password).length < 6) {
      throw httpError(400, 'The new password needs at least 6 characters.');
    }
    const passwordHash = await findPasswordHash(req.user.id);
    if (!passwordHash || !verifyPassword(String(current_password || ''), passwordHash)) {
      throw httpError(400, 'Your current password is not correct.');
    }
    await updatePassword(req.user.id, hashPassword(String(new_password)));
    res.json({ ok: true });
  })
);

router.put(
  '/owner-pin',
  requireAuth,
  requireRole('owner'),
  wrap(async (req, res) => {
    const { current_password, pin, confirm_pin } = req.body || {};
    if (!/^\d{4,12}$/.test(String(pin || ''))) {
      throw httpError(400, 'The owner PIN must contain 4 to 12 digits.');
    }
    if (String(pin) !== String(confirm_pin || '')) {
      throw httpError(400, 'The owner PIN entries do not match.');
    }

    const passwordHash = await findPasswordHash(req.user.id);
    if (!passwordHash || !verifyPassword(String(current_password || ''), passwordHash)) {
      throw httpError(400, 'Your current password is not correct.');
    }

    const otherOwners = await findActiveOwnerPinHashes(req.user.id);
    if (verifyOwnerPin(pin, otherOwners)) {
      throw httpError(409, 'Choose a PIN that is not already used by another owner.');
    }

    const updated = await updateOwnerPinHash(req.user.id, hashPassword(String(pin)));
    if (!updated) throw httpError(403, 'Only an active owner can set an owner PIN.');
    res.json({ ok: true });
  })
);

export default router;
