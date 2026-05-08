const socket = io();

// DOM Elements
const mainButton = document.getElementById('mainButton');
const callInterface = document.getElementById('callInterface');
const ringInterface = document.getElementById('ringInterface');
const statusDiv = document.getElementById('status');
const skipBtn = document.getElementById('skipBtn');
const endCallBtn = document.getElementById('endCallBtn');
const pickUpBtn = document.getElementById('pickUpBtn');
const declineBtn = document.getElementById('declineBtn');
const messageInput = document.getElementById('messageInput');
const messagesDiv = document.getElementById('messages');

// State
let isSearching = false;
let isInCall = false;
let isRinging = false;
let webrtc = null;
let partnerId = null;
let callStartTime = null;
let localStream = null;
let ringTimeout = null;
let countdownInterval = null;

// ===== PRE-PERMISSION: Ask microphone immediately =====
async function requestMediaPermission() {
    try {
        statusDiv.textContent = '🎤 Please allow microphone access...';
        statusDiv.style.color = '#667eea';
        
        localStream = await navigator.mediaDevices.getUserMedia({
            audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
            video: false
        });
        
        console.log('✅ Microphone ready');
        statusDiv.textContent = '✅ Ready! Click to find someone';
        statusDiv.style.color = '#4CAF50';
        return true;
    } catch (error) {
        console.error('Microphone denied:', error);
        statusDiv.textContent = '⚠️ Microphone access required!';
        statusDiv.style.color = '#ff6b6b';
        return false;
    }
}

requestMediaPermission();

// Setup debug once connected
socket.on('connect', () => {
    if (window.debugSocket) {
        window.debugSocket(socket);
    }
});

// ===== STATS =====
socket.on('stats', (stats) => {
    document.getElementById('onlineCount').textContent = stats.online || 0;
});

socket.on('online_count', (count) => {
    document.getElementById('onlineCount').textContent = count;
});

// ===== MAIN BUTTON: Start Calling =====
mainButton.addEventListener('click', () => {
    if (!localStream) {
        requestMediaPermission().then(granted => {
            if (granted) mainButton.click();
        });
        return;
    }
    
    if (!isSearching && !isInCall && !isRinging) {
        startCalling();
    } else if (isSearching) {
        cancelCalling();
    }
});

function startCalling() {
    isSearching = true;
    mainButton.textContent = '🔍 Ringing...';
    mainButton.classList.add('searching');
    statusDiv.textContent = '📞 Calling available users...';
    statusDiv.style.color = '#667eea';
    
    socket.emit('start_calling');
}

function cancelCalling() {
    isSearching = false;
    mainButton.textContent = '🎤 Start Random Call';
    mainButton.classList.remove('searching');
    statusDiv.textContent = '✅ Ready!';
    statusDiv.style.color = '#4CAF50';
    
    socket.emit('cancel_calling');
}

// ===== CALLER EVENTS =====
// Show caller how many users are ringing
socket.on('ringing_users', (data) => {
    if (data.waiting && data.count === 0) {
        statusDiv.textContent = '🔍 Searching for users... Waiting for someone to come online';
        statusDiv.style.color = '#667eea';
    } else {
        statusDiv.textContent = `🔔 Ringing ${data.count} user(s)...`;
        statusDiv.style.color = '#667eea';
    }
    
    // Start countdown
    let timeLeft = data.timeout;
    if (countdownInterval) clearInterval(countdownInterval);
    
    countdownInterval = setInterval(() => {
        timeLeft--;
        if (timeLeft <= 0) {
            clearInterval(countdownInterval);
        }
    }, 1000);
});

// Ringing update
socket.on('ringing_update', (data) => {
    if (data.count === 0) {
        statusDiv.textContent = data.message || '⏳ Waiting for users to come online...';
    } else {
        statusDiv.textContent = `🔔 Ringing ${data.count} user(s)...`;
    }
});

