// dbconfig.js
require('dotenv').config();
const mysql = require('mysql2/promise');

function required(name) {
  const v = process.env[name];
  if (!v) throw new Error(`Missing required env: ${name}`);
  return v;
}

const pool = mysql.createPool({
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || 'miqro_api',        // sensible fallback
  password: process.env.DB_PASSWORD || 'Qtopglobal@9616', // match .env key
  database: process.env.DB_NAME || 'miqropulse',
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
});

// debug (temporary): see what user we actually use
console.log('[DB] Using user:', process.env.DB_USER || 'miqro_api',
            'host:', process.env.DB_HOST || '127.0.0.1',
            'db:', process.env.DB_NAME || 'miqropulse');

module.exports = pool;
