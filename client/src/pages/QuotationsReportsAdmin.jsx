import React, { useEffect, useState } from 'react';
import { Plus, ArrowRightCircle, Download, Printer, Shield, Save, Trash2 } from 'lucide-react';
import { api, rs, fmtDate, fmtDateTime, exportToExcel } from '../lib/api';
import { DataTable, Modal, Badge, statusTone, useToast, KpiCard } from '../components/UI';

// --- QUOTATIONS ---
export function QuotationsPage() {
  const toast = useToast();
  const [rows, setRows] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [products, setProducts] = useState([]);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ customer_id: '', valid_until: '', discount: 0, tax_rate: 0, terms: 'Prices valid for 14 days.' });
  const [items, setItems] = useState([{ product_id: '', qty: 1, price: 0, unit_name: 'pcs' }]);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    try { const [q, c, p] = await Promise.all([api('quotations'), api('customers'), api('products')]); setRows(q); setCustomers(c); setProducts(p); }
    catch (e) { toast.error(e.message); } finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []);

  const total = Math.max(0, items.reduce((s, i) => s + (Number(i.qty) || 0) * (Number(i.price) || 0), 0) - (Number(form.discount) || 0));

  const save = async e => {
    e.preventDefault();
    try {
      const r = await api('quotations', 'POST', { ...form, items });
      toast.success(`Quotation ${r.quotation_no} created`);
      setOpen(false); setItems([{ product_id: '', qty: 1, price: 0, unit_name: 'pcs' }]); load();
    } catch (err) { toast.error(err.message); }
  };

  const convert = async r => {
    try { const res = await api(`quotations/${r.id}/convert`, 'POST'); toast.success(`Converted to Invoice ${res.invoice_no}!`); load(); }
    catch (e) { toast.error(e.message); }
  };

  return (
    <div>
      <div className="page-header">
        <div><h1>Quotations</h1><p>Prepare customer estimates and convert accepted quotes directly into invoices</p></div>
        <button className="btn btn-primary btn-sm" onClick={() => setOpen(true)}><Plus size={14} /> New Quotation</button>
      </div>
      <div className="card">
        <DataTable loading={loading} rows={rows} columns={[
          { label: 'Quote No', render: r => <span className="mono fw-bold">{r.quotation_no}</span> },
          { label: 'Customer', key: 'customer_name' },
          { label: 'Valid Until', render: r => fmtDate(r.valid_until) },
          { label: 'Total', align: 'right', render: r => <strong>{rs(r.total)}</strong> },
          { label: 'Status', render: r => <Badge tone={statusTone(r.status)}>{r.status}</Badge> },
          { label: 'Actions', render: r => r.status !== 'converted' && (
            <button className="btn btn-xs btn-success" onClick={() => convert(r)}><ArrowRightCircle size={13} /> Convert to Invoice</button>
          )},
        ]} />
      </div>
      <Modal open={open} onClose={() => setOpen(false)} title="Create Quotation" size="lg" footer={
        <><button className="btn" onClick={() => setOpen(false)}>Cancel</button><button className="btn btn-primary" form="qt-form">Save Quotation ({rs(total)})</button></>
      }>
        <form id="qt-form" onSubmit={save}>
          <div className="form-grid-3 mb-3">
            <div className="field"><label>Customer</label>
              <select value={form.customer_id} onChange={e => setForm({ ...form, customer_id: e.target.value })}>
                <option value="">Walk-in</option>
                {customers.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            <div className="field"><label>Valid Until</label><input type="date" value={form.valid_until} onChange={e => setForm({ ...form, valid_until: e.target.value })} /></div>
            <div className="field"><label>Discount (LKR)</label><input type="number" min="0" step="0.01" value={form.discount} onChange={e => setForm({ ...form, discount: e.target.value })} /></div>
          </div>
          {items.map((it, idx) => (
            <div key={idx} className="flex gap-2 mb-2 items-center">
              <select required style={{ flex: 2 }} value={it.product_id} onChange={e => {
                const p = products.find(x => String(x.id) === e.target.value);
                setItems(arr => arr.map((x, i) => i === idx ? { ...x, product_id: e.target.value, price: p?.price || 0, unit_name: p?.unit || 'pcs' } : x));
              }}>
                <option value="">Select product...</option>
                {products.map(p => <option key={p.id} value={p.id}>{p.name} ({rs(p.price)})</option>)}
              </select>
              <input required type="number" step="0.01" min="0.01" style={{ width: 90 }} value={it.qty} onChange={e => setItems(arr => arr.map((x, i) => i === idx ? { ...x, qty: e.target.value } : x))} />
              <input required type="number" step="0.01" min="0" style={{ width: 120 }} value={it.price} onChange={e => setItems(arr => arr.map((x, i) => i === idx ? { ...x, price: e.target.value } : x))} />
              {items.length > 1 && <button type="button" className="btn btn-xs btn-danger" onClick={() => setItems(arr => arr.filter((_, i) => i !== idx))}><Trash2 size={13} /></button>}
            </div>
          ))}
          <button type="button" className="btn btn-sm mt-2" onClick={() => setItems(arr => [...arr, { product_id: '', qty: 1, price: 0, unit_name: 'pcs' }])}><Plus size={14} /> Add Line</button>
          <div className="field mt-3"><label>Terms &amp; Conditions</label><textarea rows={2} value={form.terms} onChange={e => setForm({ ...form, terms: e.target.value })} /></div>
        </form>
      </Modal>
    </div>
  );
}

