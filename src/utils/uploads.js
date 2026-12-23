const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const UPLOADS_DIR = path.join(__dirname, '..', '..', 'public', 'uploads');

function ensureUploadsDir() {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

function extFromMime(mime) {
    const map = { 'image/jpeg': 'jpg', 'image/jpg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' };
    return map[mime] || 'jpg';
}

function saveDataUrlPhoto(value, prefix = 'photo') {
    if (typeof value !== 'string') return value;
    const match = value.trim().match(/^data:(image\/(?:jpeg|jpg|png|webp|gif));base64,([A-Za-z0-9+/=\s]+)$/i);
    if (!match) return value; // déjà une URL / chemin
    try {
        const mime = match[1].toLowerCase();
        const buffer = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');
        if (!buffer.length || buffer.length > 5 * 1024 * 1024) return value;
        ensureUploadsDir();
        const name = `${prefix}-${Date.now()}-${crypto.randomBytes(6).toString('hex')}.${extFromMime(mime)}`;
        fs.writeFileSync(path.join(UPLOADS_DIR, name), buffer);
        return `/uploads/${name}`;
    } catch (_) {
        // Environnement sans disque accessible (serverless) : conserver la data URL.
        return value;
    }
}

module.exports = { saveDataUrlPhoto };
