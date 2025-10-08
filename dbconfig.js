// D:\MIQROPULSE_API\dbconfig.js
const path = require('path');
const fs = require('fs');
const dotenv = require('dotenv');
const mysql = require('mysql2/promise');

// Try to load .env from CWD first (nodemon runs from project root), then from this file's dir.
const candidates = [
  path.resolve(process.cwd(), '.env'),
  path.resolve(__dirname, '.env'),
];

let loadedFrom = null;
for (const p of candidates) {
  if (fs.existsSync(p)) {
    dotenv.config({ path: p });
    loadedFrom = p;
    break;
  }
}

const must = (k) => {
  const v = process.env[k];
  if (!v) {
    console.error(`❌ Missing required env: ${k}. Make sure it exists in ${loadedFrom || '.env'}.`);
    process.exit(1);
  }
  return v;
};

const pool = mysql.createPool({
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT || 3306),
  user: must('DB_USER'),
  password: must('DB_PASSWORD'),
  database: must('DB_NAME'),
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
});

// TEMP debug (remove later)
console.log('[DB] using user=%s host=%s db=%s (env from: %s)',
  process.env.DB_USER, process.env.DB_HOST, process.env.DB_NAME, loadedFrom || 'default');

module.exports = pool;
