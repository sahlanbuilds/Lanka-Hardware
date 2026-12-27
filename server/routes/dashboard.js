import express from 'express';
import db from '../db.js';
import { auth, h, dateRangeWhere } from '../utils.js';

const router = express.Router();

router.get('/dashboard', auth(), h(async (req, res) => {
  const drSales = dateRangeWhere('created_at', req.query);
  const drPurch = dateRangeWhere('COALESCE(purchase_date, DATE(created_at))', req.query);
  const drExp = dateRangeWhere('expense_date', req.query);
  const drRet = dateRangeWhere('created_at', req.query);

  // Financial cards
  const [[todaySales]] = await db.query(
    `SELECT COUNT(*) bills, COALESCE(SUM(total),0) total FROM sales WHERE status='completed' AND DATE(created_at)=CURDATE()`
  );
  const [[monthSales]] = await db.query(
    `SELECT COUNT(*) bills, COALESCE(SUM(total),0) total FROM sales WHERE status='completed' AND YEAR(created_at)=YEAR(CURDATE()) AND MONTH(created_at)=MONTH(CURDATE())`
  );
  const [[rangeSales]] = await db.query(
    `SELECT COUNT(*) bills, COALESCE(SUM(total),0) total, COALESCE(SUM(discount),0) discount FROM sales WHERE status='completed' AND ${drSales.sql}`,
    drSales.params
  );
  const [[totalPurchases]] = await db.query(
    `SELECT COUNT(*) cnt, COALESCE(SUM(total),0) total FROM purchases WHERE status!='cancelled' AND ${drPurch.sql}`,
    drPurch.params
  );
  const [[cogsRow]] = await db.query(
    `SELECT COALESCE(SUM(i.cost * i.base_qty),0) cogs, COALESCE(SUM(i.price * i.qty - i.discount),0) revenue
     FROM sale_items i JOIN sales s ON s.id=i.sale_id
     WHERE s.status='completed' AND ${dateRangeWhere('s.created_at', req.query).sql}`,
    drSales.params
  );
  const [[returnsRow]] = await db.query(
    `SELECT COALESCE(SUM(refund_amount),0) total FROM sales_returns WHERE ${drRet.sql}`,
    drRet.params
  );
  const [[retCogsRow]] = await db.query(
    `SELECT COALESCE(SUM(sri.unit_cost * sri.qty),0) cogs
     FROM sales_return_items sri JOIN sales_returns sr ON sr.id=sri.sales_return_id
     WHERE sri.condition_type='restock' AND ${dateRangeWhere('sr.created_at', req.query).sql}`,
    drRet.params
  );
  const [[expensesRow]] = await db.query(
    `SELECT COALESCE(SUM(amount),0) total FROM expenses WHERE ${drExp.sql}`,
    drExp.params
  );
  const netCogs = Math.max(0, Number(cogsRow.cogs) - Number(retCogsRow.cogs));
  const grossProfit = Math.round((Number(rangeSales.total) - Number(returnsRow.total) - netCogs) * 100) / 100;
  const netProfit = Math.round((grossProfit - Number(expensesRow.total)) * 100) / 100;

  // Outstanding balances
  const [[custOut]] = await db.query(
    `SELECT COALESCE(SUM(GREATEST(total - paid, 0)),0) total FROM sales WHERE status='completed'`
  );
  const [[custOpen]] = await db.query(`SELECT COALESCE(SUM(opening_balance),0) total FROM customers`);
  const [[supOut]] = await db.query(
    `SELECT COALESCE(SUM(GREATEST(total - paid, 0)),0) total FROM purchases WHERE status!='cancelled'`
  );
  const [[supOpen]] = await db.query(`SELECT COALESCE(SUM(opening_balance),0) total FROM suppliers`);

  // Inventory cards
  const [[invStats]] = await db.query(`
    SELECT
      COUNT(*) total_products,
      COALESCE(SUM(stock * cost),0) stock_value,
      SUM(CASE WHEN stock <= reorder_level AND stock > 0 THEN 1 ELSE 0 END) low_stock,
      SUM(CASE WHEN stock <= 0 THEN 1 ELSE 0 END) out_of_stock
    FROM products WHERE status='active'
  `);
  const [[moveStats]] = await db.query(
    `SELECT COUNT(*) cnt FROM stock_movements WHERE ${drSales.sql}`,
    drSales.params
  );

  // Charts
  const [dailySales] = await db.query(`
    SELECT DATE_FORMAT(created_at, '%Y-%m-%d') label,
           COALESCE(SUM(total),0) sales,
           COUNT(*) bills
    FROM sales WHERE status='completed' AND created_at >= DATE_SUB(CURDATE(), INTERVAL 13 DAY)
    GROUP BY DATE(created_at) ORDER BY DATE(created_at)
  `);

  const [monthlyAnalytics] = await db.query(`
    SELECT DATE_FORMAT(d.m, '%b') label,
           COALESCE((SELECT SUM(total) FROM sales WHERE status='completed' AND DATE_FORMAT(created_at,'%Y-%m')=DATE_FORMAT(d.m,'%Y-%m')),0) sales,
           COALESCE((SELECT SUM(total) FROM purchases WHERE status!='cancelled' AND DATE_FORMAT(COALESCE(purchase_date,DATE(created_at)),'%Y-%m')=DATE_FORMAT(d.m,'%Y-%m')),0) purchases,
           COALESCE((SELECT SUM(amount) FROM expenses WHERE DATE_FORMAT(expense_date,'%Y-%m')=DATE_FORMAT(d.m,'%Y-%m')),0) expenses
    FROM (
      SELECT DATE_SUB(CURDATE(), INTERVAL n MONTH) m FROM (
        SELECT 5 n UNION SELECT 4 UNION SELECT 3 UNION SELECT 2 UNION SELECT 1 UNION SELECT 0
      ) nums
    ) d ORDER BY d.m
  `);

  const [salesByCategory] = await db.query(`
    SELECT c.name, COALESCE(SUM(i.line_total),0) value
    FROM sale_items i
    JOIN sales s ON s.id=i.sale_id AND s.status='completed'
    JOIN products p ON p.id=i.product_id
    JOIN categories c ON c.id=p.category_id
    GROUP BY c.id, c.name ORDER BY value DESC LIMIT 6
  `);

  const [topProducts] = await db.query(`
    SELECT p.id, p.name, p.sku, p.unit, COALESCE(SUM(i.qty),0) qty_sold, COALESCE(SUM(i.line_total),0) revenue
    FROM sale_items i
    JOIN sales s ON s.id=i.sale_id AND s.status='completed'
    JOIN products p ON p.id=i.product_id
    GROUP BY p.id, p.name, p.sku, p.unit ORDER BY revenue DESC LIMIT 6
  `);

  // Widgets
  const [recentSales] = await db.query(`
    SELECT s.id, s.invoice_no, s.total, s.paid, s.payment_status, s.created_at,
           u.name cashier, COALESCE(c.name, 'Walk-in') customer
    FROM sales s
    LEFT JOIN users u ON u.id=s.user_id
    LEFT JOIN customers c ON c.id=s.customer_id
    WHERE s.status='completed'
    ORDER BY s.id DESC LIMIT 6
  `);

  const [recentPurchases] = await db.query(`
    SELECT p.id, p.purchase_no, p.total, p.paid, p.status, p.payment_status, p.created_at,
           s.name supplier
    FROM purchases p
    LEFT JOIN suppliers s ON s.id=p.supplier_id
    ORDER BY p.id DESC LIMIT 6
  `);

  const [lowStockAlerts] = await db.query(`
    SELECT id, sku, name, stock, reorder_level, unit
    FROM products WHERE status='active' AND stock <= reorder_level
    ORDER BY stock ASC LIMIT 8
  `);

  const [recentTransactions] = await db.query(`
    SELECT id, payment_no, payment_type, method, amount, reference, created_at
    FROM payments ORDER BY id DESC LIMIT 6
  `);

  const [topCustomers] = await db.query(`
    SELECT c.id, c.name, COUNT(s.id) bills, COALESCE(SUM(s.total),0) total_spent
    FROM customers c LEFT JOIN sales s ON s.customer_id=c.id AND s.status='completed'
    GROUP BY c.id, c.name ORDER BY total_spent DESC LIMIT 5
  `);

  const [topSuppliers] = await db.query(`
    SELECT sp.id, sp.name, COUNT(p.id) orders, COALESCE(SUM(p.total),0) total_purchased
    FROM suppliers sp LEFT JOIN purchases p ON p.supplier_id=sp.id AND p.status!='cancelled'
    GROUP BY sp.id, sp.name ORDER BY total_purchased DESC LIMIT 5
  `);

  const [activities] = await db.query(`
    SELECT a.id, a.action, a.module, a.details, a.created_at, u.name user_name
    FROM audit_logs a LEFT JOIN users u ON u.id=a.user_id
    ORDER BY a.id DESC LIMIT 8
  `);

  res.json({
    financial: {
      today_sales: todaySales.total,
      today_bills: todaySales.bills,
      monthly_sales: monthSales.total,
      range_sales: rangeSales.total,
      total_purchases: totalPurchases.total,
      gross_profit: grossProfit,
      net_profit: netProfit,
      customer_outstanding: Number(custOut.total) + Number(custOpen.total),
      supplier_payables: Number(supOut.total) + Number(supOpen.total),
      total_expenses: expensesRow.total,
      sales_returns: returnsRow.total,
    },
    inventory: {
      total_products: invStats.total_products || 0,
      stock_value: invStats.stock_value || 0,
      low_stock: invStats.low_stock || 0,
      out_of_stock: invStats.out_of_stock || 0,
      stock_movements: moveStats.cnt || 0,
    },
    charts: {
      dailySales,
      monthlyAnalytics,
      salesByCategory,
      topProducts,
    },
    widgets: {
      recentSales,
      recentPurchases,
      lowStockAlerts,
      recentTransactions,
      topCustomers,
      topSuppliers,
      activities,
    },
  });
}));

export default router;
