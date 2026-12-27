import React, { useState } from 'react';
import { Hammer, ShieldCheck, BarChart3, Boxes, ArrowRight } from 'lucide-react';
import { api, setToken } from '../lib/api';
import { useToast } from '../components/UI';

export default function LoginPage({ onLogin }) {
  const toast = useToast();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async e => {
    e.preventDefault();
    setBusy(true);
    try {
      const d = await api('login', 'POST', { username, password });
      setToken(d.token);
      toast.success(`Welcome back, ${d.user.name}`);
      onLogin(d.user);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  const fill = (u, p) => { setUsername(u); setPassword(p); };

  return (
    <div className="login-page">
      <div className="login-hero">
        <div className="flex items-center gap-3">
          <div className="brand-mark" style={{ width: 42, height: 42 }}><Hammer size={22} /></div>
          <div>
            <div style={{ fontSize: 19, fontWeight: 800, letterSpacing: '-0.02em' }}>Lanka Hardware ERP</div>
            <div style={{ fontSize: 12, opacity: 0.7 }}>Industrial POS & Inventory Suite</div>
          </div>
        </div>
        <div style={{ maxWidth: 460 }}>
          <h1 style={{ fontSize: 38, lineHeight: 1.15, margin: '0 0 16px', letterSpacing: '-0.03em' }}>
            Complete control over every bag, metre, invoice & rupee.
          </h1>
          <p style={{ fontSize: 15, opacity: 0.78, lineHeight: 1.65 }}>
            Built for Sri Lankan hardware businesses with multi-unit conversions, barcode billing, split payments, real-time stock ledgers, and executive P&amp;L analytics.
          </p>
          <div className="grid-3 mt-4" style={{ gap: 12 }}>
            {[
              { icon: Boxes, label: 'Multi-Unit Stock' },
              { icon: BarChart3, label: 'Live Analytics' },
              { icon: ShieldCheck, label: '4-Role RBAC' },
            ].map(({ icon: I, label }) => (
              <div key={label} style={{ background: 'rgba(255,255,255,0.07)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 10, padding: '12px 14px', display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, fontWeight: 600 }}>
                <I size={16} color="#f59e0b" /> {label}
              </div>
            ))}
          </div>
        </div>
        <div style={{ fontSize: 12, opacity: 0.55 }}>© {new Date().getFullYear()} Lanka Industrial Hardware ERP · LKR · Asia/Colombo</div>
      </div>

      <div className="login-form-wrap">
        <div className="login-card">
          <h2 style={{ margin: '0 0 6px', fontSize: 24, fontWeight: 800 }}>Sign in to workspace</h2>
          <p className="muted" style={{ margin: '0 0 24px' }}>Enter your staff credentials to continue</p>
          <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div className="field">
              <label>Username</label>
              <input value={username} onChange={e => setUsername(e.target.value)} placeholder="e.g. admin" autoFocus required />
            </div>
            <div className="field">
              <label>Password</label>
              <input type="password" value={password} onChange={e => setPassword(e.target.value)} placeholder="Enter password" required />
            </div>
            <button className="btn btn-primary w-full mt-2" style={{ padding: '11px 16px', fontSize: 13.5 }} disabled={busy}>
              {busy ? 'Signing in...' : 'Sign In'} {!busy && <ArrowRight size={15} />}
            </button>
          </form>

          <div className="card mt-4" style={{ padding: 12, background: 'var(--surface-2)' }}>
            <div style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-muted)', marginBottom: 8 }}>Quick Access Accounts</div>
            <div className="grid-2" style={{ gap: 6 }}>
              <button type="button" className="btn btn-xs" onClick={() => fill('admin', 'admin123')}>Admin · admin</button>
              <button type="button" className="btn btn-xs" onClick={() => fill('manager', 'manager123')}>Manager · manager</button>
              <button type="button" className="btn btn-xs" onClick={() => fill('cashier', 'cashier123')}>Cashier · cashier</button>
              <button type="button" className="btn btn-xs" onClick={() => fill('storekeeper', 'store123')}>Store · storekeeper</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
