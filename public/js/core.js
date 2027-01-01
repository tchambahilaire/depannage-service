/**
 * Dépannage Service — Frontend
 * Application web responsive pour chauffeurs, mécaniciens et administration.
 * Communication avec l'API backend via JWT ; un mode démo local est disponible
 * lorsque la base de données n'est pas initialisée.
 */
'use strict';

const API_BASE = (window.API_BASE_URL || (window.location.origin && /^https?:/.test(window.location.origin)
    ? window.location.origin
    : 'http://localhost:5000')).replace(/\/$/, '');

// Les comptes de démonstration sont désactivés : l'application utilise
// uniquement les vrais comptes (API / base de données).
const STATIC_HOST = (() => {
    try {
        return (window.location.hostname || '').toLowerCase().endsWith('.github.io');
    } catch (_) {
        return false;
    }
})();

const DEMO_ENABLED = false;

// Sur un hébergement statique sans backend, les appels API ne sont pas disponibles.
const DEMO_ONLY_MESSAGE = 'Le serveur n\'est pas disponible pour le moment. Veuillez réessayer plus tard.';
const DEMO_CREDENTIALS = {};

// ---------------------------------------------------------------------------
// Données de démonstration (utilisées sans API / sans base de données)
// ---------------------------------------------------------------------------

const DEMO_MECHANICS = [
    { id: 'demo-mech-1', name: 'Mécanicien Démo', phone: '690000000', workshop: 'Garage Démo', basePrice: 5000, neighborhood: 'Centre-ville', rating: 5, reviewCount: 12, isAvailable: true, verified: true, latitude: 3.8680, longitude: 11.5211, lastLocationAt: new Date().toISOString() },
    { id: 'demo-mech-2', name: 'Mécanicien Pro', phone: '690000001', workshop: 'Garage Central', basePrice: 5000, neighborhood: 'Centre-ville', rating: 4.9, reviewCount: 8, isAvailable: true, verified: true, latitude: 3.8667, longitude: 11.5167, lastLocationAt: new Date().toISOString() },
    { id: 'demo-mech-3', name: 'Express Dépannage', phone: '690000002', workshop: 'Auto Secours', basePrice: 7000, neighborhood: 'Bastos', rating: 4.8, reviewCount: 5, isAvailable: true, verified: true, latitude: 3.8950, longitude: 11.5120, lastLocationAt: new Date().toISOString() },
    { id: 'demo-mech-4', name: 'Expert Auto', phone: '690000003', workshop: 'Méca Plus', basePrice: 10000, neighborhood: 'Biyem-Assi', rating: 5, reviewCount: 20, isAvailable: true, verified: false, latitude: 3.8350, longitude: 11.4850, lastLocationAt: new Date().toISOString() }
];

const DEMO_USERS = {
    driver: {
        id: 'demo-driver', phone: '771234567', email: null, name: 'Chauffeur Démo',
        role: 'driver', workshop: '', basePrice: 0, neighborhood: 'Mvog-Mbi',
        verified: true, rating: 5, isAvailable: true, totalJobs: 0, totalMoney: 0,
        latitude: 3.8680, longitude: 11.5211, lastLocationAt: new Date().toISOString()
    },
    mechanic: {
        id: 'demo-mech-1', phone: '770000000', email: null, name: 'Mécanicien Démo',
        role: 'mechanic', workshop: 'Garage Démo', basePrice: 5000, neighborhood: 'Centre-ville',
        verified: true, rating: 5, isAvailable: true, totalJobs: 0, totalMoney: 0,
        latitude: 14.6928, longitude: -17.4467, lastLocationAt: new Date().toISOString()
    },
    admin: {
        id: 'demo-admin', phone: '772222222', email: null, name: 'Admin Démo',
        role: 'admin', workshop: '', basePrice: 0, neighborhood: 'Yaoundé',
        verified: true, rating: 5, isAvailable: true, totalJobs: 0, totalMoney: 0
    }
};

const APP = {
    token: localStorage.getItem('api_auth_token') || null,
    refreshToken: localStorage.getItem('api_refresh_token') || null,
    mechanicSearch: '',
    reviewContext: null,
    trackingContact: null,
    _refreshPromise: null,
    user: null,
    demo: false,
    guest: false,
    demoLoaded: false,
    mechanics: [],
    interventions: [],
    users: [],
    reviews: [],
    messages: [],
    notifications: [],
    stats: { drivers: 0, mechanics: 0, users: 0, interventions: 0, completed: 0, revenue: 0 },
    config: { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }], vapidPublicKey: null, googleMapsApiKey: null },
    callHistory: [],
    selectedService: 'batterie',
    selectedPrice: 5000,
    selectedPayment: 'orange_money',
    reviewRating: 5,
    isLogin: true,
    authView: 'login',
    resetToken: null,
    forgotEmail: '',
    forgotEmailSent: false,
    selectedRole: 'driver',
    activePeer: null,
    map: null,
    mapLayer: null,
    mapProvider: null,
    gmapMarkers: [],
    gmapCircles: [],
    mapRefreshTimer: null,
    mapWatchId: null,
    mapDriverPosition: null,
    mapFitted: false,
    requestMap: null,
    requestMapProvider: null,
    requestMarker: null,
    requestPosition: null,
    requestAddressFromPin: '',
    pollTimer: null,
    pollPrevious: null,
    lastProfileRefreshAt: 0,
    visibilityBound: false,
    locationWatchId: null,
    locationLastSentAt: 0,
    locationLastSent: null
};

