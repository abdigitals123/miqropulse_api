// /root/miqropulse_api/app.js
require('dotenv').config();
require('events').EventEmitter.defaultMaxListeners = 20;

const express = require('express');
const cors = require('cors');
const app = express();

/* -------------------- Core middleware -------------------- */
app.disable('x-powered-by');
app.use(cors({ origin: true, credentials: true }));
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true }));

// Tiny logger just for checkout debugging
app.use((req, _res, next) => {
  if (req.method === 'POST' && req.originalUrl.includes('/sales/checkout')) {
    console.log('>>>', req.method, req.originalUrl);
    console.log('Content-Type:', req.headers['content-type']);
    console.log('Body:', JSON.stringify(req.body));
  }
  next();
});

/* -------------------- Auth handlers -------------------- */
const { registeruser } = require('./registeruser');
const { loginuser, forgotPassword } = require('./loginuser');

app.post('/api/register', async (req, res) => {
  try {
    const user = await registeruser(req.body);
    res.status(201).json({ message: 'User registered successfully', user });
  } catch (error) {
    if (error && error.message === 'Email already exists') {
      return res.status(409).json({ message: error.message });
    }
    console.error('[register] error:', error);
    res.status(500).json({ message: 'Internal Server Error', error: error?.message });
  }
});
app.post('/api/login', loginuser);
app.post('/api/forgot-password', forgotPassword);

/* -------------------- Routers -------------------- */
// ✅ put analytics FIRST so it captures /api/reports/sales-analytics & /sales-summary
const salesreports         = require('./salesreports');
app.use('/api/reports', salesreports);

// Existing lab routes (mounted at /api/...)
const reportRoutes         = require('./report');
const testRoutes           = require('./testamount');
const testReportRoutes     = require('./testreports');
const labstatisticsRoutes  = require('./labstatistics');
const sampletrakingRoutes  = require('./sampletracking');
const activityRoutes       = require('./activity');
const patientSummaryRoutes = require('./patientSummary');
const unifiedRoutes        = require('./unified');

app.use('/api', reportRoutes);
app.use('/api', testRoutes);
app.use('/api', testReportRoutes);
app.use('/api', labstatisticsRoutes);
app.use('/api', sampletrakingRoutes);

// Other “/api/reports/*” routers go AFTER analytics so they don't shadow it
app.use('/api/reports', activityRoutes);

const medicinesRoutes      = require('./medicines');
const patientsRoutes       = require('./patients');
const suppliersRoutes      = require('./suppliers');
const purchaseOrdersRoutes = require('./purchaseOrders');
const salesRoutes          = require('./sales');
const reportsRoutes        = require('./reports');   // legacy/general reports (keep after analytics)
const invReports           = require('./routes/reports.inventory');
const unifiedRouter        = require('./routes/unified');
const adminRoutes          = require('./admin');

app.use('/api/medicines',       medicinesRoutes);
app.use('/api/patients',        patientsRoutes);
app.use('/api/suppliers',       suppliersRoutes);
app.use('/api/purchase-orders', purchaseOrdersRoutes);
app.use('/api/sales',           salesRoutes);
app.use('/api/reports',         reportsRoutes);     // AFTER analytics
app.use('/api/patients',        patientSummaryRoutes);
app.use('/api/unified',         unifiedRoutes);
app.use('/api/reports',         invReports);
app.use('/api/unified',         unifiedRouter);
app.use('/api',                 adminRoutes);

/* -------------------- Health & misc -------------------- */
app.get('/', (_req, res) => res.send('✅ API is running...'));
app.get('/health', (_req, res) => res.json({ ok: true }));

/* -------------------- 404 & error handlers -------------------- */
app.use((req, res) => {
  res.status(404).json({ error: 'Not Found', path: req.originalUrl });
});
app.use((err, req, res, _next) => {
  console.error('❌ Unhandled error:', err);
  res.status(500).json({ error: 'Internal Server Error', message: err?.message });
});

/* -------------------- Start server *after* DB ping -------------------- */
const PORT = process.env.PORT || 3000;
const pool = require('./dbconfig'); // single shared pool

(async () => {
  try {
    await pool.query('SELECT 1');               // DB ping
    console.log('✅ Database connection OK');   // success log
    app.listen(PORT, () =>
      console.log(`🚀 Server running at http://localhost:${PORT}`)
    );
  } catch (err) {
    console.error('❌ Database connection failed:', err?.message);
    process.exit(1);
  }
})();
