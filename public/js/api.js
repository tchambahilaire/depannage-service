/**
 * Client API pour le frontend Dépannage Service.
 * Gère l'authentification, l'injection de token et les erreurs.
 * Peut basculer vers des données locales en mode démo.
 */
const BASE_URL = typeof window !== 'undefined'
    ? (window.API_BASE_URL || '//127.0.0.1:5000')
    : 'http://127.0.0.1:5000';

let authToken = null;

// Charger le token depuis localStorage au démarrage
const storedToken = typeof window !== 'undefined'
    ? localStorage.getItem('api_auth_token')
    : null;
if (storedToken) authToken = storedToken;

function setToken(token) {
    authToken = token;
    if (typeof window !== 'undefined') {
        if (token) localStorage.setItem('api_auth_token', token);
        else localStorage.removeItem('api_auth_token');
    }
}

function getHeaders(overrides = {}) {
    const hdrs = {
        'Content-Type': 'application/json',
        ...overrides,
    };
    if (authToken) hdrs.Authorization = `Bearer ${authToken}`;
    return hdrs;
}

async function request(path, options = {}) {
    const url = `${BASE_URL}/api${path}`;
    const fetchOptions = {
        method: options.method || 'GET',
        headers: getHeaders(options.headers),
        body: options.body ? JSON.stringify(options.body) : undefined,
        ...options,
    };

    const response = await fetch(url, fetchOptions);
    const data = await response.json();

    if (!response.ok) {
        // Gestion d'erreur standardisée
        const errorMsg = data.message || data.error || `Erreur ${response.status}`;
        throw {
            status: response.status,
            message: errorMsg,
            data,
        };
    }

    return data;
}

// --- Auth ---
export const auth = {
    login: (phone, password) => request('/auth/login', { method: 'POST', body: { phone, password } }),
    register: (data) => request('/auth/register', { method: 'POST', body: data }),
    me: () => request('/auth/me'),
    logout: () => { setToken(null); },
    getToken: () => authToken,
};

// --- Users ---
export const users = {
    list: (filters = {}) => request('/users?' + new URLSearchParams(filters)),
    me: () => auth.me(),
    updateProfile: (data) => request('/users/me', { method: 'PATCH', body: data }),
    toggleAvailability: (isAvailable) =>
        request('/users/me/availability', {
            method: 'PATCH',
            body: { isAvailable },
        }),
};

// --- Interventions ---
export const interventions = {
    create: (data) => request('/interventions', { method: 'POST', body: data }),
    list: (filters = {}) => request('/interventions?' + new URLSearchParams(filters)),
    get: (id) => request(`/interventions/${id}`),
    accept: (id) => request(`/interventions/${id}/accept`, { method: 'POST' }),
    updateStatus: (id, status) =>
        request(`/interventions/${id}/status`, {
            method: 'PATCH',
            body: { status },
        }),
};

// --- Reviews ---
export const reviews = {
    list: (filters = {}) => request('/reviews?' + new URLSearchParams(filters)),
    create: (data) => request('/reviews', { method: 'POST', body: data }),
};

// --- Messages ---
export const messages = {
    list: (withId) => request(`/messages?with=${withId}`),
    send: (data) => request('/messages', { method: 'POST', body: data }),
};

// --- Paramètres ---
export const settings = {
    darkMode: {
        toggle: () => {
            const enabled = !document.body.classList.contains('dark-mode');
            document.body.classList.toggle('dark-mode', enabled);
            localStorage.setItem('darkMode', enabled);
            return enabled;
        },
        isOn: () => document.body.classList.contains('dark-mode'),
    },
    language: {
        set: (lang) => {
            localStorage.setItem('language', lang);
            document.querySelectorAll('[data-lang]').forEach((el) => {
                el.textContent = translations[lang][el.dataset.key] || el.dataset.key;
            });
        },
    },
};

// Export pour compatibilité avec le code existant
if (typeof window !== 'undefined') {
    window.api = { auth, users, interventions, reviews, messages, settings };
}