const SERVICES = {
    batterie: { label: 'Batterie', icon: 'fa-car-battery', price: 5000 },
    crevaison: { label: 'Crevaison', icon: 'fa-circle-dot', price: 7000 },
    moteur: { label: 'Moteur', icon: 'fa-gears', price: 15000 },
    carburant: { label: 'Carburant', icon: 'fa-gas-pump', price: 8000 },
    sos: { label: 'SOS / Urgence', icon: 'fa-triangle-exclamation', price: 15000 }
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function esc(value) {
    return String(value === undefined || value === null ? '' : value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function formatCFA(value) {
    return Number(value || 0).toLocaleString('fr-FR') + ' FCFA';
}

function formatDate(value) {
    if (!value) return '—';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '—';
    return date.toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' });
}

function initials(name) {
    const parts = String(name || '?').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return '?';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function roleName(role) {
    return ({ driver: 'Chauffeur', mechanic: 'Mécanicien', admin: 'Administrateur' })[role] || 'Utilisateur';
}

function serviceLabel(type) {
    return SERVICES[type] ? SERVICES[type].label : String(type || 'Panne');
}

function statusLabel(status) {
    return ({
        pending: 'En attente',
        accepted: 'Acceptée',
        en_route: 'En route',
        completed: 'Terminée',
        cancelled: 'Annulée'
    })[status] || status;
}

function statusBadge(status) {
    if (status === 'completed') return 'verified';
    if (status === 'cancelled') return 'pending';
    return 'pending';
}

function readJson(key, fallback) {
    try {
        const raw = localStorage.getItem(key);
        return raw ? JSON.parse(raw) : fallback;
    } catch (_) {
        return fallback;
    }
}

function isDark() {
    return document.body.classList.contains('dark-mode');
}

function formatTime(value) {
    if (!value) return '—';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '—';
    return date.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
}

function formatLastSeen(value) {
    if (!value) return 'Dernière activité : inconnue<br>';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return 'Dernière activité : inconnue<br>';
    const minutes = Math.floor((Date.now() - date.getTime()) / 60000);
    let label;
    if (minutes < 1) label = "à l'instant";
    else if (minutes < 60) label = `il y a ${minutes} min`;
    else if (minutes < 1440) label = `il y a ${Math.floor(minutes / 60)} h`;
    else label = `il y a ${Math.floor(minutes / 1440)} j`;
    return `Dernière activité : ${label}<br>`;
}

function hasCoordinates(item) {
    if (!item || item.latitude === null || item.latitude === undefined
        || item.longitude === null || item.longitude === undefined) return false;
    return Number.isFinite(Number(item.latitude)) && Number.isFinite(Number(item.longitude));
}

function distanceMeters(lat1, lng1, lat2, lng2) {
    const earth = 6371000;
    const toRad = (value) => (Number(value) * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLng = toRad(lng2 - lng1);
    const a = Math.sin(dLat / 2) ** 2
        + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
    return earth * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function getBrowserPosition(options) {
    return new Promise((resolve, reject) => {
        if (!navigator.geolocation) {
            reject(new Error('Géolocalisation indisponible sur cet appareil.'));
            return;
        }
        navigator.geolocation.getCurrentPosition(
            (position) => resolve({
                latitude: position.coords.latitude,
                longitude: position.coords.longitude,
                accuracy: Number(position.coords.accuracy || 0)
            }),
            (error) => reject(error),
            // Position fraîche et haute précision (pas de cache approximatif)
            Object.assign({ enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }, options || {})
        );
    });
}

function availableMechanics() {
    return APP.mechanics.filter((mechanic) => mechanic.verified !== false && mechanic.isAvailable !== false);
}

function liveBadgeHtml() {
    return `<span class="live-pill"><span class="live-dot"></span>${APP.demo || APP.guest ? 'Démo' : 'Temps réel'}</span>`;
}

// ---------------------------------------------------------------------------
// Thème, toast, notifications
// ---------------------------------------------------------------------------

function applyTheme() {
    document.body.classList.toggle('dark-mode', localStorage.getItem('darkMode') === 'true');
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', isDark() ? '#070b14' : '#0b1220');
}

function toggleDarkMode() {
    const dark = !isDark();
    document.body.classList.toggle('dark-mode', dark);
    localStorage.setItem('darkMode', String(dark));
    document.querySelectorAll('.js-theme-icon').forEach((icon) => {
        icon.classList.toggle('fa-sun', dark);
        icon.classList.toggle('fa-moon', !dark);
    });
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', dark ? '#070b14' : '#0b1220');
}

function showToast(message, isError) {
    const toast = document.getElementById('toast');
    if (!toast) return;
    toast.textContent = message;
    toast.style.background = isError ? '#dc2626' : '#333';
    toast.classList.remove('hidden');
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => toast.classList.add('hidden'), 3200);
}

function addNotification(title, message, type) {
    APP.notifications.unshift({
        id: 'notif-' + Date.now() + '-' + Math.random().toString(16).slice(2),
        title: title,
        message: message,
        type: type || 'info',
        read: false,
        createdAt: new Date().toISOString()
    });
    updateNotificationBadge();
    showToast(title + ' : ' + message, type === 'urgent');
}

function updateNotificationBadge() {
    const badge = document.getElementById('notifCount');
    if (!badge) return;
    const unread = APP.notifications.filter((n) => !n.read).length;
    badge.textContent = String(unread);
    badge.style.display = unread > 0 ? '' : 'none';
}

function showWidget(visible) {
    const widget = document.getElementById('widgetBtn');
    if (widget) widget.style.display = visible ? 'block' : 'none';
}

// ---------------------------------------------------------------------------
// Client API
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Hors-ligne : file persistée des mutations, rejouée au retour du réseau
// ---------------------------------------------------------------------------

function readOfflineQueue() {
    return readJson('offline_queue', []);
}

function enqueueOfflineRequest(path, options) {
    if (!path || path.startsWith('/auth/')) return;
    try {
        const queue = readOfflineQueue();
        queue.push({
            path: path,
            method: (options && options.method) || 'GET',
            body: (options && options.body) || null,
            queuedAt: new Date().toISOString()
        });
        localStorage.setItem('offline_queue', JSON.stringify(queue.slice(-50)));
    } catch (_) { /* stockage indisponible */ }
    updateBanners();
}

async function flushOfflineQueue() {
    if (!navigator.onLine || APP.demo || APP.guest || STATIC_HOST || !APP.token) return;
    const queue = readOfflineQueue();
    if (!queue.length) return;
    let sent = 0;
    const remaining = [];
    for (const item of queue) {
        try {
            await api(item.path, { method: item.method, body: item.body }, true);
            sent += 1;
        } catch (error) {
            if (/hors ligne|injoignable/i.test(error.message || '')) remaining.push(item);
            // Autre erreur (validation, 401…) : on abandonne l'entrée.
        }
    }
    try {
        localStorage.setItem('offline_queue', JSON.stringify(remaining));
    } catch (_) { /* ignore */ }
    updateBanners();
    if (sent > 0) showToast(sent + ' demande(s) envoyée(s) au retour du réseau.');
}

function updateBanners() {
    const offline = document.getElementById('offlineBanner');
    if (offline) {
        const queued = readOfflineQueue().length;
        offline.classList.toggle('hidden', navigator.onLine);
        const label = offline.querySelector('[data-offline-label]');
        if (label) label.textContent = queued > 0
            ? 'Hors ligne — ' + queued + ' demande(s) en attente d\'envoi.'
            : 'Hors ligne — vérifiez votre connexion.';
    }
    const demo = document.getElementById('demoBanner');
    if (demo) demo.classList.toggle('hidden', !(APP.demo || APP.guest));
}

function resetDemoData() {
    ['demo_interventions', 'demo_messages', 'demo_reviews', 'demo_verifications', 'demo_locations', 'demo_media']
        .forEach((key) => localStorage.removeItem(key));
    if (APP.demo || APP.guest) {
        loadDemoData();
        if (APP.user && APP.user.role === 'mechanic') {
            const mechanic = APP.mechanics.find((item) => item.id === APP.user.id);
            if (mechanic) APP.user.verified = mechanic.verified;
        }
        renderDashboard();
    }
    showToast('Données de démo réinitialisées.');
}

function registerConnectionListeners() {
    window.addEventListener('online', () => { updateBanners(); flushOfflineQueue(); });
    window.addEventListener('offline', updateBanners);
    document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape' && document.getElementById('appModal')) closeModal();
    });
    // Clic sur une notification push (service worker) : l'app ouverte se rafraîchit.
    window.addEventListener('message', (event) => {
        if (event.data && event.data.type === 'notification-click' && APP.user) {
            renderDashboard();
        }
    });
}

function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    navigator.serviceWorker.register('sw.js').catch(() => { /* PWA optionnelle */ });
}

// Renouvelle l'access token via le refresh token (une seule tentative à la fois).
async function tryRefreshToken() {
    if (!APP.refreshToken || APP.demo || APP.guest) return false;
    if (!APP._refreshPromise) {
        APP._refreshPromise = (async () => {
            try {
                const response = await fetch(API_BASE + '/api/auth/refresh', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ refreshToken: APP.refreshToken })
                });
                if (!response.ok) return false;
                const data = await response.json();
                if (!data.token) return false;
                APP.token = data.token;
                localStorage.setItem('api_auth_token', data.token);
                if (data.refreshToken) {
                    APP.refreshToken = data.refreshToken;
                    localStorage.setItem('api_refresh_token', data.refreshToken);
                }
                if (data.user) { APP.user = data.user; saveUser(); }
                return true;
            } catch (_) {
                return false;
            } finally {
                APP._refreshPromise = null;
            }
        })();
    }
    return APP._refreshPromise;
}

