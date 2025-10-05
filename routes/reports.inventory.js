// routes/reports.inventory.js
const express = require('express');
const router = express.Router();

// ⬇️ FIX: go up one level to reach project root dbconfig.js
const pool = require('../dbconfig');

/** Low stock: stock <= (reorder_level or threshold override) */
// Low stock (unchanged)
router.get('/inventory/low-stock', async (req, res) => {
  try {
    const threshold = Number(req.query.threshold ?? 0);
    const [rows] = await pool.query(
      `
      SELECT id, name, generic_name, batch,
             stock, reorder_level,
             price, mrp, purchase_price, sale_price,
             expiry,
             CASE
               WHEN expiry IS NOT NULL AND expiry >= '1000-01-01'
                 THEN DATEDIFF(DATE(expiry), CURDATE())
               ELSE NULL
             END AS days_left
      FROM medicines
      WHERE stock <= CASE WHEN ? > 0 THEN ? ELSE reorder_level END
      ORDER BY stock ASC, name ASC
      `,
      [threshold, threshold]
    );
    res.json(rows || []);
  } catch (err) {
    console.error('[reports] low-stock error:', err);
    res.status(500).json({ error: 'Database error' });
  }
});

/** Near expiry: expiry in next N months (default: 3), not already expired */
// Near expiry (next N months)
router.get('/inventory/near-expiry', async (req, res) => {
  try {
    const months = Math.max(1, Number(req.query.months ?? 3));
    const [rows] = await pool.query(
      `
      SELECT id, name, generic_name, batch,
             stock, reorder_level,
             price, mrp, purchase_price, sale_price,
             expiry,
             DATEDIFF(DATE(expiry), CURDATE()) AS days_left
      FROM medicines
      WHERE expiry IS NOT NULL
        AND expiry >= '1000-01-01'         -- ✅ exclude zero-date without referencing it
        AND DATE(expiry) >= CURDATE()
        AND DATE(expiry) < (CURDATE() + INTERVAL ? MONTH)
      ORDER BY expiry ASC, name ASC
      `,
      [months]
    );
    res.json(rows || []);
  } catch (err) {
    console.error('[reports] near-expiry error:', err);
    res.status(500).json({ error: 'Database error' });
  }
});

/** Expired: expiry < now() */
// Expired (< today)
router.get('/inventory/expired', async (_req, res) => {
  try {
    const [rows] = await pool.query(
      `
      SELECT id, name, generic_name, batch,
             stock, reorder_level,
             price, mrp, purchase_price, sale_price,
             expiry,
             DATEDIFF(CURDATE(), DATE(expiry)) AS days_over
      FROM medicines
      WHERE expiry IS NOT NULL
        AND expiry >= '1000-01-01'         -- ✅ guard
        AND DATE(expiry) < CURDATE()
      ORDER BY expiry ASC, name ASC
      `
    );
    res.json(rows || []);
  } catch (err) {
    console.error('[reports] expired error:', err);
    res.status(500).json({ error: 'Database error' });
  }
});


module.exports = router;
