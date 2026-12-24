const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const morgan = require('morgan');
const usersRouter = require('./routes/users');
const notificationsRouter = require('./routes/notifications');

const app = express();

app.use(helmet());
app.use(cors());
app.use(morgan('dev'));
app.use(express.json());

app.get('/health', (req, res) => res.json({ status: 'ok' }));
app.use('/api/users', usersRouter);
app.use('/api/notifications', notificationsRouter);

// 404
app.use((req, res) => res.status(404).json({ error: 'Route not found' }));

// Error handler
app.use((err, req, res, next) => {
  console.error(err);
  res.status(err.status || 500).json({ error: err.message || 'Server error' });
});

module.exports = app;
