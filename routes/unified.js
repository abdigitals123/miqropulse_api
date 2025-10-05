// routes/unified.js
const express = require('express');
const router = express.Router();
const pool = require('../dbconfig');

// (same helpers as in patients.js)
function is12DigitId(v) { return typeof v === 'string' && /^\d{12}$/.test(v); }
function isNumeric(v) { return (typeof v === 'number' && Number.isFinite(v)) || (typeof v === 'string' && /^\d+$/.test(v)); }

async function resolvePatient(idOrPid) {
  const key = String(idOrPid || '').trim();
  if (!key) return null;

  if (isNumeric(key)) {
    const [r] = await pool.query(`SELECT * FROM patients WHERE id = ? LIMIT 1`, [Number(key)]);
    if (r.length) return r[0];
  }
  {
    const [r] = await pool.query(
      `SELECT * FROM patients WHERE global_id = ? OR patientId = ? LIMIT 1`, [key, key]
    );
    if (r.length) return r[0];
  }
  {
    const [m] = await pool.query(`SELECT global_id FROM patient_ids WHERE legacy_id = ? LIMIT 1`, [key]);
    if (m.length) {
      const [p] = await pool.query(`SELECT * FROM patients WHERE global_id = ? LIMIT 1`, [m[0].global_id]);
      if (p.length) return p[0];
    }
  }
  if (is12DigitId(key)) {
    const [r] = await pool.query(`SELECT * FROM patients WHERE patientId = ? LIMIT 1`, [key]);
    if (r.length) return r[0];
  }
  return null;
}

/**
 * GET /api/unified/patient/:idOrLegacy
 * Minimal UnifiedPatient shape for your UI (can expand later)
 */
router.get('/patient/:idOrLegacy', async (req, res) => {
  try {
    const patient = await resolvePatient(req.params.idOrLegacy);
    if (!patient) return res.status(404).json({ error: 'Not found' });

    // optional: fetch legacy ids
    const [legacy] = await pool.query(
      `SELECT legacy_id, source FROM patient_ids WHERE global_id = ?`,
      [patient.global_id]
    );

    // minimal shape your TS expects
    const unified = {
      global_id: patient.global_id,
      patient,
      legacy_ids: (legacy || []).map(r => ({ legacy_id: r.legacy_id, source: r.source })),
      lab_reports: [],   // fill later if needed
      sales: [],         // fill later if needed
      sale_lines: []     // fill later if needed
    };

    res.json(unified);
  } catch (err) {
    console.error('❌ [/unified/patient] error:', err);
    res.status(500).json({ error: 'Database error' });
  }
});

module.exports = router;
