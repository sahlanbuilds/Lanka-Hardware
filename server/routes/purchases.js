import express from 'express';
import db from '../db.js';
import { auth, fail, h, tx, genNo, auditLog, recordStockMovement, getOpenRegister } from '../utils.js';

const router = express.Router();

// List purchases
router.get('/purchases', auth(), h(async (req, res) => {
  const { q, status } = req.query;
  const where = ['1=1'];
  const params = [];
  if (status) { where.push('p.status=?'); params.push(status); }
  if (q) { where.push('(p.purchase_no LIKE ? OR p.invoice_no LIKE ? OR s.name LIKE ?)'); params.push(`%${q}%`, `%${q}%`, `%${q}%`); }

  const [rows] = await db.query(`
    SELECT p.*, s.name supplier_name, u.name user_name,
           (SELECT COUNT(*) FROM purchase_items pi WHERE pi.purchase_id=p.id) item_count
    FROM purchases p
    LEFT JOIN suppliers s ON s.id=p.supplier_id
    LEFT JOIN users u ON u.id=p.user_id
    WHERE ${where.join(' AND ')}
    ORDER BY p.id DESC LIMIT 200
  `, params);
  res.json(rows);
}));

// Single purchase with items
router.get('/purchases/:id', auth(), h(async (req, res) => {
  const [[purchase]] = await db.query(`
    SELECT p.*, s.name supplier_name, s.phone supplier_phone, s.address supplier_address
    FROM purchases p LEFT JOIN suppliers s ON s.id=p.supplier_id WHERE p.id=?
  `, [req.params.id]);
  if (!purchase) throw fail('Purchase not found', 404);
  const [items] = await db.query(`
    SELECT pi.*, pr.name product_name, pr.sku, pr.unit
    FROM purchase_items pi JOIN products pr ON pr.id=pi.product_id
    WHERE pi.purchase_id=?
  `, [req.params.id]);
  const [payments] = await db.query(`SELECT * FROM payments WHERE purchase_id=? ORDER BY id`, [req.params.id]);
  res.json({ ...purchase, items, payments });
}));

// Create purchase (Order or Direct Receive)
router.post('/purchases', auth('admin', 'manager', 'storekeeper'), h(async (req, res) => {
  const { supplier_id, invoice_no, purchase_date, items, discount = 0, tax = 0, paid = 0, status = 'received', payment_method = 'cash', notes = '' } = req.body;
  if (!supplier_id || !items?.length) throw fail('Supplier and at least one product are required');

  const result = await tx(async c => {
    const [pr] = await c.query(`
      INSERT INTO purchases (purchase_no, supplier_id, invoice_no, purchase_date, status, notes, user_id)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `, [`TMP-${Date.now()}`, supplier_id, invoice_no || null, purchase_date || new Date().toISOString().slice(0, 10), status, notes || null, req.user.id]);
    const purchaseNo = genNo('PO', pr.insertId);
    let subtotal = 0;

    for (const it of items) {
      const qty = Number(it.qty);
      const cost = Number(it.unit_cost ?? it.cost ?? 0);
      const lineDisc = Number(it.discount) || 0;
      const lineTax = Number(it.tax) || 0;
      const cf = Math.max(Number(it.conversion_factor) || 1, 0.0001);
      if (!(qty > 0) || cost < 0) throw fail('Invalid purchase item quantity or cost');

      const lineTotal = Math.max(0, qty * cost - lineDisc + lineTax);
      subtotal += lineTotal;
      const recvQty = (status === 'received' || status === 'invoiced') ? qty : 0;

      await c.query(`
        INSERT INTO purchase_items (purchase_id, product_id, unit_id, qty, received_qty, conversion_factor, unit_cost, discount, tax, line_total)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `, [pr.insertId, it.product_id, it.unit_id || null, qty, recvQty, cf, cost, lineDisc, lineTax, lineTotal]);

      // Only add stock once when status is received/invoiced
      if (recvQty > 0) {
        const [[p]] = await c.query(`SELECT stock, name FROM products WHERE id=? FOR UPDATE`, [it.product_id]);
        const baseAdd = recvQty * cf;
        const prevQty = Number(p.stock);
        const newQty = prevQty + baseAdd;
        await c.query(`UPDATE products SET stock=?, cost=? WHERE id=?`, [newQty, cost / cf, it.product_id]);
        await recordStockMovement(c, {
          refNo: purchaseNo, productId: it.product_id, prevQty, movementQty: baseAdd,
          newQty, type: 'purchase', reason: `Purchase ${purchaseNo}`, userId: req.user.id,
        });
      }
    }

    const total = Math.max(0, Math.round((subtotal - Number(discount) + Number(tax)) * 100) / 100);
    const paidAmt = Math.min(Math.max(Number(paid) || 0, 0), total);
    const payStatus = paidAmt >= total && total > 0 ? 'paid' : (paidAmt > 0 ? 'partial' : 'unpaid');

    await c.query(`
      UPDATE purchases SET purchase_no=?, subtotal=?, discount=?, tax=?, total=?, paid=?, payment_status=?
      WHERE id=?
    `, [purchaseNo, subtotal, Number(discount) || 0, Number(tax) || 0, total, paidAmt, payStatus, pr.insertId]);

    if (paidAmt > 0) {
      const reg = await getOpenRegister(c, req.user.id);
      await c.query(`
        INSERT INTO payments (payment_no, payment_type, ref_type, ref_id, supplier_id, purchase_id, method, cash_register_id, amount, reference, user_id)
        VALUES (?, 'supplier_payment', 'purchase', ?, ?, ?, ?, ?, ?, ?, ?)
      `, [genNo('PAY', pr.insertId), pr.insertId, supplier_id, pr.insertId, payment_method, reg?.id || null, paidAmt, purchaseNo, req.user.id]);
      if (payment_method === 'cash' && reg) {
        await c.query(`UPDATE cash_registers SET cash_out=cash_out+?, expected_closing=expected_closing-? WHERE id=?`, [paidAmt, paidAmt, reg.id]);
      }
    }

    await auditLog(c, req, 'create_purchase', 'purchases', pr.insertId, `${purchaseNo} Total LKR ${total}`);
    return { id: pr.insertId, purchase_no: purchaseNo, total, paid: paidAmt };
  });

  res.status(201).json(result);
}));

