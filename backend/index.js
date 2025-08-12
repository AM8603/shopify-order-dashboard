const express = require('express');
const cors = require('cors');
const path = require('path');
const jwt = require('jsonwebtoken');
const fs = require('fs');
require('dotenv').config();
const { getOrders } = require('./shopify');
const statusStore = require('./statusStore'); // ✅

const app = express();
const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'your_jwt_secret_key';

app.use(express.json());
app.use(cors());
app.use(express.static(path.join(__dirname, 'public')));

// JWT Auth Middleware
const authenticateToken = (req, res, next) => {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];
  if (!token) return res.status(401).json({ error: 'Unauthorized: No token provided' });

  jwt.verify(token, JWT_SECRET, (err, user) => {
    if (err) return res.status(403).json({ error: 'Forbidden: Invalid token' });
    req.user = user;
    next();
  });
};

// Auth Endpoints
app.post('/api/login', async (req, res) => {
  const { email, password } = req.body;
  if (email === 'csraccess1@gmail.com' && password === 'csr.123') {
    const user = { email, role: 'admin' };
    const token = jwt.sign(user, JWT_SECRET, { expiresIn: '1h' });
    return res.json({ token, user, message: 'Login successful' });
  }
  res.status(401).json({ error: 'Invalid email or password', message: 'Please check your credentials and try again' });
});

app.post('/api/logout', (req, res) => {
  res.json({ message: 'Logged out successfully' });
});

// Health Check
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', message: 'Server is running', timestamp: new Date().toISOString() });
});

// ✅ GET Orders with status override
app.get('/api/orders', authenticateToken, async (req, res) => {
  try {
    const { courier } = req.query;
    const orders = await getOrders({ courier });
    const statusOverrides = statusStore.getAllStatuses();

    // Apply overrides
    orders.forEach(o => {
      const override = statusOverrides[o.tracking_id?.toLowerCase()];
      if (override) {
        o.inventory_status = override;
      }
    });

    res.json(orders);
  } catch (error) {
    console.error('Failed to fetch orders:', error);
    res.status(500).json({ error: 'Failed to fetch orders' });
  }
});

// ✅ PATCH inventory_status by tracking_id — persist to JSON
app.patch('/api/orders/by-tracking/:trackingId/status', authenticateToken, async (req, res) => {
  const { trackingId } = req.params;
  const { inventory_status } = req.body;

  try {
    // Save to JSON immediately
    statusStore.setStatus(trackingId, inventory_status);
    console.log(`✅ Saved status override: ${trackingId} = ${inventory_status}`);

    // Try to fetch actual order (optional)
    const orders = await getOrders();
    const order = orders.find(o =>
      String(o.tracking_id || '').toLowerCase() === trackingId.toLowerCase()
    );

    if (!order) {
      return res.json({ message: `Status updated for ${trackingId}, but order not found`, updated: true });
    }

    return res.json({ message: `Updated ${trackingId} to ${inventory_status}`, order });
  } catch (err) {
    console.error('Status update error:', err);
    res.status(500).json({ message: 'Internal Server Error' });
  }
});

// Fallback route
app.get('*', (req, res) => {
  const token = (req.headers['authorization'] || '').split(' ')[1];
  if (!token) return res.sendFile(path.join(__dirname, 'public', 'login.html'));

  jwt.verify(token, JWT_SECRET, (err) => {
    if (err) return res.sendFile(path.join(__dirname, 'public', 'login.html'));
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
  });
});

app.listen(PORT, () => {
  console.log(`🚀 Server running at http://localhost:${PORT}`);
});
