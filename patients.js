// routes/patients.js
const express = require('express');
const router = express.Router();

// NOTE: keep this path consistent with your project
const pool = require('./dbconfig');

/* ---------------- helpers ---------------- */

function toNull(v) {
  if (v === undefined || v === null) return null;
  const s = String(v).trim();
  return s === '' ? null : s;
}

function normDate(d) {
  if (!d) return null;
  const t = new Date(String(d));
  if (isNaN(+t)) return null;
  // YYYY-MM-DD
  return t.toISOString().slice(0, 10);
}

function is12DigitId(v) {
  return typeof v === 'string' && /^\d{12}$/.test(v);
}

function isNumeric(v) {
  return (typeof v === 'number' && Number.isFinite(v)) ||
         (typeof v === 'string' && /^\d+$/.test(v));
}

/** Generate a 12-digit id inside a transaction: YYYYMMDD + 4-digit seq */
async function generatePatientId12(conn) {
  const [[{ d }]] = await conn.query(`SELECT DATE_FORMAT(CURDATE(), '%Y%m%d') AS d`);
  const prefix = d;

  // lock the highest legacy patientId for today to avoid races
  const [rows] = await conn.query(
    `SELECT patientId
       FROM patients
      WHERE patientId LIKE CONCAT(?, '%')
      ORDER BY patientId DESC
      LIMIT 1
      FOR UPDATE`,
    [prefix]
  );

  let next = 1;
  if (rows.length) {
    const last = rows[0].patientId || '';
    const suffix = parseInt(String(last).slice(8), 10);
    next = Number.isFinite(suffix) ? suffix + 1 : 1;
  }
  return prefix + String(next).padStart(4, '0');
}

/** Resolve a patient row by: numeric id, global_id, patientId, or any legacy in patient_ids */
async function resolvePatient(idOrPid) {
  const key = String(idOrPid || '').trim();
  if (!key) return null;

  // 1) numeric DB id
  if (isNumeric(key)) {
    const [r] = await pool.query(
      `SELECT * FROM patients WHERE id = ? LIMIT 1`,
      [Number(key)]
    );
    if (r.length) return r[0];
  }

  // 2) direct match on patients.global_id or patients.patientId
  {
    const [r] = await pool.query(
      `SELECT * FROM patients WHERE global_id = ? OR patientId = ? LIMIT 1`,
      [key, key]
    );
    if (r.length) return r[0];
  }

  // 3) legacy mapping -> global_id -> patients
  {
    const [m] = await pool.query(
      `SELECT global_id FROM patient_ids WHERE legacy_id = ? LIMIT 1`,
      [key]
    );
    if (m.length) {
      const [p] = await pool.query(
        `SELECT * FROM patients WHERE global_id = ? LIMIT 1`,
        [m[0].global_id]
      );
      if (p.length) return p[0];
    }
  }

  // 4) be extra tolerant: if it's a 12-digit id and we somehow missed it
  if (is12DigitId(key)) {
    const [r] = await pool.query(
      `SELECT * FROM patients WHERE patientId = ? LIMIT 1`,
      [key]
    );
    if (r.length) return r[0];
  }

  return null;
}

/* ---------------- routes ---------------- */

/**
 * GET /api/patients
 * Optional ?q= search (patientId/global_id/name/phone/email), returns basic fields + derived last_visit
 */
router.get('/', async (req, res) => {
  try {
    const q = (req.query.q || '').toString().trim().toLowerCase();
    const where = q
      ? `WHERE LOWER(CONCAT_WS(' ',
           p.global_id, p.patientId, p.patientName, p.contactNumber, p.email
         )) LIKE ?`
      : '';
    const params = q ? [`%${q}%`] : [];

    // NOTE: keep LEFT JOINs lenient — if you don’t have these tables/columns, comment them out.
    const sql = `
      SELECT
        p.id, p.global_id, p.patientId, p.patientName, p.gender, p.age,
        p.contactNumber, p.email, p.address, p.dob, p.allergies,
        DATE_FORMAT(
          MAX(
            GREATEST(
              COALESCE(p.last_visit, '1970-01-01'),
              COALESCE(s.created_at, '1970-01-01'),
              COALESCE(r.entryDate,  '1970-01-01')
            )
          ),
          '%Y-%m-%d'
        ) AS last_visit
      FROM patients p
      /* If your schema differs, adjust or comment these joins: */
      LEFT JOIN sales   s
        ON (s.patient_global_id = p.global_id OR s.patientId = p.patientId)
      LEFT JOIN reports r
        ON (r.patient_global_id = p.global_id OR r.patientId = p.patientId)
      ${where}
      GROUP BY
        p.id, p.global_id, p.patientId, p.patientName, p.gender, p.age,
        p.contactNumber, p.email, p.address, p.dob, p.allergies
      ORDER BY p.id DESC
    `;

    const [rows] = await pool.query(sql, params);
    res.json(rows);
  } catch (err) {
    console.error('❌ [patients] GET list error:', err);
    res.status(500).json({ error: 'Database error' });
  }
});

/**
 * ✅ Unified lookup endpoint
 * GET /api/patients/lookup/:idOrLegacy
 * Works with numeric id, global_id, legacy_id (patient_ids), or 12-digit patientId
 */
