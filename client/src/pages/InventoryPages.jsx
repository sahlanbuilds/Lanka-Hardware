import React, { useEffect, useState } from 'react';
import { Package, AlertTriangle, PackageX, Layers, Plus, Download } from 'lucide-react';
import { api, rs, fmtDateTime, exportToExcel } from '../lib/api';
import { KpiCard, DataTable, Badge, statusTone, Modal, useToast } from '../components/UI';

export function InventoryPage() {
  const toast = useToast();
  const [tab, setTab] = useState('stock');
  const [filter, setFilter] = useState('');
  const [data, setData] = useState({ summary: {}, items: [] });
  const [movements, setMovements] = useState([]);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    try {
      const [inv, mv] = await Promise.all([
        api(`inventory${filter ? `?filter=${filter}` : ''}`),
        api('stock-movements'),
      ]);
      setData(inv); setMovements(mv);
    } catch (e) { toast.error(e.message); } finally { setLoading(false); }
  };
  useEffect(() => { load(); }, [filter]);

  const s = data.summary || {};

  return (
    <div>
      <div className="page-header">
        <div><h1>Inventory &amp; Stock Ledger</h1><p>Real-time stock valuation, reorder alerts and immutable movement audit trail</p></div>
        <button className="btn btn-sm" onClick={() => exportToExcel(tab === 'stock' ? data.items : movements, tab === 'stock' ? 'inventory' : 'stock-movements')}><Download size={14} /> Export Excel</button>
      </div>

      <div className="grid-4 mb-4">
        <KpiCard label="Total SKUs" value={s.total_products || 0} icon={Package} />
        <KpiCard label="Cost Valuation" value={rs(s.total_value)} sub={`Retail: ${rs(s.retail_value)}`} icon={Layers} color="#059669" bg="var(--success-soft)" />
        <KpiCard label="Low Stock" value={s.low_stock || 0} icon={AlertTriangle} color="#d97706" bg="var(--warning-soft)" />
        <KpiCard label="Out of Stock" value={s.out_of_stock || 0} icon={PackageX} color="#dc2626" bg="var(--danger-soft)" />
      </div>

      <div className="card">
        <div className="flex justify-between items-center wrap gap-2 mb-3">
          <div className="tabs" style={{ marginBottom: 0 }}>
            <button className={`tab-btn ${tab === 'stock' ? 'active' : ''}`} onClick={() => setTab('stock')}>Current Stock</button>
            <button className={`tab-btn ${tab === 'movements' ? 'active' : ''}`} onClick={() => setTab('movements')}>Stock Movements Ledger</button>
          </div>
          {tab === 'stock' && (
            <div className="flex gap-2">
              {[['', 'All'], ['low', 'Low Stock'], ['out', 'Out of Stock'], ['damaged', 'Damaged']].map(([v, l]) => (
                <button key={v} className={`btn btn-xs ${filter === v ? 'btn-primary' : ''}`} onClick={() => setFilter(v)}>{l}</button>
              ))}
            </div>
          )}
        </div>

        {tab === 'stock' ? (
          <DataTable loading={loading} rows={data.items || []} columns={[
            { label: 'SKU', render: r => <span className="mono">{r.sku}</span> },
            { label: 'Product', render: r => <strong>{r.name}</strong> },
            { label: 'Category', key: 'category_name' },
            { label: 'Stock', align: 'right', render: r => <span className={r.stock <= 0 ? 'text-danger fw-bold' : r.stock <= r.reorder_level ? 'text-warning fw-bold' : 'fw-bold'}>{r.stock} {r.unit}</span> },
            { label: 'Damaged', align: 'right', render: r => r.damaged_stock > 0 ? <span className="text-danger">{r.damaged_stock}</span> : '0' },
            { label: 'Reorder', align: 'right', key: 'reorder_level' },
            { label: 'Stock Value', align: 'right', render: r => rs(r.stock_value) },
            { label: 'Status', render: r => <Badge tone={r.stock <= 0 ? 'danger' : r.stock <= r.reorder_level ? 'warning' : 'success'}>{r.stock <= 0 ? 'Out' : r.stock <= r.reorder_level ? 'Low' : 'Healthy'}</Badge> },
          ]} />
        ) : (
          <DataTable loading={loading} rows={movements} columns={[
            { label: 'Date', render: r => fmtDateTime(r.created_at) },
            { label: 'Ref No', render: r => <span className="mono fw-bold">{r.ref_no}</span> },
            { label: 'Product', key: 'product_name' },
            { label: 'Type', render: r => <Badge tone={r.movement_qty >= 0 ? 'success' : 'warning'}>{r.movement_type}</Badge> },
            { label: 'Prev', align: 'right', key: 'prev_qty' },
            { label: 'Movement', align: 'right', render: r => <span className={r.movement_qty >= 0 ? 'text-success fw-bold' : 'text-danger fw-bold'}>{r.movement_qty > 0 ? '+' : ''}{r.movement_qty}</span> },
            { label: 'New', align: 'right', render: r => <strong>{r.new_qty}</strong> },
            { label: 'Reason', key: 'reason' },
            { label: 'By', key: 'user_name' },
          ]} />
        )}
      </div>
    </div>
  );
}

