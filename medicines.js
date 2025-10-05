// medicines.js
const express = require('express');
const router = express.Router();
const pool = require('./dbconfig');

/* ------------------------- helpers ------------------------- */
function toSqlDateTime(value) {
  if (!value) return null;
  const d = new Date(String(value));
  if (isNaN(+d)) return null;
  // MySQL DATETIME: 'YYYY-MM-DD HH:MM:SS'
  return d.toISOString().slice(0, 19).replace('T', ' ');
}
function n(x, def = 0) {
  const v = Number(x);
  return Number.isFinite(v) ? v : def;
}

/* Log each call for easier debugging */
router.use((req, _res, next) => {
  console.log(`[medicines] ${req.method} ${req.originalUrl}`);
  next();
});

/* ============================== GET /api/medicines?q= ============================== */
/* ============================== GET /api/medicines?q= ============================== */
router.get('/', async (req, res) => {
  try {
    const q = (req.query.q || '').toString().trim().toLowerCase();

    const baseSelect = `
      SELECT m.*,
             s.name AS supplier_name
      FROM medicines m
      LEFT JOIN suppliers s ON s.id = m.supplier_id
    `;

    const sql = q
      ? `${baseSelect}
         WHERE LOWER(CONCAT_WS(' ',
           m.name, m.generic_name, m.composition, m.compound,
           m.batch, m.barcode, m.category
         )) LIKE ?
         ORDER BY m.id DESC`
      : `${baseSelect}
         ORDER BY m.id DESC`;

    const params = q ? [`%${q}%`] : [];
    const [rows] = await pool.query(sql, params);

    // Normalize numbers (only if present)
    const out = rows.map(r => ({
      ...r,
      stock: r.stock != null ? Number(r.stock) : 0,
      price: r.price != null ? Number(r.price) : 0,
      mrp:   r.mrp   != null ? Number(r.mrp)   : 0,
      purchase_price: r.purchase_price != null ? Number(r.purchase_price) : 0,
      sale_price:     r.sale_price     != null ? Number(r.sale_price)     : 0,
      sgst_percent:   r.sgst_percent   != null ? Number(r.sgst_percent)   : null,
      cgst_percent:   r.cgst_percent   != null ? Number(r.cgst_percent)   : null,
    }));

    return res.json(out); // 200
  } catch (err) {
    console.error('❌ [medicines] GET error:', err);
    return res.status(500).json({ error: 'Database error' });
  }
});


/* ============================== POST /api/medicines ============================== */
router.post('/', async (req, res) => {
  try {
    let {
      name, generic_name, genericName,
      composition, compound,
      batch, barcode, supplier_id,
      stock, price, mrp, expiry,
      purchase_price, sale_price,
      sgst_percent, cgst_percent,
      location, notes, category
    } = req.body || {};

    name = (name || '').trim();
    generic_name = (generic_name ?? genericName ?? '').trim() || null;
    composition = (composition || '').trim() || null;
    compound = (compound || '').trim() || null;
    batch = (batch || '').trim();
    barcode = (barcode || '').trim() || null;

    const expirySql = toSqlDateTime(expiry);
    if (!name || !batch || !expirySql) {
      return res.status(400).json({ error: 'name, batch, valid expiry are required' });
    }
    if (purchase_price == null || sale_price == null) {
      return res.status(400).json({ error: 'purchase_price and sale_price are required' });
    }

    const sql = `
      INSERT INTO medicines
      (name, generic_name, composition, compound,
       batch, barcode, supplier_id,
       stock, price, mrp, expiry,
       purchase_price, sale_price, sgst_percent, cgst_percent,
       location, notes, category, created_at, updated_at)
      VALUES (?,?,?,?, ?,?,?, ?,?,?, ?, ?,?,?, ?, ?,?,?, NOW(), NOW())
    `;
    const params = [
      name, generic_name, composition, compound,
      batch, barcode, (supplier_id ?? null),
      n(stock, 0), n(price, 0), n(mrp ?? sale_price, 0), expirySql,
      n(purchase_price, 0), n(sale_price, 0),
      (sgst_percent != null ? Number(sgst_percent) : null),
      (cgst_percent != null ? Number(cgst_percent) : null),
      (location || null), (notes || null), (category || null),
    ];

    const [r] = await pool.query(sql, params);
    return res.status(201).json({ id: r.insertId });
  } catch (err) {
    // Handle UNIQUE barcode nicely
    if (err && err.code === 'ER_DUP_ENTRY' && String(err.sqlMessage || '').includes('barcode')) {
      return res.status(409).json({ error: 'Barcode already exists' });
    }
    console.error('❌ [medicines] POST error:', err);
    return res.status(500).json({ error: 'Database error' });
  }
});

