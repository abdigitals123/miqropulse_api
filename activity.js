// reports.js (or activity.js)
const express = require('express');
const router = express.Router();
const pool = require('./dbconfig');

// GET /api/reports/recent-activity?limit=10
router.get('/recent-activity', async (req, res) => {
  try {
    const limit = Math.max(1, Math.min(50, Number(req.query.limit) || 10));

    // latest sales
    const [sales] = await pool.query(
      `SELECT id, total, created_at
         FROM sales
        ORDER BY created_at DESC
        LIMIT ?`, [limit]
    );

    // latest patients
    const [patients] = await pool.query(
      `SELECT id, patientName AS name,
              COALESCE(created_at, NOW()) AS created_at
         FROM patients
        ORDER BY created_at DESC
        LIMIT ?`, [limit]
    );

    // low stock “alerts”
    const [lowStock] = await pool.query(
      `SELECT id, name, stock,
              COALESCE(updated_at, created_at, NOW()) AS at
         FROM medicines
        WHERE stock <= 10
        ORDER BY at DESC
        LIMIT ?`, [limit]
    );

    const events = [
      ...sales.map(s => ({
        type: 'sale',
        title: `Sale completed - ₹${Number(s.total || 0).toLocaleString()}`,
        at: s.created_at
      })),
      ...lowStock.map(m => ({
        type: 'low_stock',
        title: `Low stock alert - ${m.name}`,
        at: m.at
      })),
      ...patients.map(p => ({
        type: 'patient',
        title: `New patient registered - ${p.name}`,
        at: p.created_at
      })),
    ].sort((a, b) => new Date(b.at) - new Date(a.at))
     .slice(0, limit);

    res.json(events);
  } catch (err) {
    console.error('[recent-activity] error', err);
    res.status(500).json({ error: 'Failed to load recent activity' });
  }
});

module.exports = router;