export function StockAdjustmentsPage() {
  const toast = useToast();
  const [rows, setRows] = useState([]);
  const [products, setProducts] = useState([]);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ product_id: '', adjustment_type: 'adjustment_in', qty: '', reason: '', notes: '' });
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    try {
      const [a, p] = await Promise.all([api('stock-adjustments'), api('products')]);
      setRows(a); setProducts(p);
    } catch (e) { toast.error(e.message); } finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []);

  const submit = async e => {
    e.preventDefault();
    try {
      const r = await api('stock-adjustments', 'POST', { ...form, qty: Number(form.qty) });
      toast.success(`Adjustment ${r.ref_no} recorded!`);
      setOpen(false);
      setForm({ product_id: '', adjustment_type: 'adjustment_in', qty: '', reason: '', notes: '' });
      load();
    } catch (err) { toast.error(err.message); }
  };

  return (
    <div>
      <div className="page-header">
        <div><h1>Stock Adjustments</h1><p>Record damaged stock, expired stock, transfers or physical count corrections</p></div>
        <button className="btn btn-primary btn-sm" onClick={() => setOpen(true)}><Plus size={14} /> New Adjustment</button>
      </div>
      <div className="card">
        <DataTable loading={loading} rows={rows} columns={[
          { label: 'Ref No', render: r => <span className="mono fw-bold">{r.ref_no}</span> },
          { label: 'Date', render: r => fmtDateTime(r.created_at) },
          { label: 'Product', key: 'product_name' },
          { label: 'Type', render: r => <Badge tone={statusTone(r.adjustment_type === 'damaged' ? 'damaged' : r.adjustment_type === 'adjustment_in' ? 'active' : 'pending')}>{r.adjustment_type}</Badge> },
          { label: 'Qty', align: 'right', render: r => `${r.qty} ${r.unit}` },
          { label: 'Prev → New', align: 'right', render: r => `${r.prev_qty} → ${r.new_qty}` },
          { label: 'Reason', key: 'reason' },
          { label: 'By', key: 'user_name' },
        ]} />
      </div>
      <Modal open={open} onClose={() => setOpen(false)} title="Record Stock Adjustment" footer={
        <><button className="btn" onClick={() => setOpen(false)}>Cancel</button><button className="btn btn-primary" form="adj-form">Save Adjustment</button></>
      }>
        <form id="adj-form" onSubmit={submit} className="form-grid">
          <div className="field span-2"><label>Product *</label>
            <select required value={form.product_id} onChange={e => setForm({ ...form, product_id: e.target.value })}>
              <option value="">Select product...</option>
              {products.map(p => <option key={p.id} value={p.id}>{p.name} ({p.sku}) — Current: {p.stock} {p.unit}</option>)}
            </select>
          </div>
          <div className="field"><label>Adjustment Type *</label>
            <select value={form.adjustment_type} onChange={e => setForm({ ...form, adjustment_type: e.target.value })}>
              <option value="adjustment_in">Stock In (Count Gain)</option>
              <option value="adjustment_out">Stock Out (Count Loss)</option>
              <option value="damaged">Damaged Stock</option>
              <option value="expired">Expired Stock</option>
              <option value="transfer">Warehouse Transfer Out</option>
              <option value="opening">Opening Stock Correction</option>
            </select>
          </div>
          <div className="field"><label>Quantity *</label><input type="number" step="0.01" min="0.01" required value={form.qty} onChange={e => setForm({ ...form, qty: e.target.value })} /></div>
          <div className="field span-2"><label>Reason *</label><input required value={form.reason} onChange={e => setForm({ ...form, reason: e.target.value })} placeholder="e.g. Water damage in store room" /></div>
          <div className="field span-2"><label>Notes</label><textarea rows={2} value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} /></div>
        </form>
      </Modal>
    </div>
  );
}
