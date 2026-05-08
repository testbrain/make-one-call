const mongoose = require('mongoose');

const callLogSchema = new mongoose.Schema({
  user1: {
    type: String,
    required: true
  },
  user2: {
    type: String,
    required: true
  },
  startedAt: {
    type: Date,
    default: Date.now
  },
  endedAt: {
    type: Date
  },
  duration: {
    type: Number  // in seconds
  },
  status: {
    type: String,
    enum: ['active', 'ended', 'missed'],
    default: 'active'
  }
});

module.exports = mongoose.model('CallLog', callLogSchema);