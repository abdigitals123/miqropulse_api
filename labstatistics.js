const express = require('express');
const router = express.Router();
const pool = require('./dbconfig');  // ✅ MySQL pool

// ✅ Doughnut Chart - MySQL
router.get('/chart/doughnut', async (req, res) => {
  try {
    const [rows] = await pool.query(`
      SELECT category AS label, COUNT(*) AS count
      FROM lab_tests
      GROUP BY category
    `);

    const labels = rows.map(r => r.label);
    const data = rows.map(r => r.count);

    res.json({ labels, data });
  } catch (err) {
    console.error('❌ Doughnut Chart Error:', err);
    res.status(500).json({ error: err.message });
  }
});


// ✅ Line Chart (last 7 days) - MySQL
router.get('/chart/line', async (req, res) => {
  try {
    const [rows] = await pool.query(`
      SELECT DATE(test_date) AS date, COUNT(*) AS count
      FROM lab_tests
      WHERE test_date >= DATE_SUB(CURDATE(), INTERVAL 6 DAY)
      GROUP BY DATE(test_date)
      ORDER BY DATE(test_date)
    `);

    const labels = rows.map(r => r.date.toISOString().slice(0, 10));
    const data = rows.map(r => r.count);

    res.json({ labels, data });
  } catch (err) {
    console.error('❌ Line Chart Error:', err);
    res.status(500).json({ error: err.message });
  }
});


// ✅ Bar Chart (Technician Performance) - MySQL
router.get('/chart/bar', async (req, res) => {
  try {
    const [rows] = await pool.query(`
      SELECT technician_name AS label, AVG(score) AS average
      FROM technician_performance
      GROUP BY technician_name
    `);

    const labels = rows.map(r => r.label);
    const data = rows.map(r => Math.round(r.average));

    res.json({ labels, data });
  } catch (err) {
    console.error('❌ Bar Chart Error:', err);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
