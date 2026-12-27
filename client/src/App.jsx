import React, { useEffect, useState } from 'react';
import {
  LayoutDashboard, ShoppingCart, Package, FolderTree, Award, Ruler, Boxes,
  SlidersHorizontal, ShoppingBag, Truck, Users, FileText, RotateCcw, Undo2,
  Receipt, CreditCard, Wallet, BarChart3, ShieldCheck, Settings, Menu,
  Search, Bell, Sun, Moon, LogOut, Hammer, ChevronRight
} from 'lucide-react';
import { api, getToken, clearToken } from './lib/api';
import { ToastProvider, useToast, Badge } from './components/UI';
import LoginPage from './pages/LoginPage';
import DashboardPage from './pages/DashboardPage';
import POSPage from './pages/POSPage';
import { ProductsPage, CategoriesPage, BrandsPage, UnitsPage } from './pages/CatalogPages';
import { InventoryPage, StockAdjustmentsPage } from './pages/InventoryPages';
import { CustomersPage, SuppliersPage } from './pages/PartiesPages';
import PurchasesPage from './pages/PurchasesPage';
import { SalesReturnsPage, PurchaseReturnsPage, ExpensesPage, PaymentsPage, CashManagementPage } from './pages/ReturnsExpensesCash';
import { QuotationsPage, ReportsPage, UsersPage, SettingsPage } from './pages/QuotationsReportsAdmin';

const NAV_GROUPS = [
  { label: 'Core', items: [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'pos', label: 'POS / Sales', icon: ShoppingCart },
  ]},
  { label: 'Catalog', items: [
    { id: 'products', label: 'Products', icon: Package },
    { id: 'categories', label: 'Categories', icon: FolderTree },
    { id: 'brands', label: 'Brands', icon: Award },
    { id: 'units', label: 'Units', icon: Ruler },
  ]},
  { label: 'Stock & Supply', items: [
    { id: 'inventory', label: 'Inventory', icon: Boxes },
    { id: 'stock_adjustments', label: 'Stock Adjustments', icon: SlidersHorizontal },
    { id: 'purchases', label: 'Purchases', icon: ShoppingBag },
    { id: 'suppliers', label: 'Suppliers', icon: Truck },
  ]},
  { label: 'Sales & Returns', items: [
    { id: 'customers', label: 'Customers', icon: Users },
    { id: 'quotations', label: 'Quotations', icon: FileText },
    { id: 'sales_returns', label: 'Sales Returns', icon: RotateCcw },
    { id: 'purchase_returns', label: 'Purchase Returns', icon: Undo2 },
  ]},
  { label: 'Finance', items: [
    { id: 'expenses', label: 'Expenses', icon: Receipt },
    { id: 'payments', label: 'Payments', icon: CreditCard },
    { id: 'cash_management', label: 'Cash Management', icon: Wallet },
    { id: 'reports', label: 'Reports', icon: BarChart3 },
  ]},
  { label: 'System', items: [
    { id: 'users', label: 'User Management', icon: ShieldCheck },
    { id: 'settings', label: 'Settings', icon: Settings },
  ]},
];

