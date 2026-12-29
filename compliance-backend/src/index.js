const express = require('express');
const cors = require('cors');
require('dotenv').config();
const db = require('./config/db'); // Init DB Pool

const app = express();
app.use(express.json()); // Allow parsing JSON bodies
app.use(cors());

// Health Check
app.get('/health', async (req, res) => {
  try {
    await db.query('SELECT 1');
    res.status(200).json({ status: 'ok', db: 'connected' });
  } catch (err) {
    res.status(503).json({ status: 'error', db: 'disconnected' });
  }
});

// Import Routes
const apiRoutes = require('./routes/apiRoutes');
const authRoutes = require('./routes/authRoutes');
app.use('/api', apiRoutes);
app.use('/api/auth', authRoutes);

const PORT = process.env.PORT || 3000;

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`🚀 Compliance Server running on port ${PORT}`);
  });
}

module.exports = app;
