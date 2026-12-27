import React, { useEffect, useState } from 'react';
import { Plus, Edit2, FileText } from 'lucide-react';
import { api, rs, fmtDateTime } from '../lib/api';
import { DataTable, Modal, Badge, statusTone, useToast } from '../components/UI';

function PartyManager({ kind }) {
  const isCust = kind === 'customers';
  const toast = useToast();
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [edit, setEdit] = useState(null);
  const [form, setForm] = useState({});
  const [ledger, setLedger] = useState(null);

  const load = async () => { setLoading(true); try { setRows(await api(kind)); } catch (e) { toast.error(e.message); } finally { setLoading(false); } };
  useEffect(() => { load(); }, [kind]);

  const save = async e => {
    e.preventDefault();
    try {
      await api(edit ? `${kind}/${edit.id}` : kind, edit ? 'PUT' : 'POST', form);
      toast.success(edit ? 'Updated successfully' : 'Created successfully');
      setOpen(false); load();
    } catch (err) { toast.error(err.message); }
  };

  const viewLedger = async r => {
    try { setLedger(await api(`${kind}/${r.id}/ledger`)); } catch (e) { toast.error(e.message); }
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>{isCust ? 'Customers' : 'Suppliers'}</h1>
          <p>{isCust ? 'Retail & wholesale customers, credit limits, statements & ledgers' : 'Supplier directory, payables, purchase history & ledgers'}</p>
        </div>
        <button className="btn btn-primary btn-sm" onClick={() => { setEdit(null); setForm({ customer_type: 'retail', credit_limit: 0, opening_balance: 0, status: 'active' }); setOpen(true); }}>
          <Plus size={14} /> Add {isCust ? 'Customer' : 'Supplier'}
        </button>
      </div>
      <div className="card">
        <DataTable loading={loading} rows={rows} columns={[
          { label: 'Code', render: r => <span className="mono">{r.code}</span> },
          { label: 'Name', render: r => <div><strong>{r.name}</strong><div className="muted" style={{ fontSize: 11 }}>{r.business_name || r.company_name || ''}</div></div> },
          { label: 'Phone', key: 'phone' },
          ...(isCust ? [{ label: 'Type', render: r => <Badge tone={r.customer_type === 'wholesale' ? 'primary' : 'neutral'}>{r.customer_type}</Badge> }] : []),
          { label: isCust ? 'Total Sales' : 'Total Purchases', align: 'right', render: r => rs(isCust ? r.total_sales : r.total_purchases) },
          { label: 'Outstanding Due', align: 'right', render: r => <span className={r.outstanding_balance > 0 ? 'text-danger fw-bold' : 'text-success'}>{rs(r.outstanding_balance)}</span> },
          { label: 'Status', render: r => <Badge tone={statusTone(r.status)}>{r.status}</Badge> },
          { label: 'Actions', render: r => (
            <div className="flex gap-2">
              <button className="btn btn-xs" title="Ledger / Statement" onClick={() => viewLedger(r)}><FileText size={13} /> Ledger</button>
              <button className="btn btn-xs" onClick={() => { setEdit(r); setForm({ ...r }); setOpen(true); }}><Edit2 size={13} /></button>
            </div>
          )},
        ]} />
      </div>

      <Modal open={open} onClose={() => setOpen(false)} title={edit ? `Edit ${edit.name}` : `Add ${isCust ? 'Customer' : 'Supplier'}`} footer={
        <><button className="btn" onClick={() => setOpen(false)}>Cancel</button><button className="btn btn-primary" form="party-form">Save</button></>
      }>
        <form id="party-form" onSubmit={save} className="form-grid">
          <div className="field"><label>Name *</label><input required value={form.name || ''} onChange={e => setForm({ ...form, name: e.target.value })} /></div>
          <div className="field"><label>{isCust ? 'Business Name' : 'Company Name'}</label><input value={form[isCust ? 'business_name' : 'company_name'] || ''} onChange={e => setForm({ ...form, [isCust ? 'business_name' : 'company_name']: e.target.value })} /></div>
          <div className="field"><label>Phone</label><input value={form.phone || ''} onChange={e => setForm({ ...form, phone: e.target.value })} /></div>
          <div className="field"><label>Email</label><input type="email" value={form.email || ''} onChange={e => setForm({ ...form, email: e.target.value })} /></div>
          <div className="field span-2"><label>Address</label><input value={form.address || ''} onChange={e => setForm({ ...form, address: e.target.value })} /></div>
          {isCust && <>
            <div className="field"><label>Customer Type</label>
              <select value={form.customer_type || 'retail'} onChange={e => setForm({ ...form, customer_type: e.target.value })}>
                <option value="retail">Retail</option><option value="wholesale">Wholesale</option>
              </select>
            </div>
            <div className="field"><label>Credit Limit (LKR)</label><input type="number" min="0" step="0.01" value={form.credit_limit ?? 0} onChange={e => setForm({ ...form, credit_limit: e.target.value })} /></div>
          </>}
          <div className="field"><label>Opening Balance (LKR)</label><input type="number" step="0.01" value={form.opening_balance ?? 0} onChange={e => setForm({ ...form, opening_balance: e.target.value })} /></div>
          <div className="field"><label>Status</label>
            <select value={form.status || 'active'} onChange={e => setForm({ ...form, status: e.target.value })}>
              <option value="active">Active</option><option value="inactive">Inactive</option>
            </select>
          </div>
        </form>
      </Modal>

      <Modal open={!!ledger} onClose={() => setLedger(null)} title={`Account Ledger — ${ledger?.customer?.name || ledger?.supplier?.name}`} size="lg">
        {ledger && (
          <div>
            <h4 style={{ marginTop: 0 }}>{isCust ? 'Invoices' : 'Purchase Orders / Invoices'}</h4>
            <div className="table-wrap mb-4">
              <table>
                <thead><tr><th>Ref No</th><th>Date</th><th className="text-right">Total</th><th className="text-right">Paid</th><th className="text-right">Due</th><th>Status</th></tr></thead>
                <tbody>
                  {(ledger.sales || ledger.purchases || []).map(x => (
                    <tr key={x.id}>
                      <td className="mono fw-bold">{x.invoice_no || x.purchase_no}</td>
                      <td>{fmtDateTime(x.created_at)}</td>
                      <td className="text-right">{rs(x.total)}</td>
                      <td className="text-right text-success">{rs(x.paid)}</td>
                      <td className="text-right text-danger fw-bold">{rs(x.due)}</td>
                      <td><Badge tone={statusTone(x.payment_status)}>{x.payment_status}</Badge></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <h4>Payment History</h4>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Payment No</th><th>Date</th><th>Method</th><th className="text-right">Amount</th></tr></thead>
                <tbody>
                  {(ledger.payments || []).map(p => (
                    <tr key={p.id}>
                      <td className="mono">{p.payment_no}</td>
                      <td>{fmtDateTime(p.created_at)}</td>
                      <td><Badge tone="info">{p.method}</Badge></td>
                      <td className="text-right fw-bold">{rs(p.amount)}</td>
                    </tr>
                  ))}
                  {!(ledger.payments || []).length && <tr><td colSpan={4} className="text-center muted">No payments recorded yet</td></tr>}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

export const CustomersPage = () => <PartyManager kind="customers" />;
export const SuppliersPage = () => <PartyManager kind="suppliers" />;
