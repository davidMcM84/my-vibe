const express = require('express');
const path = require('path');
const skillsRouter = require('./routes/skills');
const projectsRouter = require('./routes/projects');
const epicsRouter = require('./routes/epics');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());

// Serve static frontend assets
app.use(express.static(path.join(__dirname, '../public')));

// Mount REST APIs
app.use('/api/skills', skillsRouter);
app.use('/api/projects', projectsRouter);
app.use('/api/epics', epicsRouter);

// Health check endpoint
app.get('/api/health', (req, res) => {
  res.json({ status: 'OK', timestamp: new Date().toISOString() });
});

// Fallback to index.html for SPA routing
app.use((req, res, next) => {
  if (req.method === 'GET' && !req.path.startsWith('/api')) {
    return res.sendFile(path.join(__dirname, '../public/index.html'));
  }
  next();
});


if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`MyVibe REST API & Web Dashboard running on port ${PORT}`);
  });
}

module.exports = app;

