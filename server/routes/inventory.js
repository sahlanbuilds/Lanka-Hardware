import express from 'express';
import db from '../db.js';
import { auth, fail, h, tx, genNo, auditLog, recordStockMovement } from '../utils.js';

const router = express.Router();

// Inventory summary & valuation
router.get('/inventory', auth(), h(async (req, res) => {
  const { q, category_id, filter } = req.query;
  const where = ['1=1'];
  const params = [];
  if (q) { where.push('(p.name LIKE ? OR p.sku LIKE ? OR p.barcode LIKE ?)'); params.push(`%${q}%`, `%${q}%`, `%${q}%`); }
  if (category_id) { where.push('p.category_id=?'); params.push(category_id); }
  if (filter === 'low') where.push('p.stock <= p.reorder_level AND p.stock > 0');
  if (filter === 'out') where.push('p.stock <= 0');
  if (filter === 'damaged') where.push('p.damaged_stock > 0');

  const [items] = await db.query(`
    SELECT p.id, p.sku, p.barcode, p.name, p.unit, p.cost, p.price, p.stock, p.damaged_stock,
           p.reorder_level, p.max_stock, p.status, c.name category_name, b.name brand_name,
           (p.stock * p.cost) stock_value, (p.stock * p.price) retail_value
    FROM products p
    LEFT JOIN categories c ON c.id=p.category_id
    LEFT JOIN brands b ON b.id=p.brand_id
    WHERE ${where.join(' AND ')}
    ORDER BY p.name
  `, params);

  const summary = {
    total_products: items.length,
    total_value: items.reduce((s, i) => s + Number(i.stock_value || 0), 0),
    retail_value: items.reduce((s, i) => s + Number(i.retail_value || 0), 0),
    low_stock: items.filter(i => i.stock <= i.reorder_level && i.stock > 0).length,
    out_of_stock: items.filter(i => i.stock <= 0).length,
    damaged_total: items.reduce((s, i) => s + Number(i.damaged_stock || 0), 0),
  };
  res.json({ summary, items });
}));

// Stock movements ledger
router.get('/stock-movements', auth(), h(async (req, res) => {
  const { product_id, type, from, to, limit = 200 } = req.query;
  const where = ['1=1'];
  const params = [];
  if (product_id) { where.push('sm.product_id=?'); params.push(product_id); }
  if (type) { where.push('sm.movement_type=?'); params.push(type); }
  if (from && to) { where.push('DATE(sm.created_at) BETWEEN ? AND ?'); params.push(from, to); }

  const [rows] = await db.query(`
    SELECT sm.*, p.name product_name, p.sku, p.unit, u.name user_name
    FROM stock_movements sm
    JOIN products p ON p.id=sm.product_id
    LEFT JOIN users u ON u.id=sm.user_id
    WHERE ${where.join(' AND ')}
    ORDER BY sm.id DESC LIMIT ?
  `, [...params, Math.min(Number(limit) || 200, 1000)]);
  res.json(rows);
}));

// Stock adjustments list
router.get('/stock-adjustments', auth(), h(async (req, res) => {
  const [rows] = await db.query(`
    SELECT sa.*, p.name product_name, p.sku, p.unit, u.name user_name
    FROM stock_adjustments sa
    JOIN products p ON p.id=sa.product_id
    LEFT JOIN users u ON u.id=sa.user_id
    ORDER BY sa.id DESC LIMIT 200
  `);
  res.json(rows);
}));

// Create stock adjustment (transaction-safe)
router.post('/stock-adjustments', auth('admin', 'manager', 'storekeeper'), h(async (req, res) => {
  const { product_id, adjustment_type, qty, reason, notes } = req.body;
  const q = Number(qty);
  if (!product_id || !(q > 0) || !reason?.trim()) throw fail('Product, positive quantity, and reason are required');

  const allowed = ['adjustment_in', 'adjustment_out', 'damaged', 'expired', 'transfer', 'opening'];
  if (!allowed.includes(adjustment_type)) throw fail('Invalid adjustment type');

  const result = await tx(async c => {
    const [[p]] = await c.query(`SELECT * FROM products WHERE id=? FOR UPDATE`, [product_id]);
    if (!p) throw fail('Product not found', 404);

    const prevQty = Number(p.stock);
    const isAdd = adjustment_type === 'adjustment_in' || adjustment_type === 'opening';
    const movementQty = isAdd ? q : -q;
    const newQty = prevQty + movementQty;
    if (newQty < 0) throw fail(`Insufficient stock. Current stock is ${prevQty} ${p.unit}.`);

    const [ins] = await c.query(
      `INSERT INTO stock_adjustments (ref_no, product_id, adjustment_type, qty, prev_qty, new_qty, reason, notes, user_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [`TMP-${Date.now()}`, product_id, adjustment_type, q, prevQty, newQty, reason.trim(), notes || null, req.user.id]
    );
    const refNo = genNo('ADJ', ins.insertId);
    await c.query(`UPDATE stock_adjustments SET ref_no=? WHERE id=?`, [refNo, ins.insertId]);

    if (adjustment_type === 'damaged' || adjustment_type === 'expired') {
      await c.query(`UPDATE products SET stock=?, damaged_stock=damaged_stock+? WHERE id=?`, [newQty, q, product_id]);
    } else {
      await c.query(`UPDATE products SET stock=? WHERE id=?`, [newQty, product_id]);
    }

    await recordStockMovement(c, {
      refNo, productId: product_id, prevQty, movementQty, newQty,
      type: adjustment_type, reason: reason.trim(), userId: req.user.id,
    });
    await auditLog(c, req, 'stock_adjustment', 'inventory', ins.insertId, `${refNo}: ${adjustment_type} ${q} ${p.unit} of ${p.name}`);
    return { id: ins.insertId, ref_no: refNo, prev_qty: prevQty, new_qty: newQty };
  });

  res.status(201).json(result);
}));

export default router;
