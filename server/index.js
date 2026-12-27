import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import path from 'path';

import authRoutes from './routes/auth.js';
import dashboardRoutes from './routes/dashboard.js';
import catalogRoutes from './routes/catalog.js';
import inventoryRoutes from './routes/inventory.js';
import partyRoutes from './routes/parties.js';
import salesRoutes from './routes/sales.js';
import purchaseRoutes from './routes/purchases.js';
import financeRoutes from './routes/finance.js';
import quotationRoutes from './routes/quotations.js';
import reportRoutes from './routes/reports.js';
import adminRoutes from './routes/admin.js';

const app = express();

app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
app.use(cors());
app.use(express.json({ limit: '5mb' }));
if (!process.env.VERCEL) {
  app.use('/uploads', express.static(path.resolve('uploads')));
}

app.get('/', (req, res) => res.json({ status: 'ok', service: 'Lanka Hardware ERP API', health: '/api/health' }));
app.get('/api/health', (req, res) => res.json({ status: 'ok', time: new Date().toISOString() }));

app.use('/api', authRoutes);
app.use('/api', dashboardRoutes);
app.use('/api', catalogRoutes);
app.use('/api', inventoryRoutes);
app.use('/api', partyRoutes);
app.use('/api', salesRoutes);
app.use('/api', purchaseRoutes);
app.use('/api', financeRoutes);
app.use('/api', quotationRoutes);
app.use('/api', reportRoutes);
app.use('/api', adminRoutes);

app.use((req, res) => res.status(404).json({ error: `Route not found: ${req.method} ${req.path}` }));

app.use((e, req, res, next) => {
  const msg = e.code === 'ER_DUP_ENTRY' ? 'That record already exists (duplicate SKU/code/name).'
    : e.code === 'ER_ROW_IS_REFERENCED_2' ? 'This record is linked to existing transactions and cannot be deleted.'
    : e.status ? e.message
    : 'Server error. Check server console for details.';
  if (!e.status) console.error('[API ERROR]', e);
  res.status(e.status || 400).json({ error: msg });
});

const PORT = process.env.PORT || 4000;
app.listen(PORT, () => console.log(`Enterprise Hardware POS API running on http://localhost:${PORT}`));
