const fs = require('fs');
const path = require('path');
const asyncHandler = require('../utils/async-handler');
const HttpError = require('../utils/http-error');
const {
    validateIntervention,
    validateStatusUpdate,
    validateQuote,
    validateQuoteDecision,
} = require('../utils/validate');
const { newId, mapIntervention } = require('../utils/serializers');
const { notifyUser } = require('../utils/notify');
const { audit } = require('../utils/audit');
const { withIdempotency, getIdempotencyKey } = require('../utils/idempotency');
const {
    WITH_NAMES,
    TRANSITIONS,
    TIMESTAMP_COLUMNS,
    notifyIntervention,
    interventionMailDetails,
    findIntervention,
    assertCanView,
    assertIsParticipant,
    withTransaction,
    pushSafe,
    computeEstimate,
    rankMechanicsForIntervention,
    notifyNearbyMechanics,
    buildTimeline,
} = require('../services/interventions.service');

exports.create = (db) => asyncHandler(async (req, res) => {
    if (req.user.role !== 'driver' && req.user.role !== 'admin') {
        throw new HttpError(403, 'Seul un chauffeur peut créer une intervention.');
    }
    if (req.user.role !== 'admin' && req.user.email && req.user.emailVerified !== true) {
        throw new HttpError(403, 'Veuillez confirmer votre adresse e-mail avant de créer une demande.');
    }

    const data = validateIntervention(req.body);
    const idempotencyKey = getIdempotencyKey(req);

    const result = await withIdempotency(db, {
        userId: req.user.id,
        key: idempotencyKey,
        route: 'POST /api/interventions',
        handler: async () => {
            let mechanicRow = null;
            if (data.mechanicId) {
                const mechanic = await db.query(
                    `SELECT id, verified, is_available, base_price, latitude, longitude
                       FROM users WHERE id = $1 AND role = 'mechanic'`,
                    [data.mechanicId]
                );
                mechanicRow = mechanic.rows[0] || null;
                if (!mechanicRow) throw new HttpError(404, 'Mécanicien introuvable.');
                if (mechanicRow.verified !== true) {
                    throw new HttpError(409, 'Ce mécanicien n’est pas encore validé.');
                }
                if (mechanicRow.is_available !== true) {
                    throw new HttpError(409, 'Ce mécanicien n’est pas disponible pour le moment.');
                }
            }

            const estimate = computeEstimate(data, mechanicRow);
            const estimatedPrice = data.estimatedPrice ?? estimate.suggestedPrice;

            const inserted = await db.query(
                `INSERT INTO interventions
                    (id, driver_id, mechanic_id, panne_type, description, latitude, longitude, address, estimated_price, quoted_price, quote_status)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
                 RETURNING *`,
                [
                    newId(),
                    req.user.id,
                    data.mechanicId,
                    data.panneType,
                    data.description,
                    data.latitude,
                    data.longitude,
                    data.address,
                    estimatedPrice,
                    estimate.suggestedPrice,
                    'proposed',
                ]
            );

            const row = await findIntervention(db, inserted.rows[0].id);

            notifyIntervention(
                row.driver_email,
                row.driver_name,
                interventionMailDetails(row, 'created', 'driver')
            );

            if (row.mechanic_id) {
                await notifyUser(db, row.mechanic_id, {
                    type: 'intervention',
                    title: 'Nouvelle intervention',
                    body: `${row.panne_type} — ${row.address || 'adresse à préciser'}`,
                    interventionId: row.id,
                });
                pushSafe(db, row.mechanic_id, {
                    title: 'Nouvelle intervention',
                    body: `${row.panne_type} — ${row.address || 'adresse à préciser'}`,
                    url: '/',
                });
            } else {
                const candidates = await rankMechanicsForIntervention(db, row, { limit: 5 });
                notifyNearbyMechanics(db, row, candidates).catch(() => {});
            }

            await audit(db, {
                actorId: req.user.id,
                action: 'intervention.create',
                entityType: 'intervention',
                entityId: row.id,
                metadata: { mechanicId: row.mechanic_id, panneType: row.panne_type, estimatedPrice },
            });

            return { status: 201, body: { success: true, intervention: mapIntervention(row), estimate } };
        },
    });

    res.status(result.status).json(result.body);
});

