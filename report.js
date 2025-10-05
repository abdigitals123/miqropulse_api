const express = require('express');
const router = express.Router();
const pool = require('./dbconfig'); // ✅ MySQL pool connection
const PDFDocument = require('pdfkit');
const path = require('path');
const fs = require('fs');
const nodemailer = require('nodemailer');
const twilio = require('twilio');

// ✅ Generate Patient ID
router.get('/generate-patient-id', (req, res) => {
  try {
    const date = new Date();
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    const random = Math.floor(1000 + Math.random() * 9000);
    const newId = `${y}${m}${d}${random}`;
    res.status(200).json({ patientId: newId });
  } catch (err) {
    console.error('❌ Error generating patient ID:', err);
    res.status(500).json({ message: 'Failed to generate patient ID' });
  }
});

// ✅ Add New Report
router.post('/reports', async (req, res) => {
  const {
    entryDate, patientName, patientId, gender,
    age, contactNumber, email,
    address, sampleDateTime, sampleType, referredBy,
    testAmount, tests, amountPaid,
    doctorName, refdoctorName, hospitalName,
    healthcareProvider, labName, labPerson
  } = req.body;

  if (!tests || !Array.isArray(tests) || tests.length === 0) {
    return res.status(400).json({ message: 'No tests provided.' });
  }

  const connection = await pool.getConnection();
  await connection.beginTransaction();

  try {
    let finalAmount = testAmount;
    let offerApplied = null;

    // ✅ 1️⃣ Track patient visits
    const [existingVisit] = await connection.query(
      `SELECT id, totalVisits FROM patient_visits WHERE patientId = ?`,
      [patientId]
    );

    let totalVisits = 1;
    if (existingVisit.length > 0) {
      totalVisits = existingVisit[0].totalVisits + 1;
      await connection.query(
        `UPDATE patient_visits SET totalVisits = ?, visitDate = NOW() WHERE patientId = ?`,
        [totalVisits, patientId]
      );
    } else {
      await connection.query(
        `INSERT INTO patient_visits (patientId, patientName, contactNumber, totalVisits) VALUES (?, ?, ?, 1)`,
        [patientId, patientName, contactNumber]
      );
    }

    // ✅ 2️⃣ Check for offers based on totalVisits
    const [offerRows] = await connection.query(
      `SELECT * FROM offers WHERE active = 1 AND min_visits = ? LIMIT 1`,
      [totalVisits]
    );

    if (offerRows.length > 0) {
      const offer = offerRows[0];
      const discount = (testAmount * offer.discount_percent) / 100;
      finalAmount = testAmount - discount;
      offerApplied = {
        name: offer.offer_name,
        discountPercent: offer.discount_percent,
        totalVisits
      };
    }

    const calculatedDue = finalAmount - (amountPaid || 0);

    // ✅ 3️⃣ Insert into reports
    const [result] = await connection.query(`
            INSERT INTO reports (
                entryDate, patientName, patientId, gender, age, contactNumber, email, address,
                testName, testAmount, sampleDateTime, sampleType, referredBy,
                DoctorName, refdoctorName, hospitalName, healthcareProvider,
                labName, labPerson, amountPaid, amountDue
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        entryDate || new Date(),
        patientName, patientId, gender, age, contactNumber, email || null, address,
        JSON.stringify(tests), finalAmount, sampleDateTime || new Date(), sampleType, referredBy,
        doctorName || null, refdoctorName || null, hospitalName || null, healthcareProvider || null,
        labName || null, labPerson || null, amountPaid || 0,
        calculatedDue > 0 ? calculatedDue : 0
      ]
    );

    const newReportId = result.insertId;
    if (email) {
      setImmediate(() => {
        const transporter = nodemailer.createTransport({
          service: 'gmail',
          secure: true,
          auth: {
            user: 'sriramvasamsetti123@gmail.com',
            pass: 'process.env.GMAIL_APP_PASSWORD2'
          }

        })

        const mailOptions = {
          from: 'sriramvasamsetti123@gmail.com',
          to: email,
          subject: '🧾 Report Confirmation - MicroPulse Labs',
          text: `Hi ${patientName},

Your report has been registered successfully.

Patient ID: ${patientId}
Contact Number: ${contactNumber}
Test Amount: ₹${testAmount}
Sample Collected On: ${sampleDateTime}
Tests: ${tests.map(t => t.testName).join(', ')}

Thank you,
MicroPulse Labs`
        };
        transporter.sendMail(mailOptions, (error, info) => {
          if (error) {
            console.error('❌ Error sending email:', error);
          } else {
            console.log('✅ Email sent:', info.response);
          }
        });
      })

    }

    // ✅ 4️⃣ Link report_id to patient_visits
    await connection.query(
      `UPDATE patient_visits SET report_id = ? WHERE patientId = ?`,
      [newReportId, patientId]
    );

    // ✅ 5️⃣ Insert into report_tests
    for (const test of tests) {
      await connection.query(`
                INSERT INTO report_tests (report_id, test_name, unit, normal_range)
                VALUES (?, ?, ?, ?)`,
        [newReportId, test.testName, test.unit || null, test.normal_range || null]
      );

    }

    await connection.commit();
    connection.release();

    res.status(201).json({
      message: '✅ Report and tests added successfully.',
      id: newReportId,
      offerApplied
    });
  } catch (err) {
    await connection.rollback();
    connection.release();
    console.error('❌ Error adding report:', err);
    res.status(500).json({ message: 'Failed to add report', error: err.message });
  }

  await connection.query(`
    INSERT INTO patients (
        patientId, patientName, gender, age, contactNumber, email, address
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON DUPLICATE KEY UPDATE 
        patientName = VALUES(patientName),
        gender = VALUES(gender),
        age = VALUES(age),
        contactNumber = VALUES(contactNumber),
        email = VALUES(email),
        address = VALUES(address),
        updated_at = CURRENT_TIMESTAMP
`, [
    patientId, patientName, gender, age, contactNumber, email || null, address
  ]);

});


// ✅ Get All Reports
router.get('/reports', async (req, res) => {
  try {
    const [rows] = await pool.query(`SELECT * FROM reports ORDER BY entryDate DESC`);
    res.status(200).json(rows);
  } catch (err) {
    console.error('❌ Error fetching reports:', err);
    res.status(500).json({ message: 'Failed to fetch reports', error: err.message });
  }
});

// ✅ Get Reports with Due Amounts
router.get('/reports/due', async (req, res) => {
  try {
    const [rows] = await pool.query(`
            SELECT id, patientName, patientId, testAmount, amountPaid, amountDue, entryDate
            FROM reports
            WHERE amountDue > 0
            ORDER BY entryDate DESC
        `);
    res.status(200).json(rows);
  } catch (err) {
    console.error('❌ Error fetching due reports:', err);
    res.status(500).json({ message: 'Failed to fetch due reports', error: err.message });
  }
});

// ✅ Clear Due Amount
router.post('/clear-due', async (req, res) => {
  const { patientId } = req.body;

  if (!patientId) return res.status(400).json({ message: 'Patient ID required' });

  try {
    const [result] = await pool.query(
      `UPDATE reports SET amountPaid = testAmount, amountDue = 0 WHERE patientId = ?`,
      [patientId]
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({ message: 'Patient not found' });
    }

    res.status(200).json({ message: '✅ Due cleared successfully' });
  } catch (err) {
    console.error('❌ Error clearing due:', err);
    res.status(500).json({ message: 'Failed to clear due', error: err.message });
  }
});

// ✅ Get Report by Patient ID
router.get('/reports/patient/:patientId', async (req, res) => {
  const { patientId } = req.params;

  try {
    const [rows] = await pool.query(
      'SELECT * FROM reports WHERE patientId = ?',
      [patientId]
    );

    if (rows.length === 0) {
      return res.status(404).json({ message: 'Report not found for this patient ID' });
    }

    const report = rows[0];

    // ✅ Fix for double-wrapped testName
    if (Array.isArray(report.testName)) {
      report.tests = report.testName;
    } else {
      try {
        report.tests = JSON.parse(report.testName);
      } catch (e) {
        report.tests = [{ testName: report.testName, testAmount: report.testAmount }];
      }
    }

    res.status(200).json(report);
  } catch (err) {
    console.error('❌ Error fetching report:', err);
    res.status(500).json({ message: 'Error fetching report', error: err.message });
  }
});




// ✅ Get Report by numeric ID with tests
router.get('/reports/:id', async (req, res) => {
  const { id } = req.params;
  try {
    // Fetch report
    const [reportRows] = await pool.query('SELECT * FROM reports WHERE id = ?', [id]);
    if (reportRows.length === 0) {
      return res.status(404).json({ message: 'Report not found' });
    }
    const report = reportRows[0];

    // ✅ Fetch tests with correct aliases
    const [testsRows] = await pool.query(`
      SELECT 
        rt.test_name AS testName,
        rt.result,
        rt.notes,
        rt.unit AS units,                -- ✅ alias to units
        rt.normal_range AS normalRange   -- ✅ alias to normalRange
      FROM report_tests rt
      WHERE rt.report_id = ?`, [id]);

    report.tests = testsRows;

    res.status(200).json(report);
  } catch (err) {
    console.error('❌ Error fetching report by ID:', err);
    res.status(500).json({ message: 'Server error fetching report', error: err.message });
  }
});

// ✅ Check if patient exists by Mobile Number
// 🚀 Check if patient exists (OLD) by patientId or contactNumber
router.get('/check-patient/:id', async (req, res) => {
  const input = req.params.id; // ID or mobile number
  try {
    const [rows] = await pool.query(`
      SELECT 
        patientId, 
        MAX(patientName) AS patientName,
        MAX(contactNumber) AS contactNumber,
        MAX(gender) AS gender,
        MAX(age) AS age,
        MAX(address) AS address,
        MAX(email) AS email,
        COUNT(*) AS totalVisits
      FROM reports
      WHERE patientId = ? OR contactNumber = ?
      GROUP BY patientId
    `, [input, input]);

    if (rows.length > 0) {
      res.json({ 
        status: 'OLD', 
        patient: rows[0] 
      });
    } else {
      res.json({ 
        status: 'NEW', 
        message: 'Patient not found' 
      });
    }
  } catch (error) {
    console.error('Error checking patient:', error);
    res.status(500).json({ 
      status: 'ERROR', 
      message: 'Server error occurred' 
    });
  }
});



module.exports = router;
