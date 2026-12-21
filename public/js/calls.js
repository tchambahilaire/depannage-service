// Appels audio en temps réel (WebRTC + WebSocket de signalisation)
// ---------------------------------------------------------------------------

const CALL = {
    ws: null,
    wsReady: false,
    pingTimer: null,
    peerId: null,
    peerName: null,
    peerPhone: null,
    pc: null,
    localStream: null,
    remoteStream: null,
    incoming: null, // { from, name, offer }
    pendingCandidates: [],
    inCall: false,
    callStartedAt: null,
};

function wsUrl(ticket) {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const param = ticket
        ? 'ticket=' + encodeURIComponent(ticket)
        : 'token=' + encodeURIComponent(APP.token || '');
    return proto + '//' + window.location.host + '/ws?' + param;
}

function scheduleReconnect() {
    if (!APP.token || APP.demo || APP.guest) return;
    const delay = CALL.wsRetryDelay || 3000;
    CALL.wsRetryDelay = Math.min(30000, delay * 2);
    setTimeout(connectSignaling, delay);
}

async function connectSignaling() {
    if (!APP.token || APP.demo || APP.guest) return;
    if (CALL.ws && (CALL.ws.readyState === WebSocket.OPEN || CALL.ws.readyState === WebSocket.CONNECTING)) return;

    // Ticket à usage unique (60 s) plutôt que le JWT dans l'URL ;
    // repli sur le token historique si l'émission du ticket échoue.
    let url = wsUrl();
    try {
        const ticketData = await api('/auth/ws-ticket', { method: 'POST' }, true);
        if (ticketData && ticketData.ticket) url = wsUrl(ticketData.ticket);
    } catch (_) { /* repli token */ }

    try {
        CALL.ws = new WebSocket(url);
    } catch (e) {
        console.warn('WS indisponible', e);
        scheduleReconnect();
        return;
    }

    CALL.ws.onopen = () => {
        CALL.wsReady = true;
        CALL.wsRetryDelay = 3000;
        console.log('[ws] connecté');
        // Ping régulier : le serveur met à jour users.last_seen_at (présence).
        if (CALL.pingTimer) clearInterval(CALL.pingTimer);
        CALL.pingTimer = setInterval(() => signalSendSafe({ type: 'ping' }), 30000);
    };

    CALL.ws.onclose = () => {
        CALL.wsReady = false;
        CALL.ws = null;
        if (CALL.pingTimer) { clearInterval(CALL.pingTimer); CALL.pingTimer = null; }
        scheduleReconnect();
    };

    CALL.ws.onerror = () => { CALL.wsReady = false; };

    CALL.ws.onmessage = async (event) => {
        let msg;
        try { msg = JSON.parse(event.data); } catch { return; }
        await handleSignalMessage(msg);
    };
}

function signalSend(payload) {
    if (!CALL.ws || CALL.ws.readyState !== WebSocket.OPEN) {
        showToast('Connexion temps réel indisponible. Rechargez la page.', true);
        return false;
    }
    CALL.ws.send(JSON.stringify(payload));
    return true;
}

function signalSendSafe(payload) {
    if (!CALL.ws || CALL.ws.readyState !== WebSocket.OPEN) return false;
    try { CALL.ws.send(JSON.stringify(payload)); return true; } catch (_) { return false; }
}

function ensureCallModal() {
    let modal = document.getElementById('callModal');
    if (modal) return modal;
    modal = document.createElement('div');
    modal.id = 'callModal';
    modal.className = 'modal';
    modal.style.display = 'none';
    modal.innerHTML = `
      <div class="modal-content" style="max-width:420px">
        <div class="card-head">
          <h3 id="callTitle">Appel</h3>
          <button class="icon-btn" onclick="endCall(true)" aria-label="Fermer"><i class="fas fa-xmark"></i></button>
        </div>
        <div id="callBody" style="padding:8px 0"></div>
        <div id="callActions" style="display:flex;gap:10px;flex-wrap:wrap;margin-top:12px"></div>
        <audio id="remoteAudio" autoplay playsinline></audio>
      </div>`;
    document.body.appendChild(modal);
    return modal;
}

function showCallModal(title, bodyHtml, actionsHtml) {
    const modal = ensureCallModal();
    document.getElementById('callTitle').textContent = title;
    document.getElementById('callBody').innerHTML = bodyHtml;
    document.getElementById('callActions').innerHTML = actionsHtml;
    modal.style.display = 'flex';
}

