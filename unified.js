// /api/unified.js
const express = require('express');
const router = express.Router();
const pool = require('./dbconfig');

// Helper: find a global_id from any of: exact global_id OR legacy_id
async function resolveGlobalId(idOrLegacy) {
  const id = String(idOrLegacy).trim();
  // Try exact global
  const [a] = await pool.query(
    'SELECT global_id FROM patients WHERE global_id=?', [id]
  );
  if (a.length) return a[0].global_id;

  // Try legacy map
  const [b] = await pool.query(
    'SELECT global_id FROM patient_ids WHERE legacy_id=?', [id]
  );
  if (b.length) return b[0].global_id;

  return null;
}

/** Link an old id (lab/pharmacy) to a global_id (create global if needed) */
router.post('/link-ids', async (req, res) => {
  try {
    let { oldId, oldIdSource, newId } = req.body || {};
    oldId = (oldId || '').trim();
    newId = (newId || '').trim();
    oldIdSource = (oldIdSource || 'other').toLowerCase();

    if (!oldId || !newId) {
      return res.status(400).json({ error: 'oldId and newId are required' });
    }
    // Ensure a patient row exists with newId as global_id
    const [p] = await pool.query('SELECT * FROM patients WHERE global_id=?', [newId]);
    if (!p.length) {
      // You can instead 422 here if you want user to create patient first
      await pool.query(
        'INSERT INTO patients (global_id, patientName) VALUES (?, ?)',
        [newId, '']
      );
    }

    // Upsert mapping
    await pool.query(
      'INSERT INTO patient_ids (global_id, legacy_id, source) VALUES (?,?,?) ' +
      'ON DUPLICATE KEY UPDATE global_id=VALUES(global_id), source=VALUES(source)',
      [newId, oldId, oldIdSource]
    );

    // Optionally backfill lab_reports/sales here (quick example)
    await pool.query(
      'UPDATE lab_reports SET patient_global_id=? WHERE lab_patient_id=?',
      [newId, oldId]
    );
    await pool.query(
      'UPDATE sales SET patient_global_id=? WHERE customer_id=?',
      [newId, oldId]
    );

    res.json({ ok: true, global_id: newId });
  } catch (err) {
    console.error('[unified] link-ids error', err);
    res.status(500).json({ error: 'Server error' });
  }
});

/** Get a unified patient view: profile + lab + pharmacy */
router.get('/patient/:id', async (req, res) => {
  try {
    const idOrLegacy = req.params.id;
    const global = await resolveGlobalId(idOrLegacy);
    if (!global) return res.status(404).json({ error: 'Patient not found' });

    const [[patient]] = await pool.query(
      'SELECT * FROM patients WHERE global_id=?', [global]
    );

    const [legacy] = await pool.query(
      'SELECT legacy_id, source FROM patient_ids WHERE global_id=? ORDER BY id', [global]
    );

    const [labReports] = await pool.query(
      'SELECT id, test_name, ordered_at, reported_at, status ' +
      'FROM lab_reports WHERE patient_global_id=? ORDER BY ordered_at DESC',
      [global]
    );

    const [sales] = await pool.query(
      'SELECT s.id, s.bill_no, s.created_at, s.total_amount ' +
      'FROM sales s WHERE s.patient_global_id=? ORDER BY s.created_at DESC',
      [global]
    );

    // Optionally expand medicine lines:
    const [saleLines] = await pool.query(
      'SELECT sl.sale_id, sl.medicine_name, sl.quantity, sl.price, sl.discount_percent ' +
      'FROM sale_lines sl JOIN sales s ON s.id=sl.sale_id WHERE s.patient_global_id=? ' +
      'ORDER BY sl.sale_id DESC',
      [global]
    );

    res.json({
      global_id: global,
      patient,
      legacy_ids: legacy,
      lab_reports: labReports,
      sales: sales,
      sale_lines: saleLines
    });
  } catch (err) {
    console.error('[unified] GET patient error', err);
    res.status(500).json({ error: 'Server error' });
  }
});

/** Search patients across global + legacy */
router.get('/search', async (req, res) => {
  try {
    const q = (req.query.q || '').toString().trim().toLowerCase();
    let rows = [];
    if (!q) {
      const [r] = await pool.query(
        'SELECT global_id, patientName, gender, contactNumber, email, last_visit FROM patients ORDER BY id DESC LIMIT 100'
      );
      rows = r;
    } else {
      const [r] = await pool.query(
        `SELECT p.global_id, p.patientName, p.gender, p.contactNumber, p.email, p.last_visit
           FROM patients p
           LEFT JOIN patient_ids pid ON pid.global_id = p.global_id
          WHERE LOWER(CONCAT_WS(' ', p.global_id, pid.legacy_id, p.patientName, p.contactNumber, p.email)) LIKE ?
          GROUP BY p.global_id
          ORDER BY p.id DESC`,
        [`%${q}%`]
      );
      rows = r;
    }
    res.json(rows);
  } catch (err) {
    console.error('[unified] search error', err);
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