async function fetchServerNotifications() {
    if (!APP.token || APP.demo || APP.guest || STATIC_HOST) return;
    try {
        const data = await api('/notifications?limit=50');
        APP.notifications = (data.notifications || []).map((n) => ({
            id: n.id,
            title: n.title,
            message: n.body || '',
            body: n.body || '',
            type: n.type,
            interventionId: n.interventionId || null,
            read: n.isRead === true,
            createdAt: n.createdAt
        }));
        updateNotificationBadge();
    } catch (_) { /* notifications indisponibles */ }
}

async function api(path, options, isRetry) {
    // Hébergement statique : aucun backend, un fetch POST renverrait 405.
    if (STATIC_HOST) throw new Error(DEMO_ONLY_MESSAGE);

    const opts = options || {};
    const method = (opts.method || 'GET').toUpperCase();
    const headers = {
        'Content-Type': 'application/json',
        ...(APP.token ? { Authorization: 'Bearer ' + APP.token } : {}),
        ...(opts.headers || {})
    };

    if (!navigator.onLine && method !== 'GET') {
        enqueueOfflineRequest(path, opts);
        throw new Error('Hors ligne : demande enregistrée, elle sera envoyée au retour du réseau.');
    }

    let response;
    // Timeout réseau : évite que l'écran reste bloqué sur "Chargement de votre espace…"
    // si une requête ne reçoit jamais de réponse (serveur redémarré, réseau coupé…).
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 12000) : null;
    try {
        response = await fetch(API_BASE + '/api' + path, {
            method: method,
            headers: headers,
            body: opts.body ? JSON.stringify(opts.body) : undefined,
            ...(controller ? { signal: controller.signal } : {})
        });
    } catch (_) {
        if (method !== 'GET') enqueueOfflineRequest(path, opts);
        throw new Error('Serveur API injoignable. Vérifiez votre connexion.');
    } finally {
        if (timer) clearTimeout(timer);
    }

    let data = {};
    try {
        data = await response.json();
    } catch (_) {
        data = {};
    }

    if (response.status === 401 && APP.token && !isRetry
        && path !== '/auth/refresh' && path !== '/auth/login' && path !== '/auth/logout') {
        // Session probablement expirée : un essai silencieux via refresh token.
        if (await tryRefreshToken()) {
            return api(path, opts, true);
        }
        clearSession();
        showToast('Session expirée, veuillez vous reconnecter.', true);
        renderAuth();
    }

    if (!response.ok) {
        throw new Error(data.message || 'Erreur ' + response.status);
    }

    return data;
}

// ---------------------------------------------------------------------------
// Session
// ---------------------------------------------------------------------------

function saveUser() {
    if (APP.user) localStorage.setItem('currentUser', JSON.stringify(APP.user));
    else localStorage.removeItem('currentUser');
}

function readStoredUser() {
    return readJson('currentUser', null);
}

function clearSession() {
    APP.token = null;
    APP.refreshToken = null;
    APP.user = null;
    APP.demo = false;
    APP.guest = false;
    APP.demoLoaded = false;
    stopDashboardPolling();
    stopMechanicLocationTracking();
    stopTrackingMap();
    localStorage.removeItem('api_auth_token');
    localStorage.removeItem('api_refresh_token');
    localStorage.removeItem('currentUser');
    localStorage.removeItem('demo_session');
    // Les demandes hors-ligne appartenaient à la session précédente.
    localStorage.removeItem('offline_queue');
}

function setAuthToken(token, refreshToken) {
    APP.token = token || null;
    if (token) localStorage.setItem('api_auth_token', token);
    else localStorage.removeItem('api_auth_token');
    if (refreshToken !== undefined) {
        APP.refreshToken = refreshToken || null;
        if (refreshToken) localStorage.setItem('api_refresh_token', refreshToken);
        else localStorage.removeItem('api_refresh_token');
    }
}

function persistSessionTokens(data) {
    if (!data) return;
    setAuthToken(data.token || APP.token, data.refreshToken !== undefined ? data.refreshToken : APP.refreshToken);
}

function loadDemoData() {
    APP.mechanics = DEMO_MECHANICS.map((item) => ({ ...item }));

    // Conserve les validations et positions partagées pendant la session de démo.
    const demoVerifications = readJson('demo_verifications', {});
    const demoLocations = readJson('demo_locations', {});
    APP.mechanics.forEach((mechanic) => {
        if (Object.prototype.hasOwnProperty.call(demoVerifications, mechanic.id)) {
            mechanic.verified = demoVerifications[mechanic.id] === true;
        }
        const location = demoLocations[mechanic.id];
        if (location && hasCoordinates(location)) {
            mechanic.latitude = Number(location.latitude);
            mechanic.longitude = Number(location.longitude);
            mechanic.lastLocationAt = location.lastLocationAt || new Date().toISOString();
        }
    });

    APP.users = [
        { ...DEMO_USERS.driver },
        ...APP.mechanics.map((m) => ({
            id: m.id,
            name: m.name,
            role: 'mechanic',
            phone: '',
            workshop: m.workshop,
            neighborhood: m.neighborhood,
            basePrice: m.basePrice,
            verified: m.verified,
            rating: m.rating,
            isAvailable: m.isAvailable,
            latitude: m.latitude,
            longitude: m.longitude,
            lastLocationAt: m.lastLocationAt,
            totalJobs: 0,
            totalMoney: 0
        })),
        { ...DEMO_USERS.admin }
    ];
    APP.interventions = readJson('demo_interventions', []);
    APP.messages = readJson('demo_messages', []);
    APP.reviews = readJson('demo_reviews', []);
    APP.demoLoaded = true;
    refreshDemoStats();
}

function refreshDemoStats() {
    const interventions = APP.interventions;
    APP.stats = {
        drivers: APP.users.filter((u) => u.role === 'driver').length,
        mechanics: APP.mechanics.length,
        users: APP.users.length,
        interventions: interventions.length,
        completed: interventions.filter((i) => i.status === 'completed').length,
        revenue: interventions.filter((i) => i.status === 'completed')
            .reduce((sum, i) => sum + Number(i.estimatedPrice || 0), 0)
    };
}

function persistDemo(key, value) {
    try {
        localStorage.setItem(key, JSON.stringify(value));
    } catch (_) { /* stockage indisponible */ }
}