// No users available
socket.on('no_users_available', () => {
    cancelCalling();
    statusDiv.textContent = '😔 No users online right now. Try again!';
    statusDiv.style.color = '#ff9800';
});

// Nobody answered
socket.on('no_one_answered', () => {
    cancelCalling();
    statusDiv.textContent = '⏰ No one answered. Try again!';
    statusDiv.style.color = '#ff6b6b';
    
    if (countdownInterval) clearInterval(countdownInterval);
});

// Someone accepted!
socket.on('call_accepted', async (data) => {
    if (countdownInterval) clearInterval(countdownInterval);
    
    isSearching = false;
    isInCall = true;
    partnerId = data.partnerId;
    
    mainButton.style.display = 'none';
    ringInterface.style.display = 'none';
    callInterface.style.display = 'block';
    document.getElementById('chatBox').style.display = 'block';
    
    statusDiv.textContent = '🔗 Connecting...';
    statusDiv.style.color = '#667eea';
    
    webrtc = new WebRTCHandler(socket, localStream);
    await webrtc.startCall(data.partnerId, data.initiator);
    callStartTime = Date.now();
});

// ===== RECEIVER EVENTS =====

// Incoming call notification (show pickup UI)
socket.on('incoming_call', (data) => {
    console.log('📞 Incoming call!');
    
    if (isInCall || isSearching) {
        // Already busy, auto-decline
        socket.emit('decline_call');
        return;
    }
    
    isRinging = true;
    ringInterface.style.display = 'block';
    mainButton.style.display = 'none';
    statusDiv.textContent = '📞 Someone wants to talk!';
    statusDiv.style.color = '#4CAF50';
    
    // Start ring timeout
    let timeLeft = data.timeout || 20;
    updateRingTimer(timeLeft);
    
    if (countdownInterval) clearInterval(countdownInterval);
    countdownInterval = setInterval(() => {
        timeLeft--;
        updateRingTimer(timeLeft);
        
        if (timeLeft <= 0) {
            clearInterval(countdownInterval);
            declineCall();
        }
    }, 1000);
});

function updateRingTimer(seconds) {
    const timerElement = document.getElementById('ringTimer');
    if (timerElement) {
        timerElement.textContent = `⏰ ${seconds}s`;
    }
}

// Pick up button
if (pickUpBtn) {
    pickUpBtn.addEventListener('click', () => {
        if (!localStream) {
            requestMediaPermission().then(granted => {
                if (granted) pickUpBtn.click();
            });
            return;
        }
        
        pickUpCall();
    });
}

function pickUpCall() {
    isRinging = false;
    if (countdownInterval) clearInterval(countdownInterval);
    
    ringInterface.style.display = 'none';
    socket.emit('pick_up_call');
}

// Decline button
if (declineBtn) {
    declineBtn.addEventListener('click', () => {
        declineCall();
    });
}

function declineCall() {
    isRinging = false;
    if (countdownInterval) clearInterval(countdownInterval);
    
    ringInterface.style.display = 'none';
    mainButton.style.display = 'block';
    statusDiv.textContent = '✅ Ready!';
    statusDiv.style.color = '#4CAF50';
    
    socket.emit('decline_call');
}

// Call cancelled by caller
socket.on('call_cancelled', () => {
    isRinging = false;
    if (countdownInterval) clearInterval(countdownInterval);
    
    ringInterface.style.display = 'none';
    mainButton.style.display = 'block';
    statusDiv.textContent = '📵 Call cancelled';
    statusDiv.style.color = '#666';
});

// Someone else picked up
socket.on('call_missed', (data) => {
    isRinging = false;
    if (countdownInterval) clearInterval(countdownInterval);
    
    ringInterface.style.display = 'none';
    mainButton.style.display = 'block';
    statusDiv.textContent = '📵 Someone else answered';
    statusDiv.style.color = '#999';
});