exports.list = (db) => asyncHandler(async (req, res) => {
    let where;
    let params;

    if (req.user.role === 'driver') {
        where = 'WHERE i.driver_id = $1';
        params = [req.user.id];
    } else if (req.user.role === 'mechanic') {
        where = "WHERE i.mechanic_id = $1 OR i.status = 'pending'";
        params = [req.user.id];
    } else {
        where = '';
        params = [];
    }

    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 200, 1), 500);
    const offset = Math.max(parseInt(req.query.offset, 10) || 0, 0);
    params.push(limit, offset);

    const result = await db.query(
        `${WITH_NAMES} ${where} ORDER BY i.created_at DESC LIMIT $${params.length - 1} OFFSET $${params.length}`,
        params
    );
    res.json({ success: true, interventions: result.rows.map(mapIntervention) });
});

exports.getOne = (db) => asyncHandler(async (req, res) => {
    const row = await findIntervention(db, req.params.id);
    if (!row) throw new HttpError(404, 'Intervention introuvable.');
    assertCanView(req.user, row);
    res.json({ success: true, intervention: mapIntervention(row) });
});

exports.timeline = (db) => asyncHandler(async (req, res) => {
    const row = await findIntervention(db, req.params.id);
    if (!row) throw new HttpError(404, 'Intervention introuvable.');
    assertCanView(req.user, row);
    res.json({
        success: true,
        interventionId: row.id,
        status: row.status,
        timeline: buildTimeline(row),
    });
});

exports.candidates = (db) => asyncHandler(async (req, res) => {
    if (req.user.role !== 'admin' && req.user.role !== 'driver') {
        throw new HttpError(403, 'Accès réservé au chauffeur concerné ou à un administrateur.');
    }
    const row = await findIntervention(db, req.params.id);
    if (!row) throw new HttpError(404, 'Intervention introuvable.');
    assertCanView(req.user, row);

    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 10, 1), 20);
    const candidates = await rankMechanicsForIntervention(db, row, { limit });
    res.json({ success: true, interventionId: row.id, candidates });
});

exports.accept = (db) => asyncHandler(async (req, res) => {
    if (req.user.role !== 'mechanic') {
        throw new HttpError(403, 'Seul un mécanicien peut accepter une intervention.');
    }
    if (req.user.email && req.user.emailVerified !== true) {
        throw new HttpError(403, 'Veuillez confirmer votre adresse e-mail avant d\'accepter une intervention.');
    }

    const mechanic = await db.query('SELECT verified, is_available FROM users WHERE id = $1 LIMIT 1', [req.user.id]);
    if (!mechanic.rows[0] || mechanic.rows[0].verified !== true) {
        throw new HttpError(403, 'Votre compte doit être validé par un administrateur avant de recevoir des interventions.');
    }
    if (mechanic.rows[0].is_available !== true) {
        throw new HttpError(409, 'Vous devez être disponible pour accepter une intervention.');
    }

    const result = await db.query(
        `UPDATE interventions
            SET mechanic_id = $1, status = 'accepted',
                accepted_at = COALESCE(accepted_at, NOW()), updated_at = NOW()
          WHERE id = $2
            AND status = 'pending'
            AND (mechanic_id IS NULL OR mechanic_id = $1)
          RETURNING id`,
        [req.user.id, req.params.id]
    );

    if (!result.rows[0]) {
        throw new HttpError(409, 'Intervention indisponible ou déjà prise en charge.');
    }

    const row = await findIntervention(db, req.params.id);

    notifyIntervention(
        row.driver_email,
        row.driver_name,
        interventionMailDetails(row, 'accepted', 'driver')
    );
    await notifyUser(db, row.driver_id, {
        type: 'intervention',
        title: 'Intervention acceptée',
        body: `${row.mechanic_name || 'Un mécanicien'} a accepté votre demande.`,
        interventionId: row.id,
    });
    pushSafe(db, row.driver_id, {
        title: 'Intervention acceptée',
        body: `${row.panne_type} — ${row.mechanic_name || 'Un mécanicien'}`,
        url: '/',
    });
    await audit(db, {
        actorId: req.user.id,
        action: 'intervention.accept',
        entityType: 'intervention',
        entityId: row.id,
        metadata: { panneType: row.panne_type },
    });

    res.json({ success: true, intervention: mapIntervention(row) });
});

