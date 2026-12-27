import React, { useEffect, useState } from 'react';
import { Plus, Edit2, Trash2, Download, Upload, History, Layers, Barcode } from 'lucide-react';
import { api, rs, fmtDateTime, exportToExcel, parseExcelFile } from '../lib/api';
import { DataTable, Modal, ConfirmDialog, Badge, statusTone, useToast } from '../components/UI';

export function ProductsPage() {
  const toast = useToast();
  const [rows, setRows] = useState([]);
  const [cats, setCats] = useState([]);
  const [brands, setBrands] = useState([]);
  const [units, setUnits] = useState([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [edit, setEdit] = useState(null);
  const [form, setForm] = useState({});
  const [imageFile, setImageFile] = useState(null);
  const [delTarget, setDelTarget] = useState(null);
  const [convProd, setConvProd] = useState(null);
  const [convForm, setConvForm] = useState({ unit_id: '', conversion_to_base: '', selling_price: '', wholesale_price: '', barcode: '' });
  const [historyProd, setHistoryProd] = useState(null);
  const [historyRows, setHistoryRows] = useState([]);

  const load = async () => {
    setLoading(true);
    try {
      const [p, c, b, u] = await Promise.all([api('products'), api('categories'), api('brands'), api('units')]);
      setRows(p); setCats(c); setBrands(b); setUnits(u);
    } catch (e) { toast.error(e.message); } finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []);

  const openAdd = () => {
    setEdit(null); setImageFile(null);
    setForm({ sku: '', barcode: '', name: '', category_id: cats[0]?.id || '', brand_id: '', unit: 'pcs', cost: '', price: '', wholesale_price: '', min_selling_price: '', stock: '0', reorder_level: '5', max_stock: '0', description: '', status: 'active' });
    setModalOpen(true);
  };
  const openEdit = r => { setEdit(r); setImageFile(null); setForm({ ...r }); setModalOpen(true); };

  const save = async e => {
    e.preventDefault();
    try {
      const fd = new FormData();
      Object.entries(form).forEach(([k, v]) => { if (v !== null && v !== undefined && k !== 'conversions') fd.append(k, v); });
      if (imageFile) fd.append('image', imageFile);
      await api(edit ? `products/${edit.id}` : 'products', edit ? 'PUT' : 'POST', fd, true);
      toast.success(edit ? 'Product updated' : 'Product created');
      setModalOpen(false);
      load();
    } catch (err) { toast.error(err.message); }
  };

  const confirmDel = async () => {
    try {
      await api(`products/${delTarget.id}`, 'DELETE');
      toast.success('Product deleted');
      setDelTarget(null); load();
    } catch (e) { toast.error(e.message); setDelTarget(null); }
  };

  const addConv = async e => {
    e.preventDefault();
    try {
      await api(`products/${convProd.id}/conversions`, 'POST', convForm);
      toast.success('Unit conversion saved');
      setConvForm({ unit_id: '', conversion_to_base: '', selling_price: '', wholesale_price: '', barcode: '' });
      const updated = await api('products');
      setRows(updated);
      setConvProd(updated.find(x => x.id === convProd.id));
    } catch (err) { toast.error(err.message); }
  };

  const openHistory = async p => {
    setHistoryProd(p);
    try { setHistoryRows(await api(`products/${p.id}/history`)); } catch (e) { toast.error(e.message); }
  };

  const handleImport = async e => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const items = await parseExcelFile(file);
      const r = await api('products/bulk-import', 'POST', { items });
      toast.success(`Imported ${r.imported} products`);
      load();
    } catch (err) { toast.error(err.message); }
    e.target.value = '';
  };

  return (
    <div>
      <div className="page-header">
        <div><h1>Product Catalog</h1><p>Manage SKUs, barcodes, pricing tiers, unit conversions and stock thresholds</p></div>
        <div className="flex gap-2 wrap">
          <label className="btn btn-sm" style={{ cursor: 'pointer' }}><Upload size={14} /> Import Excel<input type="file" accept=".xlsx,.xls,.csv" hidden onChange={handleImport} /></label>
          <button className="btn btn-sm" onClick={() => exportToExcel(rows.map(({ conversions, ...rest }) => rest), 'products')}><Download size={14} /> Export Excel</button>
          <button className="btn btn-primary btn-sm" onClick={openAdd}><Plus size={14} /> Add Product</button>
        </div>
      </div>
      <div className="card">
        <DataTable loading={loading} rows={rows} columns={[
          { label: 'Product', render: r => (
            <div className="flex items-center gap-2">
              {r.image_url ? <img src={r.image_url} alt="" style={{ width: 34, height: 34, borderRadius: 6, objectFit: 'cover', border: '1px solid var(--border)' }} /> : <div style={{ width: 34, height: 34, borderRadius: 6, background: 'var(--surface-2)', display: 'grid', placeItems: 'center', fontSize: 10, color: 'var(--text-muted)' }}>IMG</div>}
              <div><div className="fw-bold">{r.name}</div><div className="mono muted" style={{ fontSize: 11 }}>{r.sku} · {r.barcode || 'no barcode'}</div></div>
            </div>
          )},
          { label: 'Category', render: r => r.category_name || '-' },
          { label: 'Brand', render: r => r.brand_name || '-' },
          { label: 'Cost', align: 'right', render: r => rs(r.cost) },
          { label: 'Selling', align: 'right', render: r => <strong>{rs(r.price)}</strong> },
          { label: 'Stock', align: 'right', render: r => <span className={r.stock <= r.reorder_level ? 'text-danger fw-bold' : 'fw-bold'}>{r.stock} {r.unit}</span> },
          { label: 'Status', render: r => <Badge tone={statusTone(r.status)}>{r.status}</Badge> },
          { label: 'Actions', render: r => (
            <div className="flex gap-2">
              <button className="btn btn-xs" title="Unit Conversions" onClick={() => setConvProd(r)}><Layers size={13} /></button>
              <button className="btn btn-xs" title="Stock History" onClick={() => openHistory(r)}><History size={13} /></button>
              <button className="btn btn-xs" title="Edit" onClick={() => openEdit(r)}><Edit2 size={13} /></button>
              <button className="btn btn-xs btn-danger" title="Delete" onClick={() => setDelTarget(r)}><Trash2 size={13} /></button>
            </div>
          )},
        ]} />
      </div>

      {/* Add/Edit Modal */}
      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={edit ? `Edit Product — ${edit.sku}` : 'Add New Product'} size="lg" footer={
        <><button className="btn" onClick={() => setModalOpen(false)}>Cancel</button><button className="btn btn-primary" form="prod-form">Save Product</button></>
      }>
        <form id="prod-form" onSubmit={save} className="form-grid-3">
          <div className="field span-2"><label>Product Name *</label><input required value={form.name || ''} onChange={e => setForm({ ...form, name: e.target.value })} /></div>
          <div className="field"><label>SKU *</label><input required value={form.sku || ''} onChange={e => setForm({ ...form, sku: e.target.value })} /></div>
          <div className="field"><label>Barcode (auto if empty)</label><input value={form.barcode || ''} onChange={e => setForm({ ...form, barcode: e.target.value })} /></div>
          <div className="field"><label>Category *</label>
            <select required value={form.category_id || ''} onChange={e => setForm({ ...form, category_id: e.target.value })}>
              <option value="">Select...</option>
              {cats.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <div className="field"><label>Brand</label>
            <select value={form.brand_id || ''} onChange={e => setForm({ ...form, brand_id: e.target.value })}>
              <option value="">None</option>
              {brands.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </div>
          <div className="field"><label>Main Base Unit *</label><input required value={form.unit || ''} onChange={e => setForm({ ...form, unit: e.target.value })} placeholder="pcs, bag, kg, m, can..." /></div>
          <div className="field"><label>Purchase Cost *</label><input type="number" step="0.01" min="0" required value={form.cost ?? ''} onChange={e => setForm({ ...form, cost: e.target.value })} /></div>
          <div className="field"><label>Selling Price *</label><input type="number" step="0.01" min="0" required value={form.price ?? ''} onChange={e => setForm({ ...form, price: e.target.value })} /></div>
          <div className="field"><label>Wholesale Price</label><input type="number" step="0.01" min="0" value={form.wholesale_price ?? ''} onChange={e => setForm({ ...form, wholesale_price: e.target.value })} /></div>
          <div className="field"><label>Min Selling Price</label><input type="number" step="0.01" min="0" value={form.min_selling_price ?? ''} onChange={e => setForm({ ...form, min_selling_price: e.target.value })} /></div>
          <div className="field"><label>Reorder Level</label><input type="number" step="0.01" min="0" value={form.reorder_level ?? 5} onChange={e => setForm({ ...form, reorder_level: e.target.value })} /></div>
          {!edit && <div className="field"><label>Opening Stock</label><input type="number" step="0.01" min="0" value={form.stock ?? 0} onChange={e => setForm({ ...form, stock: e.target.value })} /></div>}
          <div className="field"><label>Status</label>
            <select value={form.status || 'active'} onChange={e => setForm({ ...form, status: e.target.value })}>
              <option value="active">Active</option><option value="inactive">Inactive</option>
            </select>
          </div>
          <div className="field"><label>Product Image</label><input type="file" accept="image/*" onChange={e => setImageFile(e.target.files?.[0] || null)} /></div>
          <div className="field span-3"><label>Description</label><textarea rows={2} value={form.description || ''} onChange={e => setForm({ ...form, description: e.target.value })} /></div>
        </form>
      </Modal>

      {/* Unit Conversions Modal */}
      <Modal open={!!convProd} onClose={() => setConvProd(null)} title={`Unit Conversions — ${convProd?.name}`} size="lg">
        <p className="muted mt-0">Base unit: <strong>{convProd?.unit}</strong>. Example: If 1 Box = 100 pcs, add Box with conversion factor <strong>100</strong>.</p>
        <form onSubmit={addConv} className="flex gap-2 wrap mb-3">
          <select required value={convForm.unit_id} onChange={e => setConvForm({ ...convForm, unit_id: e.target.value })}>
            <option value="">Select Unit...</option>
            {units.map(u => <option key={u.id} value={u.id}>{u.name} ({u.short_name})</option>)}
          </select>
          <input required type="number" step="0.0001" min="0.0001" placeholder="Factor (e.g. 100)" value={convForm.conversion_to_base} onChange={e => setConvForm({ ...convForm, conversion_to_base: e.target.value })} style={{ width: 150 }} />
          <input type="number" step="0.01" min="0" placeholder="Selling Price" value={convForm.selling_price} onChange={e => setConvForm({ ...convForm, selling_price: e.target.value })} style={{ width: 130 }} />
          <button className="btn btn-primary btn-sm"><Plus size={14} /> Add Unit</button>
        </form>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Unit</th><th>Conversion</th><th className="text-right">Selling Price</th><th></th></tr></thead>
            <tbody>
              {(convProd?.conversions || []).map(cv => (
                <tr key={cv.id}>
                  <td className="fw-bold">{cv.unit_name} ({cv.unit_short})</td>
                  <td>1 {cv.unit_short} = {cv.conversion_to_base} {convProd.unit}</td>
                  <td className="text-right">{rs(cv.selling_price)}</td>
                  <td className="text-right"><button className="btn btn-xs btn-danger" onClick={async () => { await api(`products/${convProd.id}/conversions/${cv.id}`, 'DELETE'); const u = await api('products'); setRows(u); setConvProd(u.find(x => x.id === convProd.id)); }}>Remove</button></td>
                </tr>
              ))}
              {!(convProd?.conversions || []).length && <tr><td colSpan={4} className="text-center muted">No alternate units configured</td></tr>}
            </tbody>
          </table>
        </div>
      </Modal>

      {/* Stock History Modal */}
      <Modal open={!!historyProd} onClose={() => setHistoryProd(null)} title={`Stock History — ${historyProd?.name}`} size="lg">
        <div className="table-wrap">
          <table>
            <thead><tr><th>Date</th><th>Ref No</th><th>Type</th><th className="text-right">Prev</th><th className="text-right">Change</th><th className="text-right">New</th><th>Employee</th></tr></thead>
            <tbody>
              {historyRows.map(h => (
                <tr key={h.id}>
                  <td>{fmtDateTime(h.created_at)}</td>
                  <td className="mono">{h.ref_no}</td>
                  <td><Badge tone={h.movement_qty >= 0 ? 'success' : 'warning'}>{h.movement_type}</Badge></td>
                  <td className="text-right">{h.prev_qty}</td>
                  <td className={`text-right fw-bold ${h.movement_qty >= 0 ? 'text-success' : 'text-danger'}`}>{h.movement_qty > 0 ? '+' : ''}{h.movement_qty}</td>
                  <td className="text-right fw-bold">{h.new_qty}</td>
                  <td>{h.user_name || '-'}</td>
                </tr>
              ))}
              {!historyRows.length && <tr><td colSpan={7} className="text-center muted">No stock movements yet</td></tr>}
            </tbody>
          </table>
        </div>
      </Modal>

      <ConfirmDialog open={!!delTarget} danger title="Delete Product" message={`Delete "${delTarget?.name}"? Products with transaction history cannot be deleted.`} onConfirm={confirmDel} onCancel={() => setDelTarget(null)} />
    </div>
  );
}

function SimpleCrudPage({ title, subtitle, endpoint, fields }) {
  const toast = useToast();
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [edit, setEdit] = useState(null);
  const [form, setForm] = useState({});
  const [del, setDel] = useState(null);

  const load = async () => { setLoading(true); try { setRows(await api(endpoint)); } catch (e) { toast.error(e.message); } finally { setLoading(false); } };
  useEffect(() => { load(); }, [endpoint]);

  const save = async e => {
    e.preventDefault();
    try {
      await api(edit ? `${endpoint}/${edit.id}` : endpoint, edit ? 'PUT' : 'POST', form);
      toast.success(edit ? 'Updated successfully' : 'Created successfully');
      setOpen(false); load();
    } catch (err) { toast.error(err.message); }
  };

  return (
    <div>
      <div className="page-header">
        <div><h1>{title}</h1><p>{subtitle}</p></div>
        <button className="btn btn-primary btn-sm" onClick={() => { setEdit(null); setForm({ status: 'active', conversion_factor: 1 }); setOpen(true); }}><Plus size={14} /> Add New</button>
      </div>
      <div className="card">
        <DataTable loading={loading} rows={rows} columns={[
          ...fields.map(f => ({ label: f.label, key: f.key, render: f.render })),
          { label: 'Actions', render: r => (
            <div className="flex gap-2">
              <button className="btn btn-xs" onClick={() => { setEdit(r); setForm({ ...r }); setOpen(true); }}><Edit2 size={13} /></button>
              <button className="btn btn-xs btn-danger" onClick={() => setDel(r)}><Trash2 size={13} /></button>
            </div>
          )},
        ]} />
      </div>
      <Modal open={open} onClose={() => setOpen(false)} title={edit ? `Edit ${title}` : `Add ${title}`} size="sm" footer={
        <><button className="btn" onClick={() => setOpen(false)}>Cancel</button><button className="btn btn-primary" form="simple-form">Save</button></>
      }>
        <form id="simple-form" onSubmit={save} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {fields.filter(f => !f.hideForm).map(f => (
            <div className="field" key={f.key}>
              <label>{f.label}</label>
              {f.type === 'select' ? (
                <select value={form[f.key] || ''} onChange={e => setForm({ ...form, [f.key]: e.target.value })}>
                  {f.options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              ) : (
                <input required={f.required} type={f.type || 'text'} step="0.0001" value={form[f.key] ?? ''} onChange={e => setForm({ ...form, [f.key]: e.target.value })} />
              )}
            </div>
          ))}
        </form>
      </Modal>
      <ConfirmDialog open={!!del} danger title="Confirm Delete" message={`Delete "${del?.name}"?`} onConfirm={async () => {
        try { await api(`${endpoint}/${del.id}`, 'DELETE'); toast.success('Deleted'); setDel(null); load(); } catch (e) { toast.error(e.message); setDel(null); }
      }} onCancel={() => setDel(null)} />
    </div>
  );
}

export const CategoriesPage = () => <SimpleCrudPage title="Categories" subtitle="Hardware product categories & hierarchy" endpoint="categories" fields={[
  { key: 'name', label: 'Category Name', required: true },
  { key: 'description', label: 'Description' },
  { key: 'product_count', label: 'Products', hideForm: true },
  { key: 'status', label: 'Status', type: 'select', options: [{ value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }], render: r => <Badge tone={statusTone(r.status)}>{r.status}</Badge> },
]} />;

export const BrandsPage = () => <SimpleCrudPage title="Brands" subtitle="Manufacturer brands stocked in your store" endpoint="brands" fields={[
  { key: 'name', label: 'Brand Name', required: true },
  { key: 'description', label: 'Description' },
  { key: 'product_count', label: 'Products', hideForm: true },
  { key: 'status', label: 'Status', type: 'select', options: [{ value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }], render: r => <Badge tone={statusTone(r.status)}>{r.status}</Badge> },
]} />;

export const UnitsPage = () => <SimpleCrudPage title="Units of Measure" subtitle="Manage bags, kg, metres, rolls, boxes, pieces & conversions" endpoint="units" fields={[
  { key: 'name', label: 'Unit Name', required: true },
  { key: 'short_name', label: 'Short Name', required: true },
  { key: 'conversion_factor', label: 'Default Factor', type: 'number' },
  { key: 'status', label: 'Status', type: 'select', options: [{ value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }], render: r => <Badge tone={statusTone(r.status)}>{r.status}</Badge> },
]} />;
