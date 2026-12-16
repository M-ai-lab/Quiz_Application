const { Pool } = require('pg');
require('dotenv').config();
const connectionString = process.env.DATABASE_URL || '';
const isRender = connectionString.includes('render.com');
const pool = new Pool({
  connectionString,
  ssl: isRender ? { rejectUnauthorized: false } : false,
});

module.exports = pool;