function enterDemo(role, silent) {
    clearSession();
    APP.demo = true;
    APP.guest = role === 'guest';
    APP.user = role === 'guest'
        ? { ...DEMO_USERS.driver, id: 'guest', name: 'Invité', isGuest: true, verified: false }
        : { ...DEMO_USERS[role] };
    localStorage.setItem('demo_session', role === 'guest' ? 'guest' : role);
    loadDemoData();
    if (APP.user.role === 'mechanic') {
        const mechanic = APP.mechanics.find((item) => item.id === APP.user.id);
        if (mechanic) {
            APP.user.verified = mechanic.verified;
            APP.user.latitude = mechanic.latitude;
            APP.user.longitude = mechanic.longitude;
            APP.user.lastLocationAt = mechanic.lastLocationAt;
            APP.user.isAvailable = mechanic.isAvailable;
        }
    }
    saveUser();
    showWidget(true);
    if (!silent) showToast('Mode démo : ' + APP.user.name);
    updateBanners();
    renderDashboard();
}

function openChangePasswordModal() {
    if (APP.guest || APP.demo) {
        showToast('Connectez-vous avec un vrai compte pour changer le mot de passe.', true);
        return;
    }
    closeChangePasswordModal();
    const overlay = document.createElement('div');
    overlay.id = 'changePasswordModal';
    overlay.className = 'modal-overlay';
    overlay.innerHTML = `
        <div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="changePasswordTitle">
            <div class="modal-head">
                <div>
                    <p class="eyebrow" style="margin:0 0 4px">Sécurité du compte</p>
                    <h3 id="changePasswordTitle" style="margin:0;font-size:1.1rem">Changer le mot de passe</h3>
                </div>
                <button type="button" class="icon-btn" onclick="closeChangePasswordModal()" aria-label="Fermer">
                    <i class="fas fa-xmark"></i>
                </button>
            </div>
            <p style="margin:0 0 14px;color:var(--muted);font-size:.86rem">Pour votre sécurité, saisissez votre mot de passe actuel puis choisissez-en un nouveau.</p>
            <form class="auth-form" onsubmit="event.preventDefault(); submitChangePassword();">
                <label class="field">
                    <span>Mot de passe actuel</span>
                    <input id="cpCurrent" type="password" autocomplete="current-password" placeholder="Votre mot de passe actuel" required>
                </label>
                <label class="field">
                    <span>Nouveau mot de passe</span>
                    <input id="cpNew" type="password" autocomplete="new-password" placeholder="Au moins 8 caractères" minlength="8" required>
                </label>
                <label class="field">
                    <span>Confirmer le nouveau mot de passe</span>
                    <input id="cpConfirm" type="password" autocomplete="new-password" placeholder="Répétez le nouveau mot de passe" minlength="8" required>
                </label>
                <div style="display:flex;gap:10px;justify-content:flex-end;margin-top:4px;flex-wrap:wrap">
                    <button type="button" class="btn-ghost" style="width:auto" onclick="closeChangePasswordModal()">Annuler</button>
                    <button type="submit" class="btn-primary" id="cpSubmitBtn" style="width:auto">
                        <i class="fas fa-key"></i> Mettre à jour
                    </button>
                </div>
            </form>
            <p style="margin:12px 0 0;font-size:.76rem;color:var(--muted)"><i class="fas fa-circle-info"></i> Après modification, vous serez déconnecté sur tous vos appareils.</p>
        </div>
    `;
    overlay.addEventListener('click', (e) => {
        if (e.target === overlay) closeChangePasswordModal();
    });
    document.body.appendChild(overlay);
    document.getElementById('cpCurrent')?.focus();
}

function closeChangePasswordModal() {
    document.getElementById('changePasswordModal')?.remove();
}

async function submitChangePassword() {
    const currentPassword = (document.getElementById('cpCurrent')?.value || '');
    const newPassword = (document.getElementById('cpNew')?.value || '');
    const confirm = (document.getElementById('cpConfirm')?.value || '');

    if (!currentPassword || !newPassword || !confirm) {
        showToast('Veuillez remplir tous les champs.', true);
        return;
    }
    if (newPassword.length < 8) {
        showToast('Le nouveau mot de passe doit contenir au moins 8 caractères.', true);
        return;
    }
    if (newPassword !== confirm) {
        showToast('Les mots de passe ne correspondent pas.', true);
        return;
    }
    if (currentPassword === newPassword) {
        showToast('Le nouveau mot de passe doit être différent de l\'actuel.', true);
        return;
    }

    const btn = document.getElementById('cpSubmitBtn');
    if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Mise à jour...'; }

    try {
        const data = await api('/users/me/password', {
            method: 'PATCH',
            body: { currentPassword, newPassword },
        });
        closeChangePasswordModal();
        showToast((data && data.message) || 'Mot de passe modifié. Reconnectez-vous.');
        // Le serveur révoque tous les refresh tokens : on déconnecte localement.
        clearSession();
        updateBanners();
        APP.isLogin = true;
        APP.authView = 'login';
        showWidget(false);
        renderAuth();
    } catch (error) {
        showToast(error.message || 'Impossible de changer le mot de passe.', true);
        if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fas fa-key"></i> Mettre à jour'; }
    }
}

async function logout() {
    try { endCall(true); } catch (_) {}
    if (CALL.ws) { try { CALL.ws.close(); } catch (_) {} CALL.ws = null; CALL.wsReady = false; }
    if (!APP.demo && !APP.guest && APP.token) {
        try {
            await api('/auth/logout', { method: 'POST', body: { refreshToken: APP.refreshToken || undefined } }, true);
        } catch (_) { /* best effort */ }
        try {
            const reg = navigator.serviceWorker ? await navigator.serviceWorker.getRegistration() : null;
            const sub = reg ? await reg.pushManager.getSubscription() : null;
            if (sub) {
                await api('/push/subscribe', { method: 'DELETE', body: { endpoint: sub.endpoint } }, true).catch(() => {});
                await sub.unsubscribe();
            }
        } catch (_) { /* best effort */ }
    }
    clearSession();
    updateBanners();
    APP.isLogin = true;
    APP.authView = 'login';
    APP.resetToken = null;
    APP.forgotEmailSent = false;
    showWidget(false);
    renderAuth();
    showToast('Vous êtes déconnecté.');
}

async function handleEmailVerificationToken(token) {
    try {
        const data = await api('/auth/verify-email', { method: 'POST', body: { token } });
        showToast(data.message || 'Email vérifié.');
    } catch (e) {
        showToast(e.message || 'Lien de vérification invalide.', true);
    }
    const url = new URL(window.location.href);
    url.searchParams.delete('verifyEmailToken');
    window.history.replaceState({}, '', url.toString());
}

function boot() {
    applyTheme();
    registerConnectionListeners();
    registerServiceWorker();
    loadAppConfig();
    const params = new URLSearchParams(window.location.search || '');
    const verifyEmailToken = params.get('verifyEmailToken');
    const resetToken = params.get('resetToken');
    if (resetToken) {
        APP.isLogin = true;
        APP.authView = 'reset';
        APP.resetToken = resetToken;
        renderAuth();
        if (verifyEmailToken) handleEmailVerificationToken(verifyEmailToken);
        return;
    }

    const demoSession = localStorage.getItem('demo_session');
    if (demoSession && DEMO_ENABLED && (DEMO_USERS[demoSession] || demoSession === 'guest')) {
        enterDemo(demoSession, true);
        return;
    }
    if (demoSession && !DEMO_ENABLED) {
        localStorage.removeItem('demo_session');
    }

    // Sur l'hébergement statique, un token réel stocké est inexploitable
    // (pas d'API) : on repart sur l'écran de connexion sans appel réseau.
    if (STATIC_HOST && APP.token) {
        clearSession();
    }

    // Hébergement statique (GitHub Pages, démo publique) : ouvrir directement
    // le tableau de bord démo chauffeur, sans écran de connexion.
    if (STATIC_HOST) {
        enterDemo('driver', true);
        return;
    }

    if (APP.token) {
        APP.user = readStoredUser();
        renderLoading('Vérification de votre session…');
        api('/auth/me')
            .then(async (data) => {
                APP.user = data.user;
                saveUser();
                if (verifyEmailToken) await handleEmailVerificationToken(verifyEmailToken);
                renderDashboard();
            })
            .catch(() => {
                clearSession();
                renderAuth();
                showToast('Session expirée, veuillez vous reconnecter.', true);
            });
        return;
    }

    renderAuth();
}

