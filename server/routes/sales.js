import express from 'express';
import db from '../db.js';
import { auth, fail, h, tx, genNo, auditLog, recordStockMovement, getOpenRegister } from '../utils.js';

const router = express.Router();

// List sales (invoices & holds)
router.get('/sales', auth(), h(async (req, res) => {
  const { status, q, from, to, limit = 150 } = req.query;
  const where = ['1=1'];
  const params = [];
  if (status) { where.push('s.status=?'); params.push(status); }
  if (q) { where.push('(s.invoice_no LIKE ? OR c.name LIKE ? OR s.hold_name LIKE ?)'); params.push(`%${q}%`, `%${q}%`, `%${q}%`); }
  if (from && to) { where.push('DATE(s.created_at) BETWEEN ? AND ?'); params.push(from, to); }

  const [rows] = await db.query(`
    SELECT s.*, u.name cashier_name, COALESCE(c.name, 'Walk-in Customer') customer_name,
           (SELECT COUNT(*) FROM sale_items si WHERE si.sale_id=s.id) item_count
    FROM sales s
    LEFT JOIN users u ON u.id=s.user_id
    LEFT JOIN customers c ON c.id=s.customer_id
    WHERE ${where.join(' AND ')}
    ORDER BY s.id DESC LIMIT ?
  `, [...params, Math.min(Number(limit) || 150, 500)]);
  res.json(rows);
}));

// Single sale with items and payments (for printing/returns)
router.get('/sales/:id', auth(), h(async (req, res) => {
  const [[sale]] = await db.query(`
    SELECT s.*, u.name cashier_name, COALESCE(c.name, 'Walk-in Customer') customer_name,
           c.phone customer_phone, c.address customer_address
    FROM sales s
    LEFT JOIN users u ON u.id=s.user_id
    LEFT JOIN customers c ON c.id=s.customer_id
    WHERE s.id=?
  `, [req.params.id]);
  if (!sale) throw fail('Sale not found', 404);

  const [items] = await db.query(`
    SELECT si.*, p.name product_name, p.sku, p.barcode, p.unit base_unit,
           COALESCE((SELECT SUM(sri.qty) FROM sales_return_items sri
                     JOIN sales_returns sr ON sr.id=sri.sales_return_id
                     WHERE sr.sale_id=si.sale_id AND sri.product_id=si.product_id), 0) already_returned
    FROM sale_items si JOIN products p ON p.id=si.product_id
    WHERE si.sale_id=?
  `, [req.params.id]);

  const [payments] = await db.query(`SELECT * FROM payments WHERE sale_id=? ORDER BY id`, [req.params.id]);
  res.json({ ...sale, items, payments });
}));

