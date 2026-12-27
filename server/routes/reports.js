import express from 'express';
import db from '../db.js';
import { auth, h } from '../utils.js';

const router = express.Router();

const rangeCond = (col, from, to) => {
  if (from && to) return { sql: `DATE(${col}) BETWEEN ? AND ?`, params: [from, to] };
  return { sql: `1=1`, params: [] };
};

router.get('/reports', auth('admin', 'manager'), h(async (req, res) => {
  const { type = 'sales_summary', from, to } = req.query;
  const rs = rangeCond('s.created_at', from, to);
  const rp = rangeCond('COALESCE(p.purchase_date, DATE(p.created_at))', from, to);
  const re = rangeCond('e.expense_date', from, to);
  const rr = rangeCond('sr.created_at', from, to);

  if (type === 'profit_loss') {
    const [[sales]] = await db.query(
      `SELECT COALESCE(SUM(s.total),0) revenue, COALESCE(SUM(s.discount),0) discounts, COUNT(*) bills FROM sales s WHERE s.status='completed' AND ${rs.sql}`,
      rs.params
    );
    const [[returns]] = await db.query(
      `SELECT COALESCE(SUM(sr.refund_amount),0) refunds FROM sales_returns sr WHERE ${rr.sql}`,
      rr.params
    );
    const [[cogs]] = await db.query(
      `SELECT COALESCE(SUM(si.cost * si.base_qty),0) cogs FROM sale_items si JOIN sales s ON s.id=si.sale_id WHERE s.status='completed' AND ${rs.sql}`,
      rs.params
    );
    const [[retCogs]] = await db.query(
      `SELECT COALESCE(SUM(sri.unit_cost * sri.qty),0) cogs FROM sales_return_items sri JOIN sales_returns sr ON sr.id=sri.sales_return_id WHERE sri.condition_type='restock' AND ${rr.sql}`,
      rr.params
    );
    const [[expenses]] = await db.query(
      `SELECT COALESCE(SUM(e.amount),0) total FROM expenses e WHERE ${re.sql}`,
      re.params
    );
    const [expByCat] = await db.query(
      `SELECT ec.name category, COALESCE(SUM(e.amount),0) amount FROM expenses e JOIN expense_categories ec ON ec.id=e.category_id WHERE ${re.sql} GROUP BY ec.id, ec.name`,
      re.params
    );
    const netCogs = Math.max(0, Number(cogs.cogs) - Number(retCogs.cogs));
    const netSales = Math.round((Number(sales.revenue) - Number(returns.refunds)) * 100) / 100;
    const grossProfit = Math.round((netSales - netCogs) * 100) / 100;
    const netProfit = Math.round((grossProfit - Number(expenses.total)) * 100) / 100;
    return res.json({
      summary: { ...sales, refunds: returns.refunds, cogs: netCogs, net_sales: netSales, gross_profit: grossProfit, total_expenses: expenses.total, net_profit: netProfit },
      rows: expByCat,
    });
  }

  if (type === 'sales_by_product') {
    const [rows] = await db.query(`
      SELECT p.sku, p.name, p.unit, SUM(si.qty) qty_sold, SUM(si.line_total) revenue, SUM(si.cost * si.base_qty) cogs,
             SUM(si.line_total - si.cost * si.base_qty) profit
      FROM sale_items si JOIN sales s ON s.id=si.sale_id AND s.status='completed'
      JOIN products p ON p.id=si.product_id
      WHERE ${rs.sql}
      GROUP BY p.id, p.sku, p.name, p.unit ORDER BY revenue DESC
    `, rs.params);
    return res.json({ rows });
  }

  if (type === 'sales_by_category') {
    const [rows] = await db.query(`
      SELECT c.name category, SUM(si.qty) qty_sold, SUM(si.line_total) revenue, SUM(si.line_total - si.cost * si.base_qty) profit
      FROM sale_items si JOIN sales s ON s.id=si.sale_id AND s.status='completed'
      JOIN products p ON p.id=si.product_id JOIN categories c ON c.id=p.category_id
      WHERE ${rs.sql} GROUP BY c.id, c.name ORDER BY revenue DESC
    `, rs.params);
    return res.json({ rows });
  }

  if (type === 'sales_by_employee') {
    const [rows] = await db.query(`
      SELECT u.name employee, u.role, COUNT(s.id) bills, SUM(s.total) revenue, SUM(s.discount) discounts
      FROM sales s JOIN users u ON u.id=s.user_id
      WHERE s.status='completed' AND ${rs.sql}
      GROUP BY u.id, u.name, u.role ORDER BY revenue DESC
    `, rs.params);
    return res.json({ rows });
  }

  if (type === 'sales_by_customer') {
    const [rows] = await db.query(`
      SELECT COALESCE(c.name, 'Walk-in Customer') customer, COALESCE(c.customer_type, 'retail') type,
             COUNT(s.id) bills, SUM(s.total) revenue, SUM(s.paid) paid, SUM(GREATEST(s.total - s.paid, 0)) due
      FROM sales s LEFT JOIN customers c ON c.id=s.customer_id
      WHERE s.status='completed' AND ${rs.sql}
      GROUP BY c.id, c.name, c.customer_type ORDER BY revenue DESC
    `, rs.params);
    return res.json({ rows });
  }

  if (type === 'payment_methods') {
    const [rows] = await db.query(`
      SELECT p.method, p.payment_type, COUNT(*) transactions, SUM(p.amount) total
      FROM payments p WHERE ${rangeCond('p.created_at', from, to).sql}
      GROUP BY p.method, p.payment_type ORDER BY total DESC
    `, rangeCond('p.created_at', from, to).params);
    return res.json({ rows });
  }

  if (type === 'purchases') {
    const [rows] = await db.query(`
      SELECT p.purchase_no, p.invoice_no, p.purchase_date, s.name supplier, p.total, p.paid,
             (p.total - p.paid) due, p.status, p.payment_status
      FROM purchases p LEFT JOIN suppliers s ON s.id=p.supplier_id
      WHERE ${rp.sql} ORDER BY p.id DESC
    `, rp.params);
    return res.json({ rows });
  }

  if (type === 'inventory') {
    const [rows] = await db.query(`
      SELECT p.sku, p.name, c.name category, p.unit, p.stock, p.reorder_level, p.damaged_stock,
             p.cost, p.price, (p.stock * p.cost) stock_value
      FROM products p LEFT JOIN categories c ON c.id=p.category_id ORDER BY p.name
    `);
    return res.json({ rows });
  }

  if (type === 'low_stock') {
    const [rows] = await db.query(`
      SELECT p.sku, p.name, c.name category, p.unit, p.stock, p.reorder_level, (p.reorder_level - p.stock) shortage
      FROM products p LEFT JOIN categories c ON c.id=p.category_id
      WHERE p.stock <= p.reorder_level ORDER BY p.stock ASC
    `);
    return res.json({ rows });
  }

  if (type === 'expenses') {
    const [rows] = await db.query(`
      SELECT e.expense_no, e.expense_date, ec.name category, e.description, e.method, e.amount, u.name user_name
      FROM expenses e JOIN expense_categories ec ON ec.id=e.category_id LEFT JOIN users u ON u.id=e.user_id
      WHERE ${re.sql} ORDER BY e.expense_date DESC
    `, re.params);
    return res.json({ rows });
  }

  if (type === 'customer_outstanding') {
    const [rows] = await db.query(`
      SELECT c.code, c.name, c.phone, c.customer_type, c.credit_limit, c.opening_balance,
             COALESCE((SELECT SUM(GREATEST(s.total-s.paid,0)) FROM sales s WHERE s.customer_id=c.id AND s.status='completed'),0) invoice_due
      FROM customers c HAVING (opening_balance + invoice_due) > 0 ORDER BY (opening_balance + invoice_due) DESC
    `);
    return res.json({ rows: rows.map(r => ({ ...r, total_due: Number(r.opening_balance) + Number(r.invoice_due) })) });
  }

  if (type === 'supplier_outstanding') {
    const [rows] = await db.query(`
      SELECT s.code, s.name, s.phone, s.opening_balance,
             COALESCE((SELECT SUM(GREATEST(p.total-p.paid,0)) FROM purchases p WHERE p.supplier_id=s.id AND p.status!='cancelled'),0) invoice_due
      FROM suppliers s HAVING (opening_balance + invoice_due) > 0 ORDER BY (opening_balance + invoice_due) DESC
    `);
    return res.json({ rows: rows.map(r => ({ ...r, total_due: Number(r.opening_balance) + Number(r.invoice_due) })) });
  }

  // Default: sales_summary
  const [rows] = await db.query(`
    SELECT s.invoice_no, s.created_at, COALESCE(c.name, 'Walk-in') customer, u.name cashier,
           s.subtotal, s.discount, s.tax, s.total, s.paid, (s.total - s.paid) due, s.payment_status
    FROM sales s LEFT JOIN customers c ON c.id=s.customer_id LEFT JOIN users u ON u.id=s.user_id
    WHERE s.status='completed' AND ${rs.sql} ORDER BY s.id DESC
  `, rs.params);
  res.json({ rows });
}));

export default router;