// ---------------------------------------------------------------------------
// Écran d'authentification
// ---------------------------------------------------------------------------

function renderLoading(message) {
    showWidget(false);
    const app = document.getElementById('app');
    if (!app) return;
    app.innerHTML = `
        <div class="card">
            <div class="empty-state">
                <i class="fas fa-circle-notch fa-spin"></i>
                ${esc(message || 'Chargement…')}
            </div>
        </div>
    `;
}

function toggleAuth() {
    APP.isLogin = !APP.isLogin;
    APP.authView = APP.isLogin ? 'login' : 'register';
    APP.forgotEmailSent = false;
    renderAuth();
}

function showLogin() {
    APP.isLogin = true;
    APP.authView = 'login';
    APP.resetToken = null;
    APP.forgotEmailSent = false;
    try { history.replaceState({}, document.title, window.location.pathname); } catch (_) {}
    renderAuth();
}

function selectRole(role) {
    APP.selectedRole = role;
    document.querySelectorAll('#regRole .role-btn').forEach((el) => {
        el.classList.toggle('selected', el.dataset.role === role);
    });
    const mechanicFields = document.getElementById('mechanicFields');
    if (mechanicFields) mechanicFields.classList.toggle('hidden', role !== 'mechanic');
}

function loginFormHtml() {
    return `
        <form class="auth-form" onsubmit="event.preventDefault(); login();">
            <label class="field">
                <span>Téléphone ou e-mail</span>
                <input id="loginPhone" type="text" autocomplete="username" placeholder="77 123 45 67 ou email@exemple.com" required>
            </label>
            <label class="field">
                <span>Mot de passe</span>
                <input id="loginPassword" type="password" autocomplete="current-password" placeholder="••••••••" required>
            </label>
            <button class="btn-primary" id="loginBtn" type="submit">
                <i class="fas fa-right-to-bracket"></i> Se connecter
            </button>
        </form>
        <div class="auth-links">
            <span class="link" onclick="toggleAuth()">Créer un compte</span>
            <span class="link" onclick="showForgotPassword()">Mot de passe oublié ?</span>
        </div>
    `;
}

function registerFormHtml() {
    return `
        <form class="auth-form" onsubmit="event.preventDefault(); register();">
            <label class="field">
                <span>Nom complet</span>
                <input id="regName" type="text" autocomplete="name" placeholder="Ex. Awa Ndiaye" required>
            </label>
            <label class="field">
                <span>Téléphone</span>
                <input id="regPhone" type="tel" autocomplete="tel" placeholder="77 123 45 67" required>
            </label>
            <label class="field">
                <span>E-mail</span>
                <input id="regEmail" type="email" autocomplete="email" placeholder="exemple@email.com" required>
            </label>
            <div class="form-row">
                <label class="field">
                    <span>Mot de passe</span>
                    <input id="regPassword" type="password" autocomplete="new-password" placeholder="8 caractères min." required>
                </label>
                <label class="field">
                    <span>Numéro CNI (obligatoire)</span>
                    <input id="regCNI" type="text" placeholder="Ex. 1234567890123" required>
                </label>
            </div>
            <div class="form-row">
                <label class="field">
                    <span>Photo de profil claire (obligatoire)</span>
                    <input id="regProfilePhoto" type="file" accept="image/jpeg,image/png,image/webp,image/gif" required>
                </label>
                <label class="field">
                    <span>Photo de la CNI (optionnel)</span>
                    <input id="regCniPhoto" type="file" accept="image/jpeg,image/png,image/webp,image/gif">
                </label>
            </div>
            <div class="role-buttons" id="regRole">
                <div class="role-btn ${APP.selectedRole === 'driver' ? 'selected' : ''}" data-role="driver" onclick="selectRole('driver')">Chauffeur</div>
                <div class="role-btn ${APP.selectedRole === 'mechanic' ? 'selected' : ''}" data-role="mechanic" onclick="selectRole('mechanic')">Mécanicien</div>
            </div>
            <div id="mechanicFields" class="${APP.selectedRole === 'mechanic' ? '' : 'hidden'}">
                <div class="form-row">
                    <label class="field">
                        <span>Atelier</span>
                        <input id="regWorkshop" type="text" placeholder="Nom de l'atelier">
                    </label>
                    <label class="field">
                        <span>Quartier</span>
                        <input id="regNeighborhood" type="text" placeholder="Ex. Centre-ville">
                    </label>
                </div>
                <label class="field">
                    <span>Tarif de base (FCFA)</span>
                    <input id="regBasePrice" type="number" min="0" step="500" value="5000">
                </label>
            </div>
            <label class="consent-field">
                <input id="regTerms" type="checkbox" required>
                <span>J'accepte les <button type="button" class="link-btn" onclick="openLegal('terms')">Conditions d'utilisation</button> et la <button type="button" class="link-btn" onclick="openLegal('privacy')">Politique de confidentialité</button>.</span>
            </label>
            <button class="btn-success" type="submit">
                <i class="fas fa-user-plus"></i> Créer mon compte
            </button>
        </form>
        <div class="auth-links">
            <span class="link" onclick="toggleAuth()">J'ai déjà un compte</span>
        </div>
    `;
}

function forgotPasswordFormHtml() {
    const sent = APP.forgotEmailSent;
    return `
        ${sent ? `
            <div class="empty-state" style="margin-bottom:14px;text-align:left">
                <i class="fas fa-envelope-open-text" style="color:#16a34a"></i>
                <p style="margin:8px 0 0">Si un compte correspond à <strong>${esc(APP.forgotEmail || '')}</strong>, un email de réinitialisation vient d'être envoyé. Vérifiez votre boîte mail et vos spams. Le lien est valable <strong>1 heure</strong>.</p>
                ${APP.resetToken ? '<p style="margin:8px 0 0"><span class="link" onclick="openResetFromStoredToken()">J\'ai reçu le token — réinitialiser maintenant</span></p>' : ''}
            </div>
        ` : ''}
        <form class="auth-form" onsubmit="event.preventDefault(); submitForgotPassword();">
            <label class="field">
                <span>Adresse e-mail du compte</span>
                <input id="forgotEmail" type="email" autocomplete="email" placeholder="exemple@email.com" value="${esc(APP.forgotEmail || '')}" required>
            </label>
            <button class="btn-primary" id="forgotBtn" type="submit">
                <i class="fas fa-paper-plane"></i> ${sent ? 'Renvoyer le lien' : 'Envoyer le lien de réinitialisation'}
            </button>
        </form>
        <div class="auth-links">
            <span class="link" onclick="showLogin()"><i class="fas fa-arrow-left"></i> Retour à la connexion</span>
            <span class="link" onclick="showResetPasswordForm('')">J'ai un token de réinitialisation</span>
        </div>
    `;
}

