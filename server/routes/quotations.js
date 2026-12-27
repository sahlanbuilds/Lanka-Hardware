import express from 'express';
import db from '../db.js';
import { auth, fail, h, tx, genNo, auditLog, recordStockMovement } from '../utils.js';

const router = express.Router();

router.get('/quotations', auth(), h(async (req, res) => {
  const [rows] = await db.query(`
    SELECT q.*, COALESCE(c.name, 'Walk-in Customer') customer_name, u.name user_name,
           (SELECT COUNT(*) FROM quotation_items qi WHERE qi.quotation_id=q.id) item_count
    FROM quotations q
    LEFT JOIN customers c ON c.id=q.customer_id
    LEFT JOIN users u ON u.id=q.user_id
    ORDER BY q.id DESC LIMIT 200
  `);
  res.json(rows);
}));

router.get('/quotations/:id', auth(), h(async (req, res) => {
  const [[qt]] = await db.query(`
    SELECT q.*, COALESCE(c.name, 'Walk-in Customer') customer_name, c.phone customer_phone, c.address customer_address
    FROM quotations q LEFT JOIN customers c ON c.id=q.customer_id WHERE q.id=?
  `, [req.params.id]);
  if (!qt) throw fail('Quotation not found', 404);
  const [items] = await db.query(`
    SELECT qi.*, p.name product_name, p.sku, p.unit FROM quotation_items qi
    JOIN products p ON p.id=qi.product_id WHERE qi.quotation_id=?
  `, [req.params.id]);
  res.json({ ...qt, items });
}));

router.post('/quotations', auth('admin', 'manager', 'cashier'), h(async (req, res) => {
  const { customer_id, items, discount = 0, tax_rate = 0, valid_until, terms = '', status = 'draft' } = req.body;
  if (!items?.length) throw fail('Add at least one product to the quotation');

  const result = await tx(async c => {
    const [q] = await c.query(
      `INSERT INTO quotations (quotation_no, customer_id, valid_until, terms, status, user_id) VALUES (?, ?, ?, ?, ?, ?)`,
      [`TMP-${Date.now()}`, customer_id || null, valid_until || null, terms || null, status, req.user.id]
    );
    const qtNo = genNo('QT', q.insertId);
    let subtotal = 0;

    for (const it of items) {
      const qty = Number(it.qty);
      const price = Number(it.price);
      const disc = Number(it.discount) || 0;
      const lineTotal = Math.max(0, qty * price - disc);
      subtotal += lineTotal;
      await c.query(
        `INSERT INTO quotation_items (quotation_id, product_id, unit_name, qty, conversion_factor, price, discount, line_total)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [q.insertId, it.product_id, it.unit_name || 'pcs', qty, Number(it.conversion_factor) || 1, price, disc, lineTotal]
      );
    }

    const billDisc = Number(discount) || 0;
    const taxable = Math.max(0, subtotal - billDisc);
    const tax = Math.round(taxable * (Number(tax_rate) || 0) / 100 * 100) / 100;
    const total = Math.round((taxable + tax) * 100) / 100;

    await c.query(
      `UPDATE quotations SET quotation_no=?, subtotal=?, discount=?, tax_rate=?, tax=?, total=? WHERE id=?`,
      [qtNo, subtotal, billDisc, Number(tax_rate) || 0, tax, total, q.insertId]
    );
    await auditLog(c, req, 'create', 'quotations', q.insertId, `Created ${qtNo} LKR ${total}`);
    return { id: q.insertId, quotation_no: qtNo, total };
  });
  res.status(201).json(result);
}));

router.put('/quotations/:id/status', auth('admin', 'manager', 'cashier'), h(async (req, res) => {
  const allowed = ['draft', 'sent', 'accepted', 'rejected', 'expired'];
  if (!allowed.includes(req.body.status)) throw fail('Invalid status');
  await db.query(`UPDATE quotations SET status=? WHERE id=? AND status!='converted'`, [req.body.status, req.params.id]);
  res.json({ ok: true });
}));

// Convert quotation into completed sale invoice
router.post('/quotations/:id/convert', auth('admin', 'manager', 'cashier'), h(async (req, res) => {
  const result = await tx(async c => {
    const [[qt]] = await c.query(`SELECT * FROM quotations WHERE id=? FOR UPDATE`, [req.params.id]);
    if (!qt) throw fail('Quotation not found', 404);
    if (qt.status === 'converted') throw fail('Quotation already converted to an invoice');

    const [items] = await c.query(`SELECT * FROM quotation_items WHERE quotation_id=?`, [qt.id]);
    const [s] = await c.query(
      `INSERT INTO sales (invoice_no, user_id, customer_id, subtotal, discount, tax_rate, tax, total, paid, payment_status, status, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 'unpaid', 'completed', ?)`,
      [`TMP-${Date.now()}`, req.user.id, qt.customer_id, qt.subtotal, qt.discount, qt.tax_rate, qt.tax, qt.total, `Converted from ${qt.quotation_no}`]
    );
    const invNo = genNo('INV', s.insertId);

    for (const it of items) {
      const [[p]] = await c.query(`SELECT * FROM products WHERE id=? FOR UPDATE`, [it.product_id]);
      const baseQty = Number(it.qty) * Number(it.conversion_factor || 1);
      if (baseQty > Number(p.stock)) throw fail(`Insufficient stock for ${p.name}: only ${p.stock} ${p.unit} left`);
      const prev = Number(p.stock);
      await c.query(`UPDATE products SET stock=stock-? WHERE id=?`, [baseQty, p.id]);
      await c.query(
        `INSERT INTO sale_items (sale_id, product_id, unit_name, qty, base_qty, conversion_factor, price, cost, discount, line_total)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [s.insertId, p.id, it.unit_name, it.qty, baseQty, it.conversion_factor, it.price, p.cost, it.discount, it.line_total]
      );
      await recordStockMovement(c, {
        refNo: invNo, productId: p.id, prevQty: prev, movementQty: -baseQty,
        newQty: prev - baseQty, type: 'sale', reason: `Converted from ${qt.quotation_no}`, userId: req.user.id,
      });
    }

    await c.query(`UPDATE sales SET invoice_no=? WHERE id=?`, [invNo, s.insertId]);
    await c.query(`UPDATE quotations SET status='converted', converted_sale_id=? WHERE id=?`, [s.insertId, qt.id]);
    await auditLog(c, req, 'convert_quotation', 'quotations', qt.id, `Converted ${qt.quotation_no} to ${invNo}`);
    return { sale_id: s.insertId, invoice_no: invNo };
  });
  res.json(result);
}));

export default router;