function hideCallModal() {
    const modal = document.getElementById('callModal');
    if (modal) modal.style.display = 'none';
}

async function logCallMessage(peerId, text) {
    if (!peerId || !text) return;
    try {
        if (APP.demo || APP.guest) return;
        await api('/messages', { method: 'POST', body: { to: peerId, body: text } });
    } catch (_) { /* best effort */ }
}

async function startCall(peerId, peerName, peerPhone) {
    if (!APP.token || APP.demo || APP.guest) {
        // fallback téléphone si dispo
        if (peerPhone) { window.location.href = 'tel:' + peerPhone; return; }
        showToast('Connectez-vous pour appeler dans l’application.', true);
        return;
    }
    if (!peerId) return;
    if (CALL.inCall) {
        showToast('Un appel est déjà en cours.', true);
        return;
    }
    connectSignaling();
    // attendre la connexion WS brièvement
    let tries = 0;
    while ((!CALL.ws || CALL.ws.readyState !== WebSocket.OPEN) && tries < 20) {
        await new Promise(r => setTimeout(r, 150));
        tries++;
    }
    if (!CALL.ws || CALL.ws.readyState !== WebSocket.OPEN) {
        // Hors ligne côté temps réel: fallback téléphone + message
        if (peerPhone) {
            await logCallMessage(peerId, '📞 Tentative d’appel audio (hors ligne).');
            window.location.href = 'tel:' + peerPhone;
            return;
        }
        showToast('Connexion temps réel indisponible.', true);
        return;
    }

    CALL.peerId = peerId;
    CALL.peerName = peerName || 'Contact';
    CALL.peerPhone = peerPhone || null;
    CALL.inCall = true;

    showCallModal('Appel en cours', `<p>Appel de <strong>${esc(CALL.peerName)}</strong>…</p><p><small>En attente de réponse…</small></p>`,
        `<button class="btn-ghost" onclick="endCall(true)"><i class="fas fa-phone-slash"></i> Raccrocher</button>`);

    const ok = signalSend({ type: 'call:initiate', to: peerId, name: APP.user ? APP.user.name : 'Utilisateur' });
    if (!ok) { endCall(false); }
}

async function handleSignalMessage(msg) {
    switch (msg.type) {
        case 'chat:new':
            if (APP.activePeer && msg.from === APP.activePeer) {
                refreshChatMessages();
            } else {
                showToast('Nouveau message reçu.');
            }
            return;
        case 'chat:typing':
            if (APP.activePeer && msg.from === APP.activePeer) {
                const el = document.getElementById('peerTyping');
                if (el) {
                    el.textContent = msg.typing ? 'En train d’écrire…' : '';
                    if (msg.typing) setTimeout(() => { if (el.textContent === 'En train d’écrire…') el.textContent = ''; }, 2500);
                }
            }
            return;
        case 'intervention:track':
            if (typeof handleInterventionTrack === 'function') handleInterventionTrack(msg);
            return;
        case 'presence':
            APP.presence = APP.presence || {};
            APP.presence[msg.userId] = { online: !!msg.online, at: Date.now() };
            if (msg.userId === APP.activePeer) {
                const el = document.getElementById('peerPresence');
                if (el) el.textContent = msg.online ? 'En ligne' : 'Hors ligne';
            }
            return;
        case 'call:initiate':
            if (CALL.inCall) {
                signalSend({ type: 'call:reject', to: msg.from, reason: 'busy' });
                return;
            }
            CALL.incoming = { from: msg.from, name: msg.name || 'Utilisateur' };
            CALL.peerId = msg.from;
            CALL.peerName = CALL.incoming.name;
            showCallModal('Appel entrant', `<p><strong>${esc(CALL.incoming.name)}</strong> vous appelle.</p>`,
                `<button class="btn-primary" onclick="acceptIncomingCall()"><i class="fas fa-phone"></i> Décrocher</button>
                 <button class="btn-ghost" onclick="rejectIncomingCall()"><i class="fas fa-phone-slash"></i> Refuser</button>`);
            return;

        case 'call:offer':
            if (!CALL.inCall) return;
            await ensurePeerConnection();
            await CALL.pc.setRemoteDescription(new RTCSessionDescription(msg.offer));
            await flushPendingCandidates();
            const answer = await CALL.pc.createAnswer();
            await CALL.pc.setLocalDescription(answer);
            signalSend({ type: 'call:answer', to: msg.from, answer: CALL.pc.localDescription });
            return;

        case 'call:answer':
            if (!CALL.pc) return;
            await CALL.pc.setRemoteDescription(new RTCSessionDescription(msg.answer));
            await flushPendingCandidates();
            return;

        case 'call:ice':
            if (msg.candidate) {
                if (CALL.pc && CALL.pc.remoteDescription) {
                    try { await CALL.pc.addIceCandidate(new RTCIceCandidate(msg.candidate)); } catch (_) {}
                } else {
                    CALL.pendingCandidates.push(msg.candidate);
                }
            }
            return;

        case 'call:reject':
            showToast('Appel refusé.', true);
            cleanupCall();
            hideCallModal();
            return;

        case 'call:end':
            showToast('Appel terminé.');
            cleanupCall();
            hideCallModal();
            return;

        case 'call:unavailable': {
            const targetId = CALL.peerId;
            const targetName = CALL.peerName || 'Contact';
            const targetPhone = CALL.peerPhone;
            // Enregistrer un appel manqué dans la conversation (visible quand il revient en ligne)
            logCallMessage(targetId, '📞 Appel audio manqué (vous étiez hors ligne).');
            cleanupCall();
            showCallModal('Utilisateur hors ligne',
                `<p><strong>${esc(targetName)}</strong> n'est pas en ligne pour le moment.</p>
                 <p><small>Un message d'appel manqué a été laissé dans la discussion.</small></p>`,
                `${targetPhone ? `<a class="btn-primary" style="text-decoration:none;display:inline-flex;align-items:center;gap:8px" href="tel:${esc(targetPhone)}"><i class="fas fa-phone-volume"></i> Appeler par téléphone</a>` : ''}
                 <button class="btn-ghost" onclick="hideCallModal()"><i class="fas fa-xmark"></i> Fermer</button>`);
            return;
        }
    }
}

