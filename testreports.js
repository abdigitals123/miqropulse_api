const express = require('express');
const router = express.Router();
const pool = require('./dbconfig');  // ✅ MySQL pool

// 📥 PUT: Save/Update Test Results for a Report
router.put('/reports/:reportId/tests', async (req, res) => {
  const reportId = req.params.reportId;
  const tests = req.body.tests;

  if (!Array.isArray(tests) || tests.length === 0) {
    return res.status(400).json({ message: 'Invalid tests array' });
  }

  try {
    // ✅ Delete existing tests for the report
    await pool.query(`DELETE FROM report_tests WHERE report_id = ?`, [reportId]);

    // ✅ Insert new tests
    for (const test of tests) {
      await pool.query(
        `INSERT INTO report_tests (report_id, test_name, result, notes, unit, normal_range)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [reportId, test.testName, test.result, test.notes, test.unit, test.normal_range]
      );
    }

    console.log(`✅ Test results updated for report ${reportId}`);
    res.status(200).json({ message: 'Test results saved successfully' });
  } catch (err) {
    console.error('❌ Error saving test results:', err);
    res.status(500).json({ message: 'Internal Server Error', error: err.message });
  }
});

// 📤 GET: Get all tests for a report
// 📤 GET: Get all tests for a report (with units & normal range from reference table)
router.get('/reports/:id/tests', async (req, res) => {
  const reportId = req.params.id;

  try {
    // ✅ First, get patient's gender from reports table
    const [patientRow] = await pool.query(
      `SELECT gender FROM reports WHERE id = ?`,
      [reportId]
    );

    if (!patientRow || patientRow.length === 0) {
      return res.status(404).json({ message: 'Patient not found!' });
    }

    const patientGender = patientRow[0].gender; // Male or Female
    console.log(`🔍 Patient Gender for Report ${reportId}:`, patientGender);

    // ✅ Fetch tests and join with reference ranges based on gender
    const [tests] = await pool.query(
      `
      SELECT 
        rt.test_name AS testName,
        rt.result,
        rt.notes,
        COALESCE(tur.units, rt.unit) AS unit,
        COALESCE(tur.normal_range, rt.normal_range) AS normalRange
      FROM report_tests rt
      LEFT JOIN test_units_ranges tur 
        ON rt.test_name = tur.testName
        AND tur.gender = ?
      WHERE rt.report_id = ?
      `,
      [patientGender, reportId]
    );

    console.log("✅ Tests with Gender-based Ranges:", tests);
    res.json(tests);

  } catch (err) {
    console.error("❌ Error fetching tests:", err);
    res.status(500).json({ message: 'Internal Server Error', error: err.message });
  }
});




module.exports = router;
