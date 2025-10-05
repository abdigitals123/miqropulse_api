const express = require('express');
const router = express.Router();
const pool = require('./dbconfig');

router.get('/', async (_req, res) => {
  try {
    const [rows] = await pool.query('SELECT * FROM suppliers ORDER BY id DESC');
    res.json(rows);
  } catch (err) {
    console.error('❌ [suppliers] GET error:', err);
    res.status(500).json({ error: 'Database error' });
  }
});

router.post('/', async (req, res) => {
  try {
    const { name, contact, gst, lastOrder } = req.body;
    const [result] = await pool.query(
      `INSERT INTO suppliers (name, contact, gst, last_order) VALUES (?,?,?,?)`,
      [name, contact || null, gst || null, lastOrder || null]
    );
    res.status(201).json({ id: result.insertId });
  } catch (err) {
    console.error('❌ [suppliers] POST error:', err);
    res.status(400).json({ error: err.message });
  }
});

router.put('/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { name, contact, gst, lastOrder } = req.body;
    await pool.query(
      `UPDATE suppliers SET name=?, contact=?, gst=?, last_order=? WHERE id=?`,
      [name, contact || null, gst || null, lastOrder || null, id]
    );
    res.json({ ok: true });
  } catch (err) {
    console.error('❌ [suppliers] PUT error:', err);
    res.status(400).json({ error: err.message });
  }
});

router.delete('/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    await pool.query('DELETE FROM suppliers WHERE id=?', [id]);
    res.json({ ok: true });
  } catch (err) {
    console.error('❌ [suppliers] DELETE error:', err);
    res.status(400).json({ error: err.message });
  }
});

module.exports = router;
