// ESLint (config plate). Le contrôle historique `scripts/check.js`
// (syntaxe + JSON) reste lancé séparément via `npm run lint` ; ici on
// attrape surtout les variables indéfinies et les vrais bugs de copie.
function browserGlobals() {
    try {
        // Paquet `globals` (dépendance transitive d'ESLint, hoistée par npm).
        // eslint-disable-next-line global-require
        return require('globals').browser;
    } catch (_) {
        return {};
    }
}

const nodeGlobals = {
    require: 'readonly',
    module: 'readonly',
    exports: 'writable',
    process: 'readonly',
    console: 'readonly',
    __dirname: 'readonly',
    __filename: 'readonly',
    Buffer: 'readonly',
    setTimeout: 'readonly',
    setInterval: 'readonly',
    clearTimeout: 'readonly',
    clearInterval: 'readonly',
    setImmediate: 'readonly',
    clearImmediate: 'readonly',
    URL: 'readonly',
    URLSearchParams: 'readonly',
    fetch: 'readonly',
};

module.exports = [
    {
        ignores: ['node_modules/**', 'public/sw.js'],
    },
    {
        files: ['src/**/*.js', 'scripts/**/*.js', 'test/**/*.js', 'api/**/*.js', 'index.js', 'eslint.config.js'],
        languageOptions: {
            ecmaVersion: 2022,
            sourceType: 'commonjs',
            globals: nodeGlobals,
            parserOptions: { sourceType: 'commonjs' },
        },
        rules: {
            'no-undef': 'error',
            'no-unused-vars': ['warn', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
            'no-duplicate-case': 'error',
            'no-unreachable': 'error',
            'no-const-assign': 'error',
            'no-func-assign': 'error',
        },
    },
    {
        files: ['public/js/**/*.js'],
        languageOptions: {
            ecmaVersion: 2022,
            sourceType: 'script',
            globals: {
                ...browserGlobals(),
                // Scope global partagé entre les 4 scripts classiques
                // (core/dashboard/chat/calls) + CDN (Leaflet, Google Maps, html2pdf).
                // Liste générée depuis les `no-undef` inter-fichiers réels.
                APP: 'readonly', CALL: 'readonly', DEMO_MECHANICS: 'readonly', DEMO_USERS: 'readonly',
                SERVICES: 'readonly', addNotification: 'readonly', api: 'readonly',
                availableMechanics: 'readonly', boot: 'readonly', chatContacts: 'readonly',
                clearSession: 'readonly', closeModal: 'readonly', connectSignaling: 'readonly',
                distanceMeters: 'readonly', downloadInvoicePDF: 'readonly', endCall: 'readonly',
                esc: 'readonly', fetchServerNotifications: 'readonly', formatCFA: 'readonly',
                formatDate: 'readonly', formatTime: 'readonly', getBrowserPosition: 'readonly',
                google: 'readonly', hasCoordinates: 'readonly', hasGoogleMaps: 'readonly',
                html2pdf: 'readonly', initials: 'readonly', isDark: 'readonly', L: 'readonly',
                liveBadgeHtml: 'readonly', loadAppConfig: 'readonly', loadDemoData: 'readonly',
                loadGoogleMaps: 'readonly', messageBubbleHtml: 'readonly', openReviewModal: 'readonly',
                persistDemo: 'readonly', quickActionsHtml: 'readonly', readJson: 'readonly',
                refreshChatMessages: 'readonly', refreshDemoStats: 'readonly',
                registerPushNotifications: 'readonly', renderAdminDashboard: 'readonly',
                renderAuth: 'readonly', renderDashboard: 'readonly', renderDriverDashboard: 'readonly',
                renderLoading: 'readonly', renderMechanicDashboard: 'readonly', renderSubview: 'readonly',
                reviewItemHtml: 'readonly', roleName: 'readonly', saveUser: 'readonly',
                sendSOS: 'readonly', serviceLabel: 'readonly', shareMechanicLocation: 'readonly',
                showChat: 'readonly', showModal: 'readonly', showToast: 'readonly',
                showWidget: 'readonly', signalSendSafe: 'readonly', startChatWith: 'readonly',
                statusBadge: 'readonly', statusLabel: 'readonly', stopChatPolling: 'readonly',
                stopDashboardPolling: 'readonly', stopMechanicLocationTracking: 'readonly',
                stopTrackingMap: 'readonly', submitReview: 'readonly', updateBanners: 'readonly',
                updateNotificationBadge: 'readonly',
            },
        },
        rules: {
            'no-undef': 'warn',
            // Les fonctions globales sont aussi appelées depuis les attributs
            // inline (onclick=...) du HTML généré : inutilisées côté JS != mortes.
            'no-unused-vars': 'off',
            'no-duplicate-case': 'error',
            'no-unreachable': 'error',
        },
    },
    {
        files: ['public/sw.js'],
        languageOptions: {
            ecmaVersion: 2022,
            sourceType: 'script',
            globals: {
                self: 'readonly',
                clients: 'readonly',
                registration: 'readonly',
                caches: 'readonly',
                fetch: 'readonly',
                URL: 'readonly',
                Promise: 'readonly',
            },
        },
        rules: { 'no-undef': 'error' },
    },
];
