const express = require('express');
const router = express.Router();
const pool = require('./dbconfig'); // your mysql2/promise pool instance

// ✅ Get report by patient ID
router.get('/report/:patientId', async (req, res) => {
  try {
    const [rows] = await pool.execute(
      `SELECT *
       FROM reports
       WHERE patientId = ?
       LIMIT 1`,
      [req.params.patientId]
    );

    if (rows.length === 0) {
      return res.status(404).json({ message: 'Patient not found' });
    }

    res.json(rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Server Error' });
  }
});

// ✅ Get all tests for a report
router.get('/report/tests/:reportId', async (req, res) => {
  try {
    console.log(`Received request for tests with reportId: ${req.params.reportId}`);

    const [rows] = await pool.execute(
  `SELECT 
      test_name AS testName,
      result,
      notes,
      unit,
      normal_range AS normalRange,
      status,
      lab_type
   FROM report_tests
   WHERE report_id = ?`,
  [req.params.reportId]
);


    console.log(`Query returned ${rows.length} tests:`, rows);

    res.json(rows);
  } catch (err) {
    console.error('Error fetching tests:', err);
    res.status(500).json({ message: 'Server Error' });
  }
});





module.exports = router;