// Receive pending goods on a PO (prevents double-receiving!)
router.post('/purchases/:id/receive', auth('admin', 'manager', 'storekeeper'), h(async (req, res) => {
  await tx(async c => {
    const [[p]] = await c.query(`SELECT * FROM purchases WHERE id=? FOR UPDATE`, [req.params.id]);
    if (!p) throw fail('Purchase not found', 404);
    if (p.status === 'cancelled') throw fail('Cancelled purchase cannot be received');
    if (p.status === 'received' || p.status === 'invoiced') throw fail('Goods already received for this purchase');

    const [items] = await c.query(`SELECT * FROM purchase_items WHERE purchase_id=?`, [p.id]);
    for (const it of items) {
      const pending = Number(it.qty) - Number(it.received_qty);
      if (pending <= 0) continue;
      const [[prod]] = await c.query(`SELECT stock FROM products WHERE id=? FOR UPDATE`, [it.product_id]);
      const baseAdd = pending * Number(it.conversion_factor || 1);
      const prev = Number(prod.stock);
      await c.query(`UPDATE products SET stock=stock+?, cost=? WHERE id=?`, [baseAdd, Number(it.unit_cost) / Number(it.conversion_factor || 1), it.product_id]);
      await c.query(`UPDATE purchase_items SET received_qty=qty WHERE id=?`, [it.id]);
      await recordStockMovement(c, {
        refNo: p.purchase_no, productId: it.product_id, prevQty: prev, movementQty: baseAdd,
        newQty: prev + baseAdd, type: 'purchase', reason: `GRN received for ${p.purchase_no}`, userId: req.user.id,
      });
    }
    await c.query(`UPDATE purchases SET status='received' WHERE id=?`, [p.id]);
    await auditLog(c, req, 'receive_purchase', 'purchases', p.id, `Received goods for ${p.purchase_no}`);
  });
  res.json({ ok: true });
}));

// Cancel purchase with stock reversal
router.post('/purchases/:id/cancel', auth('admin', 'manager'), h(async (req, res) => {
  await tx(async c => {
    const [[p]] = await c.query(`SELECT * FROM purchases WHERE id=? FOR UPDATE`, [req.params.id]);
    if (!p) throw fail('Purchase not found', 404);
    if (p.status === 'cancelled') throw fail('Already cancelled');

    const [items] = await c.query(`SELECT * FROM purchase_items WHERE purchase_id=?`, [p.id]);
    for (const it of items) {
      if (Number(it.received_qty) <= 0) continue;
      const [[prod]] = await c.query(`SELECT stock FROM products WHERE id=? FOR UPDATE`, [it.product_id]);
      const baseRev = Number(it.received_qty) * Number(it.conversion_factor || 1);
      const prev = Number(prod.stock);
      await c.query(`UPDATE products SET stock=GREATEST(stock-?, 0) WHERE id=?`, [baseRev, it.product_id]);
      await recordStockMovement(c, {
        refNo: `CNL-${p.purchase_no}`, productId: it.product_id, prevQty: prev, movementQty: -baseRev,
        newQty: Math.max(0, prev - baseRev), type: 'purchase_cancel', reason: `Cancelled ${p.purchase_no}`, userId: req.user.id,
      });
    }
    await c.query(`UPDATE purchases SET status='cancelled' WHERE id=?`, [p.id]);
    await auditLog(c, req, 'cancel_purchase', 'purchases', p.id, `Cancelled ${p.purchase_no}`);
  });
  res.json({ ok: true });
}));

