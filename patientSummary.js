// routes/patientSummary.js
const express = require('express');
const router = express.Router();
const pool = require('./dbconfig'); // mysql2/promise pool

// Small helper: run a query and if it fails (missing cols), fall back to SELECT *
async function tryPrettyOrAll(sqlPretty, params, fallbackSql, fbParams = params) {
  try {
    const [rows] = await pool.query(sqlPretty, params);
    return rows;
  } catch (e) {
    const [rows] = await pool.query(fallbackSql, fbParams);
    return rows;
  }
}

// GET /api/patients/:patientId/summary
router.get('/:patientId/summary', async (req, res) => {
  const patientId = (req.params.patientId || '').trim();
  // Accept current data (varchar(20)), but you can tighten later to /^\d{12}$/.
  if (!patientId) return res.status(400).json({ error: 'patientId is required' });

  try {
    // 1) Patient master
    const [pRows] = await pool.query(
      `SELECT id, patientId, patientName, gender, age, contactNumber, email, dob,
              allergies, last_visit, address, created_at, updated_at
         FROM patients
        WHERE patientId = ? LIMIT 1`,
      [patientId]
    );
    if (!pRows.length) return res.status(404).json({ error: 'Patient not found' });
    const patient = pRows[0];

    // 2) LAB — reports (header list)
    const reportsSqlPretty = `
      SELECT r.id, r.patientId, r.created_at, r.updated_at, r.report_date, r.status, r.visit_id
        FROM reports r
       WHERE r.patientId = ?
       ORDER BY COALESCE(r.report_date, r.created_at) DESC
       LIMIT 100`;
    const reportsFallback = `SELECT * FROM reports WHERE patientId = ? ORDER BY 1 DESC LIMIT 100`;
    const labReports = await tryPrettyOrAll(reportsSqlPretty, [patientId], reportsFallback);

    // 2a) LAB — results (join report_tests → reports; add units/range when available)
    const labResultsSqlPretty = `
      SELECT
        rt.id,
        rt.report_id,
        r.patientId,
        r.report_date,
        COALESCE(rt.test_name, ta.test_name)        AS test_name,
        COALESCE(rt.test_code, ta.test_code)        AS test_code,
        rt.result_value,
        COALESCE(rt.unit, tur.unit)                 AS unit,
        COALESCE(rt.normal_range,
                 CONCAT(COALESCE(tur.normal_min,''),' - ',COALESCE(tur.normal_max,''))) AS normal_range,
        rt.result_status,
        rt.reported_at
      FROM report_tests rt
      JOIN reports r            ON r.id = rt.report_id
      LEFT JOIN testamounts ta  ON ta.test_code = rt.test_code
      LEFT JOIN test_units_ranges tur ON tur.test_code = COALESCE(rt.test_code, ta.test_code)
      WHERE r.patientId = ?
      ORDER BY COALESCE(rt.reported_at, r.report_date, r.created_at) DESC
      LIMIT 500`;
    const labResultsFallback = `
      SELECT rt.*, r.* 
        FROM report_tests rt
        JOIN reports r ON r.id = rt.report_id
       WHERE r.patientId = ?
       ORDER BY rt.id DESC
       LIMIT 500`;
    const labResults = await tryPrettyOrAll(labResultsSqlPretty, [patientId], labResultsFallback);

    // 2b) LAB — raw lab_tests records (where schema uses patient_id)
    const [labTestsRaw] = await pool.query(
      `SELECT * FROM lab_tests WHERE patient_id = ? ORDER BY id DESC LIMIT 500`,
      [patientId]
    ).catch(() => [ [] ]); // if table missing, return empty

    // 3) PHARMACY — bills + items
    const [bills] = await pool.query(
      `SELECT id, bill_no, bill_date, total_amount, discount, net_amount, payment_mode
         FROM sales
        WHERE patientId = ?
        ORDER BY bill_date DESC
        LIMIT 100`,
      [patientId]
    );

    const [billItems] = await pool.query(
      `SELECT si.id, si.sale_id, si.medicine_id, m.name AS medicine_name,
              si.qty, si.price, si.mrp, si.amount
         FROM sale_items si
         JOIN medicines m ON m.id = si.medicine_id
        WHERE si.patientId = ?
        ORDER BY si.id DESC
        LIMIT 500`,
      [patientId]
    );

    res.json({
      patient,
      lab: {
        reports: labReports,     // header list
        results: labResults,     // pretty if columns exist; otherwise full rows
        lab_tests_raw: labTestsRaw
      },
      pharmacy: {
        bills,
        items: billItems
      }
    });
  } catch (err) {
    console.error('GET /patients/:patientId/summary failed:', err);
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
