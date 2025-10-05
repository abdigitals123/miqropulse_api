const pool = require('./dbconfig'); // ✅ MySQL connection
const bcrypt = require('bcryptjs');

async function registeruser(userData) {
  const { id, name, email, password } = userData;
  const createBy = id || 1;
  const createDate = new Date();
  const changeBy = id || 1;
  const changeDate = new Date();

  if (!name || !email || !password) {
    throw new Error('Missing required fields');
  }

  try {
    // ✅ Check if email already exists
    const [rows] = await pool.query('SELECT id FROM users WHERE email = ?', [email]);
    if (rows.length > 0) {
      throw new Error('Email already exists');
    }

    // ✅ Hash password
    const hashedPassword = await bcrypt.hash(password, 10);

    // ✅ Insert user
    await pool.query(
      `INSERT INTO users (name, email, password, create_by, create_date, change_by, change_date)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [name, email, hashedPassword, createBy, createDate, changeBy, changeDate]
    );

    return { name, email };
  } catch (err) {
    console.error('Error in registeruser:', err.message);
    throw err;
  }
}

module.exports = { registeruser };
