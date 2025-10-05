const express = require('express');
const router = express.Router();
const poolPromise = require('./dbconfig'); // ✅ Only pool, no sql object needed

// ✅ API to get test amount by test name
router.get('/tests/amount', async (req, res) => {
    const testName = req.query.name; // Get test name from query string

    if (!testName) {
        return res.status(400).json({ message: 'Test name is required' });
    }

    try {
        // Get connection pool
        const pool = await poolPromise;

        // ✅ MySQL query (use ? for parameters)
        const [rows] = await pool.query(
            'SELECT TestAmount FROM TestAmounts WHERE TestName = ?',
            [testName]
        );

        if (rows.length > 0) {
            res.json({ amount: rows[0].TestAmount });
        } else {
            res.status(404).json({ message: 'Test not found' });
        }
    } catch (err) {
        console.error('❌ Database error:', err);
        res.status(500).json({ message: 'Server error', error: err.message });
    }
});

module.exports = router;
