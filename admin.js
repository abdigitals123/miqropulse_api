// MIQROPULSE_API/admin.js
const express = require('express');
const router = express.Router();
const pool = require('./dbconfig');
const { verifyToken, isAdmin } = require('./auth');

router.use(verifyToken, isAdmin);

router.get('/admin/summary', async (req, res) => {
    try {
        const [[{ today_sales }]] = await pool.query(
            `SELECT COALESCE(SUM(total),0) AS today_sales FROM sales WHERE DATE(created_at)=CURDATE()`);
        const [[{ month_sales }]] = await pool.query(
            `SELECT COALESCE(SUM(total),0) AS month_sales FROM sales WHERE YEAR(created_at)=YEAR(CURDATE()) AND MONTH(created_at)=MONTH(CURDATE())`);
        const [[{ total_patients }]] = await pool.query(`SELECT COUNT(*) AS total_patients FROM patients`);
        const [[{ pending_dues }]] = await pool.query(`SELECT COALESCE(SUM(amountDue),0) AS pending_dues FROM reports WHERE amountDue > 0`);
        const [[{ low_stock }]] = await pool.query(`SELECT COUNT(*) AS low_stock FROM medicines WHERE stock <= reorder_level`);
        const [[{ expiring_30 }]] = await pool.query(
            `SELECT COUNT(*) AS expiring_30 FROM medicines WHERE expiry IS NOT NULL AND expiry < DATE_ADD(CURDATE(), INTERVAL 30 DAY)`);
        const [[{ lab_reports_today }]] = await pool.query(
            `SELECT COUNT(*) AS lab_reports_today FROM reports WHERE DATE(entryDate)=CURDATE()`);
        const [[{ samples_in_transit }]] = await pool.query(
            `SELECT COUNT(*) AS samples_in_transit FROM report_tests WHERE status='in_transit'`);

        const [recent_sales] = await pool.query(
            `SELECT id, bill_no, customer_name, total, created_at FROM sales ORDER BY created_at DESC LIMIT 7`);

        const [low_stock_items] = await pool.query(
            `SELECT id, name, batch, stock, reorder_level FROM medicines WHERE stock <= reorder_level ORDER BY stock ASC LIMIT 7`);

        const [recent_reports] = await pool.query(
            `SELECT id, patientName, testAmount, amountPaid, amountDue, entryDate FROM reports ORDER BY updated_at DESC LIMIT 7`);

        res.json({
            kpis: { today_sales, month_sales, total_patients, pending_dues, low_stock, expiring_30, lab_reports_today, samples_in_transit },
            tables: { recent_sales, low_stock_items, recent_reports }
        });
    } catch (err) { res.status(500).json({ message: 'Internal Server Error', error: err.message }); }
});

router.get('/admin/users', async (_req, res) => {
    try {
        const [rows] = await pool.query(`SELECT id, name, email, role, is_active, create_date, change_date FROM users ORDER BY id DESC`);
        res.json(rows);
    } catch (err) { res.status(500).json({ message: 'Failed to fetch users', error: err.message }); }
});

router.patch('/admin/users/:id', async (req, res) => {
    const { id } = req.params; const { role, is_active } = req.body;
    try {
        const fields = [], values = [];
        if (role) { fields.push('role=?'); values.push(role); }
        if (typeof is_active === 'number') { fields.push('is_active=?'); values.push(is_active); }
        if (!fields.length) return res.status(400).json({ message: 'Nothing to update' });
        values.push(id);
        await pool.query(`UPDATE users SET ${fields.join(', ')} WHERE id=?`, values);
        res.json({ success: true });
    } catch (err) { res.status(500).json({ message: 'Failed to update user', error: err.message }); }
});

module.exports = router;
