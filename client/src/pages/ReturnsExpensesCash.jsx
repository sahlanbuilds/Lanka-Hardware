import React, { useEffect, useState } from 'react';
import { Plus, Wallet, Building2, Lock, Unlock, Download } from 'lucide-react';
import { api, rs, fmtDate, fmtDateTime, exportToExcel } from '../lib/api';
import { DataTable, Modal, Badge, statusTone, KpiCard, useToast } from '../components/UI';

// --- SALES RETURNS ---
export function SalesReturnsPage() {
  const toast = useToast();
  const [rows, setRows] = useState([]);
  const [sales, setSales] = useState([]);
  const [open, setOpen] = useState(false);
  const [selectedSale, setSelectedSale] = useState(null);
  const [retItems, setRetItems] = useState([]);
  const [reason, setReason] = useState('');
  const [method, setMethod] = useState('cash');
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    try { const [r, s] = await Promise.all([api('sales-returns'), api('sales?status=completed')]); setRows(r); setSales(s); }
    catch (e) { toast.error(e.message); } finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []);

  const pickSale = async id => {
    if (!id) { setSelectedSale(null); setRetItems([]); return; }
    try {
      const d = await api(`sales/${id}`);
      setSelectedSale(d);
      setRetItems(d.items.map(i => ({ ...i, return_qty: 0, condition_type: 'restock' })));
    } catch (e) { toast.error(e.message); }
  };

  const submit = async e => {
    e.preventDefault();
    const items = retItems.filter(i => Number(i.return_qty) > 0).map(i => ({
      product_id: i.product_id, qty: Number(i.return_qty), condition_type: i.condition_type,
    }));
    if (!items.length) return toast.warning('Enter at least one return quantity');
    try {
      const r = await api('sales-returns', 'POST', { sale_id: selectedSale.id, items, refund_method: method, reason });
      toast.success(`Sales return ${r.return_no} processed (${rs(r.refund_amount)})`);
      setOpen(false); setSelectedSale(null); setRetItems([]); setReason(''); load();
    } catch (err) { toast.error(err.message); }
  };

  return (
    <div>
      <div className="page-header">
        <div><h1>Sales Returns</h1><p>Process customer refunds, exchanges and restock/damaged classification</p></div>
        <button className="btn btn-primary btn-sm" onClick={() => setOpen(true)}><Plus size={14} /> New Sales Return</button>
      </div>
      <div className="card">
        <DataTable loading={loading} rows={rows} columns={[
          { label: 'Return No', render: r => <span className="mono fw-bold">{r.return_no}</span> },
          { label: 'Invoice', render: r => <span className="mono">{r.invoice_no}</span> },
          { label: 'Customer', key: 'customer_name' },
          { label: 'Method', render: r => <Badge tone="info">{r.refund_method}</Badge> },
          { label: 'Refund', align: 'right', render: r => <strong className="text-danger">{rs(r.refund_amount)}</strong> },
          { label: 'Reason', key: 'reason' },
          { label: 'Date', render: r => fmtDateTime(r.created_at) },
        ]} />
      </div>
      <Modal open={open} onClose={() => setOpen(false)} title="Create Sales Return" size="lg" footer={
        <><button className="btn" onClick={() => setOpen(false)}>Cancel</button><button className="btn btn-primary" form="sr-form">Process Return</button></>
      }>
        <form id="sr-form" onSubmit={submit}>
          <div className="form-grid mb-3">
            <div className="field"><label>Select Original Invoice *</label>
              <select required value={selectedSale?.id || ''} onChange={e => pickSale(e.target.value)}>
                <option value="">Choose invoice...</option>
                {sales.map(s => <option key={s.id} value={s.id}>{s.invoice_no} — {s.customer_name} ({rs(s.total)})</option>)}
              </select>
            </div>
            <div className="field"><label>Refund Method</label>
              <select value={method} onChange={e => setMethod(e.target.value)}>
                <option value="cash">Cash</option><option value="card">Card</option><option value="bank_transfer">Bank Transfer</option><option value="credit">Customer Credit</option>
              </select>
            </div>
            <div className="field span-2"><label>Return Reason *</label><input required value={reason} onChange={e => setReason(e.target.value)} placeholder="e.g. Defective item / wrong size" /></div>
          </div>
          {retItems.length > 0 && (
            <div className="table-wrap">
              <table>
                <thead><tr><th>Product</th><th className="text-right">Available</th><th>Return Qty</th><th>Condition</th></tr></thead>
                <tbody>
                  {retItems.map((it, idx) => (
                    <tr key={it.id}>
                      <td>{it.product_name}</td>
                      <td className="text-right">{Number(it.qty) - Number(it.already_returned || 0)}</td>
                      <td><input type="number" min="0" max={Number(it.qty) - Number(it.already_returned || 0)} step="0.01" style={{ width: 90 }} value={it.return_qty} onChange={e => setRetItems(arr => arr.map((x, i) => i === idx ? { ...x, return_qty: e.target.value } : x))} /></td>
                      <td><select value={it.condition_type} onChange={e => setRetItems(arr => arr.map((x, i) => i === idx ? { ...x, condition_type: e.target.value } : x))}><option value="restock">Restock (Sellable)</option><option value="damaged">Damaged</option></select></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </form>
      </Modal>
    </div>
  );
}

// --- PURCHASE RETURNS ---
export function PurchaseReturnsPage() {
  const toast = useToast();
  const [rows, setRows] = useState([]);
  const [purchases, setPurchases] = useState([]);
  const [open, setOpen] = useState(false);
  const [sel, setSel] = useState(null);
  const [retItems, setRetItems] = useState([]);
  const [reason, setReason] = useState('');
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    try { const [r, p] = await Promise.all([api('purchase-returns'), api('purchases?status=received')]); setRows(r); setPurchases(p); }
    catch (e) { toast.error(e.message); } finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []);

  const pickPO = async id => {
    if (!id) { setSel(null); setRetItems([]); return; }
    try { const d = await api(`purchases/${id}`); setSel(d); setRetItems(d.items.map(i => ({ ...i, return_qty: 0 }))); }
    catch (e) { toast.error(e.message); }
  };

  const submit = async e => {
    e.preventDefault();
    const items = retItems.filter(i => Number(i.return_qty) > 0).map(i => ({ product_id: i.product_id, qty: Number(i.return_qty) }));
    if (!items.length) return toast.warning('Enter at least one return quantity');
    try {
      const r = await api('purchase-returns', 'POST', { purchase_id: sel.id, items, reason });
      toast.success(`Purchase return ${r.return_no} recorded!`);
      setOpen(false); setSel(null); setRetItems([]); setReason(''); load();
    } catch (err) { toast.error(err.message); }
  };

  return (
    <div>
      <div className="page-header">
        <div><h1>Purchase Returns</h1><p>Return defective or excess goods to suppliers with stock deduction</p></div>
        <button className="btn btn-primary btn-sm" onClick={() => setOpen(true)}><Plus size={14} /> New Purchase Return</button>
      </div>
      <div className="card">
        <DataTable loading={loading} rows={rows} columns={[
          { label: 'Return No', render: r => <span className="mono fw-bold">{r.return_no}</span> },
          { label: 'PO No', render: r => <span className="mono">{r.purchase_no}</span> },
          { label: 'Supplier', key: 'supplier_name' },
          { label: 'Credit', align: 'right', render: r => <strong>{rs(r.credit_amount)}</strong> },
          { label: 'Reason', key: 'reason' },
          { label: 'Date', render: r => fmtDateTime(r.created_at) },
        ]} />
      </div>
      <Modal open={open} onClose={() => setOpen(false)} title="Create Purchase Return" size="lg" footer={
        <><button className="btn" onClick={() => setOpen(false)}>Cancel</button><button className="btn btn-primary" form="pr-form">Submit Return</button></>
      }>
        <form id="pr-form" onSubmit={submit}>
          <div className="form-grid mb-3">
            <div className="field"><label>Original Purchase *</label>
              <select required value={sel?.id || ''} onChange={e => pickPO(e.target.value)}>
                <option value="">Choose purchase...</option>
                {purchases.map(p => <option key={p.id} value={p.id}>{p.purchase_no} — {p.supplier_name} ({rs(p.total)})</option>)}
              </select>
            </div>
            <div className="field"><label>Reason *</label><input required value={reason} onChange={e => setReason(e.target.value)} /></div>
          </div>
          {retItems.length > 0 && (
            <div className="table-wrap">
              <table>
                <thead><tr><th>Product</th><th className="text-right">Received</th><th>Return Qty</th></tr></thead>
                <tbody>
                  {retItems.map((it, idx) => (
                    <tr key={it.id}>
                      <td>{it.product_name}</td>
                      <td className="text-right">{it.received_qty || it.qty}</td>
                      <td><input type="number" min="0" max={it.received_qty || it.qty} step="0.01" style={{ width: 90 }} value={it.return_qty} onChange={e => setRetItems(arr => arr.map((x, i) => i === idx ? { ...x, return_qty: e.target.value } : x))} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </form>
      </Modal>
    </div>
  );
}

// --- EXPENSES ---
export function ExpensesPage() {
  const toast = useToast();
  const [rows, setRows] = useState([]);
  const [cats, setCats] = useState([]);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ category_id: '', description: '', amount: '', method: 'cash', expense_date: new Date().toISOString().slice(0, 10) });
  const [file, setFile] = useState(null);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    try { const [e, c] = await Promise.all([api('expenses'), api('expense-categories')]); setRows(e); setCats(c); }
    catch (err) { toast.error(err.message); } finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []);

  const totalExp = rows.reduce((s, r) => s + Number(r.amount || 0), 0);

  const save = async e => {
    e.preventDefault();
    try {
      const fd = new FormData();
      Object.entries(form).forEach(([k, v]) => fd.append(k, v));
      if (file) fd.append('receipt', file);
      const r = await api('expenses', 'POST', fd, true);
      toast.success(`Expense ${r.expense_no} recorded`);
      setOpen(false); setFile(null); setForm({ category_id: '', description: '', amount: '', method: 'cash', expense_date: new Date().toISOString().slice(0, 10) }); load();
    } catch (err) { toast.error(err.message); }
  };

  return (
    <div>
      <div className="page-header">
        <div><h1>Expense Management</h1><p>Electricity, water, rent, salaries, transport &amp; maintenance — Total: <strong>{rs(totalExp)}</strong></p></div>
        <div className="flex gap-2">
          <button className="btn btn-sm" onClick={() => exportToExcel(rows, 'expenses')}><Download size={14} /> Export</button>
          <button className="btn btn-primary btn-sm" onClick={() => setOpen(true)}><Plus size={14} /> Record Expense</button>
        </div>
      </div>
      <div className="card">
        <DataTable loading={loading} rows={rows} columns={[
          { label: 'Expense No', render: r => <span className="mono fw-bold">{r.expense_no}</span> },
          { label: 'Date', render: r => fmtDate(r.expense_date) },
          { label: 'Category', render: r => <Badge tone="primary">{r.category_name}</Badge> },
          { label: 'Description', key: 'description' },
          { label: 'Method', render: r => <Badge tone="neutral">{r.method}</Badge> },
          { label: 'Amount', align: 'right', render: r => <strong className="text-danger">{rs(r.amount)}</strong> },
          { label: 'By', key: 'user_name' },
        ]} />
      </div>
      <Modal open={open} onClose={() => setOpen(false)} title="Record Business Expense" footer={
        <><button className="btn" onClick={() => setOpen(false)}>Cancel</button><button className="btn btn-primary" form="exp-form">Save Expense</button></>
      }>
        <form id="exp-form" onSubmit={save} className="form-grid">
          <div className="field"><label>Category *</label>
            <select required value={form.category_id} onChange={e => setForm({ ...form, category_id: e.target.value })}>
              <option value="">Select category...</option>
              {cats.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <div className="field"><label>Amount (LKR) *</label><input type="number" step="0.01" min="0.01" required value={form.amount} onChange={e => setForm({ ...form, amount: e.target.value })} /></div>
          <div className="field span-2"><label>Description *</label><input required value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} /></div>
          <div className="field"><label>Payment Method</label>
            <select value={form.method} onChange={e => setForm({ ...form, method: e.target.value })}>
              <option value="cash">Cash</option><option value="card">Card</option><option value="bank_transfer">Bank Transfer</option><option value="cheque">Cheque</option>
            </select>
          </div>
          <div className="field"><label>Expense Date</label><input type="date" value={form.expense_date} onChange={e => setForm({ ...form, expense_date: e.target.value })} /></div>
          <div className="field span-2"><label>Receipt Attachment (Optional)</label><input type="file" accept="image/*,.pdf" onChange={e => setFile(e.target.files?.[0] || null)} /></div>
        </form>
      </Modal>
    </div>
  );
}

// --- PAYMENTS ---
export function PaymentsPage() {
  const toast = useToast();
  const [rows, setRows] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ payment_type: 'customer_receipt', customer_id: '', supplier_id: '', method: 'cash', amount: '', reference: '', notes: '' });
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    try { const [p, c, s] = await Promise.all([api('payments'), api('customers'), api('suppliers')]); setRows(p); setCustomers(c); setSuppliers(s); }
    catch (e) { toast.error(e.message); } finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []);

  const save = async e => {
    e.preventDefault();
    try {
      const r = await api('payments', 'POST', { ...form, amount: Number(form.amount) });
      toast.success(`Payment ${r.payment_no} recorded!`);
      setOpen(false); load();
    } catch (err) { toast.error(err.message); }
  };

  return (
    <div>
      <div className="page-header">
        <div><h1>Payments Ledger</h1><p>Unified log of customer receipts, supplier payments, refunds and expenses</p></div>
        <button className="btn btn-primary btn-sm" onClick={() => setOpen(true)}><Plus size={14} /> Record Payment</button>
      </div>
      <div className="card">
        <DataTable loading={loading} rows={rows} columns={[
          { label: 'Payment No', render: r => <span className="mono fw-bold">{r.payment_no}</span> },
          { label: 'Date', render: r => fmtDateTime(r.created_at) },
          { label: 'Type', render: r => <Badge tone={['customer_receipt', 'cash_in'].includes(r.payment_type) ? 'success' : 'warning'}>{r.payment_type.replace('_', ' ')}</Badge> },
          { label: 'Party', render: r => r.customer_name || r.supplier_name || '-' },
          { label: 'Method', render: r => <Badge tone="info">{r.method}</Badge> },
          { label: 'Amount', align: 'right', render: r => <strong>{rs(r.amount)}</strong> },
          { label: 'Reference', key: 'reference' },
        ]} />
      </div>
      <Modal open={open} onClose={() => setOpen(false)} title="Record Customer Receipt / Supplier Payment" footer={
        <><button className="btn" onClick={() => setOpen(false)}>Cancel</button><button className="btn btn-primary" form="pay-form">Save Payment</button></>
      }>
        <form id="pay-form" onSubmit={save} className="form-grid">
          <div className="field span-2"><label>Payment Type</label>
            <select value={form.payment_type} onChange={e => setForm({ ...form, payment_type: e.target.value })}>
              <option value="customer_receipt">Customer Receipt (Money In)</option>
              <option value="supplier_payment">Supplier Payment (Money Out)</option>
            </select>
          </div>
          {form.payment_type === 'customer_receipt' ? (
            <div className="field span-2"><label>Customer *</label>
              <select required value={form.customer_id} onChange={e => setForm({ ...form, customer_id: e.target.value })}>
                <option value="">Select customer...</option>
                {customers.map(c => <option key={c.id} value={c.id}>{c.name} — Due: {rs(c.outstanding_balance)}</option>)}
              </select>
            </div>
          ) : (
            <div className="field span-2"><label>Supplier *</label>
              <select required value={form.supplier_id} onChange={e => setForm({ ...form, supplier_id: e.target.value })}>
                <option value="">Select supplier...</option>
                {suppliers.map(s => <option key={s.id} value={s.id}>{s.name} — Due: {rs(s.outstanding_balance)}</option>)}
              </select>
            </div>
          )}
          <div className="field"><label>Method</label>
            <select value={form.method} onChange={e => setForm({ ...form, method: e.target.value })}>
              <option value="cash">Cash</option><option value="card">Card</option><option value="bank_transfer">Bank Transfer</option><option value="cheque">Cheque</option>
            </select>
          </div>
          <div className="field"><label>Amount (LKR) *</label><input type="number" step="0.01" min="0.01" required value={form.amount} onChange={e => setForm({ ...form, amount: e.target.value })} /></div>
          <div className="field span-2"><label>Reference / Cheque #</label><input value={form.reference} onChange={e => setForm({ ...form, reference: e.target.value })} /></div>
        </form>
      </Modal>
    </div>
  );
}

// --- CASH MANAGEMENT ---
export function CashManagementPage() {
  const toast = useToast();
  const [current, setCurrent] = useState(null);
  const [history, setHistory] = useState([]);
  const [banks, setBanks] = useState([]);
  const [openAmt, setOpenAmt] = useState('');
  const [closeAmt, setCloseAmt] = useState('');

  const load = async () => {
    try {
      const [c, h, b] = await Promise.all([api('cash-registers/current'), api('cash-registers'), api('bank-accounts')]);
      setCurrent(c); setHistory(h); setBanks(b);
    } catch (e) { toast.error(e.message); }
  };
  useEffect(() => { load(); }, []);

  const openReg = async () => {
    try { await api('cash-registers/open', 'POST', { opening_balance: Number(openAmt) || 0 }); toast.success('Cash register opened'); setOpenAmt(''); load(); }
    catch (e) { toast.error(e.message); }
  };
  const closeReg = async () => {
    try { const r = await api(`cash-registers/${current.id}/close`, 'POST', { actual_closing: Number(closeAmt) }); toast.success(`Register closed. Diff: ${rs(r.difference)}`); setCloseAmt(''); load(); }
    catch (e) { toast.error(e.message); }
  };

  return (
    <div>
      <div className="page-header"><div><h1>Cash &amp; Bank Management</h1><p>Daily register opening/closing, variance tracking and bank balances</p></div></div>
      <div className="grid-2 mb-4">
        <div className="card">
          <div className="card-header"><h3 className="card-title flex items-center gap-2"><Wallet size={16} /> Active Cash Register</h3><Badge tone={current ? 'success' : 'neutral'}>{current ? 'Open' : 'Closed'}</Badge></div>
          {!current ? (
            <div className="flex gap-2">
              <input type="number" min="0" step="0.01" placeholder="Opening cash float (LKR)" value={openAmt} onChange={e => setOpenAmt(e.target.value)} style={{ flex: 1 }} />
              <button className="btn btn-success" onClick={openReg}><Unlock size={14} /> Open Register</button>
            </div>
          ) : (
            <div>
              <div className="grid-3 mb-3" style={{ gap: 8 }}>
                <div className="card" style={{ padding: 10 }}><div className="muted" style={{ fontSize: 11 }}>Opening</div><strong>{rs(current.opening_balance)}</strong></div>
                <div className="card" style={{ padding: 10 }}><div className="muted" style={{ fontSize: 11 }}>Cash In</div><strong className="text-success">{rs(current.cash_in)}</strong></div>
                <div className="card" style={{ padding: 10 }}><div className="muted" style={{ fontSize: 11 }}>Cash Out</div><strong className="text-danger">{rs(current.cash_out)}</strong></div>
              </div>
              <div className="mb-3" style={{ fontSize: 18, fontWeight: 800 }}>Expected Closing: <span className="text-primary">{rs(current.expected_closing)}</span></div>
              <div className="flex gap-2">
                <input type="number" min="0" step="0.01" placeholder="Counted actual cash (LKR)" value={closeAmt} onChange={e => setCloseAmt(e.target.value)} style={{ flex: 1 }} />
                <button className="btn btn-danger" onClick={closeReg}><Lock size={14} /> Close Register</button>
              </div>
            </div>
          )}
        </div>
        <div className="card">
          <div className="card-header"><h3 className="card-title flex items-center gap-2"><Building2 size={16} /> Bank Accounts</h3></div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Account</th><th>Bank</th><th className="text-right">Balance</th></tr></thead>
              <tbody>
                {banks.map(b => <tr key={b.id}><td><strong>{b.name}</strong><div className="mono muted" style={{ fontSize: 11 }}>{b.account_number}</div></td><td>{b.bank_name}</td><td className="text-right fw-bold">{rs(b.balance)}</td></tr>)}
              </tbody>
            </table>
          </div>
        </div>
      </div>
      <div className="card">
        <div className="card-header"><h3 className="card-title">Register History</h3></div>
        <DataTable rows={history} searchable={false} columns={[
          { label: 'Cashier', key: 'user_name' },
          { label: 'Opened', render: r => fmtDateTime(r.opened_at) },
          { label: 'Opening', align: 'right', render: r => rs(r.opening_balance) },
          { label: 'Expected', align: 'right', render: r => rs(r.expected_closing) },
          { label: 'Actual', align: 'right', render: r => r.actual_closing !== null ? rs(r.actual_closing) : '-' },
          { label: 'Diff', align: 'right', render: r => r.difference !== null ? <span className={r.difference < 0 ? 'text-danger fw-bold' : 'text-success fw-bold'}>{rs(r.difference)}</span> : '-' },
          { label: 'Status', render: r => <Badge tone={statusTone(r.status)}>{r.status}</Badge> },
        ]} />
      </div>
    </div>
  );
}
