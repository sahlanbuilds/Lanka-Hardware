import express from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import db from '../db.js';
import { SECRET, auth, fail, h, getRolePermissions, auditLog } from '../utils.js';

const router = express.Router();

router.post('/login', h(async (req, res) => {
  const { username, password } = req.body || {};
  if (!username || !password) throw fail('Username and password are required', 400);
  const [[u]] = await db.query(`SELECT * FROM users WHERE username=?`, [String(username).trim()]);
  const ip = req.ip || '';
  const ua = (req.headers['user-agent'] || '').slice(0, 250);

  if (!u || !(await bcrypt.compare(String(password), u.password_hash))) {
    await db.query(`INSERT INTO login_logs (user_id, username, status, ip, user_agent) VALUES (?, ?, 'failed', ?, ?)`, [
      u?.id || null,
      String(username).slice(0, 60),
      ip,
      ua,
    ]);
    throw fail('Invalid username or password', 401);
  }
  if (u.status !== 'active') throw fail('Your account has been deactivated. Contact admin.', 403);

  await db.query(`UPDATE users SET last_login_at=NOW() WHERE id=?`, [u.id]);
  await db.query(`INSERT INTO login_logs (user_id, username, status, ip, user_agent) VALUES (?, ?, 'success', ?, ?)`, [
    u.id,
    u.username,
    ip,
    ua,
  ]);
  const permissions = await getRolePermissions(u.role);
  const user = { id: u.id, name: u.name, username: u.username, role: u.role, email: u.email, permissions };
  const token = jwt.sign({ id: u.id, role: u.role }, SECRET, { expiresIn: '12h' });
  res.json({ user, token });
}));

router.get('/me', auth(), h(async (req, res) => {
  const permissions = await getRolePermissions(req.user.role);
  const [[u]] = await db.query(`SELECT id, name, username, role, email, phone, last_login_at FROM users WHERE id=?`, [req.user.id]);
  res.json({ ...u, permissions });
}));

router.post('/change-password', auth(), h(async (req, res) => {
  const { current_password, new_password } = req.body || {};
  if (!new_password || String(new_password).length < 6) throw fail('New password must be at least 6 characters');
  const [[u]] = await db.query(`SELECT password_hash FROM users WHERE id=?`, [req.user.id]);
  if (!(await bcrypt.compare(String(current_password || ''), u.password_hash))) throw fail('Current password is incorrect', 400);
  const hash = await bcrypt.hash(String(new_password), 10);
  await db.query(`UPDATE users SET password_hash=? WHERE id=?`, [hash, req.user.id]);
  await auditLog(db, req, 'change_password', 'auth', req.user.id, 'User changed password');
  res.json({ ok: true });
}));

export default router;
