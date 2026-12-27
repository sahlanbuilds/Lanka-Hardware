import React, { createContext, useContext, useState, useCallback } from 'react';
import { X, CheckCircle2, AlertCircle, AlertTriangle, Info, Printer, Inbox, Search, ChevronLeft, ChevronRight } from 'lucide-react';
import { rs, fmtDateTime } from '../lib/api';

const ToastCtx = createContext(null);

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const push = useCallback((msg, type = 'info') => {
    const id = Date.now() + Math.random();
    setToasts(t => [...t, { id, msg, type }]);
    setTimeout(() => setToasts(t => t.filter(x => x.id !== id)), 3600);
  }, []);
  const toast = {
    success: m => push(m, 'success'),
    error: m => push(m, 'error'),
    warning: m => push(m, 'warning'),
    info: m => push(m, 'info'),
  };
  return (
    <ToastCtx.Provider value={toast}>
      {children}
      <div className="toast-container no-print">
        {toasts.map(t => (
          <div key={t.id} className={`toast ${t.type}`}>
            {t.type === 'success' && <CheckCircle2 size={16} />}
            {t.type === 'error' && <AlertCircle size={16} />}
            {t.type === 'warning' && <AlertTriangle size={16} />}
            {t.type === 'info' && <Info size={16} />}
            <span style={{ flex: 1 }}>{t.msg}</span>
            <X size={14} style={{ cursor: 'pointer', opacity: 0.7 }} onClick={() => setToasts(x => x.filter(i => i.id !== t.id))} />
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}
export const useToast = () => useContext(ToastCtx);

export function Modal({ open, onClose, title, size = '', footer, children }) {
  if (!open) return null;
  return (
    <div className="modal-backdrop" onClick={e => e.target === e.currentTarget && onClose?.()}>
      <div className={`modal ${size ? `modal-${size}` : ''}`}>
        <div className="modal-head">
          <h3>{title}</h3>
          <button className="icon-btn" onClick={onClose} aria-label="Close"><X size={16} /></button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

export function ConfirmDialog({ open, title = 'Confirm Action', message, confirmText = 'Confirm', danger = false, onConfirm, onCancel }) {
  return (
    <Modal open={open} onClose={onCancel} title={title} size="sm" footer={
      <>
        <button className="btn" onClick={onCancel}>Cancel</button>
        <button className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`} onClick={onConfirm}>{confirmText}</button>
      </>
    }>
      <p style={{ margin: 0, lineHeight: 1.6 }}>{message}</p>
    </Modal>
  );
}

export function Badge({ tone = 'neutral', children }) {
  return <span className={`badge badge-${tone}`}>{children}</span>;
}

export function statusTone(st) {
  const s = String(st || '').toLowerCase();
  if (['active', 'completed', 'paid', 'received', 'accepted', 'converted', 'open', 'success'].includes(s)) return 'success';
  if (['cancelled', 'unpaid', 'rejected', 'expired', 'out', 'failed', 'inactive', 'damaged'].includes(s)) return 'danger';
  if (['partial', 'pending', 'ordered', 'hold', 'draft', 'low'].includes(s)) return 'warning';
  if (['sent', 'invoiced'].includes(s)) return 'info';
  return 'neutral';
}

export function KpiCard({ label, value, sub, icon: Icon, color = 'var(--primary)', bg = 'var(--primary-soft)' }) {
  return (
    <div className="kpi-card">
      <div>
        <div className="kpi-label">{label}</div>
        <div className="kpi-value">{value}</div>
        {sub && <div className="kpi-sub">{sub}</div>}
      </div>
      {Icon && <div className="kpi-icon" style={{ background: bg, color }}><Icon size={19} /></div>}
    </div>
  );
}

export function EmptyState({ title = 'No records found', subtitle = 'Try adjusting your search or add a new record.' }) {
  return (
    <div style={{ textAlign: 'center', padding: '42px 20px', color: 'var(--text-muted)' }}>
      <Inbox size={36} style={{ opacity: 0.4, marginBottom: 8 }} />
      <div style={{ fontWeight: 700, color: 'var(--text)', fontSize: 14 }}>{title}</div>
      <div style={{ fontSize: 12.5, marginTop: 4 }}>{subtitle}</div>
    </div>
  );
}

export function TableSkeleton({ rows = 5, cols = 6 }) {
  return (
    <div className="table-wrap">
      <table>
        <tbody>
          {Array.from({ length: rows }).map((_, r) => (
            <tr key={r}>
              {Array.from({ length: cols }).map((__, c) => (
                <td key={c}><div className="skeleton" style={{ height: 14, width: c === 0 ? '70%' : '55%' }} /></td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function DataTable({ columns, rows, loading, searchable = true, pageSize = 15, emptyTitle }) {
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const filtered = searchable && q.trim()
    ? rows.filter(r => Object.values(r).some(v => String(v ?? '').toLowerCase().includes(q.toLowerCase())))
    : rows;
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const curPage = Math.min(page, totalPages);
  const slice = filtered.slice((curPage - 1) * pageSize, curPage * pageSize);

  if (loading) return <TableSkeleton cols={columns.length} />;

  return (
    <div>
      {searchable && (
        <div className="flex items-center justify-between mb-3 gap-2 wrap">
          <div style={{ position: 'relative', width: 260 }}>
            <Search size={14} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
            <input
              placeholder="Search table..."
              value={q}
              onChange={e => { setQ(e.target.value); setPage(1); }}
              style={{ width: '100%', paddingLeft: 32 }}
            />
          </div>
          <span className="muted" style={{ fontSize: 12 }}>{filtered.length} record{filtered.length === 1 ? '' : 's'}</span>
        </div>
      )}
      {!slice.length ? <EmptyState title={emptyTitle} /> : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>{columns.map((c, i) => <th key={i} className={c.align === 'right' ? 'text-right' : ''}>{c.label}</th>)}</tr>
            </thead>
            <tbody>
              {slice.map((row, idx) => (
                <tr key={row.id ?? idx}>
                  {columns.map((c, i) => (
                    <td key={i} className={c.align === 'right' ? 'text-right' : ''}>
                      {c.render ? c.render(row) : (row[c.key] ?? '-')}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {totalPages > 1 && (
        <div className="flex items-center justify-between mt-3">
          <span className="muted" style={{ fontSize: 12 }}>Page {curPage} of {totalPages}</span>
          <div className="flex gap-2">
            <button className="btn btn-sm" disabled={curPage <= 1} onClick={() => setPage(p => p - 1)}><ChevronLeft size={14} /> Prev</button>
            <button className="btn btn-sm" disabled={curPage >= totalPages} onClick={() => setPage(p => p + 1)}>Next <ChevronRight size={14} /></button>
          </div>
        </div>
      )}
    </div>
  );
}

export function ReceiptModal({ open, onClose, sale, settings = {} }) {
  const [format, setFormat] = useState(settings.receipt_width || '80mm');
  if (!open || !sale) return null;
  const items = sale.items || [];
  const maxW = format === '58mm' ? 230 : format === '80mm' ? 310 : 760;

  return (
    <Modal open={open} onClose={onClose} title={`Invoice / Receipt — ${sale.invoice_no}`} size={format === 'A4' ? 'lg' : ''} footer={
      <>
        <div className="flex gap-2" style={{ marginRight: 'auto' }}>
          {['58mm', '80mm', 'A4'].map(f => (
            <button key={f} className={`btn btn-sm ${format === f ? 'btn-primary' : ''}`} onClick={() => setFormat(f)}>{f}</button>
          ))}
        </div>
        <button className="btn" onClick={onClose}>Close</button>
        <button className="btn btn-primary" onClick={() => window.print()}><Printer size={14} /> Print</button>
      </>
    }>
      <div className="print-area" style={{ maxWidth: maxW, margin: '0 auto', background: '#fff', color: '#000', padding: 16, border: '1px solid #ddd', fontFamily: format === 'A4' ? 'Inter, sans-serif' : 'JetBrains Mono, monospace', fontSize: format === '58mm' ? 10.5 : format === '80mm' ? 11.5 : 13 }}>
        <div style={{ textAlign: format === 'A4' ? 'left' : 'center', borderBottom: '1px dashed #333', paddingBottom: 10, marginBottom: 10 }}>
          <div style={{ fontWeight: 800, fontSize: format === 'A4' ? 20 : 14 }}>{settings.business_name || 'Lanka Industrial Hardware (Pvt) Ltd'}</div>
          <div>{settings.business_address || 'Colombo 03, Sri Lanka'}</div>
          <div>Tel: {settings.business_phone || '+94 11 234 5678'}</div>
          {settings.business_reg_no && <div>Reg: {settings.business_reg_no}</div>}
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6, marginBottom: 10, fontSize: '0.95em' }}>
          <div>
            <div><strong>Invoice:</strong> {sale.invoice_no}</div>
            <div><strong>Date:</strong> {fmtDateTime(sale.created_at || new Date())}</div>
          </div>
          <div style={{ textAlign: format === 'A4' ? 'right' : 'left' }}>
            <div><strong>Customer:</strong> {sale.customer_name || 'Walk-in'}</div>
            <div><strong>Cashier:</strong> {sale.cashier_name || 'Staff'}</div>
          </div>
        </div>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.95em', background: '#fff', color: '#000' }}>
          <thead>
            <tr style={{ borderTop: '1px solid #333', borderBottom: '1px solid #333' }}>
              <th style={{ padding: '4px 2px', background: '#fff', color: '#000' }}>Item</th>
              <th style={{ padding: '4px 2px', textAlign: 'right', background: '#fff', color: '#000' }}>Qty</th>
              <th style={{ padding: '4px 2px', textAlign: 'right', background: '#fff', color: '#000' }}>Price</th>
              <th style={{ padding: '4px 2px', textAlign: 'right', background: '#fff', color: '#000' }}>Total</th>
            </tr>
          </thead>
          <tbody>
            {items.map((it, i) => (
              <tr key={i}>
                <td style={{ padding: '4px 2px', borderBottom: '1px dotted #ccc' }}>{it.product_name || it.name}</td>
                <td style={{ padding: '4px 2px', textAlign: 'right', borderBottom: '1px dotted #ccc' }}>{it.qty} {it.unit_name || ''}</td>
                <td style={{ padding: '4px 2px', textAlign: 'right', borderBottom: '1px dotted #ccc' }}>{Number(it.price).toFixed(2)}</td>
                <td style={{ padding: '4px 2px', textAlign: 'right', borderBottom: '1px dotted #ccc' }}>{Number(it.line_total ?? (it.qty * it.price)).toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div style={{ borderTop: '1px dashed #333', marginTop: 8, paddingTop: 8, textAlign: 'right' }}>
          <div>Subtotal: {rs(sale.subtotal ?? sale.total)}</div>
          {Number(sale.discount) > 0 && <div>Discount: -{rs(sale.discount)}</div>}
          {Number(sale.tax) > 0 && <div>Tax: {rs(sale.tax)}</div>}
          <div style={{ fontSize: '1.25em', fontWeight: 800, marginTop: 4 }}>TOTAL: {rs(sale.total)}</div>
          <div>Paid: {rs(sale.paid)}</div>
          {Number(sale.change_amount ?? sale.balance) > 0 && <div>Change: {rs(sale.change_amount ?? sale.balance)}</div>}
          {Number(sale.total) - Number(sale.paid) > 0 && <div style={{ fontWeight: 700 }}>Balance Due: {rs(Number(sale.total) - Number(sale.paid))}</div>}
        </div>
        <div style={{ textAlign: 'center', marginTop: 14, borderTop: '1px dashed #333', paddingTop: 8, fontSize: '0.9em' }}>
          {settings.receipt_footer || 'Thank you for your business!'}
        </div>
      </div>
    </Modal>
  );
}
