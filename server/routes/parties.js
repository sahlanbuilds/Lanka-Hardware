import express from 'express';
import db from '../db.js';
import { auth, fail, h, auditLog, genNo } from '../utils.js';

const router = express.Router();

// --- CUSTOMERS ---
router.get('/customers', auth(), h(async (req, res) => {
  const { q, type } = req.query;
  const where = ['1=1'];
  const params = [];
  if (q) { where.push('(c.name LIKE ? OR c.phone LIKE ? OR c.code LIKE ? OR c.business_name LIKE ?)'); params.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`); }
  if (type) { where.push('c.customer_type=?'); params.push(type); }

  const [rows] = await db.query(`
    SELECT c.*,
      COALESCE((SELECT SUM(s.total) FROM sales s WHERE s.customer_id=c.id AND s.status='completed'), 0) total_sales,
      COALESCE((SELECT SUM(GREATEST(s.total - s.paid, 0)) FROM sales s WHERE s.customer_id=c.id AND s.status='completed'), 0) invoice_due,
      COALESCE((SELECT COUNT(*) FROM sales s WHERE s.customer_id=c.id AND s.status='completed'), 0) total_bills
    FROM customers c
    WHERE ${where.join(' AND ')}
    ORDER BY c.name
  `, params);

  res.json(rows.map(r => ({
    ...r,
    outstanding_balance: Number(r.opening_balance || 0) + Number(r.invoice_due || 0),
  })));
}));

router.post('/customers', auth('admin', 'manager', 'cashier'), h(async (req, res) => {
  const b = req.body;
  if (!b.name?.trim()) throw fail('Customer name is required');
  const [r] = await db.query(`
    INSERT INTO customers (code, name, business_name, phone, email, address, customer_type, credit_limit, opening_balance, status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `, [
    b.code || `TMP-${Date.now()}`, b.name.trim(), b.business_name || null, b.phone || null,
    b.email || null, b.address || null, b.customer_type || 'retail',
    Number(b.credit_limit) || 0, Number(b.opening_balance) || 0, b.status || 'active',
  ]);
  const code = b.code || genNo('CUS', r.insertId);
  await db.query(`UPDATE customers SET code=? WHERE id=?`, [code, r.insertId]);
  await auditLog(db, req, 'create', 'customers', r.insertId, `Created customer ${b.name}`);
  res.status(201).json({ id: r.insertId, code });
}));

router.put('/customers/:id', auth('admin', 'manager', 'cashier'), h(async (req, res) => {
  const b = req.body;
  await db.query(`
    UPDATE customers SET name=?, business_name=?, phone=?, email=?, address=?, customer_type=?, credit_limit=?, opening_balance=?, status=?
    WHERE id=?
  `, [
    b.name.trim(), b.business_name || null, b.phone || null, b.email || null, b.address || null,
    b.customer_type || 'retail', Number(b.credit_limit) || 0, Number(b.opening_balance) || 0,
    b.status || 'active', req.params.id,
  ]);
  await auditLog(db, req, 'update', 'customers', req.params.id, `Updated customer ${b.name}`);
  res.json({ ok: true });
}));

router.get('/customers/:id/ledger', auth(), h(async (req, res) => {
  const [[customer]] = await db.query(`SELECT * FROM customers WHERE id=?`, [req.params.id]);
  if (!customer) throw fail('Customer not found', 404);
  const [sales] = await db.query(
    `SELECT id, invoice_no, total, paid, (total - paid) due, payment_status, status, created_at FROM sales WHERE customer_id=? ORDER BY id DESC`,
    [req.params.id]
  );
  const [payments] = await db.query(
    `SELECT * FROM payments WHERE customer_id=? ORDER BY id DESC`,
    [req.params.id]
  );
  res.json({ customer, sales, payments });
}));

router.delete('/customers/:id', auth('admin', 'manager'), h(async (req, res) => {
  const [[used]] = await db.query(`SELECT COUNT(*) cnt FROM sales WHERE customer_id=?`, [req.params.id]);
  if (used.cnt > 0) throw fail('Cannot delete customer with sales history. Deactivate instead.');
  await db.query(`DELETE FROM customers WHERE id=?`, [req.params.id]);
  res.json({ ok: true });
}));

// --- SUPPLIERS ---
router.get('/suppliers', auth(), h(async (req, res) => {
  const { q } = req.query;
  const where = ['1=1'];
  const params = [];
  if (q) { where.push('(s.name LIKE ? OR s.company_name LIKE ? OR s.phone LIKE ? OR s.code LIKE ?)'); params.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`); }

  const [rows] = await db.query(`
    SELECT s.*,
      COALESCE((SELECT SUM(p.total) FROM purchases p WHERE p.supplier_id=s.id AND p.status!='cancelled'), 0) total_purchases,
      COALESCE((SELECT SUM(GREATEST(p.total - p.paid, 0)) FROM purchases p WHERE p.supplier_id=s.id AND p.status!='cancelled'), 0) invoice_due,
      COALESCE((SELECT COUNT(*) FROM purchases p WHERE p.supplier_id=s.id AND p.status!='cancelled'), 0) total_orders
    FROM suppliers s
    WHERE ${where.join(' AND ')}
    ORDER BY s.name
  `, params);

  res.json(rows.map(r => ({
    ...r,
    outstanding_balance: Number(r.opening_balance || 0) + Number(r.invoice_due || 0),
  })));
}));