router.get('/lookup/:idOrLegacy', async (req, res) => {
  try {
    const found = await resolvePatient(req.params.idOrLegacy);
    if (!found) return res.status(404).json({ error: 'Not found' });
    res.json(found);
  } catch (err) {
    console.error('❌ [patients] GET lookup error:', err);
    res.status(500).json({ error: 'Database error' });
  }
});

/**
 * Optional convenience routes (specific and non-conflicting)
 * - by numeric DB id
 * - by exact 12-digit patientId
 */
router.get('/by-id/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) return res.status(400).json({ error: 'Invalid id' });
    const [rows] = await pool.query(
      'SELECT * FROM patients WHERE id = ? LIMIT 1',
      [id]
    );
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    res.json(rows[0]);
  } catch (err) {
    console.error('❌ [patients] GET by-id error:', err);
    res.status(500).json({ error: 'Database error' });
  }
});

router.get('/by-patientId/:patientId', async (req, res) => {
  try {
    const pid = String(req.params.patientId || '').trim();
    const [rows] = await pool.query(
      'SELECT * FROM patients WHERE patientId = ? LIMIT 1',
      [pid]
    );
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    res.json(rows[0]);
  } catch (err) {
    console.error('❌ [patients] GET by-patientId error:', err);
    res.status(500).json({ error: 'Database error' });
  }
});

/**
 * POST /api/patients
 * Create or upsert by UNIQUE(global_id) or UNIQUE(patientId)
 */
router.post('/', async (req, res) => {
  const body = req.body || {};
  const {
    global_id,
    patientId,
    patientName,
    gender,
    age,
    contactNumber,
    email,
    address,
    dob,
    allergies,
    last_visit,
    legacy_source // optional: 'lab' | 'pharmacy' | 'other'
  } = body;

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    // decide IDs
    let finalGlobal = toNull(global_id);
    let finalLegacy = toNull(patientId);

    if (!finalGlobal && !finalLegacy) {
      // generate a 12-digit and use for both
      const gen = await generatePatientId12(conn);
      finalGlobal = gen;
      finalLegacy = gen;
    } else if (!finalGlobal && finalLegacy) {
      // set global to provided legacy
      finalGlobal = finalLegacy;
    } else if (finalGlobal && !finalLegacy) {
      // keep legacy same as global by default
      finalLegacy = finalGlobal;
    }

    // Upsert patients by global_id
    await conn.query(
      `INSERT INTO patients
         (global_id, patientId, patientName, gender, age, contactNumber, email, address, dob, allergies, last_visit, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?, NOW(), NOW())
       ON DUPLICATE KEY UPDATE
         patientId     = VALUES(patientId),
         patientName   = VALUES(patientName),
         gender        = VALUES(gender),
         age           = VALUES(age),
         contactNumber = VALUES(contactNumber),
         email         = VALUES(email),
         address       = VALUES(address),
         dob           = VALUES(dob),
         allergies     = VALUES(allergies),
         last_visit    = VALUES(last_visit),
         updated_at    = NOW()`,
      [
        finalGlobal,
        finalLegacy,
        toNull(patientName),
        toNull(gender),
        age != null ? Number(age) : null,
        toNull(contactNumber),
        toNull(email),
        toNull(address),
        normDate(dob),
        toNull(allergies),
        normDate(last_visit)
      ]
    );

    // Ensure mapping row for legacy → global (safe with IGNORE)
    const source = ['lab', 'pharmacy', 'other'].includes((legacy_source || '').toLowerCase())
      ? (legacy_source || 'pharmacy').toLowerCase()
      : 'pharmacy';

    await conn.query(
      `INSERT IGNORE INTO patient_ids (global_id, legacy_id, source)
       VALUES (?,?,?)`,
      [finalGlobal, finalLegacy, source]
    );

    await conn.commit();
    res.status(201).json({ ok: true, global_id: finalGlobal, patientId: finalLegacy });
  } catch (err) {
    try { await conn.rollback(); } catch {}
    console.error('❌ [patients] POST error:', err);
    res.status(400).json({ error: err.sqlMessage || err.message || 'Insert failed' });
  } finally {
    conn.release();
  }
});

/**
 * PUT /api/patients/:id
 * Updates mutable fields (not global_id/patientId)
 */
router.put('/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) return res.status(400).json({ error: 'Invalid id' });

    const {
      patientName,
      gender,
      age,
      contactNumber,
      email,
      address,
      dob,
      allergies,
      last_visit,
    } = req.body || {};

    const [result] = await pool.query(
      `UPDATE patients SET
         patientName   = ?,
         gender        = ?,
         age           = ?,
         contactNumber = ?,
         email         = ?,
         address       = ?,
         dob           = ?,
         allergies     = ?,
         last_visit    = ?,
         updated_at    = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [
        toNull(patientName),
        toNull(gender),
        age != null ? Number(age) : null,
        toNull(contactNumber),
        toNull(email),
        toNull(address),
        normDate(dob),
        toNull(allergies),
        normDate(last_visit),
        id,
      ]
    );

    if (!result.affectedRows) return res.status(404).json({ error: 'Patient not found' });
    res.json({ ok: true });
  } catch (err) {
    console.error('❌ [patients] PUT error:', err);
    res.status(400).json({ error: err.sqlMessage || err.message });
  }
});

module.exports = router;