// ===== WEBRTC SIGNALING =====
socket.on('offer', (data) => { if (webrtc) webrtc.handleOffer(data.offer); });
socket.on('answer', (data) => { if (webrtc) webrtc.handleAnswer(data.answer); });
// Inside connection, after ICE candidate forwarding
socket.on('ice_candidate', (data) => {
    console.log(`🧊 ICE candidate from ${socket.id}:`, {
        type: data.candidate?.type,
        protocol: data.candidate?.protocol
    });
    io.to(data.partnerId).emit('ice_candidate', {
        candidate: data.candidate,
        from: socket.id
    });
});
// Call connected
function onCallConnected() {
    statusDiv.textContent = '🎙️ Talking...';
    statusDiv.style.color = '#4CAF50';
    socket.emit('call_started', { partnerId });
    updateCallDuration();
    setInterval(updateCallDuration, 1000);
}

function updateCallDuration() {
    if (callStartTime && isInCall) {
        const duration = Math.floor((Date.now() - callStartTime) / 1000);
        const mins = Math.floor(duration / 60);
        const secs = duration % 60;
        const el = document.getElementById('callDuration');
        if (el) el.textContent = `${mins}:${secs.toString().padStart(2, '0')}`;
    }
}

// Partner events
socket.on('partner_disconnected', () => {
    statusDiv.textContent = '😢 Partner left';
    cleanupCall();
    setTimeout(resetToIdle, 1500);
});

socket.on('partner_skipped', () => {
    statusDiv.textContent = '⏭️ Partner skipped';
    cleanupCall();
    setTimeout(resetToIdle, 1000);
});

socket.on('call_ended', () => {
    statusDiv.textContent = '📞 Call ended';
    cleanupCall();
    resetToIdle();
});

// Skip/End buttons
skipBtn.addEventListener('click', () => {
    socket.emit('skip_partner');
    cleanupCall();
    resetToIdle();
});

endCallBtn.addEventListener('click', () => {
    socket.emit('end_call');
    cleanupCall();
    resetToIdle();
});

function cleanupCall() {
    if (webrtc) webrtc.endCall();
    webrtc = null;
    isInCall = false;
    partnerId = null;
    callStartTime = null;
}

function resetToIdle() {
    callInterface.style.display = 'none';
    ringInterface.style.display = 'none';
    document.getElementById('chatBox').style.display = 'none';
    mainButton.style.display = 'block';
    mainButton.textContent = '🎤 Start Random Call';
    mainButton.classList.remove('searching');
    isSearching = false;
    statusDiv.textContent = '✅ Ready!';
    statusDiv.style.color = '#4CAF50';
}

// ===== CHAT =====
if (messageInput) {
    messageInput.addEventListener('keypress', (e) => {
        if (e.key === 'Enter' && messageInput.value.trim()) {
            socket.emit('send_message', { message: messageInput.value.trim(), partnerId });
            addMessage('You', messageInput.value.trim(), 'own');
            messageInput.value = '';
        }
    });
}

function addMessage(sender, msg, type) {
    if (messagesDiv) {
        const div = document.createElement('div');
        div.className = `message ${type}`;
        div.innerHTML = `<strong>${sender}:</strong> ${msg}`;
        messagesDiv.appendChild(div);
        messagesDiv.scrollTop = messagesDiv.scrollHeight;
    }
}

socket.on('receive_message', (data) => addMessage('Partner', data.message, 'partner'));

// Mute button
const muteBtn = document.getElementById('muteBtn');
if (muteBtn) {
    let muted = false;
    muteBtn.addEventListener('click', () => {
        if (webrtc && webrtc.localStream) {
            const track = webrtc.localStream.getAudioTracks()[0];
            if (track) {
                muted = !muted;
                track.enabled = !muted;
                muteBtn.textContent = muted ? '🔇 Unmute' : '🎤 Mute';
            }
        }
    });
}
