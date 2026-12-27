import React, { useEffect, useState } from 'react';
import { Plus, PackageCheck, XCircle, Trash2 } from 'lucide-react';
import { api, rs, fmtDate } from '../lib/api';
import { DataTable, Modal, Badge, statusTone, useToast, ConfirmDialog } from '../components/UI';

export default function PurchasesPage() {
  const toast = useToast();
  const [rows, setRows] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [cancelTarget, setCancelTarget] = useState(null);
  const [form, setForm] = useState({ supplier_id: '', invoice_no: '', purchase_date: new Date().toISOString().slice(0, 10), status: 'received', payment_method: 'cash', discount: 0, tax: 0, paid: 0, notes: '' });
  const [items, setItems] = useState([{ product_id: '', qty: 1, unit_cost: 0 }]);

  const load = async () => {
    setLoading(true);
    try {
      const [pu, s, p] = await Promise.all([api('purchases'), api('suppliers'), api('products')]);
      setRows(pu); setSuppliers(s); setProducts(p);
    } catch (e) { toast.error(e.message); } finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []);

  const subtotal = items.reduce((s, i) => s + (Number(i.qty) || 0) * (Number(i.unit_cost) || 0), 0);
  const total = Math.max(0, subtotal - (Number(form.discount) || 0) + (Number(form.tax) || 0));

  const save = async e => {
    e.preventDefault();
    try {
      const r = await api('purchases', 'POST', { ...form, items });
      toast.success(`Purchase ${r.purchase_no} created!`);
      setOpen(false);
      setItems([{ product_id: '', qty: 1, unit_cost: 0 }]);
      load();
    } catch (err) { toast.error(err.message); }
  };

  const receive = async r => {
    try { await api(`purchases/${r.id}/receive`, 'POST'); toast.success(`Goods received for ${r.purchase_no}`); load(); } catch (e) { toast.error(e.message); }
  };

  return (
    <div>
      <div className="page-header">
        <div><h1>Purchase Management</h1><p>Purchase Orders → Goods Received (GRN) → Invoices → Supplier Payments</p></div>
        <button className="btn btn-primary btn-sm" onClick={() => setOpen(true)}><Plus size={14} /> New Purchase</button>
      </div>
      <div className="card">
        <DataTable loading={loading} rows={rows} columns={[
          { label: 'PO No', render: r => <span className="mono fw-bold">{r.purchase_no}</span> },
          { label: 'Supplier Invoice', key: 'invoice_no' },
          { label: 'Supplier', key: 'supplier_name' },
          { label: 'Date', render: r => fmtDate(r.purchase_date || r.created_at) },
          { label: 'Total', align: 'right', render: r => <strong>{rs(r.total)}</strong> },
          { label: 'Paid', align: 'right', render: r => rs(r.paid) },
          { label: 'Status', render: r => <Badge tone={statusTone(r.status)}>{r.status}</Badge> },
          { label: 'Payment', render: r => <Badge tone={statusTone(r.payment_status)}>{r.payment_status}</Badge> },
          { label: 'Actions', render: r => (
            <div className="flex gap-2">
              {r.status === 'ordered' && <button className="btn btn-xs btn-success" onClick={() => receive(r)}><PackageCheck size={13} /> Receive</button>}
              {r.status !== 'cancelled' && <button className="btn btn-xs btn-danger" onClick={() => setCancelTarget(r)}><XCircle size={13} /></button>}
            </div>
          )},
        ]} />
      </div>

      <Modal open={open} onClose={() => setOpen(false)} title="Create Purchase Order / GRN" size="lg" footer={
        <><button className="btn" onClick={() => setOpen(false)}>Cancel</button><button className="btn btn-primary" form="po-form">Save Purchase ({rs(total)})</button></>
      }>
        <form id="po-form" onSubmit={save}>
          <div className="form-grid-3 mb-3">
            <div className="field"><label>Supplier *</label>
              <select required value={form.supplier_id} onChange={e => setForm({ ...form, supplier_id: e.target.value })}>
                <option value="">Select supplier...</option>
                {suppliers.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </div>
            <div className="field"><label>Supplier Invoice #</label><input value={form.invoice_no} onChange={e => setForm({ ...form, invoice_no: e.target.value })} /></div>
            <div className="field"><label>Date</label><input type="date" value={form.purchase_date} onChange={e => setForm({ ...form, purchase_date: e.target.value })} /></div>
            <div className="field"><label>Workflow Status</label>
              <select value={form.status} onChange={e => setForm({ ...form, status: e.target.value })}>
                <option value="received">Received (Add Stock Immediately)</option>
                <option value="ordered">Ordered (Pending GRN)</option>
              </select>
            </div>
            <div className="field"><label>Paid Now (LKR)</label><input type="number" min="0" step="0.01" value={form.paid} onChange={e => setForm({ ...form, paid: e.target.value })} /></div>
            <div className="field"><label>Payment Method</label>
              <select value={form.payment_method} onChange={e => setForm({ ...form, payment_method: e.target.value })}>
                <option value="cash">Cash</option><option value="bank_transfer">Bank Transfer</option><option value="cheque">Cheque</option>
              </select>
            </div>
          </div>

          <h4 style={{ margin: '10px 0 8px' }}>Line Items</h4>
          {items.map((it, idx) => (
            <div key={idx} className="flex gap-2 mb-2 items-center">
              <select required style={{ flex: 2 }} value={it.product_id} onChange={e => {
                const prod = products.find(p => String(p.id) === e.target.value);
                setItems(arr => arr.map((x, i) => i === idx ? { ...x, product_id: e.target.value, unit_cost: prod?.cost || 0 } : x));
              }}>
                <option value="">Select product...</option>
                {products.map(p => <option key={p.id} value={p.id}>{p.name} ({p.sku})</option>)}
              </select>
              <input required type="number" step="0.01" min="0.01" placeholder="Qty" style={{ width: 90 }} value={it.qty} onChange={e => setItems(arr => arr.map((x, i) => i === idx ? { ...x, qty: e.target.value } : x))} />
              <input required type="number" step="0.01" min="0" placeholder="Unit Cost" style={{ width: 120 }} value={it.unit_cost} onChange={e => setItems(arr => arr.map((x, i) => i === idx ? { ...x, unit_cost: e.target.value } : x))} />
              <span className="fw-bold" style={{ width: 110, textAlign: 'right' }}>{rs((Number(it.qty) || 0) * (Number(it.unit_cost) || 0))}</span>
              {items.length > 1 && <button type="button" className="btn btn-xs btn-danger" onClick={() => setItems(arr => arr.filter((_, i) => i !== idx))}><Trash2 size={13} /></button>}
            </div>
          ))}
          <button type="button" className="btn btn-sm mt-2" onClick={() => setItems(arr => [...arr, { product_id: '', qty: 1, unit_cost: 0 }])}><Plus size={14} /> Add Product Line</button>

          <div className="form-grid-3 mt-4">
            <div className="field"><label>Discount</label><input type="number" min="0" step="0.01" value={form.discount} onChange={e => setForm({ ...form, discount: e.target.value })} /></div>
            <div className="field"><label>Tax</label><input type="number" min="0" step="0.01" value={form.tax} onChange={e => setForm({ ...form, tax: e.target.value })} /></div>
            <div className="field"><label>Grand Total</label><div style={{ fontSize: 20, fontWeight: 800, color: 'var(--primary)', paddingTop: 4 }}>{rs(total)}</div></div>
          </div>
        </form>
      </Modal>

      <ConfirmDialog open={!!cancelTarget} danger title="Cancel Purchase" message={`Cancel ${cancelTarget?.purchase_no}? Received stock will be reversed safely.`} onConfirm={async () => {
        try { await api(`purchases/${cancelTarget.id}/cancel`, 'POST'); toast.success('Purchase cancelled'); setCancelTarget(null); load(); } catch (e) { toast.error(e.message); setCancelTarget(null); }
      }} onCancel={() => setCancelTarget(null)} />
    </div>
  );
}