// Create sale (POS checkout OR Hold sale)
router.post('/sales', auth('admin', 'manager', 'cashier'), h(async (req, res) => {
  const { items, customer_id, discount = 0, tax_rate = 0, payments = [], paid, is_hold = false, hold_name = '', notes = '' } = req.body;
  if (!items?.length) throw fail('The bill is empty');

  const result = await tx(async c => {
    const [s] = await c.query(
      `INSERT INTO sales (invoice_no, user_id, customer_id, status, hold_name, notes) VALUES (?, ?, ?, ?, ?, ?)`,
      [`TMP-${Date.now()}`, req.user.id, customer_id || null, is_hold ? 'hold' : 'completed', hold_name || null, notes || null]
    );
    const invoiceNo = is_hold ? genNo('HLD', s.insertId) : genNo('INV', s.insertId);
    let subtotal = 0;
    let lineDiscountTotal = 0;
    const processedItems = [];

    for (const i of items) {
      const qty = Number(i.qty);
      const cf = Math.max(Number(i.conversion_factor) || 1, 0.0001);
      const baseQty = qty * cf;
      const lineDisc = Math.max(Number(i.discount) || 0, 0);

      const [[p]] = await c.query(`SELECT * FROM products WHERE id=? FOR UPDATE`, [i.product_id]);
      if (!p || !(qty > 0)) throw fail('Invalid item or quantity');

      const unitPrice = i.price !== undefined && i.price !== '' ? Number(i.price) : Number(p.price) * cf;
      if (unitPrice < 0) throw fail('Price cannot be negative');

      if (!is_hold) {
        if (baseQty > Number(p.stock)) {
          throw fail(`Insufficient stock: only ${p.stock} ${p.unit} of ${p.name} left`);
        }
        const prevQty = Number(p.stock);
        const newQty = prevQty - baseQty;
        await c.query(`UPDATE products SET stock=? WHERE id=?`, [newQty, p.id]);
        await recordStockMovement(c, {
          refNo: invoiceNo, productId: p.id, prevQty, movementQty: -baseQty,
          newQty, type: 'sale', reason: `POS Sale ${invoiceNo}`, userId: req.user.id,
        });
      }

      const lineSub = qty * unitPrice;
      if (lineDisc > lineSub) throw fail(`Line discount cannot exceed item subtotal for ${p.name}`);
      const lineTotal = Math.round((lineSub - lineDisc) * 100) / 100;
      subtotal += lineSub;
      lineDiscountTotal += lineDisc;

      await c.query(`
        INSERT INTO sale_items (sale_id, product_id, unit_id, unit_name, qty, base_qty, conversion_factor, price, cost, discount, line_total)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `, [s.insertId, p.id, i.unit_id || null, i.unit_name || p.unit, qty, baseQty, cf, unitPrice, Number(p.cost), lineDisc, lineTotal]);

      processedItems.push({ product_id: p.id, name: p.name, qty, unit_name: i.unit_name || p.unit, price: unitPrice, discount: lineDisc, line_total: lineTotal });
    }

    const billDisc = Math.max(Number(discount) || 0, 0);
    const taxable = Math.max(0, subtotal - lineDiscountTotal - billDisc);
    const taxRateNum = Math.max(Number(tax_rate) || 0, 0);
    const taxAmt = Math.round(taxable * (taxRateNum / 100) * 100) / 100;
    const total = Math.round((taxable + taxAmt) * 100) / 100;

    // Payments processing (supports split payments & credit)
    let actualPaid = 0;
    let changeAmount = 0;
    if (!is_hold) {
      const reg = await getOpenRegister(c, req.user.id);
      const payList = Array.isArray(payments) && payments.length > 0
        ? payments.filter(pm => Number(pm.amount) > 0)
        : [{ method: 'cash', amount: Number(paid) || 0 }];

      let payIdx = 0;
      for (const pm of payList) {
        const amt = Math.round((Number(pm.amount) || 0) * 100) / 100;
        if (pm.method === 'credit') {
          if (!customer_id) throw fail('Please select a customer for credit sales.');
          continue;
        }
        payIdx++;
        const remainingDue = Math.max(0, Math.round((total - actualPaid) * 100) / 100);
        const appliedAmt = Math.min(amt, remainingDue);
        if (amt > remainingDue) {
          changeAmount = Math.round((changeAmount + (amt - remainingDue)) * 100) / 100;
        }
        actualPaid = Math.round((actualPaid + appliedAmt) * 100) / 100;
        const payNo = `${genNo('RCP', s.insertId)}-${payIdx}`;
        await c.query(`
          INSERT INTO payments (payment_no, payment_type, ref_type, ref_id, customer_id, sale_id, method, cash_register_id, amount, reference, user_id)
          VALUES (?, 'customer_receipt', 'sale', ?, ?, ?, ?, ?, ?, ?, ?)
        `, [payNo, s.insertId, customer_id || null, s.insertId, pm.method || 'cash', reg?.id || null, appliedAmt, pm.reference || invoiceNo, req.user.id]);

        if ((pm.method || 'cash') === 'cash' && reg && appliedAmt > 0) {
          await c.query(`UPDATE cash_registers SET cash_in=cash_in+?, expected_closing=expected_closing+? WHERE id=?`, [appliedAmt, appliedAmt, reg.id]);
        }
      }

      if (actualPaid < total) {
        if (!customer_id) throw fail('Paid amount is less than total. Select a customer for credit sale.');
        const [[cust]] = await c.query(`SELECT name, credit_limit, opening_balance FROM customers WHERE id=?`, [customer_id]);
        if (cust && Number(cust.credit_limit) > 0) {
          const [[dueRow]] = await c.query(`SELECT COALESCE(SUM(GREATEST(total - paid, 0)),0) due FROM sales WHERE customer_id=? AND status='completed'`, [customer_id]);
          const currentDue = Number(cust.opening_balance || 0) + Number(dueRow.due || 0);
          const newDue = total - actualPaid;
          if (currentDue + newDue > Number(cust.credit_limit)) {
            throw fail(`Credit limit exceeded for ${cust.name}. Limit: LKR ${cust.credit_limit}, Current Due: LKR ${currentDue.toFixed(2)}`);
          }
        }
      }
    }

    const paymentStatus = actualPaid >= total && total > 0 ? 'paid' : (actualPaid > 0 ? 'partial' : 'unpaid');
    await c.query(`
      UPDATE sales SET invoice_no=?, subtotal=?, line_discount_total=?, discount=?, tax_rate=?, tax=?,
        total=?, paid=?, change_amount=?, payment_status=?
      WHERE id=?
    `, [invoiceNo, subtotal, lineDiscountTotal, billDisc, taxRateNum, taxAmt, total, actualPaid, changeAmount, paymentStatus, s.insertId]);

    await auditLog(c, req, is_hold ? 'hold_sale' : 'create_sale', 'sales', s.insertId, `${invoiceNo} Total LKR ${total}`);
    return { id: s.insertId, invoice_no: invoiceNo, subtotal, discount: billDisc, tax: taxAmt, total, paid: actualPaid, balance: changeAmount, payment_status: paymentStatus, items: processedItems };
  });

  res.status(201).json(result);
}));

