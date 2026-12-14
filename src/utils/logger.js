// Logger structuré minimal (JSON, sans dépendance) + masquage d'emails.

function maskEmail(email) {
    if (typeof email !== 'string' || !email.includes('@')) return '(email masqué)';
    const [local, domain] = email.split('@');
    return `${local.slice(0, 2)}•••@${domain}`;
}

function log(level, message, meta = {}) {
    const entry = { ts: new Date().toISOString(), level, message, ...meta };
    const line = JSON.stringify(entry);
    if (level === 'error') console.error(line);
    else if (level === 'warn') console.warn(line);
    else console.log(line);
}

module.exports = { log, maskEmail };