function resetPasswordFormHtml() {
    return `
        <form class="auth-form" onsubmit="event.preventDefault(); submitResetPassword();">
            <label class="field">
                <span>Token de réinitialisation</span>
                <input id="resetTokenInput" type="text" autocomplete="off" placeholder="Token reçu par e-mail" value="${esc(APP.resetToken || '')}" required>
            </label>
            <label class="field">
                <span>Nouveau mot de passe</span>
                <input id="resetPassword" type="password" autocomplete="new-password" placeholder="8 caractères minimum" minlength="8" required>
            </label>
            <label class="field">
                <span>Confirmer le mot de passe</span>
                <input id="resetPasswordConfirm" type="password" autocomplete="new-password" placeholder="Répétez le mot de passe" minlength="8" required>
            </label>
            <button class="btn-primary" id="resetBtn" type="submit">
                <i class="fas fa-key"></i> Réinitialiser le mot de passe
            </button>
            <p style="font-size:.78rem;color:var(--muted);margin:0">Le lien/token reçu par e-mail expire après 1 heure. Après réinitialisation, connectez-vous avec le nouveau mot de passe.</p>
        </form>
        <div class="auth-links">
            <span class="link" onclick="showLogin()"><i class="fas fa-arrow-left"></i> Retour à la connexion</span>
            <span class="link" onclick="showForgotPassword()">Demander un nouveau lien</span>
        </div>
    `;
}

function renderAuth() {
    stopDashboardPolling();
    stopMechanicLocationTracking();
    stopTrackingMap();
    closeModal();
    showWidget(false);
    const app = document.getElementById('app');
    if (!app) return;

    if (!['forgot', 'reset'].includes(APP.authView)) {
        APP.authView = APP.isLogin ? 'login' : 'register';
    }
    const view = APP.authView;
    const headByView = {
        login: { eyebrow: 'Connexion', title: 'Bon retour parmi nous', sub: 'Accédez à votre espace chauffeur ou mécanicien.' },
        register: { eyebrow: 'Inscription', title: 'Créez votre compte', sub: 'Rejoignez le réseau Dépannage Service en quelques secondes.' },
        forgot: { eyebrow: 'Mot de passe oublié', title: 'Réinitialiser votre mot de passe', sub: 'Entrez votre e-mail : nous vous envoyons un lien valable 1 heure.' },
        reset: { eyebrow: 'Nouveau mot de passe', title: 'Définissez un nouveau mot de passe', sub: 'Collez le token reçu par e-mail, puis choisissez un nouveau mot de passe.' }
    };
    const head = headByView[view] || headByView.login;
    const bodyByView = {
        login: loginFormHtml(),
        register: registerFormHtml(),
        forgot: forgotPasswordFormHtml(),
        reset: resetPasswordFormHtml()
    };

    app.innerHTML = `
        <div class="auth-shell">
            <aside class="auth-brand">
                <div class="brand-line">
                    <div class="brand-mark brand-mark-logo"><img src="images/logo.svg" alt="Logo Dépannage Service" width="42" height="42"></div>
                    <div>
                        <div class="brand-name">Dépannage Service</div>
                        <div class="brand-sub">Assistance routière 24/7</div>
                    </div>
                </div>
                <div class="auth-pitch">
                    <span class="eyebrow"><i class="fas fa-location-dot"></i> Yaoundé · Cameroun</span>
                    <h2>Une panne ? Un mécanicien vérifié arrive.</h2>
                    <p>Signalez votre panne, suivez l'intervention en temps réel et payez en toute sécurité avec Mobile Money.</p>
                </div>
                <div class="auth-features">
                    <div class="auth-feature"><i class="fas fa-bolt"></i><span>Intervention rapide 24h/24 et 7j/7</span></div>
                    <div class="auth-feature"><i class="fas fa-shield-halved"></i><span>Mécaniciens vérifiés et notés</span></div>
                    <div class="auth-feature"><i class="fas fa-mobile-screen"></i><span>Paiement Orange Money / Wave</span></div>
                </div>
                <div class="auth-brand-footer">
                    <span>© ${new Date().getFullYear()} Dépannage Service</span>
                    <span>${(APP.config && (APP.config.supportPhone || APP.config.supportEmail)) ? [APP.config.supportPhone, APP.config.supportEmail].filter(Boolean).join(' · ') : 'Assistance routière'}</span>
                </div>
            </aside>

            <section class="auth-panel">
                <div class="auth-top">
                    <button class="icon-btn" type="button" onclick="toggleDarkMode()" aria-label="Changer de thème">
                        <i class="fas js-theme-icon ${isDark() ? 'fa-sun' : 'fa-moon'}"></i>
                    </button>
                </div>
                <div class="auth-head">
                    <span class="eyebrow">${head.eyebrow}</span>
                    <h1>${head.title}</h1>
                    <p>${head.sub}</p>
                </div>
                ${bodyByView[view] || loginFormHtml()}

            </section>
        </div>
    `;
}

async function login() {
    const phone = document.getElementById('loginPhone')?.value.trim();
    const password = document.getElementById('loginPassword')?.value;
    if (!phone || !password) {
        showToast('Entrez votre numéro et votre mot de passe.', true);
        return;
    }


    const button = document.getElementById('loginBtn');
    if (button) {
        button.disabled = true;
        button.innerHTML = '<i class="fas fa-circle-notch fa-spin"></i> Connexion…';
    }

    try {
        const data = await api('/auth/login', { method: 'POST', body: { phone: phone, password: password } });
        persistSessionTokens(data);
        APP.demo = false;
        APP.guest = false;
        APP.demoLoaded = false;
        localStorage.removeItem('demo_session');
        APP.user = data.user;
        saveUser();
        addNotification('Connexion', 'Bienvenue ' + APP.user.name);
        showToast('Bienvenue ' + APP.user.name + ' !');
        await renderDashboard();
    } catch (error) {
        showToast(error.message || 'Identifiants incorrects.', true);
    } finally {
        if (button) {
            button.disabled = false;
            button.innerHTML = '<i class="fas fa-right-to-bracket"></i> Se connecter';
        }
    }
}

function readImage(file, label) {
    return new Promise((resolve, reject) => {
        if (!file) return reject(new Error(`${label} obligatoire.`));
        if (!/^image\/(jpeg|jpg|png|webp|gif)$/i.test(file.type)) {
            return reject(new Error(`${label} doit être une image (JPEG, PNG, WEBP ou GIF).`));
        }
        if (file.size > 4 * 1024 * 1024) {
            return reject(new Error(`${label} ne doit pas dépasser 4 Mo.`));
        }
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error(`Impossible de lire ${label}.`));
        reader.readAsDataURL(file);
    });
}