// Resume / delete held sale
router.delete('/sales/:id/hold', auth('admin', 'manager', 'cashier'), h(async (req, res) => {
  await db.query(`DELETE FROM sale_items WHERE sale_id=?`, [req.params.id]);
  await db.query(`DELETE FROM sales WHERE id=? AND status='hold'`, [req.params.id]);
  res.json({ ok: true });
}));

// Cancel completed sale with full stock reversal
router.post('/sales/:id/cancel', auth('admin', 'manager'), h(async (req, res) => {
  const { reason } = req.body;
  if (!reason?.trim()) throw fail('Cancellation reason is required');

  await tx(async c => {
    const [[sale]] = await c.query(`SELECT * FROM sales WHERE id=? FOR UPDATE`, [req.params.id]);
    if (!sale) throw fail('Sale not found', 404);
    if (sale.status === 'cancelled') throw fail('Sale is already cancelled');

    const [items] = await c.query(`SELECT * FROM sale_items WHERE sale_id=?`, [sale.id]);
    for (const it of items) {
      const [[p]] = await c.query(`SELECT stock FROM products WHERE id=? FOR UPDATE`, [it.product_id]);
      const prevQty = Number(p.stock);
      const restore = Number(it.base_qty || it.qty);
      const newQty = prevQty + restore;
      await c.query(`UPDATE products SET stock=? WHERE id=?`, [newQty, it.product_id]);
      await recordStockMovement(c, {
        refNo: `CNL-${sale.invoice_no}`, productId: it.product_id, prevQty, movementQty: restore,
        newQty, type: 'sale_cancel', reason: `Cancelled: ${reason.trim()}`, userId: req.user.id,
      });
    }

    await c.query(
      `UPDATE sales SET status='cancelled', cancel_reason=?, cancelled_by=?, cancelled_at=NOW() WHERE id=?`,
      [reason.trim(), req.user.id, sale.id]
    );
    await auditLog(c, req, 'cancel_sale', 'sales', sale.id, `Cancelled ${sale.invoice_no}: ${reason}`);
  });
  res.json({ ok: true });
}));

// --- SALES RETURNS ---
router.get('/sales-returns', auth(), h(async (req, res) => {
  const [rows] = await db.query(`
    SELECT sr.*, s.invoice_no, COALESCE(c.name, 'Walk-in') customer_name, u.name user_name,
           (SELECT COUNT(*) FROM sales_return_items i WHERE i.sales_return_id=sr.id) item_count
    FROM sales_returns sr
    JOIN sales s ON s.id=sr.sale_id
    LEFT JOIN customers c ON c.id=sr.customer_id
    LEFT JOIN users u ON u.id=sr.user_id
    ORDER BY sr.id DESC LIMIT 200
  `);
  res.json(rows);
}));