async function loadAppConfig() {
    try {
        const data = await api('/config');
        if (data && data.config) {
            APP.config = {
                iceServers: Array.isArray(data.config.iceServers) && data.config.iceServers.length ? data.config.iceServers : APP.config.iceServers,
                vapidPublicKey: data.config.vapidPublicKey || null,
                googleMapsApiKey: data.config.googleMapsApiKey || null,
            };
        }
    } catch (_) { /* config par défaut */ }
}

async function ensurePeerConnection() {
    if (CALL.pc) return CALL.pc;
    if (!APP.config || !APP.config.iceServers) await loadAppConfig();
    CALL.pc = new RTCPeerConnection({
        iceServers: (APP.config && APP.config.iceServers) || [{ urls: 'stun:stun.l.google.com:19302' }]
    });

    CALL.remoteStream = new MediaStream();
    const remoteAudio = document.getElementById('remoteAudio');
    if (remoteAudio) remoteAudio.srcObject = CALL.remoteStream;

    CALL.pc.ontrack = (event) => {
        event.streams[0].getTracks().forEach((t) => CALL.remoteStream.addTrack(t));
    };

    CALL.pc.onicecandidate = (event) => {
        if (event.candidate && CALL.peerId) {
            signalSend({ type: 'call:ice', to: CALL.peerId, candidate: event.candidate });
        }
    };

    CALL.pc.onconnectionstatechange = () => {
        if (!CALL.pc) return;
        const state = CALL.pc.connectionState;
        if (state === 'connected') {
            if (!CALL.callStartedAt) CALL.callStartedAt = Date.now();
            const body = document.getElementById('callBody');
            if (body) body.innerHTML = `<p>En communication avec <strong>${esc(CALL.peerName || 'Contact')}</strong>.</p><p><small>Appel audio en cours.</small></p>`;
        }
        if (['disconnected', 'failed', 'closed'].includes(state)) {
            endCall(false);
        }
    };

    CALL.localStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    CALL.localStream.getTracks().forEach((track) => CALL.pc.addTrack(track, CALL.localStream));
    return CALL.pc;
}

async function flushPendingCandidates() {
    if (!CALL.pc || !CALL.pc.remoteDescription) return;
    while (CALL.pendingCandidates.length) {
        const c = CALL.pendingCandidates.shift();
        try { await CALL.pc.addIceCandidate(new RTCIceCandidate(c)); } catch (_) {}
    }
}

