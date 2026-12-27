import express from 'express';
import db from '../db.js';
import { auth, fail, h, tx, genNo, auditLog, upload, saveUploadedFile, getOpenRegister } from '../utils.js';

const router = express.Router();

// --- PAYMENTS ---
router.get('/payments', auth(), h(async (req, res) => {
  const { type, method, from, to } = req.query;
  const where = ['1=1'];
  const params = [];
  if (type) { where.push('p.payment_type=?'); params.push(type); }
  if (method) { where.push('p.method=?'); params.push(method); }
  if (from && to) { where.push('DATE(p.created_at) BETWEEN ? AND ?'); params.push(from, to); }

  const [rows] = await db.query(`
    SELECT p.*, c.name customer_name, s.name supplier_name, u.name user_name, b.name bank_name
    FROM payments p
    LEFT JOIN customers c ON c.id=p.customer_id
    LEFT JOIN suppliers s ON s.id=p.supplier_id
    LEFT JOIN users u ON u.id=p.user_id
    LEFT JOIN bank_accounts b ON b.id=p.bank_account_id
    WHERE ${where.join(' AND ')}
    ORDER BY p.id DESC LIMIT 300
  `, params);
  res.json(rows);
}));

// Record customer receipt or supplier payment
router.post('/payments', auth('admin', 'manager', 'cashier'), h(async (req, res) => {
  const { payment_type, customer_id, supplier_id, sale_id, purchase_id, method = 'cash', bank_account_id, amount, reference, notes } = req.body;
  const amt = Number(amount);
  if (!(amt > 0)) throw fail('Payment amount must be greater than 0');

  const result = await tx(async c => {
    const reg = await getOpenRegister(c, req.user.id);
    const [ins] = await c.query(`
      INSERT INTO payments (payment_no, payment_type, ref_type, ref_id, customer_id, supplier_id, sale_id, purchase_id,
        method, bank_account_id, cash_register_id, amount, reference, notes, user_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [
      `TMP-${Date.now()}`, payment_type, sale_id ? 'sale' : (purchase_id ? 'purchase' : payment_type),
      sale_id || purchase_id || customer_id || supplier_id || null,
      customer_id || null, supplier_id || null, sale_id || null, purchase_id || null,
      method, bank_account_id || null, reg?.id || null, amt, reference || null, notes || null, req.user.id,
    ]);
    const payNo = genNo(payment_type === 'customer_receipt' ? 'RCP' : 'PAY', ins.insertId);
    await c.query(`UPDATE payments SET payment_no=? WHERE id=?`, [payNo, ins.insertId]);

    if (sale_id) {
      const [[s]] = await c.query(`SELECT total, paid FROM sales WHERE id=? FOR UPDATE`, [sale_id]);
      if (s) {
        const newPaid = Math.min(Number(s.total), Math.round((Number(s.paid) + amt) * 100) / 100);
        const st = newPaid >= Number(s.total) ? 'paid' : 'partial';
        await c.query(`UPDATE sales SET paid=?, payment_status=? WHERE id=?`, [newPaid, st, sale_id]);
      }
    } else if (payment_type === 'customer_receipt' && customer_id) {
      // FIFO allocate customer receipt across oldest unpaid/partial invoices
      let left = amt;
      const [openSales] = await c.query(
        `SELECT id, total, paid FROM sales WHERE customer_id=? AND status='completed' AND paid < total ORDER BY id ASC FOR UPDATE`,
        [customer_id]
      );
      for (const s of openSales) {
        if (left <= 0) break;
        const due = Math.round((Number(s.total) - Number(s.paid)) * 100) / 100;
        const apply = Math.min(left, due);
        const newPaid = Math.round((Number(s.paid) + apply) * 100) / 100;
        const st = newPaid >= Number(s.total) ? 'paid' : 'partial';
        await c.query(`UPDATE sales SET paid=?, payment_status=? WHERE id=?`, [newPaid, st, s.id]);
        left = Math.round((left - apply) * 100) / 100;
      }
    }
    if (purchase_id) {
      const [[p]] = await c.query(`SELECT total, paid FROM purchases WHERE id=? FOR UPDATE`, [purchase_id]);
      if (p) {
        const newPaid = Math.min(Number(p.total), Math.round((Number(p.paid) + amt) * 100) / 100);
        const st = newPaid >= Number(p.total) ? 'paid' : 'partial';
        await c.query(`UPDATE purchases SET paid=?, payment_status=? WHERE id=?`, [newPaid, st, purchase_id]);
      }
    } else if (payment_type === 'supplier_payment' && supplier_id) {
      // FIFO allocate supplier payment across oldest unpaid/partial purchases
      let left = amt;
      const [openPurch] = await c.query(
        `SELECT id, total, paid FROM purchases WHERE supplier_id=? AND status!='cancelled' AND paid < total ORDER BY id ASC FOR UPDATE`,
        [supplier_id]
      );
      for (const p of openPurch) {
        if (left <= 0) break;
        const due = Math.round((Number(p.total) - Number(p.paid)) * 100) / 100;
        const apply = Math.min(left, due);
        const newPaid = Math.round((Number(p.paid) + apply) * 100) / 100;
        const st = newPaid >= Number(p.total) ? 'paid' : 'partial';
        await c.query(`UPDATE purchases SET paid=?, payment_status=? WHERE id=?`, [newPaid, st, p.id]);
        left = Math.round((left - apply) * 100) / 100;
      }
    }

    const isIn = ['customer_receipt', 'cash_in', 'purchase_refund'].includes(payment_type);
    if (method === 'cash' && reg) {
      if (isIn) {
        await c.query(`UPDATE cash_registers SET cash_in=cash_in+?, expected_closing=expected_closing+? WHERE id=?`, [amt, amt, reg.id]);
      } else {
        await c.query(`UPDATE cash_registers SET cash_out=cash_out+?, expected_closing=expected_closing-? WHERE id=?`, [amt, amt, reg.id]);
      }
    }
    if (method === 'bank_transfer' && bank_account_id) {
      await c.query(`UPDATE bank_accounts SET balance=balance+? WHERE id=?`, [isIn ? amt : -amt, bank_account_id]);
    }

    await auditLog(c, req, 'payment', 'payments', ins.insertId, `${payNo} ${payment_type} LKR ${amt}`);
    return { id: ins.insertId, payment_no: payNo };
  });
  res.status(201).json(result);
}));

// --- CASH REGISTERS ---
router.get('/cash-registers', auth(), h(async (req, res) => {
  const [rows] = await db.query(`
    SELECT cr.*, u.name user_name FROM cash_registers cr
    LEFT JOIN users u ON u.id=cr.user_id ORDER BY cr.id DESC LIMIT 60
  `);
  res.json(rows);
}));

router.get('/cash-registers/current', auth(), h(async (req, res) => {
  const [[reg]] = await db.query(
    `SELECT * FROM cash_registers WHERE user_id=? AND status='open' ORDER BY id DESC LIMIT 1`,
    [req.user.id]
  );
  res.json(reg || null);
}));

router.post('/cash-registers/open', auth('admin', 'manager', 'cashier'), h(async (req, res) => {
  const openAmt = Math.max(Number(req.body.opening_balance) || 0, 0);
  const [[existing]] = await db.query(`SELECT id FROM cash_registers WHERE user_id=? AND status='open'`, [req.user.id]);
  if (existing) throw fail('You already have an open cash register.');
  const [r] = await db.query(
    `INSERT INTO cash_registers (user_id, opening_balance, expected_closing, notes) VALUES (?, ?, ?, ?)`,
    [req.user.id, openAmt, openAmt, req.body.notes || null]
  );
  await auditLog(db, req, 'open_register', 'cash_management', r.insertId, `Opened register with LKR ${openAmt}`);
  res.status(201).json({ id: r.insertId });
}));

router.post('/cash-registers/:id/close', auth('admin', 'manager', 'cashier'), h(async (req, res) => {
  const actual = Number(req.body.actual_closing);
  if (isNaN(actual) || actual < 0) throw fail('Enter a valid actual closing cash amount');
  const [[reg]] = await db.query(`SELECT * FROM cash_registers WHERE id=?`, [req.params.id]);
  if (!reg || reg.status !== 'open') throw fail('Register is not open');
  const diff = Math.round((actual - Number(reg.expected_closing)) * 100) / 100;
  await db.query(
    `UPDATE cash_registers SET actual_closing=?, difference=?, closed_at=NOW(), status='closed', notes=CONCAT(COALESCE(notes,''), ' ', ?) WHERE id=?`,
    [actual, diff, req.body.notes || '', reg.id]
  );
  await auditLog(db, req, 'close_register', 'cash_management', reg.id, `Closed register. Diff LKR ${diff}`);
  res.json({ ok: true, difference: diff });
}));

// --- BANK ACCOUNTS ---
router.get('/bank-accounts', auth(), h(async (req, res) => {
  const [rows] = await db.query(`SELECT * FROM bank_accounts ORDER BY id`);
  res.json(rows);
}));

router.post('/bank-accounts', auth('admin', 'manager'), h(async (req, res) => {
  const { name, bank_name, account_number, branch, balance } = req.body;
  if (!name?.trim() || !bank_name?.trim() || !account_number?.trim()) throw fail('Account name, bank, and number required');
  const [r] = await db.query(
    `INSERT INTO bank_accounts (name, bank_name, account_number, branch, balance) VALUES (?, ?, ?, ?, ?)`,
    [name.trim(), bank_name.trim(), account_number.trim(), branch || null, Number(balance) || 0]
  );
  res.status(201).json({ id: r.insertId });
}));

// --- EXPENSE CATEGORIES & EXPENSES ---
router.get('/expense-categories', auth(), h(async (req, res) => {
  const [rows] = await db.query(`SELECT * FROM expense_categories ORDER BY name`);
  res.json(rows);
}));

router.post('/expense-categories', auth('admin', 'manager'), h(async (req, res) => {
  if (!req.body.name?.trim()) throw fail('Category name is required');
  const [r] = await db.query(`INSERT INTO expense_categories (name) VALUES (?)`, [req.body.name.trim()]);
  res.status(201).json({ id: r.insertId });
}));

router.get('/expenses', auth(), h(async (req, res) => {
  const { category_id, from, to } = req.query;
  const where = ['1=1'];
  const params = [];
  if (category_id) { where.push('e.category_id=?'); params.push(category_id); }
  if (from && to) { where.push('e.expense_date BETWEEN ? AND ?'); params.push(from, to); }
  const [rows] = await db.query(`
    SELECT e.*, ec.name category_name, u.name user_name
    FROM expenses e
    JOIN expense_categories ec ON ec.id=e.category_id
    LEFT JOIN users u ON u.id=e.user_id
    WHERE ${where.join(' AND ')}
    ORDER BY e.expense_date DESC, e.id DESC LIMIT 300
  `, params);
  res.json(rows);
}));

router.post('/expenses', auth('admin', 'manager'), upload.single('receipt'), h(async (req, res) => {
  const { category_id, description, amount, method = 'cash', bank_account_id, expense_date } = req.body;
  const amt = Number(amount);
  if (!category_id || !description?.trim() || !(amt > 0)) throw fail('Category, description, and positive amount required');
  const receiptUrl = req.file ? await saveUploadedFile(req.file, 'receipts') : null;

  const result = await tx(async c => {
    const [r] = await c.query(
      `INSERT INTO expenses (expense_no, category_id, description, amount, method, bank_account_id, expense_date, receipt_url, user_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [`TMP-${Date.now()}`, category_id, description.trim(), amt, method, bank_account_id || null, expense_date || new Date().toISOString().slice(0, 10), receiptUrl, req.user.id]
    );
    const expNo = genNo('EXP', r.insertId);
    await c.query(`UPDATE expenses SET expense_no=? WHERE id=?`, [expNo, r.insertId]);

    const reg = await getOpenRegister(c, req.user.id);
    await c.query(`
      INSERT INTO payments (payment_no, payment_type, ref_type, ref_id, method, bank_account_id, cash_register_id, amount, reference, notes, user_id)
      VALUES (?, 'expense', 'expense', ?, ?, ?, ?, ?, ?, ?, ?)
    `, [expNo, r.insertId, method, bank_account_id || null, reg?.id || null, amt, expNo, description.trim(), req.user.id]);

    if (method === 'cash' && reg) {
      await c.query(`UPDATE cash_registers SET cash_out=cash_out+?, expected_closing=expected_closing-? WHERE id=?`, [amt, amt, reg.id]);
    }
    if (method === 'bank_transfer' && bank_account_id) {
      await c.query(`UPDATE bank_accounts SET balance=balance-? WHERE id=?`, [amt, bank_account_id]);
    }
    await auditLog(c, req, 'create_expense', 'expenses', r.insertId, `${expNo}: ${description} LKR ${amt}`);
    return { id: r.insertId, expense_no: expNo };
  });
  res.status(201).json(result);
}));

export default router;
