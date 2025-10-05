// routes/sales.js
const express = require('express');
const router = express.Router();
const pool = require('./dbconfig');

/** Resolve any incoming id (global, 12-char patientId or legacy) -> patients.global_id */
async function resolveGlobalId(conn, idOrLegacy) {
  const key = String(idOrLegacy || '').trim();
  if (!key) return null;

  const [p] = await conn.query(
    `SELECT global_id FROM patients WHERE global_id=? OR patientId=? LIMIT 1`,
    [key, key]
  );
  if (p.length) return p[0].global_id;

  try {
    const [m] = await conn.query(
      `SELECT global_id FROM patient_ids WHERE legacy_id=? LIMIT 1`,
      [key]
    );
    if (m.length) return m[0].global_id;
  } catch (_) { }

  return null;
}

/**
 * POST /api/sales/checkout
 * Creates a sale header + items, updates stock, returns bill_no + totals
 */
router.post('/checkout', async (req, res) => {
  try {
    const {
      customer_name,
      customer_phone,
      customer_gender,
      patientId,      // may be global or 12-char or legacy
      payment_mode,
      discount_percent,
      sgst_percent,
      cgst_percent,
      items
    } = req.body || {};

    if (!Array.isArray(items) || !items.length) {
      return res.status(400).json({ error: 'No items (items[] required)' });
    }

    // normalize item
    let normItems;
    try {
      normItems = items.map((it, idx) => {
        const medicine_id = Number(it.medicine_id);
        const name = String(it.name || '').trim();
        const price = Number(it.price);
        const quantity = Number(it.quantity);
        if (!Number.isInteger(medicine_id) || medicine_id <= 0) throw new Error(`Invalid medicine_id at index ${idx}`);
        if (!name) throw new Error(`Missing name at index ${idx}`);
        if (!Number.isFinite(price) || price < 0) throw new Error(`Invalid price at index ${idx}`);
        if (!Number.isInteger(quantity) || quantity <= 0) throw new Error(`Invalid quantity at index ${idx}`);
        return { medicine_id, name, price, quantity, line_total: +(price * quantity).toFixed(2) };
      });
    } catch (e) {
      return res.status(400).json({ error: e.message || 'Invalid items' });
    }

    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();

      // lock stock (also read purchase_price so we can store per-line cost)
      const medIds = [...new Set(normItems.map(i => i.medicine_id))];
      const ph = medIds.map(() => '?').join(',');
      const [locked] = await conn.query(
        `SELECT id, name, stock, purchase_price, sale_price, price
   FROM medicines
   WHERE id IN (${ph}) FOR UPDATE`,
        medIds
      );
      if (locked.length !== medIds.length) {
        await conn.rollback();
        return res.status(400).json({ error: 'One or more medicines not found' });
      }

      // stock check
      const need = new Map();
      for (const it of normItems) need.set(it.medicine_id, (need.get(it.medicine_id) || 0) + it.quantity);
      for (const row of locked) {
        const needed = need.get(row.id) || 0;
        if (row.stock < needed) {
          await conn.rollback();
          return res.status(409).json({ error: `Insufficient stock for ${row.name} (have ${row.stock}, need ${needed})` });
        }
      }

      // totals
      const subtotal = normItems.reduce((s, it) => s + it.price * it.quantity, 0);
      const discPct = Number(discount_percent || 0);
      const discount_amount = +(subtotal * (discPct / 100)).toFixed(2);
      const afterDisc = subtotal - discount_amount;
      const sgstPct = Number(sgst_percent || 0);
      const cgstPct = Number(cgst_percent || 0);
      const sgst_amount = +(afterDisc * (sgstPct / 100)).toFixed(2);
      const cgst_amount = +(afterDisc * (cgstPct / 100)).toFixed(2);
      const total = +(afterDisc + sgst_amount + cgst_amount).toFixed(2);

      // resolve global id (NULL for walk-in)
      const resolvedGlobalId = await resolveGlobalId(conn, patientId);

      // header (stores patient_global_id too)
      const [saleIns] = await conn.query(
        `INSERT INTO sales
         (bill_no, customer_name, customer_phone, customer_gender,
          patientId, patient_global_id, payment_mode,
          discount_percent, subtotal, discount_amount, gst_amount, total)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
        [
          'PENDING',
          customer_name || 'Walk-in Customer',
          customer_phone || null,
          customer_gender || 'na',
          patientId || 'WALKIN000000',
          resolvedGlobalId,
          payment_mode || 'cash',
          discPct,
          +subtotal.toFixed(2),
          +discount_amount.toFixed(2),
          +(sgst_amount + cgst_amount).toFixed(2),
          +total.toFixed(2)
        ]
      );

      const sale_id = saleIns.insertId;
      const bill_no = `BILL${1000 + sale_id}`;
      await conn.query(`UPDATE sales SET bill_no=? WHERE id=?`, [bill_no, sale_id]);

      // ---- detail lines (SAVE per-line purchase_price) ----
      const costById = new Map(
        locked.map(r => {
          const p = Number(r.purchase_price || 0);
          const sp = Number(r.sale_price || 0);
          const pr = Number(r.price || 0);
          const eff = p > 0 ? p : (sp > 0 ? sp : (pr > 0 ? pr : 0));
          return [r.id, eff];
        })
      );
      if (normItems.length) {
        const rows = normItems.map(i => [
          sale_id,
          i.medicine_id,
          i.name,
          +i.price.toFixed(2),
          i.quantity,
          +i.line_total.toFixed(2),
          +costById.get(i.medicine_id),   // ✅ non-zero when possible
          patientId || 'WALKIN000000'
        ]);

        const vals = rows.map(() => '(?,?,?,?,?,?,?,?)').join(',');
        await conn.query(
          `INSERT INTO sale_items
     (sale_id, medicine_id, name, price, quantity, line_total, purchase_price, patientId)
   VALUES ${vals}`,
          rows.flat()
        );
      }

      // stock decrement
      for (const [id, qty] of need.entries()) {
        await conn.query(`UPDATE medicines SET stock = stock - ? WHERE id = ?`, [qty, id]);
      }

      await conn.commit();
      res.status(201).json({
        bill_no,
        sale_id,
        subtotal: +subtotal.toFixed(2),
        discount_amount: +discount_amount.toFixed(2),
        sgst_amount: +sgst_amount.toFixed(2),
        cgst_amount: +cgst_amount.toFixed(2),
        total: +total.toFixed(2)
      });
    } catch (e) {
      try { await conn.rollback(); } catch { }
      console.error('❌ [sales] TX', e);
      res.status(400).json({ error: e.message });
    } finally {
      conn.release();
    }
  } catch (e) {
    console.error('❌ [sales] OUTER', e);
    res.status(400).json({ error: e.message || 'Bad Request' });
  }
});

/**
 * GET /api/sales
 * Paged list with search
 */
router.get('/', async (req, res) => {
  try {
    const qRaw = (req.query.q || '').toString().trim();
    const page = Math.max(parseInt(req.query.page || '1', 10), 1);
    const pageSize = Math.min(Math.max(parseInt(req.query.pageSize || '10', 10), 1), 100);
    const offset = (page - 1) * pageSize;

    const params = [];
    let where = '';
    if (qRaw) {
      where = `WHERE (bill_no LIKE ? OR customer_name LIKE ? OR customer_phone LIKE ?)`;
      const like = `%${qRaw}%`;
      params.push(like, like, like);
    }

    const [countRows] = await pool.query(
      `SELECT COUNT(*) AS total FROM sales ${where}`,
      params
    );
    const total = countRows?.[0]?.total ?? 0;

    const [rows] = await pool.query(
      `
      SELECT
        id,
        bill_no,
        customer_name,
        customer_phone,
        customer_gender,
        payment_mode,
        subtotal,
        discount_percent,
        discount_amount,
        gst_amount,
        total,
        created_at,
        patientId,
        patient_global_id
      FROM sales
      ${where}
      ORDER BY created_at DESC, id DESC
      LIMIT ? OFFSET ?
      `,
      [...params, pageSize, offset]
    );

    res.json({ page, pageSize, total, rows });
  } catch (err) {
    console.error('❌ [sales] GET error:', err);
    res.status(500).json({ error: 'Database error' });
  }
});

/**
 * GET /api/sales/:idOrBill
 * Fetch single sale header by numeric id OR bill_no
 */
router.get('/:idOrBill', async (req, res) => {
  try {
    const idOrBill = (req.params.idOrBill || '').trim();
    if (!idOrBill) return res.status(400).json({ error: 'Missing idOrBill' });

    let rows;
    if (/^\d+$/.test(idOrBill)) {
      [rows] = await pool.query(
        `SELECT
           id, bill_no, customer_name, customer_phone, customer_gender,
           payment_mode, discount_percent, subtotal, discount_amount, gst_amount,
           total, created_at, patientId, patient_global_id
         FROM sales
         WHERE id = ?
         LIMIT 1`,
        [Number(idOrBill)]
      );
    } else {
      [rows] = await pool.query(
        `SELECT
           id, bill_no, customer_name, customer_phone, customer_gender,
           payment_mode, discount_percent, subtotal, discount_amount, gst_amount,
           total, created_at, patientId, patient_global_id
         FROM sales
         WHERE bill_no = ?
         LIMIT 1`,
        [idOrBill]
      );
    }

    if (!rows.length) return res.status(404).json({ error: 'Sale not found' });
    res.json(rows[0]);
  } catch (err) {
    console.error('❌ [sales] GET/:idOrBill error:', err);
    res.status(500).json({ error: 'Database error' });
  }
});

/**
 * GET /api/sales/:idOrBill/items
 * Fetch items for a sale (id or bill_no)
 */
router.get('/:idOrBill/items', async (req, res) => {
  try {
    const idOrBill = (req.params.idOrBill || '').trim();
    if (!idOrBill) return res.status(400).json({ error: 'Missing idOrBill' });

    // resolve sale_id
    let rows;
    if (/^\d+$/.test(idOrBill)) {
      [rows] = await pool.query(`SELECT id FROM sales WHERE id=? LIMIT 1`, [Number(idOrBill)]);
    } else {
      [rows] = await pool.query(`SELECT id FROM sales WHERE bill_no=? LIMIT 1`, [idOrBill]);
    }
    if (!rows.length) return res.status(404).json({ error: 'Sale not found' });
    const saleId = rows[0].id;

    const [items] = await pool.query(
      `SELECT
         si.id,
         si.sale_id,
         si.medicine_id,
         si.name,
         si.price,
         si.quantity,
         si.line_total,
         si.purchase_price,          -- helpful for debugging COGS
         si.patientId
       FROM sale_items si
       WHERE si.sale_id = ?
       ORDER BY si.id ASC`,
      [saleId]
    );

    res.json(items);
  } catch (err) {
    console.error('❌ [sales] GET/:idOrBill/items error:', err);
    res.status(500).json({ error: 'Database error' });
  }
});

module.exports = router;
