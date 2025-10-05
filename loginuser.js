const pool = require('./dbconfig');
const bcrypt = require('bcryptjs'); // ✅ using bcryptjs

// ✅ Login API (MySQL)
async function loginuser(req, res) {
    const { email, password } = req.body;

    try {
        const [rows] = await pool.query(
            'SELECT id, name, email, password FROM users WHERE email = ?',
            [email]
        );

        if (rows.length > 0) {
            const user = rows[0];
            const isPasswordValid = await bcrypt.compare(password, user.password);

            if (isPasswordValid) {
                const { password, ...userWithoutPassword } = user; // remove password
                return res.status(200).json({
                    success: true,
                    user: userWithoutPassword,
                    message: "Login successful"
                });
            } else {
                return res.status(400).json({ success: false, message: "Invalid email or password" });
            }
        } else {
            return res.status(400).json({ success: false, message: "Invalid email or password" });
        }
    } catch (err) {
        console.error("❌ Error querying MySQL:", err.message);
        res.status(500).json({ success: false, message: "Internal Server Error", error: err.message });
    }
}

// ✅ Forgot Password API (MySQL)
async function forgotPassword(req, res) {
    const { email, password } = req.body;

    if (!email || !password) {
        return res.status(400).json({ success: false, message: "Email and new password are required" });
    }

    try {
        const [rows] = await pool.query(
            'SELECT id FROM users WHERE email = ?',
            [email]
        );

        if (rows.length === 0) {
            return res.status(404).json({ success: false, message: "User not found with this email" });
        }

        const userId = rows[0].id;

        // Hash new password
        const hashedPassword = await bcrypt.hash(password, 10);

        await pool.query(
            'UPDATE users SET password = ? WHERE id = ?',
            [hashedPassword, userId]
        );

        console.log(`✅ Password updated for user ID ${userId}`);
        return res.status(200).json({ success: true, message: "Password updated successfully" });
    } catch (err) {
        console.error("❌ Error updating password:", err.message);
        res.status(500).json({ success: false, message: "Internal Server Error", error: err.message });
    }
}

module.exports = {
    loginuser,
    forgotPassword
};