exports.updateStatus = (db) => asyncHandler(async (req, res) => {
    const { status, finalPrice, cancelReason } = validateStatusUpdate(req.body);
    const current = await findIntervention(db, req.params.id);

    if (!current) throw new HttpError(404, 'Intervention introuvable.');
    assertCanView(req.user, current);

    if (req.user.role === 'driver') {
        if (current.driver_id !== req.user.id) {
            throw new HttpError(403, 'Accès à cette intervention refusé.');
        }
        if (status !== 'cancelled') {
            throw new HttpError(403, 'Un chauffeur peut uniquement annuler son intervention.');
        }
    }

    if (req.user.role === 'mechanic' && current.mechanic_id !== req.user.id) {
        throw new HttpError(403, 'Seul le mécanicien assigné peut modifier cette intervention.');
    }

    if (!TRANSITIONS[current.status].includes(status)) {
        throw new HttpError(409, `Transition ${current.status} → ${status} interdite.`);
    }

    const timestampColumn = TIMESTAMP_COLUMNS[status];

    await withTransaction(db, async (runner) => {
        // Transition atomique : le statut courant est revérifié dans le
        // UPDATE — deux clôtures concurrentes ne peuvent pas toutes deux
        // passer (anti double-comptage du revenu mécanicien).
        const updated = await runner.query(
            `UPDATE interventions
                SET status = $1,
                    final_price = CASE WHEN $1 = 'completed'
                        THEN COALESCE($3, quoted_price, final_price) ELSE final_price END,
                    cancel_reason = CASE WHEN $1 = 'cancelled' THEN COALESCE($5, cancel_reason) ELSE cancel_reason END,
                    cancelled_by = CASE WHEN $1 = 'cancelled' THEN COALESCE($6::uuid, cancelled_by) ELSE cancelled_by END,
                    ${timestampColumn} = COALESCE(${timestampColumn}, NOW()), updated_at = NOW()
              WHERE id = $2 AND status = $4
              RETURNING id`,
            [status, current.id, finalPrice, current.status, cancelReason || null, req.user.id]
        );
        if (!updated.rows[0]) {
            throw new HttpError(409, 'Statut déjà modifié par une autre requête.');
        }

        if (status === 'completed' && current.mechanic_id) {
            const amount = Number(finalPrice ?? current.final_price ?? current.quoted_price ?? current.estimated_price ?? 0);
            await runner.query(
                `UPDATE users
                    SET total_jobs = total_jobs + 1,
                        total_money = total_money + $1,
                        updated_at = NOW()
                  WHERE id = $2`,
                [amount, current.mechanic_id]
            );
        }
    });

    const row = await findIntervention(db, current.id);

    // Notification du chauffeur pour chaque changement de statut
    // (accepted / en_route / completed / cancelled) — email en arrière-plan.
    if (['accepted', 'en_route', 'completed', 'cancelled'].includes(status)) {
        notifyIntervention(
            row.driver_email,
            row.driver_name,
            interventionMailDetails(row, status, 'driver')
        );
        await notifyUser(db, row.driver_id, {
            type: 'intervention',
            title: `Intervention ${status}`,
            body: `${row.panne_type} — ${row.address || ''}`,
            interventionId: row.id,
        });
        pushSafe(db, row.driver_id, {
            title: `Intervention ${status}`,
            body: `${row.panne_type} — ${row.address || ''}`,
            url: '/',
        });
    }

    // Si le chauffeur annule une intervention déjà assignée, prévenir le mécanicien.
    if (status === 'cancelled' && req.user.role === 'driver' && row.mechanic_id) {
        notifyIntervention(
            row.mechanic_email,
            row.mechanic_name,
            interventionMailDetails(row, 'cancelled', 'mechanic')
        );
        await notifyUser(db, row.mechanic_id, {
            type: 'intervention',
            title: 'Intervention annulée',
            body: `${row.panne_type} — ${row.address || ''}`,
            interventionId: row.id,
        });
        pushSafe(db, row.mechanic_id, {
            title: 'Intervention annulée',
            body: `${row.panne_type}`,
            url: '/',
        });
    }

    await audit(db, {
        actorId: req.user.id,
        action: `intervention.status.${status}`,
        entityType: 'intervention',
        entityId: row.id,
        metadata: { from: current.status, finalPrice: row.final_price },
    });

    res.json({ success: true, intervention: mapIntervention(row) });
});

