import express from 'express';
import bcrypt from 'bcryptjs';
import db from '../db.js';
import { auth, fail, h, auditLog, upload, saveUploadedFile } from '../utils.js';

const router = express.Router();

// --- USERS ---
router.get('/users', auth('admin'), h(async (req, res) => {
  const [rows] = await db.query(
    `SELECT id, name, username, role, email, phone, status, last_login_at, created_at FROM users ORDER BY id`
  );
  res.json(rows);
}));

router.post('/users', auth('admin'), h(async (req, res) => {
  const { name, username, password, role, email, phone } = req.body;
  if (!name?.trim() || !username?.trim() || !password || String(password).length < 6) {
    throw fail('Name, username, and password (min 6 chars) are required');
  }
  const hash = await bcrypt.hash(String(password), 10);
  const [r] = await db.query(
    `INSERT INTO users (name, username, password_hash, role, email, phone) VALUES (?, ?, ?, ?, ?, ?)`,
    [name.trim(), username.trim(), hash, role || 'cashier', email || null, phone || null]
  );
  await auditLog(db, req, 'create_user', 'users', r.insertId, `Created user ${username} (${role})`);
  res.status(201).json({ id: r.insertId });
}));

router.put('/users/:id', auth('admin'), h(async (req, res) => {
  const { name, role, email, phone, status, password } = req.body;
  if (password && String(password).length >= 6) {
    const hash = await bcrypt.hash(String(password), 10);
    await db.query(`UPDATE users SET name=?, role=?, email=?, phone=?, status=?, password_hash=? WHERE id=?`, [
      name.trim(), role, email || null, phone || null, status || 'active', hash, req.params.id,
    ]);
  } else {
    await db.query(`UPDATE users SET name=?, role=?, email=?, phone=?, status=? WHERE id=?`, [
      name.trim(), role, email || null, phone || null, status || 'active', req.params.id,
    ]);
  }
  await auditLog(db, req, 'update_user', 'users', req.params.id, `Updated user ${name}`);
  res.json({ ok: true });
}));

// --- ROLE PERMISSIONS ---
router.get('/permissions', auth('admin'), h(async (req, res) => {
  const [rows] = await db.query(`SELECT role, permission_key, allowed FROM role_permissions ORDER BY role, permission_key`);
  res.json(rows);
}));

router.put('/permissions', auth('admin'), h(async (req, res) => {
  const { updates } = req.body;
  if (!Array.isArray(updates)) throw fail('Invalid permissions payload');
  for (const u of updates) {
    if (u.role === 'admin') continue;
    await db.query(
      `INSERT INTO role_permissions (role, permission_key, allowed) VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE allowed=VALUES(allowed)`,
      [u.role, u.permission_key, u.allowed ? 1 : 0]
    );
  }
  await auditLog(db, req, 'update_permissions', 'settings', null, 'Updated role permissions matrix');
  res.json({ ok: true });
}));

// --- SETTINGS ---
router.get('/settings', auth(), h(async (req, res) => {
  const [rows] = await db.query(`SELECT setting_key, setting_value FROM settings`);
  const obj = {};
  for (const r of rows) obj[r.setting_key] = r.setting_value;
  res.json(obj);
}));

router.put('/settings', auth('admin'), h(async (req, res) => {
  const entries = Object.entries(req.body || {});
  for (const [k, v] of entries) {
    await db.query(
      `INSERT INTO settings (setting_key, setting_value) VALUES (?, ?)
       ON DUPLICATE KEY UPDATE setting_value=VALUES(setting_value)`,
      [k, String(v ?? '')]
    );
  }
  await auditLog(db, req, 'update_settings', 'settings', null, 'Updated system settings');
  res.json({ ok: true });
}));

router.post('/settings/logo', auth('admin'), upload.single('logo'), h(async (req, res) => {
  if (!req.file) throw fail('No image uploaded');
  const url = await saveUploadedFile(req.file, 'branding');
  await db.query(
    `INSERT INTO settings (setting_key, setting_value) VALUES ('business_logo', ?)
     ON DUPLICATE KEY UPDATE setting_value=VALUES(setting_value)`,
    [url]
  );
  res.json({ url });
}));

// --- AUDIT & LOGIN LOGS ---
router.get('/audit-logs', auth('admin', 'manager'), h(async (req, res) => {
  const [rows] = await db.query(`
    SELECT a.*, u.name user_name, u.role FROM audit_logs a
    LEFT JOIN users u ON u.id=a.user_id ORDER BY a.id DESC LIMIT 200
  `);
  res.json(rows);
}));

router.get('/login-logs', auth('admin'), h(async (req, res) => {
  const [rows] = await db.query(`SELECT * FROM login_logs ORDER BY id DESC LIMIT 100`);
  res.json(rows);
}));

// --- GLOBAL SEARCH ---
router.get('/search', auth(), h(async (req, res) => {
  const q = String(req.query.q || '').trim();
  if (!q) return res.json({ products: [], customers: [], suppliers: [], sales: [] });
  const like = `%${q}%`;
  const [products] = await db.query(`SELECT id, name, sku, price, stock, unit FROM products WHERE name LIKE ? OR sku LIKE ? OR barcode LIKE ? LIMIT 5`, [like, like, like]);
  const [customers] = await db.query(`SELECT id, name, code, phone FROM customers WHERE name LIKE ? OR phone LIKE ? OR code LIKE ? LIMIT 5`, [like, like, like]);
  const [suppliers] = await db.query(`SELECT id, name, code, phone FROM suppliers WHERE name LIKE ? OR phone LIKE ? OR code LIKE ? LIMIT 5`, [like, like, like]);
  const [sales] = await db.query(`SELECT id, invoice_no, total, created_at FROM sales WHERE invoice_no LIKE ? LIMIT 5`, [like]);
  res.json({ products, customers, suppliers, sales });
}));

export default router;