// --- REPORTS ---
const REPORT_LIST = [
  ['sales_summary', 'Sales Summary'], ['profit_loss', 'Profit & Loss (P&L)'], ['sales_by_product', 'Sales by Product'],
  ['sales_by_category', 'Sales by Category'], ['sales_by_employee', 'Sales by Employee'], ['sales_by_customer', 'Sales by Customer'],
  ['payment_methods', 'Payment Methods'], ['purchases', 'Purchase History'], ['inventory', 'Inventory Valuation'],
  ['low_stock', 'Low Stock Report'], ['expenses', 'Expense Report'], ['customer_outstanding', 'Customer Outstanding'], ['supplier_outstanding', 'Supplier Outstanding'],
];

export function ReportsPage() {
  const toast = useToast();
  const [type, setType] = useState('sales_summary');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [data, setData] = useState({ rows: [], summary: null });
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ type, ...(from ? { from } : {}), ...(to ? { to } : {}) }).toString();
      setData(await api(`reports?${qs}`));
    } catch (e) { toast.error(e.message); } finally { setLoading(false); }
  };
  useEffect(() => { load(); }, [type]);

  const cols = data.rows?.[0] ? Object.keys(data.rows[0]).map(k => ({ label: k.replace(/_/g, ' '), key: k, align: typeof data.rows[0][k] === 'number' ? 'right' : 'left' })) : [];

  return (
    <div>
      <div className="page-header">
        <div><h1>Enterprise Reporting Center</h1><p>Sales, inventory, purchasing &amp; true P&amp;L analytics with Excel &amp; print exports</p></div>
        <div className="flex gap-2 wrap">
          <input type="date" value={from} onChange={e => setFrom(e.target.value)} />
          <input type="date" value={to} onChange={e => setTo(e.target.value)} />
          <button className="btn btn-sm btn-primary" onClick={load}>Filter</button>
          <button className="btn btn-sm" onClick={() => exportToExcel(data.rows, type)}><Download size={14} /> Excel</button>
          <button className="btn btn-sm" onClick={() => window.print()}><Printer size={14} /> Print</button>
        </div>
      </div>

      <div className="flex gap-2 wrap mb-3 no-print">
        {REPORT_LIST.map(([k, lbl]) => (
          <button key={k} className={`btn btn-xs ${type === k ? 'btn-primary' : ''}`} onClick={() => setType(k)}>{lbl}</button>
        ))}
      </div>

      {data.summary && (
        <div className="grid-4 mb-3">
          <KpiCard label="Net Sales" value={rs(data.summary.net_sales)} />
          <KpiCard label="COGS" value={rs(data.summary.cogs)} />
          <KpiCard label="Gross Profit" value={rs(data.summary.gross_profit)} />
          <KpiCard label="Net Profit" value={rs(data.summary.net_profit)} color={data.summary.net_profit >= 0 ? 'var(--success)' : 'var(--danger)'} />
        </div>
      )}

      <div className="card print-area">
        <DataTable loading={loading} rows={data.rows || []} columns={cols} />
      </div>
    </div>
  );
}

