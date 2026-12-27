import React, { useEffect, useState, useRef } from 'react';
import {
  Search, Barcode, ShoppingCart, Trash2, PauseCircle, PlayCircle,
  CreditCard, Banknote, Building2, Plus, CheckCircle2, Printer
} from 'lucide-react';
import { api, rs } from '../lib/api';
import { useToast, Modal, ReceiptModal, Badge } from '../components/UI';

export default function POSPage({ user, settings }) {
  const toast = useToast();
  const searchRef = useRef(null);
  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [holds, setHolds] = useState([]);
  const [q, setQ] = useState('');
  const [catId, setCatId] = useState('');
  const [cart, setCart] = useState([]);
  const [customerId, setCustomerId] = useState('');
  const [billDiscount, setBillDiscount] = useState('');
  const [taxRate, setTaxRate] = useState(settings.default_tax_rate || 0);
  const [busy, setBusy] = useState(false);

  // Split payment modal
  const [payOpen, setPayOpen] = useState(false);
  const [payments, setPayments] = useState([{ method: 'cash', amount: '' }]);
  const [receiptSale, setReceiptSale] = useState(null);
  const [holdOpen, setHoldOpen] = useState(false);

  const canEditPrice = user?.role === 'admin' || user?.role === 'manager' || user?.permissions?.includes('edit_price_pos');

  const loadAll = async () => {
    try {
      const [p, c, cu, h] = await Promise.all([
        api('products?status=active'),
        api('categories'),
        api('customers'),
        api('sales?status=hold'),
      ]);
      setProducts(p);
      setCategories(c);
      setCustomers(cu);
      setHolds(h);
    } catch (e) {
      toast.error(e.message);
    }
  };

  useEffect(() => { loadAll(); }, []);

  const addToCart = p => {
    if (p.stock <= 0) return toast.warning(`${p.name} is out of stock`);
    setCart(prev => {
      const idx = prev.findIndex(i => i.product_id === p.id && i.unit_name === p.unit);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], qty: Number(next[idx].qty) + 1 };
        return next;
      }
      return [...prev, {
        key: `${p.id}-${Date.now()}`,
        product_id: p.id,
        name: p.name,
        sku: p.sku,
        unit_name: p.unit,
        unit_id: p.unit_id || null,
        conversion_factor: 1,
        price: Number(p.price),
        stock: Number(p.stock),
        conversions: p.conversions || [],
        qty: 1,
        discount: 0,
      }];
    });
  };

  const handleScanEnter = e => {
    if (e.key !== 'Enter' || !q.trim()) return;
    const term = q.trim().toLowerCase();
    const match = products.find(p => p.sku.toLowerCase() === term || (p.barcode || '').toLowerCase() === term);
    if (match) {
      addToCart(match);
      setQ('');
    }
  };

  const updateLine = (key, patch) => setCart(c => c.map(it => it.key === key ? { ...it, ...patch } : it));
  const changeUnit = (item, unitVal) => {
    if (unitVal === 'base') {
      const p = products.find(x => x.id === item.product_id);
      updateLine(item.key, { unit_name: p.unit, unit_id: p.unit_id || null, conversion_factor: 1, price: Number(p.price) });
    } else {
      const cv = item.conversions.find(x => String(x.id) === String(unitVal));
      if (cv) {
        updateLine(item.key, {
          unit_name: cv.unit_short || cv.unit_name,
          unit_id: cv.unit_id,
          conversion_factor: Number(cv.conversion_to_base),
          price: Number(cv.selling_price) || (Number(products.find(x => x.id === item.product_id)?.price || 0) * Number(cv.conversion_to_base)),
        });
      }
    }
  };

  const subtotal = cart.reduce((s, i) => s + Number(i.price) * Number(i.qty), 0);
  const lineDisc = cart.reduce((s, i) => s + (Number(i.discount) || 0), 0);
  const bDisc = Number(billDiscount) || 0;
  const taxable = Math.max(0, subtotal - lineDisc - bDisc);
  const taxAmt = Math.round(taxable * (Number(taxRate) || 0) / 100 * 100) / 100;
  const grandTotal = Math.round((taxable + taxAmt) * 100) / 100;

  const openCheckout = () => {
    if (!cart.length) return toast.warning('Add at least one item to the cart');
    setPayments([{ method: 'cash', amount: String(grandTotal) }]);
    setPayOpen(true);
  };

  const totalTendered = payments.reduce((s, p) => s + (p.method === 'credit' ? 0 : Number(p.amount) || 0), 0);
  const creditAmt = payments.reduce((s, p) => s + (p.method === 'credit' ? Number(p.amount) || 0 : 0), 0);
  const changeAmt = Math.max(0, totalTendered - grandTotal);

  const completeSale = async (isHold = false) => {
    if (!cart.length) return;
    if (!isHold && totalTendered + creditAmt < grandTotal && !customerId) {
      return toast.error('Select a customer for credit or partial payment.');
    }
    setBusy(true);
    try {
      const payload = {
        customer_id: customerId || null,
        discount: bDisc,
        tax_rate: Number(taxRate) || 0,
        is_hold: isHold,
        hold_name: isHold ? `Hold ${new Date().toLocaleTimeString()}` : '',
        items: cart.map(i => ({
          product_id: i.product_id,
          unit_id: i.unit_id,
          unit_name: i.unit_name,
          conversion_factor: i.conversion_factor,
          qty: Number(i.qty),
          price: Number(i.price),
          discount: Number(i.discount) || 0,
        })),
        payments: isHold ? [] : payments.map(p => ({ method: p.method, amount: Number(p.amount) || 0 })),
      };
      const res = await api('sales', 'POST', payload);
      if (isHold) {
        toast.info(`Sale parked as ${res.invoice_no}`);
      } else {
        toast.success(`Sale ${res.invoice_no} completed!`);
        const cust = customers.find(c => String(c.id) === String(customerId));
        setReceiptSale({
          ...res,
          customer_name: cust?.name || 'Walk-in Customer',
          cashier_name: user?.name,
          change_amount: res.balance,
        });
      }
      setCart([]); setBillDiscount(''); setCustomerId(''); setPayOpen(false);
      loadAll();
      searchRef.current?.focus();
    } catch (e) {
      toast.error(e.message);
    } finally {
      setBusy(false);
    }
  };

  const resumeHold = async h => {
    try {
      const detail = await api(`sales/${h.id}`);
      setCart(detail.items.map(it => ({
        key: `${it.product_id}-${Math.random()}`,
        product_id: it.product_id,
        name: it.product_name,
        sku: it.sku,
        unit_name: it.unit_name || it.base_unit,
        unit_id: it.unit_id,
        conversion_factor: Number(it.conversion_factor) || 1,
        price: Number(it.price),
        qty: Number(it.qty),
        discount: Number(it.discount) || 0,
        conversions: products.find(p => p.id === it.product_id)?.conversions || [],
      })));
      setCustomerId(detail.customer_id || '');
      await api(`sales/${h.id}/hold`, 'DELETE');
      setHoldOpen(false);
      toast.info(`Resumed ${h.invoice_no}`);
      loadAll();
    } catch (e) {
      toast.error(e.message);
    }
  };

  const filtered = products.filter(p => {
    if (catId && String(p.category_id) !== String(catId)) return false;
    if (!q.trim()) return true;
    const term = q.toLowerCase();
    return p.name.toLowerCase().includes(term) || p.sku.toLowerCase().includes(term) || (p.barcode || '').toLowerCase().includes(term);
  });

  return (
    <div className="pos-grid">
      {/* Left: Product Picker */}
      <div className="pos-panel">
        <div style={{ padding: 12, borderBottom: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div className="flex gap-2">
            <div style={{ position: 'relative', flex: 1 }}>
              <Barcode size={16} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--primary)' }} />
              <input
                ref={searchRef}
                autoFocus
                placeholder="Search product name, SKU or scan barcode (Enter)..."
                value={q}
                onChange={e => setQ(e.target.value)}
                onKeyDown={handleScanEnter}
                style={{ width: '100%', paddingLeft: 36, fontWeight: 500 }}
              />
            </div>
            <button className="btn" onClick={() => setHoldOpen(true)}>
              <PlayCircle size={15} /> Holds ({holds.length})
            </button>
          </div>
          <div className="flex gap-2" style={{ overflowX: 'auto', paddingBottom: 2 }}>
            <button className={`btn btn-xs ${catId === '' ? 'btn-primary' : ''}`} onClick={() => setCatId('')}>All</button>
            {categories.map(c => (
              <button key={c.id} className={`btn btn-xs ${String(catId) === String(c.id) ? 'btn-primary' : ''}`} onClick={() => setCatId(c.id)}>{c.name}</button>
            ))}
          </div>
        </div>

        <div className="pos-products">
          {filtered.map(p => (
            <button key={p.id} className="pos-tile" disabled={p.stock <= 0} onClick={() => addToCart(p)}>
              <div className="meta"><span className="mono">{p.sku}</span><span>{p.brand_name || ''}</span></div>
              <div className="name">{p.name}</div>
              <div className="price">{rs(p.price)}</div>
              <div className="meta">
                <span className={p.stock <= p.reorder_level ? 'text-danger fw-bold' : ''}>{p.stock} {p.unit}</span>
                {p.conversions?.length > 0 && <Badge tone="info">+{p.conversions.length} unit</Badge>}
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* Right: Cart & Checkout */}
      <div className="pos-panel">
        <div style={{ padding: '10px 14px', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'var(--navy)', color: '#fff' }}>
          <div className="flex items-center gap-2"><ShoppingCart size={16} /> <strong>Active Bill ({cart.length})</strong></div>
          <button className="btn btn-xs" style={{ background: 'rgba(255,255,255,0.12)', color: '#fff', border: 0 }} onClick={() => setCart([])} disabled={!cart.length}>Clear</button>
        </div>

        <div style={{ padding: 10, borderBottom: '1px solid var(--border)' }}>
          <select className="w-full" value={customerId} onChange={e => setCustomerId(e.target.value)}>
            <option value="">Walk-in Customer</option>
            {customers.map(c => (
              <option key={c.id} value={c.id}>{c.name} ({c.customer_type}) {c.outstanding_balance > 0 ? `— Due ${rs(c.outstanding_balance)}` : ''}</option>
            ))}
          </select>
        </div>

        <div style={{ flex: 1, overflowY: 'auto', padding: 10 }}>
          {!cart.length ? (
            <div style={{ textAlign: 'center', padding: '50px 16px', color: 'var(--text-muted)' }}>
              <ShoppingCart size={32} style={{ opacity: 0.3, marginBottom: 8 }} />
              <div>Scan a barcode or tap a product to start billing</div>
            </div>
          ) : cart.map(it => (
            <div key={it.key} style={{ padding: 10, border: '1px solid var(--border)', borderRadius: 8, marginBottom: 8, background: 'var(--surface-2)' }}>
              <div className="flex justify-between items-center mb-2">
                <strong style={{ fontSize: 12.5 }}>{it.name}</strong>
                <button className="btn btn-xs" style={{ color: 'var(--danger)', border: 0, background: 'transparent' }} onClick={() => setCart(c => c.filter(x => x.key !== it.key))}>
                  <Trash2 size={14} />
                </button>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '72px 86px 1fr 70px', gap: 6, alignItems: 'center' }}>
                <input type="number" min="0.01" step="0.01" value={it.qty} onChange={e => updateLine(it.key, { qty: e.target.value })} placeholder="Qty" />
                {it.conversions?.length > 0 ? (
                  <select value={it.conversion_factor === 1 ? 'base' : (it.conversions.find(cv => cv.unit_id === it.unit_id)?.id || 'base')} onChange={e => changeUnit(it, e.target.value)}>
                    <option value="base">{products.find(p => p.id === it.product_id)?.unit || it.unit_name}</option>
                    {it.conversions.map(cv => <option key={cv.id} value={cv.id}>{cv.unit_short || cv.unit_name} (×{cv.conversion_to_base})</option>)}
                  </select>
                ) : <span className="muted" style={{ fontSize: 12, textAlign: 'center' }}>{it.unit_name}</span>}
                <input type="number" min="0" step="0.01" value={it.price} disabled={!canEditPrice} onChange={e => updateLine(it.key, { price: e.target.value })} title={canEditPrice ? 'Unit Price' : 'Price editing requires permission'} />
                <input type="number" min="0" step="0.01" value={it.discount} onChange={e => updateLine(it.key, { discount: e.target.value })} placeholder="Disc" title="Line discount" />
              </div>
              <div className="flex justify-between mt-2" style={{ fontSize: 11.5 }}>
                <span className="muted">Deducts {Number(it.qty) * Number(it.conversion_factor)} base units</span>
                <strong>{rs(Number(it.price) * Number(it.qty) - (Number(it.discount) || 0))}</strong>
              </div>
            </div>
          ))}
        </div>

        <div style={{ padding: 12, borderTop: '1px solid var(--border)', background: 'var(--surface-2)' }}>
          <div className="grid-2 mb-2" style={{ gap: 8 }}>
            <div className="field"><label>Bill Discount (LKR)</label><input type="number" min="0" step="0.01" value={billDiscount} onChange={e => setBillDiscount(e.target.value)} placeholder="0.00" /></div>
            <div className="field"><label>Tax Rate (%)</label><input type="number" min="0" step="0.1" value={taxRate} onChange={e => setTaxRate(e.target.value)} placeholder="0" /></div>
          </div>
          <div style={{ fontSize: 12.5, display: 'flex', justifyContent: 'space-between' }}><span>Subtotal</span><span>{rs(subtotal)}</span></div>
          {(lineDisc + bDisc) > 0 && <div style={{ fontSize: 12.5, display: 'flex', justifyContent: 'space-between', color: 'var(--danger)' }}><span>Discounts</span><span>-{rs(lineDisc + bDisc)}</span></div>}
          {taxAmt > 0 && <div style={{ fontSize: 12.5, display: 'flex', justifyContent: 'space-between' }}><span>Tax</span><span>{rs(taxAmt)}</span></div>}
          <div style={{ fontSize: 22, fontWeight: 800, display: 'flex', justifyContent: 'space-between', margin: '8px 0 10px', color: 'var(--primary)' }}>
            <span>TOTAL</span><span>{rs(grandTotal)}</span>
          </div>
          <div className="grid-2" style={{ gap: 8 }}>
            <button className="btn" disabled={!cart.length || busy} onClick={() => completeSale(true)}><PauseCircle size={15} /> Hold Sale</button>
            <button className="btn btn-success" disabled={!cart.length || busy} onClick={openCheckout} style={{ padding: '10px 14px', fontSize: 14 }}>
              <CheckCircle2 size={16} /> Pay Now
            </button>
          </div>
        </div>
      </div>

      {/* Split Payment Modal */}
      <Modal open={payOpen} onClose={() => setPayOpen(false)} title={`Checkout — ${rs(grandTotal)}`} footer={
        <>
          <button className="btn" onClick={() => setPayOpen(false)}>Cancel</button>
          <button className="btn btn-success" disabled={busy} onClick={() => completeSale(false)}>
            <Printer size={15} /> {busy ? 'Processing...' : 'Complete & Print Receipt'}
          </button>
        </>
      }>
        <div className="mb-3" style={{ padding: 12, borderRadius: 8, background: 'var(--primary-soft)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span className="fw-bold">Amount Payable</span>
          <span style={{ fontSize: 24, fontWeight: 800, color: 'var(--primary)' }}>{rs(grandTotal)}</span>
        </div>

        {payments.map((pm, idx) => (
          <div key={idx} className="flex gap-2 mb-2 items-center">
            <select value={pm.method} onChange={e => setPayments(arr => arr.map((x, i) => i === idx ? { ...x, method: e.target.value } : x))} style={{ width: 160 }}>
              <option value="cash">Cash</option>
              <option value="card">Card</option>
              <option value="bank_transfer">Bank Transfer</option>
              <option value="credit">Credit (Customer Due)</option>
            </select>
            <input type="number" min="0" step="0.01" style={{ flex: 1 }} placeholder="Amount" value={pm.amount} onChange={e => setPayments(arr => arr.map((x, i) => i === idx ? { ...x, amount: e.target.value } : x))} />
            {payments.length > 1 && <button className="btn btn-sm btn-danger" onClick={() => setPayments(arr => arr.filter((_, i) => i !== idx))}><Trash2 size={13} /></button>}
          </div>
        ))}
        <button className="btn btn-sm mt-2" onClick={() => setPayments(arr => [...arr, { method: 'card', amount: '' }])}>
          <Plus size={14} /> Add Split Payment Method
        </button>

        <div className="mt-4" style={{ borderTop: '1px solid var(--border)', paddingTop: 12, fontSize: 13.5 }}>
          <div className="flex justify-between"><span>Total Paid:</span><strong className="text-success">{rs(totalTendered)}</strong></div>
          {creditAmt > 0 && <div className="flex justify-between"><span>Credit Balance:</span><strong className="text-warning">{rs(creditAmt)}</strong></div>}
          <div className="flex justify-between mt-2" style={{ fontSize: 18, fontWeight: 800 }}>
            <span>Change to Return:</span><span className="text-primary">{rs(changeAmt)}</span>
          </div>
        </div>
      </Modal>

      {/* Held Sales Modal */}
      <Modal open={holdOpen} onClose={() => setHoldOpen(false)} title="Held / Parked Sales">
        {!holds.length ? <p className="muted">No parked sales right now.</p> : (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Ref</th><th>Customer</th><th className="text-right">Total</th><th>Action</th></tr></thead>
              <tbody>
                {holds.map(h => (
                  <tr key={h.id}>
                    <td className="mono fw-bold">{h.invoice_no}</td>
                    <td>{h.customer_name}</td>
                    <td className="text-right">{rs(h.total)}</td>
                    <td><button className="btn btn-xs btn-primary" onClick={() => resumeHold(h)}>Resume</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Modal>

      <ReceiptModal open={!!receiptSale} onClose={() => setReceiptSale(null)} sale={receiptSale} settings={settings} />
    </div>
  );
}
