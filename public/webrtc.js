class WebRTCHandler {
    constructor(socket, existingStream = null) {
        this.socket = socket;
        this.peerConnection = null;
        this.localStream = existingStream;
        this.partnerId = null;
        this.isCallActive = false;
        this.audioContext = null;
        this.statsInterval = null;
        
        // Enhanced configuration for better audio quality
        this.configuration = {
            iceServers: [
                { urls: 'stun:stun.l.google.com:19302' },
                { urls: 'stun:stun1.l.google.com:19302' },
                { urls: 'stun:stun2.l.google.com:19302' },
                { urls: 'stun:stun3.l.google.com:19302' },
                { urls: 'stun:stun4.l.google.com:19302' }
            ],
            iceCandidatePoolSize: 10,
            // Force relay connection for stability (remove if not needed)
            iceTransportPolicy: 'all', // 'relay' forces TURN server
            // Bundle policy for faster connection
            bundlePolicy: 'max-bundle',
            rtcpMuxPolicy: 'require'
        };
    }

    async startCall(partnerId, isInitiator) {
        this.partnerId = partnerId;
        
        try {
            // Get high-quality audio stream
            if (!this.localStream) {
                console.log('Requesting high-quality microphone...');
                this.localStream = await navigator.mediaDevices.getUserMedia({
                    audio: {
                        echoCancellation: true,
                        noiseSuppression: true,
                        autoGainControl: true,
                        // Better audio quality settings
                        channelCount: 1, // Mono is better for voice
                        sampleRate: 48000, // Higher sample rate
                        sampleSize: 16,
                        volume: 1.0,
                        // Reduce latency
                        latency: 0.01,
                        echoCancellationType: 'browser',
                        googEchoCancellation: true,
                        googAutoGainControl: true,
                        googNoiseSuppression: true,
                        googHighpassFilter: true
                    },
                    video: false
                });
            }
            
            console.log('✅ Audio stream ready');
            
            // Create peer connection with audio optimizations
            this.createPeerConnection();
            
            // Add audio track
            this.localStream.getTracks().forEach(track => {
                console.log('Adding audio track:', track.kind);
                this.peerConnection.addTrack(track, this.localStream);
            });
            
            // Create offer if initiator
            if (isInitiator) {
                console.log('Creating optimized offer...');
                await this.createOffer();
            }
            
            this.isCallActive = true;
            
            // Start monitoring connection quality
            this.startConnectionMonitoring();
            
        } catch (error) {
            console.error('Error starting call:', error);
            this.handleError(error);
        }
    }

    createPeerConnection() {
        console.log('Creating optimized peer connection...');
        
        this.peerConnection = new RTCPeerConnection(this.configuration);
        
        // Set audio codec preferences (Opus is best for voice)
        const audioTransceiver = this.peerConnection.addTransceiver('audio', {
            direction: 'sendrecv',
            streams: []
        });
        
        // Set codec preferences
        this.setAudioCodecPreferences(audioTransceiver);
        
        // Handle incoming audio stream
        this.peerConnection.ontrack = (event) => {
            console.log('📢 Received remote track:', event.track.kind);
            
            if (event.track.kind === 'audio') {
                const remoteAudio = document.getElementById('remoteAudio');
                if (remoteAudio) {
                    // Remove old stream
                    if (remoteAudio.srcObject) {
                        const oldStream = remoteAudio.srcObject;
                        oldStream.getTracks().forEach(track => track.stop());
                    }
                    
                    const remoteStream = new MediaStream();
                    remoteStream.addTrack(event.track);
                    remoteAudio.srcObject = remoteStream;
                    
                    // Force play with retry
                    this.playAudioWithRetry(remoteAudio);
                }
            }
        };
        
        // ICE candidates
        this.peerConnection.onicecandidate = (event) => {
            if (event.candidate) {
                console.log('🧊 ICE candidate:', event.candidate.type, event.candidate.protocol);
                this.socket.emit('ice_candidate', {
                    partnerId: this.partnerId,
                    candidate: event.candidate
                });
            } else {
                console.log('✅ ICE gathering complete');
            }
        };
        
        // Connection state monitoring
        this.peerConnection.onconnectionstatechange = () => {
            console.log('🔗 Connection state:', this.peerConnection.connectionState);
            
            switch (this.peerConnection.connectionState) {
                case 'connected':
                    console.log('✅ Audio connected successfully!');
                    if (typeof onCallConnected === 'function') {
                        onCallConnected();
                    }
                    break;
                    
                case 'disconnected':
                    console.log('⚠️ Audio disconnected - attempting recovery...');
                    this.handleConnectionIssue();
                    break;
                    
                case 'failed':
                    console.error('❌ Connection failed - restarting...');
                    this.restartIce();
                    break;
            }
        };
        
        // ICE connection state
        this.peerConnection.oniceconnectionstatechange = () => {
            console.log('🧊 ICE state:', this.peerConnection.iceConnectionState);
            
            if (this.peerConnection.iceConnectionState === 'failed') {
                console.log('🔄 ICE failed, restarting...');
                this.restartIce();
            } else if (this.peerConnection.iceConnectionState === 'disconnected') {
                console.log('🔄 ICE disconnected, attempting recovery...');
                // Wait a bit then check
                setTimeout(() => {
                    if (this.peerConnection && 
                        this.peerConnection.iceConnectionState === 'disconnected') {
                        this.restartIce();
                    }
                }, 2000);
            }
        };
        
        // Monitor for issues
        this.peerConnection.onicegatheringstatechange = () => {
            console.log('🧊 ICE gathering:', this.peerConnection.iceGatheringState);
        };
        
        // Debug
        if (window.debugWebRTC) {
            window.debugWebRTC(this.peerConnection, 'AudioCall');
        }
    }

    setAudioCodecPreferences(transceiver) {
        // Prefer Opus codec for better voice quality
        if (RTCRtpSender && RTCRtpSender.getCapabilities) {
            const capabilities = RTCRtpSender.getCapabilities('audio');
            if (capabilities && capabilities.codecs) {
                const opusCodec = capabilities.codecs.find(codec => 
                    codec.mimeType === 'audio/opus'
                );
                
                if (opusCodec) {
                    console.log('🎵 Setting Opus as preferred codec');
                    // Move Opus to front of codec list
                    const codecs = [opusCodec, ...capabilities.codecs.filter(c => c !== opusCodec)];
                    transceiver.setCodecPreferences(codecs);
                }
            }
        }
    }

    playAudioWithRetry(audioElement, retries = 3) {
        const play = () => {
            audioElement.play()
                .then(() => console.log('🔊 Audio playing'))
                .catch(err => {
                    console.error('Play failed:', err);
                    if (retries > 0) {
                        console.log(`Retrying audio play... (${retries} left)`);
                        setTimeout(() => {
                            audioElement.load();
                            this.playAudioWithRetry(audioElement, retries - 1);
                        }, 500);
                    }
                });
        };
        
        // Handle suspended AudioContext (Chrome autoplay policy)
        document.addEventListener('click', () => {
            if (audioElement.paused) {
                play();
            }
        }, { once: true });
        
        play();
    }

    async createOffer() {
        try {
            // Create offer with audio-only and specific optimizations
            const offer = await this.peerConnection.createOffer({
                offerToReceiveAudio: true,
                offerToReceiveVideo: false,
                voiceActivityDetection: true
            });
            
            await this.peerConnection.setLocalDescription(offer);
            console.log('📤 Offer created and set');
            
            this.socket.emit('offer', {
                partnerId: this.partnerId,
                offer: offer
            });
        } catch (error) {
            console.error('Error creating offer:', error);
        }
    }

    async handleOffer(offer) {
        try {
            if (!this.peerConnection) {
                this.createPeerConnection();
                
                if (this.localStream) {
                    this.localStream.getTracks().forEach(track => {
                        this.peerConnection.addTrack(track, this.localStream);
                    });
                }
            }
            
            await this.peerConnection.setRemoteDescription(new RTCSessionDescription(offer));
            console.log('📥 Offer set as remote description');
            
            const answer = await this.peerConnection.createAnswer();
            await this.peerConnection.setLocalDescription(answer);
            console.log('📤 Answer created');
            
            this.socket.emit('answer', {
                partnerId: this.partnerId,
                answer: answer
            });
        } catch (error) {
            console.error('Error handling offer:', error);
        }
    }

    async handleAnswer(answer) {
        try {
            await this.peerConnection.setRemoteDescription(new RTCSessionDescription(answer));
            console.log('📥 Answer set as remote description');
        } catch (error) {
            console.error('Error handling answer:', error);
        }
    }

    async handleIceCandidate(candidate) {
        try {
            if (this.peerConnection) {
                await this.peerConnection.addIceCandidate(new RTCIceCandidate(candidate));
                console.log('🧊 ICE candidate added');
            }
        } catch (error) {
            console.error('Error adding ICE candidate:', error);
        }
    }

    async restartIce() {
        console.log('🔄 Restarting ICE connection...');
        try {
            if (this.peerConnection) {
                const offer = await this.peerConnection.createOffer({ 
                    iceRestart: true,
                    offerToReceiveAudio: true,
                    offerToReceiveVideo: false
                });
                await this.peerConnection.setLocalDescription(offer);
                
                this.socket.emit('offer', {
                    partnerId: this.partnerId,
                    offer: offer
                });
                console.log('📤 ICE restart offer sent');
            }
        } catch (error) {
            console.error('Error restarting ICE:', error);
        }
    }

    handleConnectionIssue() {
        console.log('⚠️ Connection issue detected');
        
        // Check if streams are still active
        if (this.localStream) {
            const audioTrack = this.localStream.getAudioTracks()[0];
            if (audioTrack && audioTrack.readyState === 'ended') {
                console.log('🔄 Audio track ended, requesting new stream...');
                // Re-request media if track ended
                navigator.mediaDevices.getUserMedia({ audio: true, video: false })
                    .then(newStream => {
                        this.localStream = newStream;
                        if (this.peerConnection) {
                            const sender = this.peerConnection.getSenders()
                                .find(s => s.track && s.track.kind === 'audio');
                            if (sender) {
                                sender.replaceTrack(newStream.getAudioTracks()[0]);
                                console.log('✅ Audio track replaced');
                            }
                        }
                    })
                    .catch(err => console.error('Failed to get new audio:', err));
            }
        }
        
        // Try ICE restart
        setTimeout(() => {
            if (this.peerConnection && 
                (this.peerConnection.connectionState === 'disconnected' ||
                 this.peerConnection.connectionState === 'failed')) {
                this.restartIce();
            }
        }, 1000);
    }

    startConnectionMonitoring() {
        // Monitor RTC stats every 3 seconds
        this.statsInterval = setInterval(async () => {
            if (!this.peerConnection || !this.isCallActive) return;
            
            try {
                const stats = await this.peerConnection.getStats();
                let hasIssue = false;
                
                stats.forEach(report => {
                    if (report.type === 'inbound-rtp' && report.kind === 'audio') {
                        console.log('📊 Audio stats:', {
                            packetsReceived: report.packetsReceived,
                            packetsLost: report.packetsLost,
                            jitter: report.jitter,
                            bytesReceived: report.bytesReceived
                        });
                        
                        // Check for issues
                        if (report.packetsLost > 50) {
                            console.warn('⚠️ High packet loss detected');
                            hasIssue = true;
                        }
                        if (report.jitter > 0.05) {
                            console.warn('⚠️ High jitter detected:', report.jitter);
                            hasIssue = true;
                        }
                    }
                    
                    if (report.type === 'candidate-pair' && report.state === 'succeeded') {
                        console.log('📊 Connection quality:', {
                            roundTripTime: report.currentRoundTripTime,
                            availableBitrate: report.availableOutgoingBitrate
                        });
                        
                        if (report.currentRoundTripTime > 0.5) {
                            console.warn('⚠️ High latency:', report.currentRoundTripTime, 's');
                            hasIssue = true;
                        }
                    }
                });
                
                if (hasIssue) {
                    this.handleConnectionIssue();
                }
            } catch (error) {
                console.error('Stats error:', error);
            }
        }, 3000);
    }

    toggleMute() {
        if (this.localStream) {
            const audioTrack = this.localStream.getAudioTracks()[0];
            if (audioTrack) {
                audioTrack.enabled = !audioTrack.enabled;
                console.log('🎤 Audio ' + (audioTrack.enabled ? 'unmuted' : 'muted'));
                return audioTrack.enabled;
            }
        }
        return true;
    }

    endCall() {
        console.log('Ending call...');
        
        // Stop monitoring
        if (this.statsInterval) {
            clearInterval(this.statsInterval);
            this.statsInterval = null;
        }
        
        // Clean up audio elements
        const remoteAudio = document.getElementById('remoteAudio');
        if (remoteAudio && remoteAudio.srcObject) {
            remoteAudio.srcObject.getTracks().forEach(track => track.stop());
            remoteAudio.srcObject = null;
        }
        
        // Close peer connection
        if (this.peerConnection) {
            this.peerConnection.close();
            this.peerConnection = null;
        }
        
        // Don't stop local stream (reuse for next call)
        this.partnerId = null;
        this.isCallActive = false;
        
        console.log('✅ Call ended');
    }

    handleDisconnect() {
        console.log('Handling disconnect...');
        
        if (typeof onPartnerDisconnected === 'function') {
            onPartnerDisconnected();
        }
        
        this.endCall();
    }

    handleError(error) {
        console.error('WebRTC Error:', error);
        
        let errorMessage = 'Call error occurred';
        
        if (error.name === 'NotAllowedError') {
            errorMessage = 'Microphone access denied';
        } else if (error.name === 'NotFoundError') {
            errorMessage = 'No microphone found';
        } else if (error.name === 'NotReadableError') {
            errorMessage = 'Microphone in use by another app';
        }
        
        const statusDiv = document.getElementById('status');
        if (statusDiv) {
            statusDiv.textContent = '❌ ' + errorMessage;
            statusDiv.style.color = '#ff6b6b';
        }
        
        this.endCall();
    }
}

window.WebRTCHandler = WebRTCHandler;