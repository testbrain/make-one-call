class UserManager {
  constructor() {
    this.onlineUsers = new Map(); // All online users (id -> userData)
    this.callerId = null; // Who initiated the call
    this.ringingUsers = new Set(); // Users who are seeing the ring notification
    this.ringTimeout = null; // 20 second timeout
    this.activePairs = new Map(); // Connected pairs
  }

  addUser(socketId, userData) {
    this.onlineUsers.set(socketId, {
      id: socketId,
      status: 'idle', // idle, ringing, connected
      connectedAt: new Date(),
      ...userData
    });
    console.log(`👤 User added: ${socketId}. Online: ${this.onlineUsers.size}`);
  }

  // User wants to find someone to talk to
startCalling(socketId) {
    const user = this.onlineUsers.get(socketId);
    if (!user) return null;

    // Check if someone else is already calling
    if (this.callerId && this.callerId !== socketId) {
      return { error: 'Another call is in progress. Please wait.' };
    }

    // Set this user as the caller
    this.callerId = socketId;
    user.status = 'calling';
    this.ringingUsers.clear();

    // Get all available users (not the caller, not already connected, idle or online)
    const availableUsers = [];
    this.onlineUsers.forEach((u, id) => {
      if (id !== socketId && 
          (u.status === 'idle' || u.status === 'online')) {
        availableUsers.push(id);
        u.status = 'ringing';
        this.ringingUsers.add(id);
      }
    });

    console.log(`📞 ${socketId} is calling. Ringing ${availableUsers.length} users`);

    // Set 20-second timeout
    this.clearRingTimeout();
    this.ringTimeout = setTimeout(() => {
      this.handleNoAnswer();
    }, 20000); // 20 seconds

    return {
      availableUsers,
      timeout: 20,
      callerId: socketId
    };
  }

  // A user picks up the call
  pickUpCall(answererId) {
    // Check if there's an active caller
    if (!this.callerId) return { error: 'No active call' };

    // Check if this user is being rung
    if (!this.ringingUsers.has(answererId)) {
      return { error: 'You are not being called' };
    }

    const caller = this.onlineUsers.get(this.callerId);
    const answerer = this.onlineUsers.get(answererId);

    if (!caller || !answerer) {
      this.resetCall();
      return { error: 'User no longer available' };
    }

    // Connect them
    this.activePairs.set(this.callerId, answererId);
    this.activePairs.set(answererId, this.callerId);
    
    caller.status = 'connected';
    answerer.status = 'connected';

    // Notify other ringing users that call was picked
    const otherUsers = [];
    this.ringingUsers.forEach(id => {
      if (id !== answererId) {
        otherUsers.push(id);
        const user = this.onlineUsers.get(id);
        if (user) user.status = 'idle';
      }
    });

    // Clear timeout and ringing list
    this.clearRingTimeout();
    this.ringingUsers.clear();

    return {
      callerId: this.callerId,
      answererId: answererId,
      otherUsers: otherUsers // Users who need to be notified that call was picked
    };
  }

  // No one answered within 20 seconds
  handleNoAnswer() {
    console.log('⏰ No one answered the call');
    
    if (this.callerId) {
      const caller = this.onlineUsers.get(this.callerId);
      if (caller) {
        return {
          callerId: this.callerId,
          timeout: true
        };
      }
    }
    
    this.resetCall();
    return null;
  }

  // Cancel the call (caller cancels before anyone picks up)
  cancelCall(socketId) {
    if (this.callerId !== socketId) return null;

    const ringingUserIds = Array.from(this.ringingUsers);
    
    // Reset all ringing users
    ringingUserIds.forEach(id => {
      const user = this.onlineUsers.get(id);
      if (user) user.status = 'idle';
    });

    this.resetCall();
    
    return { cancelled: true, ringingUsers: ringingUserIds };
  }

  // Clear everything
  resetCall() {
    this.clearRingTimeout();
    this.callerId = null;
    this.ringingUsers.clear();
  }

  clearRingTimeout() {
    if (this.ringTimeout) {
      clearTimeout(this.ringTimeout);
      this.ringTimeout = null;
    }
  }

  getPartner(socketId) {
    return this.activePairs.get(socketId);
  }

  removeUser(socketId) {
    const user = this.onlineUsers.get(socketId);
    
    // If this user was the caller, cancel the call
    if (this.callerId === socketId) {
      this.cancelCall(socketId);
    }
    
    // If this user was being rung, remove from ringing
    if (this.ringingUsers.has(socketId)) {
      this.ringingUsers.delete(socketId);
    }

    // Handle active pair
    const partner = this.getPartner(socketId);
    if (partner) {
      this.activePairs.delete(partner);
      const partnerUser = this.onlineUsers.get(partner);
      if (partnerUser) partnerUser.status = 'idle';
    }
    
    this.activePairs.delete(socketId);
    this.onlineUsers.delete(socketId);

    return partner;
  }

  getOnlineCount() {
    return this.onlineUsers.size;
  }

  getRingingCount() {
    return this.ringingUsers.size;
  }

  getUserStatus(socketId) {
    const user = this.onlineUsers.get(socketId);
    return user ? user.status : 'offline';
  }
}

module.exports = new UserManager();