function Shell() {
  const toast = useToast();
  const [user, setUser] = useState(null);
  const [booting, setBooting] = useState(true);
  const [page, setPage] = useState('dashboard');
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [theme, setTheme] = useState(localStorage.getItem('hw_theme') || 'light');
  const [settings, setSettings] = useState({});
  const [clock, setClock] = useState(new Date());
  const [searchQ, setSearchQ] = useState('');
  const [searchRes, setSearchRes] = useState(null);
  const [lowCount, setLowCount] = useState(0);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('hw_theme', theme);
  }, [theme]);

  useEffect(() => {
    const t = setInterval(() => setClock(new Date()), 30000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (!getToken()) { setBooting(false); return; }
    api('me').then(u => {
      setUser(u);
      api('settings').then(setSettings).catch(() => {});
      api('inventory?filter=low').then(d => setLowCount(d.items?.length || 0)).catch(() => {});
    }).catch(() => clearToken()).finally(() => setBooting(false));
  }, []);

  useEffect(() => {
    if (!searchQ.trim()) { setSearchRes(null); return; }
    const timer = setTimeout(() => {
      api(`search?q=${encodeURIComponent(searchQ)}`).then(setSearchRes).catch(() => {});
    }, 250);
    return () => clearTimeout(timer);
  }, [searchQ]);

  const logout = () => {
    clearToken();
    setUser(null);
    setPage('dashboard');
    toast.info('Signed out safely');
  };

  if (booting) return <div style={{ display: 'grid', placeItems: 'center', height: '100vh' }}>Loading Lanka Hardware ERP...</div>;
  if (!user) return <LoginPage onLogin={u => {
    setUser(u);
    api('settings').then(setSettings).catch(() => {});
    setPage(u.role === 'cashier' ? 'pos' : 'dashboard');
  }} />;

  const allowedSet = new Set(user.role === 'admin'
    ? NAV_GROUPS.flatMap(g => g.items.map(i => i.id))
    : (user.permissions || []));

  const curItem = NAV_GROUPS.flatMap(g => g.items).find(i => i.id === page);

  const renderPage = () => {
    switch (page) {
      case 'dashboard': return <DashboardPage onNavigate={setPage} />;
      case 'pos': return <POSPage user={user} settings={settings} />;
      case 'products': return <ProductsPage />;
      case 'categories': return <CategoriesPage />;
      case 'brands': return <BrandsPage />;
      case 'units': return <UnitsPage />;
      case 'inventory': return <InventoryPage />;
      case 'stock_adjustments': return <StockAdjustmentsPage />;
      case 'purchases': return <PurchasesPage />;
      case 'suppliers': return <SuppliersPage />;
      case 'customers': return <CustomersPage />;
      case 'quotations': return <QuotationsPage />;
      case 'sales_returns': return <SalesReturnsPage />;
      case 'purchase_returns': return <PurchaseReturnsPage />;
      case 'expenses': return <ExpensesPage />;
      case 'payments': return <PaymentsPage />;
      case 'cash_management': return <CashManagementPage />;
      case 'reports': return <ReportsPage />;
      case 'users': return <UsersPage />;
      case 'settings': return <SettingsPage onSettingsUpdated={setSettings} />;
      default: return <DashboardPage onNavigate={setPage} />;
    }
  };

  return (
    <div className="app-shell">
      <aside className={`sidebar ${collapsed ? 'collapsed' : ''} ${mobileOpen ? 'mobile-open' : ''}`}>
        <div className="sidebar-brand">
          <div className="brand-mark"><Hammer size={18} /></div>
          <div className="brand-text">
            <div>{settings.business_name?.split(' ')[0] || 'Lanka'} Hardware</div>
            <div style={{ fontSize: 10.5, opacity: 0.6, fontWeight: 500 }}>Enterprise POS ERP</div>
          </div>
        </div>
        <nav className="sidebar-nav">
          {NAV_GROUPS.map(group => {
            const visible = group.items.filter(it => allowedSet.has(it.id));
            if (!visible.length) return null;
            return (
              <div key={group.label}>
                <div className="nav-group">{group.label}</div>
                {visible.map(it => {
                  const Icon = it.icon;
                  return (
                    <button key={it.id} className={`nav-item ${page === it.id ? 'active' : ''}`} onClick={() => { setPage(it.id); setMobileOpen(false); }}>
                      <Icon />
                      <span className="nav-label">{it.label}</span>
                    </button>
                  );
                })}
              </div>
            );
          })}
        </nav>
      </aside>

      <div className={`main-area ${collapsed ? 'collapsed' : ''}`}>
        <header className="topbar no-print">
          <div className="topbar-left">
            <button className="icon-btn" onClick={() => window.innerWidth <= 900 ? setMobileOpen(o => !o) : setCollapsed(c => !c)}>
              <Menu size={17} />
            </button>
            <div className="breadcrumb">
              <span>ERP</span> <ChevronRight size={13} /> <strong>{curItem?.label || 'Dashboard'}</strong>
            </div>
          </div>

          <div className="topbar-right">
            <div className="global-search">
              <Search />
              <input placeholder="Global search..." value={searchQ} onChange={e => setSearchQ(e.target.value)} onBlur={() => setTimeout(() => setSearchRes(null), 180)} />
              {searchRes && (
                <div className="search-results">
                  {searchRes.products?.map(p => (
                    <div key={`p-${p.id}`} className="search-item" onClick={() => { setPage('products'); setSearchQ(''); }}>
                      <span><strong>{p.name}</strong> <span className="mono muted">({p.sku})</span></span>
                      <Badge tone="info">Product</Badge>
                    </div>
                  ))}
                  {searchRes.customers?.map(c => (
                    <div key={`c-${c.id}`} className="search-item" onClick={() => { setPage('customers'); setSearchQ(''); }}>
                      <span>{c.name}</span><Badge tone="success">Customer</Badge>
                    </div>
                  ))}
                  {!searchRes.products?.length && !searchRes.customers?.length && <div className="muted" style={{ padding: 10, fontSize: 12 }}>No matches found</div>}
                </div>
              )}
            </div>

            <span className="muted mono" style={{ fontSize: 11.5 }}>{clock.toLocaleTimeString('en-LK', { hour: '2-digit', minute: '2-digit' })}</span>

            <button className="icon-btn" title="Low stock alerts" onClick={() => setPage('inventory')}>
              <Bell size={16} />
              {lowCount > 0 && <span className="notif-dot">{lowCount}</span>}
            </button>

            <button className="icon-btn" title="Toggle theme" onClick={() => setTheme(t => t === 'light' ? 'dark' : 'light')}>
              {theme === 'light' ? <Moon size={16} /> : <Sun size={16} />}
            </button>

            <div className="user-pill" title="Logged in user">
              <div className="avatar">{(user.name || 'U')[0].toUpperCase()}</div>
              <div style={{ fontSize: 12, lineHeight: 1.2 }}>
                <div className="fw-bold">{user.name}</div>
                <div className="muted" style={{ fontSize: 10.5, textTransform: 'capitalize' }}>{user.role}</div>
              </div>
            </div>

            <button className="icon-btn" title="Sign out" onClick={logout}><LogOut size={16} /></button>
          </div>
        </header>

        <main className="page-content">
          {renderPage()}
        </main>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <Shell />
    </ToastProvider>
  );
}
