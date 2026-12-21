function toRad(value) {
    return (Number(value) * Math.PI) / 180;
}

function haversineKm(lat1, lon1, lat2, lon2) {
    const a = Number(lat1);
    const b = Number(lon1);
    const c = Number(lat2);
    const d = Number(lon2);
    if (![a, b, c, d].every(Number.isFinite)) return null;
    const R = 6371;
    const dLat = toRad(c - a);
    const dLon = toRad(d - b);
    const s1 = Math.sin(dLat / 2);
    const s2 = Math.sin(dLon / 2);
    const h = s1 * s1 + Math.cos(toRad(a)) * Math.cos(toRad(c)) * s2 * s2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

function estimateEtaMinutes(distanceKm, { avgSpeedKmh = 25 } = {}) {
    if (!Number.isFinite(distanceKm) || distanceKm < 0) return null;
    const minutes = (distanceKm / Math.max(5, avgSpeedKmh)) * 60;
    return Math.max(1, Math.round(minutes));
}

function estimatePrice({ basePrice = 5000, distanceKm = 0, panneType = '' } = {}) {
    const base = Math.max(0, Number(basePrice) || 5000);
    const dist = Math.max(0, Number(distanceKm) || 0);
    const perKm = 300;
    const type = String(panneType || '').toLowerCase();
    const multiplier = type.includes('remor') ? 1.8
        : type.includes('moteur') ? 1.5
        : type.includes('frein') ? 1.3
        : type.includes('elect') ? 1.2
        : 1.0;
    const raw = (base + dist * perKm) * multiplier;
    // arrondi aux 100 XAF
    return Math.max(base, Math.round(raw / 100) * 100);
}

module.exports = { haversineKm, estimateEtaMinutes, estimatePrice };