// --- PURCHASE RETURNS ---
router.get('/purchase-returns', auth(), h(async (req, res) => {
  const [rows] = await db.query(`
    SELECT pr.*, p.purchase_no, s.name supplier_name, u.name user_name,
           (SELECT COUNT(*) FROM purchase_return_items i WHERE i.purchase_return_id=pr.id) item_count
    FROM purchase_returns pr
    JOIN purchases p ON p.id=pr.purchase_id
    JOIN suppliers s ON s.id=pr.supplier_id
    LEFT JOIN users u ON u.id=pr.user_id
    ORDER BY pr.id DESC LIMIT 200
  `);
  res.json(rows);
}));

router.post('/purchase-returns', auth('admin', 'manager', 'storekeeper'), h(async (req, res) => {
  const { purchase_id, items, reason, notes } = req.body;
  if (!purchase_id || !items?.length || !reason?.trim()) throw fail('Purchase, items, and reason are required');

  const result = await tx(async c => {
    const [[p]] = await c.query(`SELECT * FROM purchases WHERE id=? FOR UPDATE`, [purchase_id]);
    if (!p || p.status === 'cancelled') throw fail('Valid purchase required');

    const [pr] = await c.query(
      `INSERT INTO purchase_returns (return_no, purchase_id, supplier_id, credit_amount, reason, notes, user_id)
       VALUES (?, ?, ?, 0, ?, ?, ?)`,
      [`TMP-${Date.now()}`, p.id, p.supplier_id, reason.trim(), notes || null, req.user.id]
    );
    const returnNo = genNo('PRT', pr.insertId);
    let creditTotal = 0;

    for (const it of items) {
      const qty = Number(it.qty);
      if (!(qty > 0)) continue;
      const [[pi]] = await c.query(`SELECT * FROM purchase_items WHERE purchase_id=? AND product_id=? LIMIT 1`, [p.id, it.product_id]);
      if (!pi) throw fail('Product not found in original purchase');
      const [[already]] = await c.query(
        `SELECT COALESCE(SUM(pri.qty),0) qty FROM purchase_return_items pri
         JOIN purchase_returns pr2 ON pr2.id=pri.purchase_return_id
         WHERE pr2.purchase_id=? AND pri.product_id=?`,
        [p.id, it.product_id]
      );
      const maxReturnable = Math.max(0, Number(pi.received_qty || pi.qty) - Number(already.qty || 0));
      if (qty > maxReturnable) throw fail(`Cannot return more than available received quantity (${maxReturnable})`);

      const cost = Number(pi.unit_cost);
      const lineTotal = Math.round(qty * cost * 100) / 100;
      creditTotal += lineTotal;

      await c.query(
        `INSERT INTO purchase_return_items (purchase_return_id, purchase_item_id, product_id, qty, unit_cost, line_total)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [pr.insertId, pi.id, it.product_id, qty, cost, lineTotal]
      );

      const [[prod]] = await c.query(`SELECT stock FROM products WHERE id=? FOR UPDATE`, [it.product_id]);
      const baseQty = qty * Number(pi.conversion_factor || 1);
      const prev = Number(prod.stock);
      if (baseQty > prev) throw fail('Insufficient stock on hand to return to supplier');
      await c.query(`UPDATE products SET stock=stock-? WHERE id=?`, [baseQty, it.product_id]);
      await recordStockMovement(c, {
        refNo: returnNo, productId: it.product_id, prevQty: prev, movementQty: -baseQty,
        newQty: prev - baseQty, type: 'purchase_return', reason: `Supplier return ${returnNo}`, userId: req.user.id,
      });
    }

    await c.query(`UPDATE purchase_returns SET return_no=?, credit_amount=? WHERE id=?`, [returnNo, creditTotal, pr.insertId]);
    await auditLog(c, req, 'purchase_return', 'purchase_returns', pr.insertId, `${returnNo} Credit LKR ${creditTotal}`);
    return { id: pr.insertId, return_no: returnNo, credit_amount: creditTotal };
  });
  res.status(201).json(result);
}));

export default router;