async function register() {
    const name = document.getElementById('regName')?.value.trim();
    const phone = document.getElementById('regPhone')?.value.trim();
    const email = document.getElementById('regEmail')?.value.trim();
    const password = document.getElementById('regPassword')?.value;
    const cniNumber = document.getElementById('regCNI')?.value.trim();
    const role = document.querySelector('#regRole .role-btn.selected')?.dataset.role || 'driver';
    const workshopName = document.getElementById('regWorkshop')?.value.trim();
    const neighborhood = document.getElementById('regNeighborhood')?.value.trim();
    const basePrice = document.getElementById('regBasePrice')?.value;
    const termsAccepted = document.getElementById('regTerms')?.checked === true;

    if (!name || !phone || !email || !password || !cniNumber) {
        showToast('Remplissez le nom, le téléphone, l\'e-mail, le mot de passe et le numéro CNI.', true);
        return;
    }
    if (!termsAccepted) {
        showToast("Vous devez accepter les Conditions d'utilisation et la Politique de confidentialité.", true);
        return;
    }
    if (password.length < 8) {
        showToast('Le mot de passe doit contenir au moins 8 caractères.', true);
        return;
    }

    let profilePhoto;
    let cniPhoto;
    try {
        profilePhoto = await readImage(document.getElementById('regProfilePhoto')?.files?.[0], 'La photo de profil');
        const cniFile = document.getElementById('regCniPhoto')?.files?.[0];
        cniPhoto = cniFile ? await readImage(cniFile, 'La photo de la CNI') : undefined;
    } catch (error) {
        showToast(error.message, true);
        return;
    }

    try {
        const data = await api('/auth/register', {
            method: 'POST',
            body: {
                name: name,
                phone: phone,
                email: email || undefined,
                password: password,
                role: role,
                cniNumber: cniNumber,
                profilePhoto: profilePhoto,
                cniPhoto: cniPhoto,
                workshopName: role === 'mechanic' ? (workshopName || undefined) : undefined,
                neighborhood: neighborhood || undefined,
                basePrice: role === 'mechanic' && basePrice !== '' ? Number(basePrice) : undefined,
                termsAccepted: termsAccepted
            }
        });
        persistSessionTokens(data);
        APP.demo = false;
        localStorage.removeItem('demo_session');
        APP.user = data.user;
        saveUser();
        addNotification('Nouveau compte', name + ' a rejoint Dépannage Service');
        if (data.mailConfirmationSent) {
            showToast('Compte créé ! Confirmation envoyée par e-mail (pensez à vérifier les spams).');
        } else {
            showToast('Compte créé, mais la confirmation par e-mail n\'a pas pu être envoyée. Vérifiez la configuration SMTP.', true);
        }
        await renderDashboard();
    } catch (error) {
        showToast(error.message || "Erreur lors de l'inscription.", true);
    }
}

function showForgotPassword() {
    APP.isLogin = true;
    APP.authView = 'forgot';
    APP.forgotEmailSent = false;
    renderAuth();
    setTimeout(() => document.getElementById('forgotEmail')?.focus(), 0);
}

function showResetPasswordForm(token) {
    APP.isLogin = true;
    APP.authView = 'reset';
    APP.resetToken = token || '';
    renderAuth();
    setTimeout(() => document.getElementById(APP.resetToken ? 'resetPassword' : 'resetTokenInput')?.focus(), 0);
}

function openResetFromStoredToken() {
    showResetPasswordForm(APP.resetToken || '');
}

async function submitForgotPassword() {
    const email = document.getElementById('forgotEmail')?.value.trim() || '';
    if (!email) {
        showToast('Entrez votre adresse e-mail.', true);
        return;
    }
    const button = document.getElementById('forgotBtn');
    const original = button ? button.innerHTML : '';
    if (button) {
        button.disabled = true;
        button.innerHTML = '<i class="fas fa-circle-notch fa-spin"></i> Envoi…';
    }
    try {
        const data = await api('/auth/forgot-password', { method: 'POST', body: { email } });
        APP.forgotEmail = email;
        APP.forgotEmailSent = true;
        // En développement, l'API renvoie le token (sans SMTP) pour faciliter les tests.
        if (data && data.resetToken) APP.resetToken = data.resetToken;
        renderAuth();
        showToast("Si un compte existe, un email de réinitialisation a été envoyé.");
    } catch (e) {
        showToast(e.message || "Erreur lors de l'envoi.", true);
    } finally {
        if (button && document.getElementById('forgotBtn') === button) {
            button.disabled = false;
            button.innerHTML = original;
        }
    }
}

async function submitResetPassword() {
    const token = document.getElementById('resetTokenInput')?.value.trim() || '';
    const password = document.getElementById('resetPassword')?.value || '';
    const confirm = document.getElementById('resetPasswordConfirm')?.value || '';
    if (!token || token.length < 20) {
        showToast('Token de réinitialisation invalide.', true);
        return;
    }
    if (password.length < 8) {
        showToast('Le mot de passe doit contenir au moins 8 caractères.', true);
        return;
    }
    if (password !== confirm) {
        showToast('Les mots de passe ne correspondent pas.', true);
        return;
    }
    const button = document.getElementById('resetBtn');
    const original = button ? button.innerHTML : '';
    if (button) {
        button.disabled = true;
        button.innerHTML = '<i class="fas fa-circle-notch fa-spin"></i> Réinitialisation…';
    }
    try {
        await api('/auth/reset-password', { method: 'POST', body: { token, password } });
        showToast('Mot de passe réinitialisé. Connectez-vous avec le nouveau mot de passe.');
        APP.resetToken = null;
        APP.forgotEmailSent = false;
        APP.forgotEmail = '';
        try { history.replaceState({}, document.title, window.location.pathname); } catch (_) {}
        APP.isLogin = true;
        APP.authView = 'login';
        renderAuth();
    } catch (e) {
        showToast(e.message || 'Token invalide ou expiré.', true);
    } finally {
        if (button && document.getElementById('resetBtn') === button) {
            button.disabled = false;
            button.innerHTML = original;
        }
    }
}

function demoLogin(role) {
    if (!DEMO_ENABLED) {
        showToast('Les comptes de démonstration ne sont disponibles qu\'en local.', true);
        return;
    }
    enterDemo(role);
}

function startGuest() {
    enterDemo('guest');
}

function toggleMechanicStatus() {
    const next = !(APP.user && APP.user.isAvailable !== false);
    if (!APP.user) return renderAuth();

    if (APP.demo || APP.guest) {
        APP.user.isAvailable = next;
        const mechanic = APP.mechanics.find((m) => m.id === APP.user.id);
        if (mechanic) mechanic.isAvailable = next;
        saveUser();
        showToast(next ? 'Vous êtes maintenant en ligne.' : 'Vous êtes maintenant hors ligne.');
        renderDashboard();
        return;
    }

    api('/users/me/availability', { method: 'PATCH', body: { isAvailable: next } })
        .then((data) => {
            APP.user = data.user;
            saveUser();
            if (next && hasCoordinates(APP.user)) {
                APP.locationLastSentAt = 0;
                APP.locationLastSent = null;
                shareMechanicLocation(Number(APP.user.latitude), Number(APP.user.longitude));
            }
            showToast(next ? 'Vous êtes maintenant en ligne.' : 'Vous êtes maintenant hors ligne.');
            renderDashboard();
        })
        .catch((error) => showToast(error.message, true));
}

// ---------------------------------------------------------------------------
// En-tête des tableaux de bord
// ---------------------------------------------------------------------------


