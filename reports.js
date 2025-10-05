const express = require('express');
const router = express.Router();
const pool = require('./dbconfig');

router.get('/sales/summary', async (_req, res) => {
  try {
    const [[today]] = await pool.query(
      `SELECT COALESCE(SUM(total),0) as today_total
         FROM sales
        WHERE DATE(created_at) = CURDATE()`
    );
    const [[month]] = await pool.query(
      `SELECT COALESCE(SUM(total),0) as month_total
         FROM sales
        WHERE YEAR(created_at)=YEAR(CURDATE()) AND MONTH(created_at)=MONTH(CURDATE())`
    );
    res.json({ today: Number(today.today_total), month: Number(month.month_total) });
  } catch (err) {
    console.error('❌ [reports] summary error:', err);
    res.status(500).json({ error: 'Database error' });
  }
});

router.get('/patient/:patientId', async (req, res) => {
  const { patientId } = req.params;
  const [rows] = await pool.query(
    `SELECT id, report_no, created_at, status, amount, due, lab_no, test_name
     FROM lab_reports WHERE patientId = ? ORDER BY created_at DESC`,
    [patientId]
  );
  res.json(rows); // ✅ 200 with [] when none
});
module.exports = router;