/* ============================== GET /api/medicines/:id ============================== */
router.get('/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) return res.status(400).json({ error: 'Invalid id' });

    const [rows] = await pool.query(
      `SELECT m.*, s.name AS supplier_name
         FROM medicines m
         LEFT JOIN suppliers s ON s.id = m.supplier_id
        WHERE m.id = ? LIMIT 1`,
      [id]
    );
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    const r = rows[0];
    return res.json({
      ...r,
      stock: n(r.stock, 0),
      price: n(r.price, 0),
      mrp: n(r.mrp, 0),
      purchase_price: r.purchase_price == null ? 0 : n(r.purchase_price, 0),
      sale_price: r.sale_price == null ? 0 : n(r.sale_price, 0),
      sgst_percent: r.sgst_percent == null ? null : Number(r.sgst_percent),
      cgst_percent: r.cgst_percent == null ? null : Number(r.cgst_percent),
    });
  } catch (err) {
    console.error('❌ [medicines] GET/:id error:', err);
    return res.status(500).json({ error: 'Database error' });
  }
});

/* ============================== PUT /api/medicines/:id ============================== */
const ALLOWED_COLS = [
  'name','generic_name','composition','compound',
  'barcode','batch','supplier_id',
  'stock','price','mrp','expiry',
  'purchase_price','sale_price','sgst_percent','cgst_percent',
  'location','notes','category'
];

router.put('/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) return res.status(400).json({ message: 'Invalid id' });

    const incoming = req.body || {};
    const data = {};
    for (const k of ALLOWED_COLS) {
      if (Object.prototype.hasOwnProperty.call(incoming, k)) {
        data[k] = incoming[k];
      }
    }

    // Normalize numbers
    if ('stock' in data) data.stock = data.stock == null ? null : n(data.stock);
    if ('mrp' in data) data.mrp = data.mrp == null ? null : n(data.mrp);
    if ('price' in data) data.price = data.price == null ? null : n(data.price);
    if ('purchase_price' in data) data.purchase_price = data.purchase_price == null ? null : n(data.purchase_price);
    if ('sale_price' in data) data.sale_price = data.sale_price == null ? null : n(data.sale_price);
    if ('sgst_percent' in data) data.sgst_percent = data.sgst_percent == null ? null : Number(data.sgst_percent);
    if ('cgst_percent' in data) data.cgst_percent = data.cgst_percent == null ? null : Number(data.cgst_percent);

    // Normalize date
    if ('expiry' in data) {
      data.expiry = toSqlDateTime(data.expiry);
      if (incoming.expiry && !data.expiry) {
        return res.status(400).json({ message: 'Invalid expiry' });
      }
    }

    const fields = Object.keys(data);
    if (!fields.length) return res.status(400).json({ message: 'No fields to update' });

    const setSql = fields.map(f => `${f} = ?`).join(', ') + ', updated_at = NOW()';
    const params = fields.map(f => data[f]).concat(id);

    const [result] = await pool.query(`UPDATE medicines SET ${setSql} WHERE id = ?`, params);
    if (!result.affectedRows) return res.status(404).json({ message: 'Medicine not found' });

    const [rows] = await pool.query('SELECT * FROM medicines WHERE id = ?', [id]);
    const r = rows[0];
    return res.json({
      ...r,
      stock: n(r.stock, 0),
      price: n(r.price, 0),
      mrp: n(r.mrp, 0),
      purchase_price: r.purchase_price == null ? 0 : n(r.purchase_price, 0),
      sale_price: r.sale_price == null ? 0 : n(r.sale_price, 0),
      sgst_percent: r.sgst_percent == null ? null : Number(r.sgst_percent),
      cgst_percent: r.cgst_percent == null ? null : Number(r.cgst_percent),
    });
  } catch (err) {
    // Handle UNIQUE barcode on update
    if (err && err.code === 'ER_DUP_ENTRY' && String(err.sqlMessage || '').includes('barcode')) {
      return res.status(409).json({ error: 'Barcode already exists' });
    }
    console.error('PUT /api/medicines/:id failed:', err.code, err.sqlMessage || err.message);
    return res.status(500).json({ message: 'Update failed' });
  }
});

/* ============================== DELETE /api/medicines/:id ============================== */
router.delete('/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) return res.status(400).json({ error: 'Invalid id' });

    await pool.query('DELETE FROM medicines WHERE id = ?', [id]);
    return res.json({ ok: true });
  } catch (err) {
    if (err && err.code === 'ER_ROW_IS_REFERENCED_2') {
      return res.status(409).json({ error: 'Cannot delete: medicine has sale items' });
    }
    console.error('❌ [medicines] DELETE error:', err);
    return res.status(500).json({ error: 'Database error' });
  }
});

module.exports = router;
