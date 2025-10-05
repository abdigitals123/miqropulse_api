const mysql = require('mysql2/promise');

// ✅ Create MySQL connection pool
const poolPromise = mysql.createPool({
    host: 'localhost',         // 🔹 Your MySQL host
    user: 'root',              // 🔹 MySQL username
    password: 'sriram@123',        // 🔹 MySQL password
    database: 'Miqropulselab', // 🔹 Database name
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0
});

// ✅ Test connection
(async () => {
    try {
        const conn = await poolPromise.getConnection();
        console.log('✅ MySQL Connected');
        conn.release();
    } catch (err) {
        console.error('❌ Database connection failed:', err.message);
        process.exit(1);
    }
})();

module.exports = poolPromise;
