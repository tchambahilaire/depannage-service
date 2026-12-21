const asyncHandler = require('../utils/async-handler');
const HttpError = require('../utils/http-error');
const env = require('../config/env');
const { estimatePrice } = require('../utils/geo');

const PANNE_RULES = [
    { match: /pneu|crev|gonfl|roue/, type: 'pneu', severity: 'medium', cause: 'Crevaison, usure ou pression insuffisante.', checklist: ['Sécuriser le véhicule', 'Vérifier l’état du pneu', 'Réparer ou remplacer', 'Contrôler la pression'] },
    { match: /batter|demarr|démarr|charge|alternat/, type: 'batterie', severity: 'medium', cause: 'Batterie déchargée, cosses oxydées ou alternateur défaillant.', checklist: ['Mesurer la tension batterie', 'Contrôler les cosses', 'Tester le démarrage/alternateur', 'Booster ou remplacer'] },
    { match: /moteur|surchauff|fum|huile|cal/, type: 'moteur', severity: 'high', cause: 'Surchauffe, manque d’huile ou défaut mécanique.', checklist: ['Couper le moteur si surchauffe', 'Vérifier niveau huile/liquide', 'Inspecter fuites', 'Diagnostic approfondi avant remise en route'] },
    { match: /frein|plaquette|disque/, type: 'freins', severity: 'high', cause: 'Usure plaquettes/disques ou fuite de liquide de frein.', checklist: ['Ne pas rouler si freinage dégradé', 'Contrôler plaquettes/disques', 'Vérifier niveau liquide', 'Tester freinage'] },
    { match: /elect|élect|feu|phare|fusible|court/, type: 'electrique', severity: 'medium', cause: 'Fusible, faisceau, connecteur ou composant électrique défectueux.', checklist: ['Contrôler fusibles', 'Inspecter connecteurs', 'Tester tension', 'Isoler le défaut'] },
    { match: /carbur|essence|diesel|inject|pompe/, type: 'carburant', severity: 'medium', cause: 'Panne de carburant, filtre encrassé ou pompe/injection.', checklist: ['Vérifier niveau carburant', 'Contrôler alimentation', 'Inspecter filtre', 'Tester pompe/injecteurs'] },
    { match: /remor|tract|accident|choc/, type: 'remorquage', severity: 'high', cause: 'Véhicule immobilisé ou non roulant.', checklist: ['Sécuriser la zone', 'Vérifier points d’accrochage', 'Remorquer vers atelier', 'Établir constat si nécessaire'] },
];

function ruleBasedDiagnose({ panneType = '', description = '', basePrice = 5000, distanceKm = 0 }) {
    const text = `${panneType} ${description}`.toLowerCase();
    const rule = PANNE_RULES.find((r) => r.match.test(text)) || {
        type: panneType || 'autre',
        severity: 'medium',
        cause: 'Diagnostic sur place recommandé (informations insuffisantes).',
        checklist: ['Sécuriser le véhicule', 'Recueillir les symptômes', 'Contrôle visuel', 'Confirmer le devis avant réparation'],
    };
    const suggestedPrice = estimatePrice({ basePrice, distanceKm, panneType: rule.type || panneType });
    const min = Math.max(1000, Math.round((suggestedPrice * 0.8) / 100) * 100);
    const max = Math.round((suggestedPrice * 1.25) / 100) * 100;
    return {
        source: 'rules',
        panneType: rule.type || panneType || 'autre',
        severity: rule.severity,
        likelyCause: rule.cause,
        checklist: rule.checklist,
        estimatedPrice: { min, max, currency: 'XAF' },
        summary: `Panne probable: ${rule.type || panneType}. ${rule.cause}`,
    };
}

async function llmDiagnose(input) {
    const body = {
        model: env.aiModel,
        temperature: 0.2,
        messages: [
            { role: 'system', content: 'Tu es un assistant diagnostic automobile pour une plateforme de dépannage au Cameroun. Réponds en JSON strict avec les clés: panneType, severity (low|medium|high), likelyCause, checklist (array de 3-6 strings), estimatedPriceMin, estimatedPriceMax, summary. Montants en XAF.' },
            { role: 'user', content: `Type déclaré: ${input.panneType || ''}\nDescription: ${input.description || ''}\nDistance km: ${input.distanceKm || 0}\nPrix de base: ${input.basePrice || 5000}` }
        ]
    };
    const response = await fetch(`${env.aiBaseUrl.replace(/\/$/, '')}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${env.aiApiKey}` },
        body: JSON.stringify(body),
    });
    if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw new Error(`AI HTTP ${response.status}: ${text.slice(0, 200)}`);
    }
    const data = await response.json();
    const content = data?.choices?.[0]?.message?.content || '{}';
    const json = JSON.parse(content.replace(/```json|```/g, '').trim());
    return {
        source: 'llm',
        panneType: json.panneType || input.panneType || 'autre',
        severity: json.severity || 'medium',
        likelyCause: json.likelyCause || '',
        checklist: Array.isArray(json.checklist) ? json.checklist.slice(0, 8) : [],
        estimatedPrice: {
            min: Number(json.estimatedPriceMin) || 0,
            max: Number(json.estimatedPriceMax) || 0,
            currency: 'XAF',
        },
        summary: json.summary || '',
        model: env.aiModel,
    };
}

exports.diagnose = (db) => asyncHandler(async (req, res) => {
    const panneType = String(req.body?.panneType || '').slice(0, 80);
    const description = String(req.body?.description || '').slice(0, 2000);
    if (!panneType && !description) {
        throw new HttpError(400, 'Fournissez un type de panne ou une description.');
    }

    let basePrice = 5000;
    let distanceKm = 0;
    if (req.body?.mechanicId) {
        const m = await db.query('SELECT base_price, latitude, longitude FROM users WHERE id = $1 LIMIT 1', [req.body.mechanicId]);
        if (m.rows[0]) {
            basePrice = Number(m.rows[0].base_price || 5000);
            if (req.body?.latitude != null && req.body?.longitude != null && m.rows[0].latitude != null && m.rows[0].longitude != null) {
                const { haversineKm } = require('../utils/geo');
                distanceKm = haversineKm(req.body.latitude, req.body.longitude, m.rows[0].latitude, m.rows[0].longitude) || 0;
            }
        }
    }

    const input = { panneType, description, basePrice, distanceKm };
    let diagnosis;
    if (env.aiApiKey) {
        try {
            diagnosis = await llmDiagnose(input);
        } catch (error) {
            diagnosis = { ...ruleBasedDiagnose(input), fallback: true, aiError: error.message };
        }
    } else {
        diagnosis = ruleBasedDiagnose(input);
    }

    res.json({ success: true, diagnosis });
});