router.post('/sales-returns', auth('admin', 'manager', 'cashier'), h(async (req, res) => {
  const { sale_id, items, refund_method = 'cash', reason, notes } = req.body;
  if (!sale_id || !items?.length || !reason?.trim()) throw fail('Invoice, return items, and reason are required');

  const result = await tx(async c => {
    const [[sale]] = await c.query(`SELECT * FROM sales WHERE id=? FOR UPDATE`, [sale_id]);
    if (!sale || sale.status !== 'completed') throw fail('Valid completed invoice required');

    const [sr] = await c.query(
      `INSERT INTO sales_returns (return_no, sale_id, customer_id, refund_amount, refund_method, reason, notes, user_id)
       VALUES (?, ?, ?, 0, ?, ?, ?, ?)`,
      [`TMP-${Date.now()}`, sale.id, sale.customer_id, refund_method, reason.trim(), notes || null, req.user.id]
    );
    const returnNo = genNo('SRT', sr.insertId);
    let totalRefund = 0;

    for (const it of items) {
      const qty = Number(it.qty);
      if (!(qty > 0)) continue;
      const [[si]] = await c.query(`SELECT * FROM sale_items WHERE sale_id=? AND product_id=? LIMIT 1`, [sale.id, it.product_id]);
      if (!si) throw fail('Returned product not found in original invoice');
      const [[ret]] = await c.query(
        `SELECT COALESCE(SUM(sri.qty),0) qty FROM sales_return_items sri
         JOIN sales_returns sr2 ON sr2.id=sri.sales_return_id WHERE sr2.sale_id=? AND sri.product_id=?`,
        [sale.id, it.product_id]
      );
      if (qty > Number(si.qty) - Number(ret.qty)) {
        throw fail(`Cannot return more than available quantity (${Number(si.qty) - Number(ret.qty)})`);
      }

      const unitPrice = Number(si.price);
      const lineTotal = Math.round(qty * unitPrice * 100) / 100;
      totalRefund += lineTotal;
      const cond = it.condition_type === 'damaged' ? 'damaged' : 'restock';

      await c.query(`
        INSERT INTO sales_return_items (sales_return_id, sale_item_id, product_id, qty, unit_price, unit_cost, condition_type, line_total)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `, [sr.insertId, si.id, it.product_id, qty, unitPrice, Number(si.cost), cond, lineTotal]);

      const [[p]] = await c.query(`SELECT stock FROM products WHERE id=? FOR UPDATE`, [it.product_id]);
      const baseReturn = qty * Number(si.conversion_factor || 1);
      if (cond === 'restock') {
        const prev = Number(p.stock);
        await c.query(`UPDATE products SET stock=stock+? WHERE id=?`, [baseReturn, it.product_id]);
        await recordStockMovement(c, {
          refNo: returnNo, productId: it.product_id, prevQty: prev, movementQty: baseReturn,
          newQty: prev + baseReturn, type: 'sale_return', reason: `Return ${returnNo}: ${reason}`, userId: req.user.id,
        });
      } else {
        await c.query(`UPDATE products SET damaged_stock=damaged_stock+? WHERE id=?`, [baseReturn, it.product_id]);
        await recordStockMovement(c, {
          refNo: returnNo, productId: it.product_id, prevQty: Number(p.stock), movementQty: 0,
          newQty: Number(p.stock), type: 'damaged', reason: `Damaged return ${returnNo}`, userId: req.user.id,
        });
      }
    }

    if (totalRefund <= 0) throw fail('Return quantity must be greater than 0');
    await c.query(`UPDATE sales_returns SET return_no=?, refund_amount=? WHERE id=?`, [returnNo, totalRefund, sr.insertId]);

    const reg = await getOpenRegister(c, req.user.id);
    await c.query(`
      INSERT INTO payments (payment_no, payment_type, ref_type, ref_id, customer_id, sale_id, method, cash_register_id, amount, reference, user_id)
      VALUES (?, 'sale_refund', 'sales_return', ?, ?, ?, ?, ?, ?, ?, ?)
    `, [returnNo, sr.insertId, sale.customer_id, sale.id, refund_method, reg?.id || null, totalRefund, returnNo, req.user.id]);

    if (refund_method === 'cash' && reg) {
      await c.query(`UPDATE cash_registers SET cash_out=cash_out+?, expected_closing=expected_closing-? WHERE id=?`, [totalRefund, totalRefund, reg.id]);
    }
    await auditLog(c, req, 'sales_return', 'sales_returns', sr.insertId, `${returnNo} Refund LKR ${totalRefund}`);
    return { id: sr.insertId, return_no: returnNo, refund_amount: totalRefund };
  });

  res.status(201).json(result);
}));

export default router;