// --- USERS & RBAC ---
export function UsersPage() {
  const toast = useToast();
  const [users, setUsers] = useState([]);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: '', username: '', password: '', role: 'cashier', email: '', phone: '' });
  const [loading, setLoading] = useState(true);

  const load = async () => { setLoading(true); try { setUsers(await api('users')); } catch (e) { toast.error(e.message); } finally { setLoading(false); } };
  useEffect(() => { load(); }, []);

  const save = async e => {
    e.preventDefault();
    try { await api('users', 'POST', form); toast.success('User created'); setOpen(false); setForm({ name: '', username: '', password: '', role: 'cashier', email: '', phone: '' }); load(); }
    catch (err) { toast.error(err.message); }
  };

  return (
    <div>
      <div className="page-header">
        <div><h1>User &amp; Role Management</h1><p>Manage Administrator, Manager, Cashier and Storekeeper accounts</p></div>
        <button className="btn btn-primary btn-sm" onClick={() => setOpen(true)}><Plus size={14} /> Add User</button>
      </div>
      <div className="card">
        <DataTable loading={loading} rows={users} columns={[
          { label: 'Name', render: r => <strong>{r.name}</strong> },
          { label: 'Username', render: r => <span className="mono">{r.username}</span> },
          { label: 'Role', render: r => <Badge tone="primary">{r.role}</Badge> },
          { label: 'Email', key: 'email' },
          { label: 'Last Login', render: r => fmtDateTime(r.last_login_at) },
          { label: 'Status', render: r => <Badge tone={statusTone(r.status)}>{r.status}</Badge> },
        ]} />
      </div>
      <Modal open={open} onClose={() => setOpen(false)} title="Create Staff Account" footer={
        <><button className="btn" onClick={() => setOpen(false)}>Cancel</button><button className="btn btn-primary" form="usr-form">Create User</button></>
      }>
        <form id="usr-form" onSubmit={save} className="form-grid">
          <div className="field"><label>Full Name *</label><input required value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} /></div>
          <div className="field"><label>Username *</label><input required value={form.username} onChange={e => setForm({ ...form, username: e.target.value })} /></div>
          <div className="field"><label>Password (min 6) *</label><input required type="password" minLength={6} value={form.password} onChange={e => setForm({ ...form, password: e.target.value })} /></div>
          <div className="field"><label>Role *</label>
            <select value={form.role} onChange={e => setForm({ ...form, role: e.target.value })}>
              <option value="admin">Administrator</option><option value="manager">Manager</option><option value="cashier">Cashier</option><option value="storekeeper">Storekeeper</option>
            </select>
          </div>
          <div className="field"><label>Email</label><input type="email" value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} /></div>
          <div className="field"><label>Phone</label><input value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })} /></div>
        </form>
      </Modal>
    </div>
  );
}

// --- SETTINGS & AUDIT LOGS ---
export function SettingsPage({ onSettingsUpdated }) {
  const toast = useToast();
  const [tab, setTab] = useState('general');
  const [settings, setSettings] = useState({});
  const [audits, setAudits] = useState([]);
  const [logins, setLogins] = useState([]);

  useEffect(() => {
    api('settings').then(setSettings).catch(() => {});
    api('audit-logs').then(setAudits).catch(() => {});
    api('login-logs').then(setLogins).catch(() => {});
  }, []);

  const save = async e => {
    e.preventDefault();
    try { await api('settings', 'PUT', settings); toast.success('Settings saved'); onSettingsUpdated?.(settings); }
    catch (err) { toast.error(err.message); }
  };

  return (
    <div>
      <div className="page-header"><div><h1>System Settings &amp; Security</h1><p>Business details, LKR currency, invoice formatting, audit logs &amp; login history</p></div></div>
      <div className="card">
        <div className="tabs">
          <button className={`tab-btn ${tab === 'general' ? 'active' : ''}`} onClick={() => setTab('general')}>Business &amp; Invoice</button>
          <button className={`tab-btn ${tab === 'audit' ? 'active' : ''}`} onClick={() => setTab('audit')}>Audit Logs</button>
          <button className={`tab-btn ${tab === 'logins' ? 'active' : ''}`} onClick={() => setTab('logins')}>Login Activity</button>
        </div>

        {tab === 'general' && (
          <form onSubmit={save} className="form-grid">
            {[
              ['business_name', 'Business Name'], ['business_reg_no', 'Business Registration No'],
              ['business_address', 'Address'], ['business_phone', 'Phone'],
              ['business_email', 'Email'], ['invoice_prefix', 'Invoice Prefix'],
              ['currency', 'Currency Code (LKR)'], ['timezone', 'Timezone (Asia/Colombo)'],
              ['default_tax_rate', 'Default Tax Rate (%)'], ['receipt_width', 'Default Receipt Width (58mm/80mm/A4)'],
            ].map(([k, lbl]) => (
              <div className="field" key={k}><label>{lbl}</label><input value={settings[k] || ''} onChange={e => setSettings({ ...settings, [k]: e.target.value })} /></div>
            ))}
            <div className="field span-2"><label>Receipt Footer Message</label><textarea rows={2} value={settings.receipt_footer || ''} onChange={e => setSettings({ ...settings, receipt_footer: e.target.value })} /></div>
            <div className="span-2"><button className="btn btn-primary"><Save size={14} /> Save Settings</button></div>
          </form>
        )}

        {tab === 'audit' && <DataTable rows={audits} columns={[
          { label: 'Time', render: r => fmtDateTime(r.created_at) },
          { label: 'User', key: 'user_name' },
          { label: 'Module', render: r => <Badge tone="info">{r.module}</Badge> },
          { label: 'Action', key: 'action' },
          { label: 'Details', key: 'details' },
        ]} />}

        {tab === 'logins' && <DataTable rows={logins} columns={[
          { label: 'Time', render: r => fmtDateTime(r.created_at) },
          { label: 'Username', render: r => <span className="mono">{r.username}</span> },
          { label: 'Status', render: r => <Badge tone={statusTone(r.status)}>{r.status}</Badge> },
          { label: 'IP', key: 'ip' },
        ]} />}
      </div>
    </div>
  );
}
