// ===== DEBUG SYSTEM =====

const debugPanel = document.getElementById('debugPanel');
const debugLog = document.getElementById('debugLog');
const debugToggle = document.getElementById('debugToggle');
let autoScroll = true;
let debugEnabled = true;

// Toggle debug panel
debugToggle.addEventListener('click', () => {
    if (debugPanel.style.display === 'none') {
        debugPanel.style.display = 'block';
        debugToggle.textContent = '🐛 Hide Debug';
    } else {
        debugPanel.style.display = 'none';
        debugToggle.textContent = '🐛 Debug';
    }
});

// Show by default for development
debugPanel.style.display = 'block';

function clearDebugLog() {
    debugLog.innerHTML = '';
}

function toggleAutoScroll() {
    autoScroll = !autoScroll;
    event.target.textContent = `Auto-scroll: ${autoScroll ? 'ON' : 'OFF'}`;
}

function debugLogMessage(type, data, direction = '') {
    if (!debugEnabled) return;
    
    const timestamp = new Date().toLocaleTimeString('en-US', { 
        hour12: false, 
        hour: '2-digit', 
        minute: '2-digit', 
        second: '2-digit',
        fractionalSecondDigits: 3
    });
    
    const colors = {
        socket: '#4fc3f7',    // Light blue - Socket events
        webrtc: '#81c784',    // Green - WebRTC
        signal: '#ffb74d',    // Orange - Signaling
        error: '#ef5350',     // Red - Errors
        info: '#b39ddb',      // Purple - Info
        send: '#4db6ac',      // Teal - Outgoing
        receive: '#ff8a65'    // Deep orange - Incoming
    };
    
    const color = colors[type] || '#ffffff';
    const arrow = direction === 'send' ? '📤' : direction === 'receive' ? '📥' : '📝';
    
    let message = '';
    if (typeof data === 'string') {
        message = data;
    } else {
        try {
            message = JSON.stringify(data, null, 2);
        } catch (e) {
            message = String(data);
        }
    }
    
    const logEntry = document.createElement('div');
    logEntry.style.cssText = `
        margin-bottom: 4px;
        padding: 4px;
        border-left: 3px solid ${color};
        background: rgba(255,255,255,0.05);
    `;
    
    logEntry.innerHTML = `
        <span style="color: #888;">[${timestamp}]</span>
        <span style="color: ${color}; font-weight: bold;">${arrow} ${type.toUpperCase()}</span>
        <span style="color: #ccc;">${message}</span>
    `;
    
    debugLog.appendChild(logEntry);
    
    // Auto-scroll
    if (autoScroll) {
        debugPanel.scrollTop = debugPanel.scrollHeight;
    }
    
    // Also log to console
    console.log(`[${type}] ${direction}`, data);
}

// Override WebSocket to intercept all messages
const originalWebSocket = window.WebSocket;
window.WebSocket = function(...args) {
    const ws = new originalWebSocket(...args);
    
    debugLogMessage('socket', `WebSocket connecting to: ${args[0]}`, 'info');
    
    // Intercept send
    const originalSend = ws.send;
    ws.send = function(data) {
        try {
            const parsed = JSON.parse(data);
            debugLogMessage('socket', parsed, 'send');
        } catch(e) {
            debugLogMessage('socket', data, 'send');
        }
        return originalSend.call(this, data);
    };
    
    // Intercept receive
    ws.addEventListener('message', function(event) {
        try {
            const parsed = JSON.parse(event.data);
            debugLogMessage('socket', parsed, 'receive');
        } catch(e) {
            debugLogMessage('socket', event.data, 'receive');
        }
    });
    
    return ws;
};

// Socket.io specific debugging will be set up after socket connects
window.debugSocket = function(socket) {
    // Log all socket events
    const onevent = socket.onevent;
    socket.onevent = function(packet) {
        const args = packet.data || [];
        debugLogMessage('signal', {
            event: args[0],
            data: args[1] || 'no data'
        }, 'receive');
        
        onevent.call(this, packet);
    };
    
    // Log all emitted events
    const originalEmit = socket.emit;
    socket.emit = function(event, ...args) {
        debugLogMessage('signal', {
            event: event,
            data: args[0] || 'no data'
        }, 'send');
        
        return originalEmit.apply(this, [event, ...args]);
    };
    
    // Connection events
    socket.on('connect', () => {
        debugLogMessage('socket', `Connected! ID: ${socket.id}`, 'info');
    });
    
    socket.on('disconnect', (reason) => {
        debugLogMessage('socket', `Disconnected: ${reason}`, 'error');
    });
    
    socket.on('connect_error', (error) => {
        debugLogMessage('socket', `Connection error: ${error.message}`, 'error');
    });
};

// WebRTC debug interceptor
window.debugWebRTC = function(pc, label = 'PeerConnection') {
    if (!pc) return;
    
    debugLogMessage('webrtc', `${label} created`, 'info');
    
    // Monitor connection state
    pc.addEventListener('connectionstatechange', () => {
        debugLogMessage('webrtc', `${label} state: ${pc.connectionState}`, 'info');
    });
    
    pc.addEventListener('iceconnectionstatechange', () => {
        debugLogMessage('webrtc', `${label} ICE state: ${pc.iceConnectionState}`, 'info');
    });
    
    pc.addEventListener('signalingstatechange', () => {
        debugLogMessage('webrtc', `${label} signaling: ${pc.signalingState}`, 'info');
    });
    
    // Monitor ICE candidates
    pc.addEventListener('icecandidate', (e) => {
        if (e.candidate) {
            debugLogMessage('webrtc', {
                type: 'ICE Candidate',
                protocol: e.candidate.protocol,
                candidateType: e.candidate.type,
                address: e.candidate.address
            }, 'send');
        } else {
            debugLogMessage('webrtc', 'ICE gathering complete', 'info');
        }
    });
    
    // Monitor tracks
    pc.addEventListener('track', (e) => {
        debugLogMessage('webrtc', {
            type: 'Track Received',
            kind: e.track.kind,
            enabled: e.track.enabled,
            streamCount: e.streams.length
        }, 'receive');
    });
};

// Log RTC stats periodically
window.logRTCStats = async function(pc) {
    if (!pc) return;
    
    try {
        const stats = await pc.getStats();
        const statsObj = {};
        
        stats.forEach(report => {
            if (report.type === 'candidate-pair' && report.state === 'succeeded') {
                statsObj.connection = {
                    roundTripTime: report.currentRoundTripTime,
                    availableOutgoingBitrate: report.availableOutgoingBitrate,
                    availableIncomingBitrate: report.availableIncomingBitrate
                };
            }
            if (report.type === 'inbound-rtp' && report.kind === 'audio') {
                statsObj.audioIn = {
                    packetsReceived: report.packetsReceived,
                    packetsLost: report.packetsLost,
                    jitter: report.jitter
                };
            }
            if (report.type === 'outbound-rtp' && report.kind === 'audio') {
                statsObj.audioOut = {
                    packetsSent: report.packetsSent,
                    bytesSent: report.bytesSent
                };
            }
        });
        
        if (Object.keys(statsObj).length > 0) {
            debugLogMessage('webrtc', statsObj, 'info');
        }
    } catch (e) {
        // Silent fail
    }
};

console.log('🐛 Debug system ready!');