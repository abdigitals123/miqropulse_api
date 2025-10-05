const express = require('express');
const router = express.Router();
const pool = require('./dbconfig');

router.get('/', async (_req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT po.*, s.name AS supplier
         FROM purchase_orders po
         JOIN suppliers s ON s.id = po.supplier_id
         ORDER BY po.id DESC`
    );
    res.json(rows);
  } catch (err) {
    console.error('❌ [PO] GET error:', err);
    res.status(500).json({ error: 'Database error' });
  }
});

router.post('/', async (req, res) => {
  try {
    const { supplier_id, date, amount, status } = req.body;
    const [[{ count }]] = await pool.query('SELECT COUNT(*) AS count FROM purchase_orders');
    const po_code = `PO${String(Number(count) + 1).padStart(3, '0')}`;
    const [result] = await pool.query(
      `INSERT INTO purchase_orders (po_code, supplier_id, date, amount, status)
       VALUES (?,?,?,?,?)`,
      [po_code, supplier_id, date, amount, status || 'Pending']
    );
    res.status(201).json({ id: result.insertId, po_code });
  } catch (err) {
    console.error('❌ [PO] POST error:', err);
    res.status(400).json({ error: err.message });
  }
});

module.exports = router;
