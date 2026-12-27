import fs from 'fs';
import path from 'path';
import jwt from 'jsonwebtoken';
import multer from 'multer';
import db from './db.js';

export const SECRET = process.env.JWT_SECRET || 'hardware_pos_secret';

export const fail = (msg, status = 400) => Object.assign(new Error(msg), { status });

export const h = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

export const tx = async work => {
  const c = await db.getConnection();
  try {
    await c.beginTransaction();
    const r = await work(c);
    await c.commit();
    return r;
  } catch (e) {
    await c.rollback();
    throw e;
  } finally {
    c.release();
  }
};

export const genNo = (prefix, id) => {
  const yr = new Date().getFullYear().toString().slice(-2);
  return `${prefix}-${yr}${String(id).padStart(5, '0')}`;
};

export const dateRangeWhere = (col, q) => {
  const { range, from, to } = q;
  if (from && to) return { sql: `DATE(${col}) BETWEEN ? AND ?`, params: [from, to] };
  if (range === 'yesterday') return { sql: `DATE(${col}) = DATE_SUB(CURDATE(), INTERVAL 1 DAY)`, params: [] };
  if (range === 'week') return { sql: `YEARWEEK(${col}, 1) = YEARWEEK(CURDATE(), 1)`, params: [] };
  if (range === 'month') return { sql: `YEAR(${col}) = YEAR(CURDATE()) AND MONTH(${col}) = MONTH(CURDATE())`, params: [] };
  if (range === 'year') return { sql: `YEAR(${col}) = YEAR(CURDATE())`, params: [] };
  return { sql: `DATE(${col}) = CURDATE()`, params: [] };
};

export const auditLog = async (connOrPool, req, action, module, entityId = null, details = '') => {
  try {
    await connOrPool.query(
      `INSERT INTO audit_logs (user_id, action, module, entity_id, details, ip) VALUES (?, ?, ?, ?, ?, ?)`,
      [req?.user?.id || null, action, module, entityId ? String(entityId) : null, details, req?.ip || '']
    );
  } catch (e) {
    console.error('Audit log error:', e.message);
  }
};

export const recordStockMovement = async (c, { refNo, productId, prevQty, movementQty, newQty, type, reason, userId }) => {
  await c.query(
    `INSERT INTO stock_movements (ref_no, product_id, prev_qty, movement_qty, new_qty, movement_type, reason, user_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [refNo, productId, prevQty, movementQty, newQty, type, reason || '', userId || null]
  );
};

export const getRolePermissions = async role => {
  if (role === 'admin') {
    const [rows] = await db.query(`SELECT DISTINCT permission_key FROM role_permissions`);
    return rows.map(r => r.permission_key);
  }
  const [rows] = await db.query(`SELECT permission_key FROM role_permissions WHERE role=? AND allowed=1`, [role]);
  return rows.map(r => r.permission_key);
};

export const auth = (...roles) => async (req, res, next) => {
  try {
    const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    if (!token) return res.status(401).json({ error: 'Authentication required. Please sign in.' });
    const decoded = jwt.verify(token, SECRET);
    const [[u]] = await db.query(`SELECT id, name, username, role, status FROM users WHERE id=?`, [decoded.id]);
    if (!u || u.status !== 'active') return res.status(401).json({ error: 'Account inactive or not found.' });
    req.user = u;
    if (roles.length && !roles.includes(u.role)) {
      return res.status(403).json({ error: 'Access denied for your role.' });
    }
    next();
  } catch {
    return res.status(401).json({ error: 'Session expired. Please sign in again.' });
  }
};

export const requirePerm = perm => async (req, res, next) => {
  if (!req.user) return res.status(401).json({ error: 'Authentication required' });
  if (req.user.role === 'admin') return next();
  const perms = await getRolePermissions(req.user.role);
  if (!perms.includes(perm)) return res.status(403).json({ error: `Permission denied: ${perm}` });
  next();
};

const uploadDir = path.resolve('uploads');
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });

export const upload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => cb(null, uploadDir),
    filename: (req, file, cb) => {
      const ext = path.extname(file.originalname || '').toLowerCase();
      cb(null, `${Date.now()}-${Math.round(Math.random() * 1e6)}${ext}`);
    },
  }),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ok = /\.(png|jpe?g|webp|gif|pdf)$/i.test(file.originalname || '');
    cb(ok ? null : fail('Only image and PDF files are allowed'), ok);
  },
});

export const getOpenRegister = async (c, userId) => {
  const [[reg]] = await c.query(
    `SELECT * FROM cash_registers WHERE user_id=? AND status='open' ORDER BY id DESC LIMIT 1`,
    [userId]
  );
  return reg || null;
};
