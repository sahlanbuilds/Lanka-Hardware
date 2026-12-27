import React, { useEffect, useState } from 'react';
import {
  ResponsiveContainer, AreaChart, Area, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, PieChart, Pie, Cell, Legend
} from 'recharts';
import {
  TrendingUp, Wallet, ShoppingBag, DollarSign, Users, Truck, Receipt,
  Package, AlertTriangle, PackageX, Activity, RefreshCw, Layers
} from 'lucide-react';
import { api, rs, fmtDateTime } from '../lib/api';
import { KpiCard, Badge, statusTone, useToast, TableSkeleton } from '../components/UI';

const COLORS = ['#1d4ed8', '#f59e0b', '#059669', '#0284c7', '#7c3aed', '#dc2626'];

export default function DashboardPage({ onNavigate }) {
  const toast = useToast();
  const [range, setRange] = useState('month');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    try {
      const qs = range === 'custom' && from && to
        ? `from=${from}&to=${to}`
        : `range=${range}`;
      setData(await api(`dashboard?${qs}`));
    } catch (e) {
      toast.error(e.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [range]);

  const f = data?.financial || {};
  const inv = data?.inventory || {};
  const ch = data?.charts || {};
  const w = data?.widgets || {};

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>Executive Dashboard</h1>
          <p>Real-time sales, profitability, inventory valuation and business alerts</p>
        </div>
        <div className="flex items-center gap-2 wrap">
          {[
            ['today', 'Today'], ['yesterday', 'Yesterday'], ['week', 'This Week'],
            ['month', 'This Month'], ['year', 'This Year'], ['custom', 'Custom'],
          ].map(([k, lbl]) => (
            <button key={k} className={`btn btn-sm ${range === k ? 'btn-primary' : ''}`} onClick={() => setRange(k)}>{lbl}</button>
          ))}
          {range === 'custom' && (
            <>
              <input type="date" value={from} onChange={e => setFrom(e.target.value)} style={{ padding: '4px 8px' }} />
              <input type="date" value={to} onChange={e => setTo(e.target.value)} style={{ padding: '4px 8px' }} />
              <button className="btn btn-sm btn-primary" onClick={load}>Apply</button>
            </>
          )}
          <button className="btn btn-sm" onClick={load}><RefreshCw size={13} /> Refresh</button>
        </div>
      </div>

      {/* Financial KPIs */}
      <div className="grid-4 mb-3">
        <KpiCard label="Today's Sales" value={rs(f.today_sales)} sub={`${f.today_bills || 0} completed bills`} icon={TrendingUp} color="#1d4ed8" bg="var(--primary-soft)" />
        <KpiCard label="Monthly Sales" value={rs(f.monthly_sales)} sub="Current calendar month" icon={DollarSign} color="#059669" bg="var(--success-soft)" />
        <KpiCard label="Total Purchases" value={rs(f.total_purchases)} sub="Selected period" icon={ShoppingBag} color="#0284c7" bg="var(--info-soft)" />
        <KpiCard label="Gross Profit" value={rs(f.gross_profit)} sub="Sales − returns − COGS" icon={Wallet} color="#7c3aed" bg="rgba(124,58,237,0.12)" />
        <KpiCard label="Net Profit" value={rs(f.net_profit)} sub="After operating expenses" icon={TrendingUp} color={f.net_profit >= 0 ? '#059669' : '#dc2626'} bg={f.net_profit >= 0 ? 'var(--success-soft)' : 'var(--danger-soft)'} />
        <KpiCard label="Customer Receivables" value={rs(f.customer_outstanding)} sub="Credit & opening balance" icon={Users} color="#d97706" bg="var(--warning-soft)" />
        <KpiCard label="Supplier Payables" value={rs(f.supplier_payables)} sub="Outstanding to suppliers" icon={Truck} color="#dc2626" bg="var(--danger-soft)" />
        <KpiCard label="Total Expenses" value={rs(f.total_expenses)} sub="Selected period" icon={Receipt} color="#64748b" bg="var(--surface-2)" />
      </div>

      {/* Inventory KPIs */}
      <div className="grid-5 mb-4">
        <KpiCard label="Total Products" value={inv.total_products || 0} icon={Package} color="#1d4ed8" bg="var(--primary-soft)" />
        <KpiCard label="Stock Value" value={rs(inv.stock_value)} icon={Layers} color="#059669" bg="var(--success-soft)" />
        <KpiCard label="Low Stock" value={inv.low_stock || 0} icon={AlertTriangle} color="#d97706" bg="var(--warning-soft)" />
        <KpiCard label="Out of Stock" value={inv.out_of_stock || 0} icon={PackageX} color="#dc2626" bg="var(--danger-soft)" />
        <KpiCard label="Stock Movements" value={inv.stock_movements || 0} icon={Activity} color="#0284c7" bg="var(--info-soft)" />
      </div>

      {/* Charts Row 1 */}
      <div className="grid-2 mb-4">
        <div className="card">
          <div className="card-header"><h3 className="card-title">Daily Sales Overview (Last 14 Days)</h3></div>
          <div style={{ height: 260 }}>
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={ch.dailySales || []}>
                <defs>
                  <linearGradient id="salesGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#1d4ed8" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#1d4ed8" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} stroke="var(--text-muted)" />
                <YAxis tick={{ fontSize: 11 }} stroke="var(--text-muted)" />
                <Tooltip formatter={v => rs(v)} />
                <Area type="monotone" dataKey="sales" stroke="#1d4ed8" strokeWidth={2.5} fill="url(#salesGrad)" name="Sales (LKR)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="card">
          <div className="card-header"><h3 className="card-title">Monthly Sales vs Purchases vs Expenses</h3></div>
          <div style={{ height: 260 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={ch.monthlyAnalytics || []}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} stroke="var(--text-muted)" />
                <YAxis tick={{ fontSize: 11 }} stroke="var(--text-muted)" />
                <Tooltip formatter={v => rs(v)} />
                <Legend wrapperStyle={{ fontSize: 11.5 }} />
                <Bar dataKey="sales" name="Sales" fill="#1d4ed8" radius={[4, 4, 0, 0]} />
                <Bar dataKey="purchases" name="Purchases" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                <Bar dataKey="expenses" name="Expenses" fill="#dc2626" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Charts Row 2 */}
      <div className="grid-2 mb-4">
        <div className="card">
          <div className="card-header"><h3 className="card-title">Sales by Category</h3></div>
          <div style={{ height: 250 }}>
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={ch.salesByCategory || []} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={52} outerRadius={88} paddingAngle={3}>
                  {(ch.salesByCategory || []).map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
                </Pie>
                <Tooltip formatter={v => rs(v)} />
                <Legend wrapperStyle={{ fontSize: 11.5 }} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="card">
          <div className="card-header"><h3 className="card-title">Top Selling Products</h3></div>
          <div style={{ height: 250 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={ch.topProducts || []} layout="vertical" margin={{ left: 24 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                <XAxis type="number" tick={{ fontSize: 11 }} stroke="var(--text-muted)" />
                <YAxis type="category" dataKey="name" width={110} tick={{ fontSize: 11 }} stroke="var(--text-muted)" />
                <Tooltip formatter={v => rs(v)} />
                <Bar dataKey="revenue" name="Revenue" fill="#059669" radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Widgets */}
      <div className="grid-2 mb-4">
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Recent Sales</h3>
            <button className="btn btn-xs" onClick={() => onNavigate('pos')}>Open POS</button>
          </div>
          {loading ? <TableSkeleton rows={4} cols={4} /> : (
            <div className="table-wrap">
              <table>
                <thead><tr><th>Invoice</th><th>Customer</th><th>Status</th><th className="text-right">Total</th></tr></thead>
                <tbody>
                  {(w.recentSales || []).length ? w.recentSales.map(s => (
                    <tr key={s.id}>
                      <td className="mono fw-bold">{s.invoice_no}</td>
                      <td>{s.customer}</td>
                      <td><Badge tone={statusTone(s.payment_status)}>{s.payment_status}</Badge></td>
                      <td className="text-right fw-bold">{rs(s.total)}</td>
                    </tr>
                  )) : <tr><td colSpan={4} className="text-center muted">No sales recorded yet</td></tr>}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Low Stock Alerts</h3>
            <button className="btn btn-xs" onClick={() => onNavigate('inventory')}>View Inventory</button>
          </div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>SKU</th><th>Product</th><th className="text-right">Stock</th><th className="text-right">Reorder</th></tr></thead>
              <tbody>
                {(w.lowStockAlerts || []).length ? w.lowStockAlerts.map(p => (
                  <tr key={p.id}>
                    <td className="mono">{p.sku}</td>
                    <td>{p.name}</td>
                    <td className="text-right text-danger fw-bold">{p.stock} {p.unit}</td>
                    <td className="text-right muted">{p.reorder_level}</td>
                  </tr>
                )) : <tr><td colSpan={4} className="text-center text-success">All products are well stocked!</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div className="grid-3">
        <div className="card">
          <div className="card-header"><h3 className="card-title">Top Customers</h3></div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Customer</th><th className="text-right">Spent</th></tr></thead>
              <tbody>
                {(w.topCustomers || []).map(c => (
                  <tr key={c.id}><td>{c.name}</td><td className="text-right fw-bold">{rs(c.total_spent)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="card">
          <div className="card-header"><h3 className="card-title">Top Suppliers</h3></div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Supplier</th><th className="text-right">Purchased</th></tr></thead>
              <tbody>
                {(w.topSuppliers || []).map(s => (
                  <tr key={s.id}><td>{s.name}</td><td className="text-right fw-bold">{rs(s.total_purchased)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="card">
          <div className="card-header"><h3 className="card-title">Recent Activities</h3></div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {(w.activities || []).length ? w.activities.slice(0, 6).map(a => (
              <div key={a.id} style={{ fontSize: 12, paddingBottom: 6, borderBottom: '1px solid var(--border)' }}>
                <div className="fw-bold">{a.user_name || 'System'} · <span className="text-primary">{a.action}</span></div>
                <div className="muted">{a.details}</div>
                <div className="muted" style={{ fontSize: 10.5 }}>{fmtDateTime(a.created_at)}</div>
              </div>
            )) : <div className="muted" style={{ fontSize: 12 }}>No recent activity logged yet.</div>}
          </div>
        </div>
      </div>
    </div>
  );
}