exports.proposeQuote = (db) => asyncHandler(async (req, res) => {
    if (req.user.role !== 'mechanic' && req.user.role !== 'admin') {
        throw new HttpError(403, 'Seul le mécanicien assigné peut proposer un devis.');
    }
    const current = await findIntervention(db, req.params.id);
    if (!current) throw new HttpError(404, 'Intervention introuvable.');
    if (req.user.role === 'mechanic' && current.mechanic_id !== req.user.id) {
        throw new HttpError(403, 'Seul le mécanicien assigné peut proposer un devis.');
    }
    if (!['accepted', 'en_route'].includes(current.status)) {
        throw new HttpError(409, 'Un devis ne peut être proposé que sur une intervention acceptée.');
    }

    const { quotedPrice, note } = validateQuote(req.body);
    const route = `POST /api/interventions/${req.params.id}/quote`;

    const result = await withIdempotency(db, {
        userId: req.user.id,
        key: getIdempotencyKey(req),
        route,
        handler: async () => {
            const updated = await db.query(
                `UPDATE interventions
                    SET quoted_price = $1, quote_note = $2, quote_status = 'proposed',
                        quoted_at = NOW(), quoted_by = $3, updated_at = NOW()
                  WHERE id = $4 AND status IN ('accepted', 'en_route')
                    AND ($5::uuid IS NULL OR mechanic_id = $5)
                  RETURNING id`,
                [quotedPrice, note, req.user.id, current.id, req.user.role === 'mechanic' ? req.user.id : null]
            );
            if (!updated.rows[0]) {
                throw new HttpError(409, 'Intervention indisponible ou déjà clôturée.');
            }

            const row = await findIntervention(db, current.id);
            await notifyUser(db, row.driver_id, {
                type: 'quote',
                title: 'Nouveau devis',
                body: `${quotedPrice} XAF — ${row.panne_type}`,
                interventionId: row.id,
            });
            pushSafe(db, row.driver_id, {
                title: 'Nouveau devis',
                body: `${quotedPrice} XAF — ${row.panne_type}`,
                url: '/',
            });
            await audit(db, {
                actorId: req.user.id,
                action: 'intervention.quote.propose',
                entityType: 'intervention',
                entityId: row.id,
                metadata: { quotedPrice },
            });
            return { status: 200, body: { success: true, intervention: mapIntervention(row) } };
        },
    });

    res.status(result.status).json(result.body);
});

exports.decideQuote = (db) => asyncHandler(async (req, res) => {
    if (req.user.role !== 'driver' && req.user.role !== 'admin') {
        throw new HttpError(403, 'Seul le chauffeur concerné peut répondre à un devis.');
    }
    const { action } = validateQuoteDecision(req.body);
    const current = await findIntervention(db, req.params.id);
    if (!current) throw new HttpError(404, 'Intervention introuvable.');
    if (req.user.role === 'driver' && current.driver_id !== req.user.id) {
        throw new HttpError(403, 'Accès à cette intervention refusé.');
    }
    if (current.quote_status !== 'proposed') {
        throw new HttpError(409, 'Aucun devis en attente de réponse.');
    }
    if (!['accepted', 'en_route'].includes(current.status)) {
        throw new HttpError(409, 'Intervention non éligible à une décision de devis.');
    }

    const nextStatus = action === 'accept' ? 'accepted' : 'declined';
    const route = `POST /api/interventions/${req.params.id}/quote/decision`;

    const result = await withIdempotency(db, {
        userId: req.user.id,
        key: getIdempotencyKey(req),
        route,
        handler: async () => {
            const updated = await db.query(
                `UPDATE interventions
                    SET quote_status = $1,
                        estimated_price = CASE WHEN $1 = 'accepted' THEN quoted_price ELSE estimated_price END,
                        updated_at = NOW()
                  WHERE id = $2 AND quote_status = 'proposed'
                  RETURNING id`,
                [nextStatus, current.id]
            );
            if (!updated.rows[0]) {
                throw new HttpError(409, 'Devis déjà traité.');
            }

            const row = await findIntervention(db, current.id);
            if (row.mechanic_id) {
                const title = action === 'accept' ? 'Devis accepté' : 'Devis refusé';
                await notifyUser(db, row.mechanic_id, {
                    type: 'quote',
                    title,
                    body: `${row.quoted_price} XAF — ${row.panne_type}`,
                    interventionId: row.id,
                });
                pushSafe(db, row.mechanic_id, {
                    title,
                    body: `${row.quoted_price} XAF — ${row.panne_type}`,
                    url: '/',
                });
            }
            await audit(db, {
                actorId: req.user.id,
                action: `intervention.quote.${nextStatus}`,
                entityType: 'intervention',
                entityId: row.id,
                metadata: { quotedPrice: row.quoted_price },
            });
            return { status: 200, body: { success: true, intervention: mapIntervention(row) } };
        },
    });

    res.status(result.status).json(result.body);
});

