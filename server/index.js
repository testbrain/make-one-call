const express = require('express');
const https = require('https');
const http = require('http');
const fs = require('fs');
const path = require('path');
const { Server } = require('socket.io');
const mongoose = require('mongoose');
require('dotenv').config();
const socketHandler = require('./socketHandler');

const app = express();

// Serve static files from public folder
app.use(express.static(path.join(__dirname, '..', 'public')));

// MongoDB connection
const MONGODB_URI = process.env.MONGODB_URI;

if (MONGODB_URI) {
  console.log('Connecting to MongoDB...');
  mongoose.connect(MONGODB_URI)
    .then(() => console.log('✅ MongoDB Atlas connected'))
    .catch((err) => {
      console.error('❌ MongoDB error:', err.message);
      console.log('⚠️ Server continuing without database');
    });
} else {
  console.log('⚠️ No MONGODB_URI found, running without database');
}

// Create HTTP server (Render provides SSL termination)
const server = http.createServer(app);

// Socket.io with CORS for your domain
const io = new Server(server, {
  cors: {
    origin: "*", // Allow all origins for now
    methods: ["GET", "POST"]
  },
  transports: ['websocket', 'polling']
});

// Socket.io logic
socketHandler(io);

// Use Render's PORT or default 3000
const PORT = process.env.PORT || 3000;
server.listen(PORT, '0.0.0.0', () => {
  console.log(`🚀 Server running on port ${PORT}`);
  console.log(`📝 Access at http://localhost:${PORT}`);
});