function openLegal(kind) {
    const content = {
        terms: {
            title: "Conditions d'utilisation",
            body: `
                <p>En utilisant Dépannage Service, vous acceptez les règles suivantes.</p>
                <h3>1. Objet du service</h3>
                <p>Dépannage Service met en relation des chauffeurs et des mécaniciens pour une assistance routière. La plateforme facilite la demande, le suivi et la communication, mais ne remplace pas les obligations légales des parties.</p>
                <h3>2. Comptes et informations exactes</h3>
                <p>Vous vous engagez à fournir des informations exactes (identité, téléphone, e-mail, CNI, photos). Les comptes contenant de fausses informations peuvent être suspendus.</p>
                <h3>3. Mécaniciens</h3>
                <p>Les mécaniciens doivent fournir des informations professionnelles exactes. Leur visibilité auprès des chauffeurs peut dépendre d'une validation par l'administration.</p>
                <h3>4. Interventions et paiements</h3>
                <p>Les prix, délais et conditions d'intervention doivent être confirmés entre les parties dans l'application. En cas de paiement, le statut affiché dans l'application fait foi pour le suivi.</p>
                <h3>5. Comportement</h3>
                <p>Tout usage frauduleux, abusif, illégal ou dangereux est interdit. Les contenus/photos partagés doivent être liés au service.</p>
                <h3>6. Responsabilité</h3>
                <p>Chaque utilisateur reste responsable de ses déclarations, de son véhicule/équipement et du respect de la loi. En cas d'urgence ou de danger, contactez les services d'urgence compétents.</p>
                <h3>7. Support</h3>
                <p>Pour toute question ou demande liée au compte, utilisez les coordonnées de support configurées par l'administrateur du service.</p>`
        },
        privacy: {
            title: "Politique de confidentialité",
            body: `
                <p>Cette politique explique quelles données sont traitées lors de l'utilisation de Dépannage Service.</p>
                <h3>Données collectées</h3>
                <ul>
                    <li>Identité et contact : nom, téléphone, e-mail.</li>
                    <li>Vérification : numéro CNI, photo de profil claire (photo de la CNI si fournie).</li>
                    <li>Service : rôle, atelier/quartier, disponibilités, interventions, messages, avis.</li>
                    <li>Localisation : position GPS partagée pour la demande ou le suivi d'intervention.</li>
                    <li>Données techniques : journaux de sécurité, jetons de session, informations nécessaires au fonctionnement.</li>
                </ul>
                <h3>Utilisation</h3>
                <p>Ces données servent à créer les comptes, vérifier les profils, mettre en relation chauffeurs et mécaniciens, suivre les interventions, assurer la sécurité, prévenir la fraude et fournir l'assistance.</p>
                <h3>Partage</h3>
                <p>Les informations nécessaires à une intervention sont partagées entre les participants concernés (chauffeur, mécanicien, administration). Les données ne sont pas vendues.</p>
                <h3>Conservation</h3>
                <p>Les données sont conservées pendant la durée nécessaire au service, aux obligations légales et à la gestion des litiges. Vous pouvez demander la mise à jour de vos informations depuis votre profil.</p>
                <h3>Sécurité</h3>
                <p>Des mesures techniques sont mises en place (authentification, contrôle d'accès, mots de passe hachés). Aucun système n'est totalement infaillible ; signalez tout problème au support.</p>
                <h3>Vos droits</h3>
                <p>Vous pouvez demander l'accès, la correction ou la suppression de vos données selon les règles applicables, sous réserve des obligations légales de conservation.</p>`
        }
    };
    const item = content[kind] || content.terms;
    let overlay = document.getElementById('legalOverlay');
    if (!overlay) {
        overlay = document.createElement('div');
        overlay.id = 'legalOverlay';
        overlay.className = 'legal-overlay hidden';
        overlay.innerHTML = `
            <div class="legal-card" role="dialog" aria-modal="true" aria-labelledby="legalTitle">
                <h2 id="legalTitle"></h2>
                <div id="legalBody"></div>
                <div class="legal-actions">
                    <button type="button" class="btn-primary" style="width:auto" onclick="closeLegal()">Fermer</button>
                </div>
            </div>`;
        overlay.addEventListener('click', (e) => { if (e.target === overlay) closeLegal(); });
        document.body.appendChild(overlay);
    }
    document.getElementById('legalTitle').textContent = item.title;
    document.getElementById('legalBody').innerHTML = item.body;
    overlay.classList.remove('hidden');
}

function closeLegal() {
    document.getElementById('legalOverlay')?.classList.add('hidden');
}

async function exportMyData() {
    if (APP.guest || APP.demo) { showToast('Connectez-vous avec un vrai compte.', true); return; }
    try {
        const data = await api('/users/me/export');
        const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'mes-donnees-depannage-service.json';
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
        showToast('Vos données ont été exportées.');
    } catch (error) {
        showToast(error.message || "Impossible d'exporter vos données.", true);
    }
}

function openDeleteAccountModal() {
    if (APP.guest || APP.demo) { showToast('Connectez-vous avec un vrai compte.', true); return; }
    document.getElementById('deleteAccountModal')?.remove();
    const overlay = document.createElement('div');
    overlay.id = 'deleteAccountModal';
    overlay.className = 'modal-overlay';
    overlay.innerHTML = `
        <div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="deleteAccountTitle">
            <div class="modal-head">
                <div>
                    <p class="eyebrow" style="margin:0 0 4px">Compte</p>
                    <h3 id="deleteAccountTitle" style="margin:0;font-size:1.1rem">Supprimer mon compte</h3>
                </div>
                <button type="button" class="icon-btn" onclick="closeDeleteAccountModal()" aria-label="Fermer">
                    <i class="fas fa-xmark"></i>
                </button>
            </div>
            <p style="margin:0 0 14px;color:var(--muted);font-size:.86rem">Cette action est définitive. Vos données de compte seront supprimées. Entrez votre mot de passe pour confirmer.</p>
            <form class="auth-form" onsubmit="event.preventDefault(); submitDeleteAccount();">
                <label class="field">
                    <span>Mot de passe</span>
                    <input id="daPassword" type="password" autocomplete="current-password" placeholder="Votre mot de passe" required>
                </label>
                <div style="display:flex;gap:10px;justify-content:flex-end;margin-top:4px;flex-wrap:wrap">
                    <button type="button" class="btn-ghost" style="width:auto" onclick="closeDeleteAccountModal()">Annuler</button>
                    <button type="submit" class="btn-danger" id="daSubmitBtn" style="width:auto">
                        <i class="fas fa-trash"></i> Supprimer définitivement
                    </button>
                </div>
            </form>
        </div>
    `;
    overlay.addEventListener('click', (e) => { if (e.target === overlay) closeDeleteAccountModal(); });
    document.body.appendChild(overlay);
    document.getElementById('daPassword')?.focus();
}

function closeDeleteAccountModal() {
    document.getElementById('deleteAccountModal')?.remove();
}

async function submitDeleteAccount() {
    const password = (document.getElementById('daPassword')?.value || '');
    if (!password) { showToast('Entrez votre mot de passe.', true); return; }
    const btn = document.getElementById('daSubmitBtn');
    if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fas fa-circle-notch fa-spin"></i> Suppression…'; }
    try {
        await api('/users/me', { method: 'DELETE', body: { password } });
        closeDeleteAccountModal();
        showToast('Compte supprimé.');
        APP.user = null;
        APP.token = null;
        APP.refreshToken = null;
        clearSession();
        renderAuth();
    } catch (error) {
        showToast(error.message || 'Impossible de supprimer le compte.', true);
    } finally {
        if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fas fa-trash"></i> Supprimer définitivement'; }
    }
}