async function acceptIncomingCall() {
    if (!CALL.incoming) return;
    CALL.inCall = true;
    CALL.peerId = CALL.incoming.from;
    CALL.peerName = CALL.incoming.name;
    showCallModal('Appel en cours', `<p>En communication avec <strong>${esc(CALL.peerName)}</strong>.</p>`,
        `<button class="btn-ghost" onclick="endCall(true)"><i class="fas fa-phone-slash"></i> Raccrocher</button>`);
    try {
        await ensurePeerConnection();
        const offer = await CALL.pc.createOffer();
        await CALL.pc.setLocalDescription(offer);
        signalSend({ type: 'call:offer', to: CALL.peerId, offer: CALL.pc.localDescription });
    } catch (e) {
        console.error(e);
        showToast("Impossible d'accéder au microphone.", true);
        rejectIncomingCall();
    }
}

function rejectIncomingCall() {
    if (CALL.incoming) {
        signalSend({ type: 'call:reject', to: CALL.incoming.from, reason: 'rejected' });
    }
    CALL.incoming = null;
    cleanupCall();
    hideCallModal();
}

function endCall(notifyPeer) {
    if (notifyPeer && CALL.peerId) {
        const durationSeconds = CALL.callStartedAt
            ? Math.max(0, Math.round((Date.now() - CALL.callStartedAt) / 1000))
            : 0;
        signalSend({ type: 'call:end', to: CALL.peerId, durationSeconds: durationSeconds });
    }
    cleanupCall();
    hideCallModal();
}

function cleanupCall() {
    if (CALL.localStream) {
        CALL.localStream.getTracks().forEach((t) => t.stop());
    }
    if (CALL.pc) {
        try { CALL.pc.close(); } catch (_) {}
    }
    CALL.pc = null;
    CALL.localStream = null;
    CALL.remoteStream = null;
    CALL.incoming = null;
    CALL.pendingCandidates = [];
    CALL.inCall = false;
    CALL.callStartedAt = null;
    CALL.peerId = null;
    CALL.peerName = null;
    CALL.peerPhone = null;
}

async function shareLocation() {
    const text = 'Besoin d\'assistance routière — Dépannage Service : ' + window.location.href;
    if (navigator.share) {
        try {
            await navigator.share({ title: 'Dépannage Service', text: text, url: window.location.href });
            return;
        } catch (_) { /* partage annulé */ }
    }
    try {
        await navigator.clipboard.writeText(text);
        showToast('Lien copié, vous pouvez le partager.');
    } catch (_) {
        showToast('Partage indisponible sur cet appareil.', true);
    }
}

// ---------------------------------------------------------------------------
// Accès rapide flottant
// ---------------------------------------------------------------------------

function quickAccess() {
    if (!APP.user) {
        renderAuth();
        return;
    }
    showModal('Assistance rapide', quickActionsHtml());
}

// ---------------------------------------------------------------------------
// Compatibilité avec les anciens noms
// ---------------------------------------------------------------------------

function showLoginScreen() { renderAuth(); }
function refreshUI() { return renderDashboard(); }
function showDriverDashboard() { return renderDriverDashboard(); }
function showMechanicDashboard() { return renderMechanicDashboard(); }
function showAdminDashboard() { return renderAdminDashboard(); }
function showNotificationChat() { return showChat(); }

// ---------------------------------------------------------------------------
// Démarrage
// ---------------------------------------------------------------------------

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
} else {
    boot();
}

function urlBase64ToUint8Array(base64String) {
    const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
    const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
    const rawData = window.atob(base64);
    const outputArray = new Uint8Array(rawData.length);
    for (let i = 0; i < rawData.length; i++) outputArray[i] = rawData.charCodeAt(i);
    return outputArray;
}

async function registerPushNotifications(requestPermission) {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) return;
    if (!APP.token || APP.demo || APP.guest) return;
    try {
        const reg = await navigator.serviceWorker.register('sw.js');
        if (!APP.config.vapidPublicKey) return; // pas configuré
        let permission = Notification.permission;
        if (permission === 'default') {
            // Pas de prompt agressif à l'ouverture du dashboard : seule une
            // action explicite (bouton Profil & sécurité) demande l'autorisation.
            if (!requestPermission) return;
            permission = await Notification.requestPermission();
        }
        if (permission !== 'granted') return;
        const sub = await reg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: urlBase64ToUint8Array(APP.config.vapidPublicKey)
        });
        await api('/push/subscribe', { method: 'POST', body: sub });
        if (requestPermission) showToast('Notifications push activées.');
    } catch (_) { /* best effort */ }
}