// Photos avant/après (panne, réparation) : dataUrl JPEG compressée côté client
// (max ~500 Ko) ou URL de stockage objet. Les deux restent dans la même table.
exports.uploadMedia = (db) => asyncHandler(async (req, res) => {
    const row = await findIntervention(db, req.params.id);
    if (!row) throw new HttpError(404, 'Intervention introuvable.');
    assertCanView(req.user, row);

    const isParticipant = req.user.role === 'admin'
        || row.driver_id === req.user.id
        || row.mechanic_id === req.user.id;
    if (!isParticipant) throw new HttpError(403, 'Accès à cette intervention refusé.');

    const kind = req.body && ['before', 'after', 'other'].includes(req.body.kind) ? req.body.kind : 'other';
    const dataUrl = req.body && typeof req.body.dataUrl === 'string' ? req.body.dataUrl : null;
    const directUrl = req.body && typeof req.body.storageUrl === 'string' ? req.body.storageUrl.trim() : null;

    let storageUrl = null;
    let mimeType = typeof req.body?.mimeType === 'string' ? req.body.mimeType.slice(0, 100) : null;
    let sizeBytes = Number.isFinite(Number(req.body?.sizeBytes)) ? Math.max(0, Math.round(Number(req.body.sizeBytes))) : null;
    let storedDataUrl = null;

    if (directUrl) {
        // Mode "objet/CDN" (S3/MinIO/Cloudinary) : on stocke l'URL.
        let parsed;
        try { parsed = new URL(directUrl); } catch (_) { parsed = null; }
        if (!parsed || !['https:', 'http:'].includes(parsed.protocol) || directUrl.length > 2000) {
            throw new HttpError(400, 'storageUrl invalide.');
        }
        storageUrl = directUrl;
        storedDataUrl = null;
    } else if (dataUrl) {
        if (!dataUrl.startsWith('data:image/') || dataUrl.length > 700_000) {
            throw new HttpError(400, 'Photo invalide ou trop volumineuse (max ~500 Ko).');
        }
        // Stockage disque local (évite de gonfler la DB) + compat data_url.
        try {
            const m = dataUrl.match(/^data:(image\/(png|jpeg|jpg|webp));base64,(.+)$/);
            if (m) {
                mimeType = m[1] === 'image/jpg' ? 'image/jpeg' : m[1];
                const buf = Buffer.from(m[3], 'base64');
                sizeBytes = buf.length;
                if (sizeBytes > 600_000) throw new HttpError(400, 'Photo trop volumineuse.');
                const ext = mimeType === 'image/png' ? 'png' : mimeType === 'image/webp' ? 'webp' : 'jpg';
                const dir = path.join(__dirname, '..', '..', 'public', 'uploads', 'interventions');
                fs.mkdirSync(dir, { recursive: true });
                const name = `${row.id}-${Date.now()}-${Math.random().toString(16).slice(2)}.${ext}`;
                fs.writeFileSync(path.join(dir, name), buf);
                storageUrl = `/uploads/interventions/${name}`;
                storedDataUrl = null;
            } else {
                storedDataUrl = dataUrl;
            }
        } catch (err) {
            if (err instanceof HttpError) throw err;
            storedDataUrl = dataUrl; // fallback
        }
    } else {
        throw new HttpError(400, 'Photo invalide ou trop volumineuse (max ~500 Ko).');
    }

    const inserted = await db.query(
        `INSERT INTO intervention_media (id, intervention_id, uploaded_by, kind, data_url, storage_url, mime_type, size_bytes)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING id, intervention_id, uploaded_by, kind, data_url, storage_url, mime_type, size_bytes, created_at`,
        [newId(), row.id, req.user.id, kind, storedDataUrl, storageUrl, mimeType, sizeBytes]
    );

    await audit(db, { actorId: req.user.id, action: 'intervention.media.upload', entityType: 'intervention', entityId: row.id, metadata: { kind, storageUrl: !!storageUrl } });

    const media = inserted.rows[0];
    res.status(201).json({ success: true, media: { ...media, url: media.storage_url || media.data_url || null } });
});

exports.listMedia = (db) => asyncHandler(async (req, res) => {
    const row = await findIntervention(db, req.params.id);
    if (!row) throw new HttpError(404, 'Intervention introuvable.');
    assertCanView(req.user, row);

    const result = await db.query(
        `SELECT id, intervention_id AS "interventionId", uploaded_by AS "uploadedBy",
                kind, data_url AS "dataUrl", storage_url AS "storageUrl",
                mime_type AS "mimeType", size_bytes AS "sizeBytes", created_at AS "createdAt"
           FROM intervention_media
          WHERE intervention_id = $1
          ORDER BY created_at ASC`,
        [row.id]
    );

    res.json({ success: true, media: result.rows });
});

// Utilisé par le contrôleur paiements (même jointure, mêmes règles de lecture).
exports.findIntervention = findIntervention;