router.post('/suppliers', auth('admin', 'manager', 'storekeeper'), h(async (req, res) => {
  const b = req.body;
  if (!b.name?.trim()) throw fail('Supplier name is required');
  const [r] = await db.query(`
    INSERT INTO suppliers (code, name, company_name, contact_person, phone, email, address, opening_balance, status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `, [
    b.code || `TMP-${Date.now()}`, b.name.trim(), b.company_name || null, b.contact_person || null,
    b.phone || null, b.email || null, b.address || null, Number(b.opening_balance) || 0, b.status || 'active',
  ]);
  const code = b.code || genNo('SUP', r.insertId);
  await db.query(`UPDATE suppliers SET code=? WHERE id=?`, [code, r.insertId]);
  await auditLog(db, req, 'create', 'suppliers', r.insertId, `Created supplier ${b.name}`);
  res.status(201).json({ id: r.insertId, code });
}));

router.put('/suppliers/:id', auth('admin', 'manager', 'storekeeper'), h(async (req, res) => {
  const b = req.body;
  await db.query(`
    UPDATE suppliers SET name=?, company_name=?, contact_person=?, phone=?, email=?, address=?, opening_balance=?, status=?
    WHERE id=?
  `, [
    b.name.trim(), b.company_name || null, b.contact_person || null, b.phone || null,
    b.email || null, b.address || null, Number(b.opening_balance) || 0, b.status || 'active', req.params.id,
  ]);
  res.json({ ok: true });
}));

router.get('/suppliers/:id/ledger', auth(), h(async (req, res) => {
  const [[supplier]] = await db.query(`SELECT * FROM suppliers WHERE id=?`, [req.params.id]);
  if (!supplier) throw fail('Supplier not found', 404);
  const [purchases] = await db.query(
    `SELECT id, purchase_no, invoice_no, total, paid, (total - paid) due, status, payment_status, created_at FROM purchases WHERE supplier_id=? ORDER BY id DESC`,
    [req.params.id]
  );
  const [payments] = await db.query(
    `SELECT * FROM payments WHERE supplier_id=? ORDER BY id DESC`,
    [req.params.id]
  );
  res.json({ supplier, purchases, payments });
}));

router.delete('/suppliers/:id', auth('admin', 'manager'), h(async (req, res) => {
  const [[used]] = await db.query(`SELECT COUNT(*) cnt FROM purchases WHERE supplier_id=?`, [req.params.id]);
  if (used.cnt > 0) throw fail('Cannot delete supplier with purchase history. Deactivate instead.');
  await db.query(`DELETE FROM suppliers WHERE id=?`, [req.params.id]);
  res.json({ ok: true });
}));

export default router;
