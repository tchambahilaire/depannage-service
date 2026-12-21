async function showChat(peerId) {
    if (!APP.user) return renderAuth();
    stopChatPolling();

    if (!APP.demo && APP.user.role === 'admin' && !APP.users.length) {
        try {
            const data = await api('/users?limit=100');
            APP.users = data.users || [];
        } catch (_) { /* liste indisponible */ }
        if (!APP.user) return;
    }

    const contacts = chatContacts();
    if (!contacts.length) {
        renderSubview('Discussion', 'Échangez avec les professionnels du réseau.',
            '<div class="empty-state"><i class="fas fa-comments"></i>Aucun contact disponible pour le moment.</div>');
        return;
    }

    if (peerId && contacts.some((contact) => contact.id === peerId)) APP.activePeer = peerId;
    if (!APP.activePeer || !contacts.some((contact) => contact.id === APP.activePeer)) {
        APP.activePeer = contacts[0].id;
    }

    let messages = [];
    if (APP.demo || APP.guest) {
        messages = APP.messages.filter((message) =>
            (message.senderId === APP.user.id && message.receiverId === APP.activePeer) ||
            (message.senderId === APP.activePeer && message.receiverId === APP.user.id));
    } else {
        try {
            const data = await api('/messages?with=' + encodeURIComponent(APP.activePeer));
            messages = data.messages || [];
        } catch (error) {
            messages = [];
        }
    }
    if (!APP.user) return;

    const contact = contacts.find((item) => item.id === APP.activePeer);
    let peerPhone = null;
    let peerLastSeenAt = null;
    if (APP.demo || APP.guest) {
        const demo = Object.values(DEMO_USERS).find((u) => u.id === APP.activePeer) || DEMO_MECHANICS.find((m) => m.id === APP.activePeer);
        peerPhone = demo ? (demo.phone || null) : null;
    } else {
        try {
            const info = await api('/users/' + encodeURIComponent(APP.activePeer) + '/contact');
            peerPhone = info.contact ? info.contact.phone : null;
            peerLastSeenAt = info.contact ? (info.contact.lastSeenAt || null) : null;
        } catch (_) { peerPhone = null; }
    }
    const knownPresence = APP.presence && APP.presence[APP.activePeer];
    const peerPresenceLabel = knownPresence
        ? (knownPresence.online ? 'En ligne' : 'Hors ligne')
        : (peerLastSeenAt ? 'Vu ' + formatDate(peerLastSeenAt) + ' à ' + formatTime(peerLastSeenAt) : '');

    // Photos avant/après de l'intervention liée à cette conversation.
    let mediaHtml = '';
    const relatedIntervention = (APP.interventions || []).find((i) =>
        (i.driverId === APP.user.id && i.mechanicId === APP.activePeer)
        || (i.mechanicId === APP.user.id && i.driverId === APP.activePeer));
    if (relatedIntervention) {
        try {
            let media = [];
            if (APP.demo || APP.guest) {
                media = (readJson('demo_media', {}))[relatedIntervention.id] || [];
            } else {
                const data = await api('/interventions/' + encodeURIComponent(relatedIntervention.id) + '/media');
                media = data.media || [];
            }
            if (media.length) {
                mediaHtml = '<div class="chat-media">' + media.map((m) =>
                    `<a href="${esc(m.dataUrl)}" target="_blank" rel="noopener"><img src="${esc(m.dataUrl)}" alt="Photo ${m.kind === 'after' ? 'après réparation' : 'de la panne'}" loading="lazy"></a>`
                ).join('') + '</div>';
            }
        } catch (_) { mediaHtml = ''; }
    }

    const body = `
        <label class="field">
            <span>Conversation avec</span>
            <select onchange="selectChatPeer(this.value)">
                ${contacts.map((item) => `<option value="${esc(item.id)}" ${item.id === APP.activePeer ? 'selected' : ''}>${esc(item.name)} — ${esc(item.subtitle)}</option>`).join('')}
            </select>
        </label>
        <div class="card" style="padding:12px;margin-bottom:12px;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap">
            <div>
                <strong>${esc(contact ? contact.name : 'Contact')}</strong>
                <div><small>${peerPhone ? esc(peerPhone) : 'Numéro indisponible'}</small></div>
                <div><small id="peerPresence">${esc(peerPresenceLabel)}</small> <small id="peerTyping" style="color:var(--primary);margin-left:6px"></small></div>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap">
                ${(!APP.demo && !APP.guest) ? `<button class="btn-primary" style="width:auto;min-height:36px;margin:0;padding:0 12px;font-size:.78rem" onclick="startCall('${esc(APP.activePeer)}', '${esc(contact ? contact.name : 'Contact')}', '${esc(peerPhone || '')}')"><i class="fas fa-phone"></i> Appel audio</button>` : ''}
                ${peerPhone ? `<a class="btn-ghost" style="width:auto;min-height:36px;margin:0;padding:0 12px;font-size:.78rem;text-decoration:none;display:inline-flex;align-items:center;gap:8px" href="tel:${esc(peerPhone)}"><i class="fas fa-phone-volume"></i> Téléphone</a>` : ''}
                ${peerPhone ? `<a class="btn-ghost" style="width:auto;min-height:36px;margin:0;padding:0 12px;font-size:.78rem;text-decoration:none;display:inline-flex;align-items:center;gap:8px" href="sms:${esc(peerPhone)}"><i class="fas fa-sms"></i> SMS</a>` : ''}
                <button class="btn-ghost" style="width:auto;min-height:36px;margin:0;padding:0 12px;font-size:.78rem" onclick="refreshChat()"><i class="fas fa-rotate"></i></button>
            </div>
        </div>
        ${mediaHtml}
        <div class="chat-container">
            <div class="chat-messages" id="chatMessages">
                ${messages.length ? messages.map(messageBubbleHtml).join('') : `<div class="empty-state"><i class="fas fa-message"></i>Démarrez la conversation avec ${esc(contact ? contact.name : 'ce contact')}.</div>`}
            </div>
            <form class="chat-input" onsubmit="event.preventDefault(); sendChatMessage();">
                <input id="chatInput" type="text" maxlength="2000" placeholder="Votre message…" autocomplete="off" oninput="emitChatTyping(true)">
                <button type="submit"><i class="fas fa-paper-plane"></i> Envoyer</button>
            </form>
        </div>
    `;
    renderSubview('Discussion', 'Échangez avec les professionnels du réseau.', body);
    setTimeout(() => {
        const container = document.getElementById('chatMessages');
        if (container) container.scrollTop = container.scrollHeight;
    }, 60);

    if (!APP.demo && !APP.guest) {
        APP.chatTimer = setInterval(refreshChatMessages, 5000);
        signalSendSafe({ type: 'presence', to: APP.activePeer });
    }
}

function selectChatPeer(peerId) {
    APP.activePeer = peerId;
    showChat(peerId);
}

let _typingTimer = null;
function emitChatTyping(isTyping) {
    if (!APP.activePeer || typeof signalSendSafe !== 'function') return;
    if (isTyping) {
        signalSendSafe({ type:'chat:typing', to: APP.activePeer, typing: true });
        clearTimeout(_typingTimer);
        _typingTimer = setTimeout(() => signalSendSafe({ type:'chat:typing', to: APP.activePeer, typing:false }), 1500);
    } else {
        clearTimeout(_typingTimer);
        signalSendSafe({ type:'chat:typing', to: APP.activePeer, typing:false });
    }
}

async function sendChatMessage() {
    const input = document.getElementById('chatInput');
    const body = input ? input.value.trim() : '';
    if (!body) return;
    if (!APP.activePeer) {
        showToast('Sélectionnez un destinataire.', true);
        return;
    }

    try {
        if (APP.demo || APP.guest) {
            APP.messages.push({
                id: 'msg-' + Date.now(),
                senderId: APP.user.id,
                senderName: APP.user.name,
                receiverId: APP.activePeer,
                body: body,
                createdAt: new Date().toISOString()
            });
            persistDemo('demo_messages', APP.messages);
        } else {
            const res = await api('/messages', { method: 'POST', body: { to: APP.activePeer, body: body } });
            // Notifier l'autre utilisateur en temps réel (si en ligne)
            if (res && res.message) {
                signalSendSafe({ type: 'chat:notify', to: APP.activePeer, message: res.message });
            }
        }
        input.value = '';
        emitChatTyping(false);
        await showChat(APP.activePeer);
    } catch (error) {
        showToast(error.message, true);
    }
}

// ---------------------------------------------------------------------------
// Notifications
// ---------------------------------------------------------------------------

async function showNotifications() {
    if (!APP.user) return renderAuth();
    await fetchServerNotifications();
    if (!APP.user) return;
    const items = APP.notifications.slice();

    const body = `
        <div class="card-head">
            <h3>Vos notifications</h3>
            <button class="btn-ghost" style="width:auto;min-height:34px;margin:0;padding:0 12px;font-size:.76rem" onclick="markNotificationsRead()">
                <i class="fas fa-check-double"></i> Tout marquer comme lu
            </button>
        </div>
        ${items.length ? items.map((notification) => `
            <div class="notification-item ${notification.type === 'urgent' ? 'notification-urgent' : (notification.type === 'broadcast' ? 'notification-broadcast' : '')}" ${notification.interventionId ? `role="button" tabindex="0" style="cursor:pointer" onclick="onNotificationClick('${esc(notification.id)}')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();onNotificationClick('${esc(notification.id)}')}"` : ''}>
                <strong>${esc(notification.title)}${notification.read ? '' : ' •'}</strong>
                <div><small>${esc(notification.message || notification.body || '')}</small></div>
                <div><small>${formatDate(notification.createdAt)}</small></div>
            </div>
        `).join('') : '<div class="empty-state"><i class="fas fa-bell-slash"></i>Aucune notification.</div>'}
    `;
    renderSubview('Notifications', 'Suivez les nouveautés et alertes de votre compte.', body);
    updateNotificationBadge();
}

async function onNotificationClick(id) {
    const notification = APP.notifications.find((n) => n.id === id);
    if (notification) notification.read = true;
    updateNotificationBadge();
    if (!APP.demo && !APP.guest && /^[0-9a-f-]{36}$/i.test(id || '')) {
        try { await api('/notifications/' + encodeURIComponent(id) + '/read', { method: 'POST' }); } catch (_) { /* best effort */ }
    }
    const interventionId = notification && notification.interventionId;
    const intervention = interventionId ? APP.interventions.find((i) => i.id === interventionId) : null;
    if (intervention) {
        const peerId = APP.user.role === 'driver' ? intervention.mechanicId : intervention.driverId;
        if (peerId) return startChatWith(peerId);
    }
    return renderDashboard();
}

async function markNotificationsRead() {
    if (!APP.demo && !APP.guest) {
        try { await api('/notifications/read', { method: 'POST' }); } catch (_) { /* best effort */ }
        await fetchServerNotifications();
    } else {
        APP.notifications.forEach((notification) => { notification.read = true; });
    }
    updateNotificationBadge();
    showToast('Notifications marquées comme lues.');
    showNotifications();
}

// ---------------------------------------------------------------------------
// Support
// ---------------------------------------------------------------------------

function showSupport() {
    const body = `
        <div class="card-head"><h3>Besoin d'aide ?</h3><span class="verification-badge verified">24/7</span></div>
        <div class="fleet-item">
            <span><i class="fas fa-phone" style="color:var(--primary-strong)"></i> Téléphone</span>
            <strong><a href="tel:+237699000000" style="color:inherit;text-decoration:none">+237 6 99 00 00 00</a></strong>
        </div>
        <div class="fleet-item">
            <span><i class="fab fa-whatsapp" style="color:#25d366"></i> WhatsApp</span>
            <strong><a href="https://wa.me/237699000000" target="_blank" rel="noopener" style="color:inherit;text-decoration:none">+237 6 99 00 00 00</a></strong>
        </div>
        <div class="fleet-item">
            <span><i class="fas fa-envelope" style="color:var(--primary-strong)"></i> E-mail</span>
            <strong><a href="mailto:support@depannage.cm" style="color:inherit;text-decoration:none">support@depannage.cm</a></strong>
        </div>
        <div style="margin-top:14px;display:flex;gap:8px;flex-wrap:wrap">
            <button class="btn-ghost" style="width:auto" onclick="showCallHistory()"><i class="fas fa-clock-rotate-left"></i> Historique d'appels</button>
        </div>
        <form onsubmit="event.preventDefault(); sendSupportMessage();" style="margin-top:16px;">
            <label class="field">
                <span>Votre message</span>
                <textarea id="supportMessage" placeholder="Décrivez votre demande…"></textarea>
            </label>
            <button type="submit"><i class="fas fa-paper-plane"></i> Envoyer au support</button>
        </form>
    `;
    renderSubview('Support', 'Notre équipe vous répond en quelques minutes.', body);
}

async function showCallHistory() {
    if (!APP.user) return renderAuth();
    let calls = [];
    if (!APP.demo && !APP.guest) {
        try {
            const data = await api('/calls?limit=50');
            calls = data.calls || [];
        } catch (_) { calls = []; }
    }
    const body = `
        <div class="card-head"><h3>Historique d'appels</h3><span class="verification-badge pending">${calls.length}</span></div>
        ${calls.length ? calls.map((c) => {
            const outgoing = c.callerId === APP.user.id;
            const other = outgoing ? (c.calleeName || 'Contact') : (c.callerName || 'Contact');
            const icon = c.status === 'missed' || c.status === 'unavailable' ? 'fa-phone-slash' : (outgoing ? 'fa-phone-arrow-up-right' : 'fa-phone-arrow-down-left');
            const color = c.status === 'missed' || c.status === 'unavailable' ? '#dc2626' : (c.status === 'answered' || c.status === 'ended' ? '#16a34a' : '#6b7280');
            const statusLabel = ({ringing:'Sonnerie',answered:'Répondu',missed:'Manqué',rejected:'Refusé',ended:'Terminé',unavailable:'Indisponible'})[c.status] || c.status;
            return `
              <div class="fleet-item">
                <div>
                  <strong><i class="fas ${icon}" style="color:${color}"></i> ${esc(other)}</strong>
                  <div><small>${outgoing ? 'Sortant' : 'Entrant'} · ${esc(statusLabel)}${c.durationSeconds ? ' · ' + c.durationSeconds + 's' : ''}</small></div>
                </div>
                <small>${formatDate(c.createdAt || c.startedAt)}</small>
              </div>`;
        }).join('') : '<div class="empty-state"><i class="fas fa-phone"></i>Aucun appel pour le moment.</div>'}
    `;
    renderSubview("Historique d'appels", 'Vos appels audio dans l’application.', body);
}

function sendSupportMessage() {
    const input = document.getElementById('supportMessage');
    const message = input ? input.value.trim() : '';
    if (!message) {
        showToast('Écrivez votre message avant de l\'envoyer.', true);
        return;
    }
    addNotification('Support', 'Votre message a été transmis à notre équipe.');
    input.value = '';
    showToast('Message envoyé au support.');
}

// ---------------------------------------------------------------------------
// Avis
// ---------------------------------------------------------------------------

function openReviewModal(interventionId, mechanicId) {
    APP.reviewContext = { interventionId: interventionId, mechanicId: mechanicId };
    APP.reviewRating = 5;
    showModal('Noter le mécanicien', reviewFormHtml(true), '');
}

function reviewFormHtml(contextual) {
    const ctx = contextual ? APP.reviewContext : null;
    const ctxMechanic = ctx ? APP.mechanics.find((m) => m.id === ctx.mechanicId) : null;
    const mechanicField = ctx
        ? `<div class="field"><span>Mécanicien</span><div><strong>${esc(ctxMechanic ? ctxMechanic.name : 'Votre mécanicien')}</strong></div></div>`
        : `<label class="field">
            <span>Mécanicien</span>
            <select id="reviewMechanic">
                ${availableMechanics().map((mechanic) => `<option value="${esc(mechanic.id)}">${esc(mechanic.name)} — ${esc(mechanic.workshop || 'Atelier')}</option>`).join('')}
            </select>
        </label>`;
    return `
        <form onsubmit="event.preventDefault(); submitReview();" style="margin-bottom:18px;">
            ${mechanicField}
            <div class="rating-stars" id="reviewStars" role="radiogroup" aria-label="Votre note">
                ${[1, 2, 3, 4, 5].map((value) => `<span class="star ${value <= APP.reviewRating ? 'active' : ''}" role="radio" aria-checked="${value === APP.reviewRating}" tabindex="0" aria-label="${value} étoile(s)" onclick="selectReviewRating(${value})" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();selectReviewRating(${value})}"><i class="fas fa-star"></i></span>`).join('')}
            </div>
            <label class="field">
                <span>Commentaire (optionnel)</span>
                <textarea id="reviewComment" placeholder="Votre expérience…"></textarea>
            </label>
            <button class="btn-success" type="submit"><i class="fas fa-star"></i> Publier mon avis</button>
        </form>
    `;
}

function reviewItemHtml(review) {
    return `
        <div class="fleet-item" style="align-items:flex-start;">
            <div>
                <strong>${esc(review.authorName || 'Client')}</strong>
                <div><small>${esc(review.mechanicName || 'Mécanicien')} · ${formatDate(review.createdAt)}</small></div>
                <div><small>${esc(review.comment || 'Sans commentaire')}</small></div>
            </div>
            <span style="color:#f59e0b;font-weight:700;white-space:nowrap"><i class="fas fa-star"></i> ${Number(review.rating || 0).toFixed(1)}</span>
        </div>
    `;
}

async function showReviews() {
    if (!APP.user) return renderAuth();
    if (!APP.demo) {
        try {
            const data = await api('/reviews');
            APP.reviews = data.reviews || [];
        } catch (_) { /* avis indisponibles */ }
    }
    if (!APP.user) return;
    const canReview = APP.user.role === 'driver' && APP.mechanics.length > 0;
    const body = `
        ${canReview ? reviewFormHtml() : ''}
        <div class="card-head"><h3>Derniers avis</h3><span class="verification-badge verified">${APP.reviews.length} avis</span></div>
        ${APP.reviews.length ? APP.reviews.map(reviewItemHtml).join('') : '<div class="empty-state"><i class="fas fa-star"></i>Aucun avis pour le moment.</div>'}
    `;
    renderSubview('Avis & évaluations', 'Consultez la satisfaction des clients.', body);
}

function selectReviewRating(value) {
    APP.reviewRating = Number(value);
    document.querySelectorAll('#reviewStars .star').forEach((star, index) => {
        star.classList.toggle('active', index < APP.reviewRating);
        star.setAttribute('aria-checked', String(index === APP.reviewRating - 1));
    });
}

async function submitReview() {
    const ctx = APP.reviewContext;
    const mechanicId = ctx ? ctx.mechanicId : document.getElementById('reviewMechanic')?.value;
    const comment = document.getElementById('reviewComment')?.value.trim();
    if (!mechanicId) {
        showToast('Sélectionnez un mécanicien.', true);
        return;
    }
    if (!ctx && !APP.demo && !APP.guest) {
        // Hors contexte intervention, le serveur exige une intervention
        // terminée : on guide vers le bouton « Noter » de l'intervention.
        showToast('Notez le mécanicien depuis votre intervention terminée (bouton « Noter »).', true);
        return;
    }

    try {
        if (APP.demo || APP.guest) {
            const mechanic = APP.mechanics.find((item) => item.id === mechanicId);
            APP.reviews.unshift({
                id: 'review-' + Date.now(),
                interventionId: ctx ? ctx.interventionId : null,
                authorId: APP.user.id,
                authorName: APP.user.name,
                mechanicId: mechanicId,
                mechanicName: mechanic ? mechanic.name : 'Mécanicien',
                rating: APP.reviewRating,
                comment: comment || '',
                createdAt: new Date().toISOString()
            });
            persistDemo('demo_reviews', APP.reviews);
        } else {
            await api('/reviews', {
                method: 'POST',
                body: {
                    mechanicId: mechanicId,
                    interventionId: ctx.interventionId,
                    rating: APP.reviewRating,
                    comment: comment || undefined
                }
            });
        }
        addNotification('Avis', 'Merci pour votre évaluation.');
        showToast('Avis publié, merci !');
        if (ctx) {
            APP.reviewContext = null;
            closeModal();
            await renderDashboard();
        } else {
            await showReviews();
        }
    } catch (error) {
        showToast(error.message, true);
    }
}

// ---------------------------------------------------------------------------
// Profil & sécurité
// ---------------------------------------------------------------------------

function showSecuritySettings() {
    if (!APP.user) return renderAuth();
    const user = APP.user;
    const body = `
        <div class="card-head">
            <h3>Profil & sécurité</h3>
            <span class="verification-badge ${user.verified ? 'verified' : 'pending'}">${user.verified ? 'Vérifié' : 'Non vérifié'}</span>
        </div>
        <form onsubmit="event.preventDefault(); saveProfile();">
            <label class="field">
                <span>Nom complet</span>
                <input id="profileName" type="text" value="${esc(user.name || '')}">
            </label>
            <label class="field">
                <span>E-mail</span>
                <input id="profileEmail" type="email" value="${esc(user.email || '')}" placeholder="exemple@email.com">
            </label>
            <div class="form-row">
                <label class="field">
                    <span>Atelier / entreprise</span>
                    <input id="profileWorkshop" type="text" value="${esc(user.workshop || '')}" placeholder="Facultatif">
                </label>
                <label class="field">
                    <span>Quartier</span>
                    <input id="profileNeighborhood" type="text" value="${esc(user.neighborhood || '')}" placeholder="Ex. Yaoundé Centre">
                </label>
            </div>
            ${user.role === 'mechanic' ? `
                <label class="field">
                    <span>Tarif de base (FCFA)</span>
                    <input id="profileBasePrice" type="number" min="0" step="500" value="${Number(user.basePrice || 5000)}">
                </label>
            ` : ''}
            ${(user.role === 'driver' || user.role === 'mechanic') ? `
                <label class="field">
                    <span>Numéro CNI</span>
                    <input id="profileCni" type="text" value="${esc(user.cniNumber || '')}" required>
                </label>
                <div class="form-row">
                    <label class="field">
                        <span>Photo de profil${user.profilePhoto ? ' (actuelle)' : ' (obligatoire)'}</span>
                        <input id="profilePhoto" type="file" accept="image/jpeg,image/png,image/webp,image/gif" ${user.profilePhoto ? '' : 'required'}>
                    </label>
                    <label class="field">
                        <span>Photo de la CNI${user.cniPhoto ? ' (actuelle)' : ' (obligatoire)'}</span>
                        <input id="profileCniPhoto" type="file" accept="image/jpeg,image/png,image/webp,image/gif" ${user.cniPhoto ? '' : 'required'}>
                    </label>
                </div>
            ` : ''}
            <button class="btn-primary" type="submit"><i class="fas fa-floppy-disk"></i> Enregistrer les modifications</button>
        </form>
        <div class="message success" style="margin-top:18px;">
            <i class="fas fa-lock"></i> Votre mot de passe est chiffré et vos données sont protégées.
        </div>
        ${(APP.demo || APP.guest) ? `
            <div class="message" style="margin-top:18px;">
                <i class="fas fa-circle-info"></i> Le changement de mot de passe et la suppression de compte sont disponibles avec un compte réel connecté (mode API).
            </div>
        ` : `
            <div class="card-head" style="margin-top:26px;">
                <h3>Notifications push</h3>
            </div>
            <p style="font-size:.82rem;color:var(--muted);margin:0 0 12px">Recevez les demandes, messages et appels manqués même application fermée. L'autorisation du navigateur ne sera demandée qu'au clic ci-dessous.</p>
            <button class="btn-primary" type="button" onclick="registerPushNotifications(true)"><i class="fas fa-bell"></i> Activer les notifications push</button>

            <div class="card-head" style="margin-top:26px;">
                <h3>Changer le mot de passe</h3>
            </div>
            <form onsubmit="event.preventDefault(); submitChangePassword();">
                <label class="field">
                    <span>Mot de passe actuel</span>
                    <input id="cpCurrent" type="password" autocomplete="current-password" required>
                </label>
                <div class="form-row">
                    <label class="field">
                        <span>Nouveau mot de passe</span>
                        <input id="cpNew" type="password" autocomplete="new-password" placeholder="8 caractères min." minlength="8" required>
                    </label>
                    <label class="field">
                        <span>Confirmer</span>
                        <input id="cpConfirm" type="password" autocomplete="new-password" minlength="8" required>
                    </label>
                </div>
                <button class="btn-primary" id="cpBtn" type="submit"><i class="fas fa-key"></i> Modifier le mot de passe</button>
            </form>

            <div class="card-head" style="margin-top:30px;">
                <h3 style="color:var(--danger)">Zone sensible</h3>
            </div>
            ${user.role === 'admin' ? `
                <div class="message" style="margin-bottom:6px;">
                    <i class="fas fa-shield-halved"></i> Un compte administrateur ne peut pas être supprimé depuis l'interface, afin d'éviter tout verrouillage de l'administration.
                </div>
            ` : `
                <p style="font-size:.82rem;color:var(--muted);margin:0 0 12px">Supprimer votre compte est <strong>irréversible</strong> : votre profil, vos interventions et vos messages seront définitivement supprimés.</p>
                <form onsubmit="event.preventDefault(); submitDeleteAccount();">
                    <label class="field">
                        <span>Votre mot de passe (confirmation)</span>
                        <input id="delPassword" type="password" autocomplete="current-password" required>
                    </label>
                    <label class="field" style="flex-direction:row;align-items:flex-start;gap:8px;">
                        <input id="delConfirmCheck" type="checkbox" required style="margin-top:3px">
                        <span>Je comprends que cette action est définitive et que mon compte sera supprimé.</span>
                    </label>
                    <button class="btn-danger" id="delBtn" type="submit"><i class="fas fa-trash-can"></i> Supprimer définitivement mon compte</button>
                </form>
            `}
        `}
    `;
    renderSubview('Sécurité & profil', 'Gérez vos informations personnelles et la sécurité de votre compte.', body);
}

async function submitChangePassword() {
    const currentPassword = document.getElementById('cpCurrent')?.value || '';
    const newPassword = document.getElementById('cpNew')?.value || '';
    const confirmPassword = document.getElementById('cpConfirm')?.value || '';

    if (newPassword.length < 8) {
        showToast('Le nouveau mot de passe doit contenir au moins 8 caractères.', true);
        return;
    }
    if (newPassword !== confirmPassword) {
        showToast('Les mots de passe ne correspondent pas.', true);
        return;
    }
    if (newPassword === currentPassword) {
        showToast("Le nouveau mot de passe doit être différent de l'actuel.", true);
        return;
    }

    const button = document.getElementById('cpBtn');
    const original = button ? button.innerHTML : '';
    if (button) {
        button.disabled = true;
        button.innerHTML = '<i class="fas fa-circle-notch fa-spin"></i> Modification…';
    }
    try {
        await api('/users/me/password', { method: 'PATCH', body: { currentPassword, newPassword } });
        showToast('Mot de passe modifié. Utilisez-le lors de votre prochaine connexion.');
        showSecuritySettings();
    } catch (error) {
        showToast(error.message || 'Impossible de modifier le mot de passe.', true);
    } finally {
        if (button && document.getElementById('cpBtn') === button) {
            button.disabled = false;
            button.innerHTML = original;
        }
    }
}

async function submitDeleteAccount() {
    const password = document.getElementById('delPassword')?.value || '';
    const confirmed = document.getElementById('delConfirmCheck')?.checked;
    if (!password) {
        showToast('Entrez votre mot de passe pour confirmer.', true);
        return;
    }
    if (!confirmed) {
        showToast('Cochez la case de confirmation pour continuer.', true);
        return;
    }
    if (!window.confirm('Supprimer définitivement votre compte ? Cette action est irréversible.')) return;

    const button = document.getElementById('delBtn');
    if (button) {
        button.disabled = true;
        button.innerHTML = '<i class="fas fa-circle-notch fa-spin"></i> Suppression…';
    }
    try {
        await api('/users/me', { method: 'DELETE', body: { password } });
        clearSession();
        APP.isLogin = true;
        APP.authView = 'login';
        APP.resetToken = null;
        APP.forgotEmailSent = false;
        renderAuth();
        showToast('Compte supprimé définitivement.');
    } catch (error) {
        showToast(error.message || 'Suppression impossible.', true);
        if (button && document.getElementById('delBtn') === button) {
            button.disabled = false;
            button.innerHTML = '<i class="fas fa-trash-can"></i> Supprimer définitivement mon compte';
        }
    }
}

async function saveProfile() {
    const name = document.getElementById('profileName')?.value.trim();
    const email = document.getElementById('profileEmail')?.value.trim();
    const workshopName = document.getElementById('profileWorkshop')?.value.trim();
    const neighborhood = document.getElementById('profileNeighborhood')?.value.trim();
    const basePrice = document.getElementById('profileBasePrice')?.value;
    const cniNumber = document.getElementById('profileCni')?.value.trim();
    const photoInput = document.getElementById('profilePhoto');
    const cniPhotoInput = document.getElementById('profileCniPhoto');

    if (!name || name.length < 2) {
        showToast('Le nom doit contenir au moins 2 caractères.', true);
        return;
    }
    if ((APP.user?.role === 'driver' || APP.user?.role === 'mechanic') && (!cniNumber || cniNumber.length < 5)) {
        showToast('Le numéro CNI est obligatoire (5 caractères minimum).', true);
        return;
    }

    let profilePhoto;
    let cniPhoto;
    try {
        if (photoInput?.files?.[0]) profilePhoto = await readImage(photoInput.files[0], 'La photo de profil');
        if (cniPhotoInput?.files?.[0]) cniPhoto = await readImage(cniPhotoInput.files[0], 'La photo de la CNI');
    } catch (error) {
        showToast(error.message, true);
        return;
    }

    if (APP.demo || APP.guest) {
        APP.user.name = name;
        APP.user.email = email || null;
        APP.user.workshop = workshopName || '';
        APP.user.neighborhood = neighborhood || '';
        if (basePrice !== undefined) APP.user.basePrice = Number(basePrice);
        if (cniNumber) APP.user.cniNumber = cniNumber;
        if (profilePhoto) APP.user.profilePhoto = profilePhoto;
        if (cniPhoto) APP.user.cniPhoto = cniPhoto;
        saveUser();
        showToast('Profil mis à jour.');
        await renderDashboard();
        return;
    }

    try {
        const body = { name: name };
        if (email) body.email = email;
        if (workshopName) body.workshopName = workshopName;
        if (neighborhood) body.neighborhood = neighborhood;
        if (basePrice !== undefined && basePrice !== '') body.basePrice = Number(basePrice);
        if (cniNumber) body.cniNumber = cniNumber;
        if (profilePhoto) body.profilePhoto = profilePhoto;
        if (cniPhoto) body.cniPhoto = cniPhoto;
        const data = await api('/users/me', { method: 'PATCH', body: body });
        APP.user = data.user;
        saveUser();
        showToast('Profil mis à jour.');
        await renderDashboard();
    } catch (error) {
        showToast(error.message, true);
    }
}

function showVerification() {
    if (!APP.user) return renderAuth();
    const user = APP.user;
    const body = `
        <div class="card-head">
            <h3>Vérification du compte</h3>
            <span class="verification-badge ${user.verified ? 'verified' : 'pending'}">${user.verified ? 'Compte vérifié' : 'En attente'}</span>
        </div>
        <div class="fleet-item">
            <span>Rôle</span>
            <strong>${esc(roleName(user.role))}</strong>
        </div>
        <div class="fleet-item">
            <span>Numéro CNI</span>
            <strong>${esc(user.cniNumber || 'Non renseigné')}</strong>
        </div>
        ${user.role === 'mechanic' ? `
            <div class="fleet-item">
                <span>Atelier</span>
                <strong>${esc(user.workshop || 'Non renseigné')}</strong>
            </div>
            <div class="fleet-item">
                <span>Tarif de base</span>
                <strong>${formatCFA(user.basePrice || 5000)}</strong>
            </div>
        ` : ''}
        <div class="message ${user.verified ? 'success' : 'error'}" style="margin-top:16px;">
            ${user.verified
                ? '<i class="fas fa-check-circle"></i> Votre identité a été vérifiée. Vous pouvez recevoir des interventions.'
                : '<i class="fas fa-clock"></i> Complétez votre profil et ajoutez votre CNI pour accélérer la vérification.'}
        </div>
        <button class="btn-ghost" onclick="showSecuritySettings()"><i class="fas fa-id-card"></i> Compléter mon profil</button>
    `;
    renderSubview('Vérification', 'Votre statut de confiance sur la plateforme.', body);
}

// ---------------------------------------------------------------------------
// Paiements & factures
// ---------------------------------------------------------------------------

const PAYMENT_METHODS = [
    { id: 'orange_money', label: 'Orange Money', icon: 'fa-mobile-screen' },
    { id: 'wave', label: 'Wave', icon: 'fa-wave-square' },
    { id: 'cash', label: 'Espèces', icon: 'fa-money-bill-wave' }
];

function showPaymentAPIs() {
    const body = `
        <div class="card-head"><h3>Moyens de paiement</h3><span class="verification-badge verified">Sécurisé</span></div>
        <p>Choisissez votre moyen de paiement préféré. Le paiement est confirmé à la fin de l'intervention.</p>
        <div class="payment-methods">
            ${PAYMENT_METHODS.map((method) => `
                <div class="payment-method ${APP.selectedPayment === method.id ? 'selected' : ''}" data-method="${method.id}" onclick="selectPayment('${method.id}')">
                    <i class="fas ${method.icon}"></i><br>${esc(method.label)}
                </div>
            `).join('')}
        </div>
        <div class="price-row">
            <span>Montant estimé</span>
            <span class="price" id="paymentPrice">${formatCFA(APP.selectedPrice)}</span>
        </div>
        <div class="qr-code">Paiement à la fin de l'intervention<br><small>(confirmez le moyen de paiement avec le mécanicien — aucun débit automatique depuis l'application)</small></div>
        <small>Aucun paiement n'est prélevé par l'application : le règlement s'effectue directement avec le mécanicien selon le moyen choisi ci-dessus.</small>
    `;
    renderSubview('Paiements', 'Payez vos interventions en toute sécurité.', body);
}

function selectPayment(methodId) {
    APP.selectedPayment = methodId;
    document.querySelectorAll('.payment-method').forEach((element) => {
        element.classList.toggle('selected', element.dataset.method === methodId);
    });
    const method = PAYMENT_METHODS.find((item) => item.id === methodId);
    showToast('Paiement sélectionné : ' + (method ? method.label : methodId));
}

function loadHtml2pdf() {
    return new Promise((resolve, reject) => {
        if (window.html2pdf) return resolve();
        const script = document.createElement('script');
        script.src = 'https://cdnjs.cloudflare.com/ajax/libs/html2pdf.js/0.10.1/html2pdf.bundle.min.js';
        script.onload = () => resolve();
        script.onerror = () => reject(new Error('html2pdf indisponible'));
        document.head.appendChild(script);
    });
}

async function downloadInvoicePDF(id) {
    const item = APP.interventions.find((it) => it.id === id);
    if (!item) return showToast('Facture introuvable.', true);
    const price = item.finalPrice !== null && item.finalPrice !== undefined ? item.finalPrice : item.estimatedPrice;
    const el = document.createElement('div');
    el.style.cssText = 'padding:24px;font-family:Arial,sans-serif;color:#111;background:#fff;';
    el.innerHTML = '<h2>Facture — Dépannage Service</h2>'
        + '<p>Intervention : ' + esc(serviceLabel(item.panneType)) + '<br>'
        + 'Date : ' + esc(formatDate(item.createdAt)) + '<br>'
        + 'Adresse : ' + esc(item.address || '—') + '<br>'
        + 'Chauffeur : ' + esc(item.driverName || APP.user.name || '—') + '<br>'
        + 'Mécanicien : ' + esc(item.mechanicName || '—') + '<br>'
        + 'Description : ' + esc(item.description || '—') + '</p>'
        + '<h3>Montant : ' + formatCFA(price) + '</h3>'
        + (item.finalPrice !== null && item.finalPrice !== undefined
            ? '<p>Estimation initiale : ' + formatCFA(item.estimatedPrice) + '</p>' : '')
        + '<p style="color:#555;font-size:12px">Document généré le ' + esc(formatDate(new Date().toISOString())) + '</p>';
    document.body.appendChild(el);
    try {
        await loadHtml2pdf();
        await window.html2pdf().set({
            margin: 10,
            filename: 'facture-' + String(id).slice(0, 8) + '.pdf',
            image: { type: 'jpeg', quality: 0.9 },
            html2canvas: { scale: 2 },
            jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' }
        }).from(el).save();
    } catch (_) {
        window.print();
    } finally {
        el.remove();
    }
}

async function showInvoices() {
    if (!APP.user) return renderAuth();
    let invoices = APP.interventions.filter((item) => item.status === 'completed');
    if (APP.user.role === 'mechanic') {
        invoices = invoices.filter((item) => item.mechanicId === APP.user.id);
    } else if (APP.user.role === 'driver') {
        invoices = invoices.filter((item) => item.driverId === APP.user.id);
    }

    const priceOf = (item) => Number((item.finalPrice !== null && item.finalPrice !== undefined ? item.finalPrice : item.estimatedPrice) || 0);
    const total = invoices.reduce((sum, item) => sum + priceOf(item), 0);
    const body = `
        <div class="card-head">
            <h3>Factures</h3>
            <span class="verification-badge verified">${formatCFA(total)}</span>
        </div>
        ${invoices.length ? invoices.map((item) => `
            <div class="fleet-item" style="align-items:flex-start;">
                <div>
                    <strong>Facture · ${esc(serviceLabel(item.panneType))}</strong>
                    <div><small>${formatDate(item.createdAt)} · ${esc(item.address || 'Sans adresse')}</small></div>
                    <div><small>Mécanicien : ${esc(item.mechanicName || '—')}</small></div>
                </div>
                <div style="text-align:right;flex:0 0 auto;">
                    <strong style="color:var(--primary-strong)">${formatCFA(priceOf(item))}</strong>
                    ${item.finalPrice !== null && item.finalPrice !== undefined ? `<div><small>estimé ${formatCFA(item.estimatedPrice)}</small></div>` : ''}
                    <div><button class="btn-ghost" style="width:auto;min-height:32px;margin:6px 0 0;padding:0 10px;font-size:.72rem" onclick="downloadInvoicePDF('${esc(item.id)}')"><i class="fas fa-download"></i> PDF</button></div>
                </div>
            </div>
        `).join('') : '<div class="empty-state"><i class="fas fa-file-invoice"></i>Aucune facture disponible pour le moment.</div>'}
    `;
    renderSubview('Factures', 'Retrouvez l\'historique de vos interventions terminées.', body);
}

// ---------------------------------------------------------------------------
// Catalogue & assurance
// ---------------------------------------------------------------------------

function showPartsCatalog() {
    const parts = [
        { name: 'Batterie 12V', price: 35000, icon: 'fa-car-battery' },
        { name: 'Pneu de secours', price: 42000, icon: 'fa-circle-dot' },
        { name: 'Courroie', price: 18000, icon: 'fa-link' },
        { name: 'Filtre à huile', price: 7500, icon: 'fa-filter' },
        { name: 'Plaquettes de frein', price: 22000, icon: 'fa-hand' },
        { name: 'Ampoule phare', price: 4500, icon: 'fa-lightbulb' }
    ];
    const body = `
        <div class="card-head"><h3>Pièces détachées</h3><span class="verification-badge verified">Disponibles</span></div>
        <div class="parts-grid">
            ${parts.map((part) => `
                <div class="part-card" onclick="orderPart('${esc(part.name)}', ${part.price})">
                    <i class="fas ${part.icon}"></i>
                    <div class="part-name">${esc(part.name)}</div>
                    <div class="part-price">${formatCFA(part.price)}</div>
                </div>
            `).join('')}
        </div>
    `;
    renderSubview('Catalogue de pièces', 'Commandez les pièces nécessaires à votre réparation.', body);
}

function orderPart(name, price) {
    addNotification('Commande', name + ' — ' + formatCFA(price) + ' ajouté à votre demande.');
    showToast('Commande enregistrée : ' + name);
}

function showInsurance() {
    const body = `
        <div class="card-head"><h3>Assurance assistance</h3><span class="verification-badge verified">À partir de 5 000 FCFA/mois</span></div>
        <div class="fleet-item">
            <div><strong>Formule Essentielle</strong><div><small>2 interventions par an · dépannage batterie et crevaison</small></div></div>
            <button class="btn-ghost" style="width:auto;min-height:34px;margin:0;padding:0 12px;font-size:.74rem" onclick="subscribeInsurance('Essentielle')">Choisir</button>
        </div>
        <div class="fleet-item">
            <div><strong>Formule Confort</strong><div><small>5 interventions par an · remorquage inclus · assistance 24/7</small></div></div>
            <button class="btn-ghost" style="width:auto;min-height:34px;margin:0;padding:0 12px;font-size:.74rem" onclick="subscribeInsurance('Confort')">Choisir</button>
        </div>
        <div class="fleet-item">
            <div><strong>Formule Entreprise</strong><div><small>Flotte illimitée · suivi dédié · facturation mensuelle</small></div></div>
            <button class="btn-ghost" style="width:auto;min-height:34px;margin:0;padding:0 12px;font-size:.74rem" onclick="subscribeInsurance('Entreprise')">Choisir</button>
        </div>
    `;
    renderSubview('Assurance', 'Protégez votre véhicule et roulez sereinement.', body);
}

function subscribeInsurance(plan) {
    addNotification('Assurance', 'Demande envoyée pour la formule ' + plan + '.');
    showToast('Un conseiller vous contactera pour la formule ' + plan + '.');
}

function showPromotions() {
    const promos = [
        { code: 'DEPANNAGE10', title: '-10 % sur votre première intervention', until: '31 décembre' },
        { code: 'WAVE2000', title: '2 000 FCFA offerts avec Wave', until: '31 janvier' },
        { code: 'FIDELE500', title: '500 points de fidélité bonus', until: 'Toute l\'année' }
    ];
    const body = `
        <div class="card-head"><h3>Promotions</h3><span class="verification-badge pending">Offres du moment</span></div>
        ${promos.map((promo) => `
            <div class="fleet-item">
                <div>
                    <strong>${esc(promo.title)}</strong>
                    <div><small>Valable jusqu'au ${esc(promo.until)}</small></div>
                </div>
                <button class="btn-ghost" style="width:auto;min-height:34px;margin:0;padding:0 12px;font-size:.74rem" onclick="copyPromo('${esc(promo.code)}')">${esc(promo.code)}</button>
            </div>
        `).join('')}
    `;
    renderSubview('Promotions', 'Profitez de nos offres réservées aux membres.', body);
}

async function copyPromo(code) {
    try {
        await navigator.clipboard.writeText(code);
        showToast('Code ' + code + ' copié !');
    } catch (_) {
        showToast('Code promo : ' + code);
    }
}

// ---------------------------------------------------------------------------
// Scan plaque & CNI
// ---------------------------------------------------------------------------

function showPlateScanner() {
    const scans = readJson('demo_plate_scans', []);
    const body = `
        <div class="card-head"><h3>Scanner une plaque</h3><span class="verification-badge pending">Reconnaissance</span></div>
        <form onsubmit="event.preventDefault(); savePlateScan();">
            <label class="field">
                <span>Numéro de plaque</span>
                <input id="plateNumber" type="text" placeholder="Ex. DK 1234 AB">
            </label>
            <button type="submit"><i class="fas fa-camera"></i> Scanner / enregistrer</button>
        </form>
        <div class="card-head" style="margin-top:18px;"><h3>Plaques scannées</h3></div>
        ${scans.length ? scans.map((scan) => `
            <div class="fleet-item"><span>${esc(scan.plate)}</span><small>${formatDate(scan.date)}</small></div>
        `).join('') : '<div class="empty-state"><i class="fas fa-camera"></i>Aucune plaque scannée.</div>'}
    `;
    renderSubview('Scanner plaque', 'Identifiez rapidement le véhicule à dépanner.', body);
}

function savePlateScan() {
    const input = document.getElementById('plateNumber');
    const plate = input ? input.value.trim().toUpperCase() : '';
    if (!plate) {
        showToast('Entrez un numéro de plaque.', true);
        return;
    }
    const scans = readJson('demo_plate_scans', []);
    scans.unshift({ plate: plate, date: new Date().toISOString() });
    persistDemo('demo_plate_scans', scans);
    showToast('Plaque enregistrée : ' + plate);
    showPlateScanner();
}

function showCNIHistory() {
    const scans = readJson('demo_cni_scans', []);
    const body = `
        <div class="card-head"><h3>Documents CNI</h3><span class="verification-badge ${APP.user.verified ? 'verified' : 'pending'}">${APP.user.verified ? 'Vérifié' : 'En attente'}</span></div>
        <form onsubmit="event.preventDefault(); saveCNIScan();">
            <label class="field">
                <span>Numéro CNI</span>
                <input id="cniNumber" type="text" placeholder="Ex. 1234567890123" value="${esc(APP.user.cniNumber || '')}">
            </label>
            <button type="submit"><i class="fas fa-id-card"></i> Enregistrer le document</button>
        </form>
        <div class="card-head" style="margin-top:18px;"><h3>Historique</h3></div>
        ${scans.length ? scans.map((scan) => `
            <div class="fleet-item"><span>${esc(scan.number)}</span><small>${formatDate(scan.date)}</small></div>
        `).join('') : '<div class="empty-state"><i class="fas fa-id-card"></i>Aucun document enregistré.</div>'}
    `;
    renderSubview('CNI scannées', 'Conservez vos documents d\'identité en sécurité.', body);
}

function saveCNIScan() {
    const input = document.getElementById('cniNumber');
    const number = input ? input.value.trim() : '';
    if (!number) {
        showToast('Entrez un numéro CNI.', true);
        return;
    }
    const scans = readJson('demo_cni_scans', []);
    scans.unshift({ number: number, date: new Date().toISOString() });
    persistDemo('demo_cni_scans', scans);
    APP.user.cniNumber = number;
    saveUser();
    showToast('Document CNI enregistré.');
    showCNIHistory();
}

// ---------------------------------------------------------------------------
// GPS & partage
// ---------------------------------------------------------------------------

// Google Maps (prioritaire si GOOGLE_MAPS_API_KEY est configurée côté
// serveur, sinon repli automatique sur Leaflet/OpenStreetMap).
let googleMapsPromise = null;

function hasGoogleMaps() {
    return !!(window.google && window.google.maps);
}

async function loadGoogleMaps() {
    if (hasGoogleMaps()) return true;
    if (googleMapsPromise) return googleMapsPromise;

    let key = (APP.config && APP.config.googleMapsApiKey) || '';
    if (!key) {
        await loadAppConfig();
        key = (APP.config && APP.config.googleMapsApiKey) || '';
    }
    if (!key) return false;

    googleMapsPromise = new Promise((resolve) => {
        const timeout = setTimeout(() => resolve(false), 8000);
        window.__onGoogleMapsLoaded = () => {
            clearTimeout(timeout);
            resolve(hasGoogleMaps());
        };
        const script = document.createElement('script');
        script.src = 'https://maps.googleapis.com/maps/api/js?key=' + encodeURIComponent(key)
            + '&language=fr&v=weekly&callback=__onGoogleMapsLoaded';
        script.async = true;
        script.defer = true;
        script.onerror = () => {
            clearTimeout(timeout);
            googleMapsPromise = null;
            resolve(false);
        };
        document.head.appendChild(script);
    });
    return googleMapsPromise;
}

function clearGoogleTrackingOverlays() {
    (APP.gmapMarkers || []).forEach((marker) => { try { marker.setMap(null); } catch (_) {} });
    (APP.gmapCircles || []).forEach((circle) => { try { circle.setMap(null); } catch (_) {} });
    APP.gmapMarkers = [];
    APP.gmapCircles = [];
}

function stopTrackingMap() {
    if (APP.mapRefreshTimer) {
        clearInterval(APP.mapRefreshTimer);
        APP.mapRefreshTimer = null;
    }
    if (APP.mapWatchId !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(APP.mapWatchId);
    }
    APP.mapWatchId = null;
    if (APP.map) {
        if (APP.mapProvider === 'google') {
            clearGoogleTrackingOverlays();
        } else {
            try { APP.map.remove(); } catch (_) {}
        }
        APP.map = null;
    }
    APP.mapProvider = null;
    APP.mapLayer = null;
    APP.mapDriverPosition = null;
    APP.mapFitted = false;
}

function assignedMechanicForTracking() {
    if (!APP.user || APP.user.role !== 'driver') return null;
    const active = APP.interventions.find((i) =>
        i.driverId === APP.user.id && i.mechanicId && ['pending', 'accepted', 'en_route'].includes(i.status));
    if (!active) return null;
    const fromList = APP.mechanics.find((m) => m.id === active.mechanicId);
    const contact = APP.trackingContact && APP.trackingContact.id === active.mechanicId ? APP.trackingContact : null;
    return { ...(fromList || { id: active.mechanicId, name: active.mechanicName }), ...(contact || {}) };
}

function trackingMechanicsList() {
    const assigned = assignedMechanicForTracking();
    if (assigned) return hasCoordinates(assigned) ? [assigned] : [];
    return availableMechanics().filter(hasCoordinates);
}

function showTrackingMap() {
    if (!APP.user) return renderAuth();
    const located = trackingMechanicsList().length;
    const assigned = assignedMechanicForTracking();
    const body = `
        <div class="card-head">
            <h3>Suivi GPS</h3>
            <span class="verification-badge verified"><i class="fas fa-location-dot"></i> ${located} géolocalisé(s)</span>
        </div>
        <div id="trackingMap" class="tracking-map"></div>
        <div class="empty-state" id="mapHint" style="padding-top:8px;">
            <i class="fas fa-location-crosshairs fa-spin"></i> Localisation GPS en cours…
        </div>
    `;
    renderSubview('Suivi GPS', assigned ? 'Votre position et celle de votre mécanicien assigné.' : 'Votre position et les mécaniciens disponibles autour de vous.', body);

    setTimeout(initTrackingMap, 80);
}

function updateMapHint(mechanicCount, hasDriverPosition) {
    const hint = document.getElementById('mapHint');
    if (!hint) return;
    if (!navigator.geolocation) {
        hint.innerHTML = '<i class="fas fa-location-crosshairs"></i>Géolocalisation non disponible : seuls les mécaniciens partageant leur position sont affichés.';
        return;
    }
    if (!mechanicCount && !hasDriverPosition) {
        hint.innerHTML = '<i class="fas fa-location-crosshairs"></i>Aucune position partagée pour le moment. Autorisez la localisation et demandez à un mécanicien de se connecter.';
        return;
    }
    const accuracy = APP.mapDriverPosition ? Number(APP.mapDriverPosition.accuracy || 0) : 0;
    hint.innerHTML = '<i class="fas fa-location-dot" style="color:#16a34a"></i>'
        + (hasDriverPosition ? 'Votre position est affichée en bleu' : 'Votre position n’est pas encore disponible')
        + ' · ' + mechanicCount + ' mécanicien(s) géolocalisé(s).'
        + (accuracy > 0 ? ' Précision GPS ±' + Math.round(accuracy) + ' m.' : ' Mise à jour automatique.');
}

function drawTrackingMarkersGoogle() {
    clearGoogleTrackingOverlays();
    const mechanics = trackingMechanicsList();
    const bounds = new google.maps.LatLngBounds();
    let pointCount = 0;

    mechanics.forEach((mechanic) => {
        const position = { lat: Number(mechanic.latitude), lng: Number(mechanic.longitude) };
        bounds.extend(position);
        pointCount += 1;
        const marker = new google.maps.Marker({
            position,
            map: APP.map,
            title: mechanic.name,
        });
        const info = new google.maps.InfoWindow({
            content: '<strong>' + esc(mechanic.name) + '</strong><br>'
                + esc(mechanic.workshop || 'Atelier') + '<br>'
                + '<small>Position : ' + (mechanic.lastLocationAt ? formatTime(mechanic.lastLocationAt) : 'enregistrée') + '</small>',
        });
        marker.addListener('click', () => info.open(APP.map, marker));
        APP.gmapMarkers.push(marker);
    });

    if (APP.mapDriverPosition) {
        const position = {
            lat: Number(APP.mapDriverPosition.latitude),
            lng: Number(APP.mapDriverPosition.longitude),
        };
        const accuracy = Number(APP.mapDriverPosition.accuracy || 0);
        bounds.extend(position);
        pointCount += 1;

        if (accuracy > 0) {
            APP.gmapCircles.push(new google.maps.Circle({
                center: position,
                radius: accuracy,
                map: APP.map,
                strokeColor: '#2563eb',
                strokeWeight: 1,
                fillColor: '#3b82f6',
                fillOpacity: 0.12,
            }));
        }

        const marker = new google.maps.Marker({
            position,
            map: APP.map,
            title: 'Votre position',
        });
        const info = new google.maps.InfoWindow({ content: '<strong>Votre position</strong>' });
        marker.addListener('click', () => info.open(APP.map, marker));
        APP.gmapMarkers.push(marker);
    }

    if (!APP.mapFitted && pointCount) {
        if (pointCount === 1) {
            APP.map.setCenter(bounds.getCenter());
            APP.map.setZoom(14);
        } else {
            APP.map.fitBounds(bounds, 35);
        }
        APP.mapFitted = true;
    }

    updateMapHint(mechanics.length, Boolean(APP.mapDriverPosition));
}

function drawTrackingMarkers() {
    if (APP.mapProvider === 'google') {
        if (APP.map && hasGoogleMaps()) drawTrackingMarkersGoogle();
        return;
    }
    if (!APP.map || !APP.mapLayer || typeof L === 'undefined') return;

    APP.mapLayer.clearLayers();
    const mechanics = trackingMechanicsList();
    const points = [];

    mechanics.forEach((mechanic) => {
        const latitude = Number(mechanic.latitude);
        const longitude = Number(mechanic.longitude);
        points.push([latitude, longitude]);
        L.marker([latitude, longitude])
            .addTo(APP.mapLayer)
            .bindPopup(
                '<strong>' + esc(mechanic.name) + '</strong><br>'
                + esc(mechanic.workshop || 'Atelier') + '<br>'
                + '<small>Position : ' + (mechanic.lastLocationAt ? formatTime(mechanic.lastLocationAt) : 'enregistrée') + '</small>'
            );
    });

    if (APP.mapDriverPosition) {
        const latitude = Number(APP.mapDriverPosition.latitude);
        const longitude = Number(APP.mapDriverPosition.longitude);
        const accuracy = Number(APP.mapDriverPosition.accuracy || 0);
        points.push([latitude, longitude]);

        if (accuracy > 0) {
            L.circle([latitude, longitude], {
                radius: accuracy,
                color: '#2563eb',
                weight: 1,
                fillColor: '#3b82f6',
                fillOpacity: 0.12
            }).addTo(APP.mapLayer);
        }

        L.circleMarker([latitude, longitude], {
            radius: 8,
            color: '#1d4ed8',
            weight: 2,
            fillColor: '#3b82f6',
            fillOpacity: 0.9
        }).addTo(APP.mapLayer).bindPopup('<strong>Votre position</strong>');
    }

    if (!APP.mapFitted && points.length) {
        if (points.length === 1) APP.map.setView(points[0], 14);
        else APP.map.fitBounds(points, { padding: [35, 35], maxZoom: 15 });
        APP.mapFitted = true;
    }

    updateMapHint(mechanics.length, Boolean(APP.mapDriverPosition));
}

async function refreshTrackingMap() {
    if (!APP.map) return;

    if (!APP.demo && !APP.guest) {
        try {
            const data = await api('/mechanics');
            if (Array.isArray(data.mechanics)) APP.mechanics = data.mechanics;
        } catch (_) { /* on garde les dernières positions connues */ }

        // La liste publique ne contient plus les GPS précis : pour le
        // mécanicien assigné, on récupère sa position via l'endpoint contact.
        const assigned = assignedMechanicForTracking();
        if (assigned && assigned.id && !hasCoordinates(assigned)
            && !(APP.trackingContact && APP.trackingContact.id === assigned.id)) {
            try {
                const info = await api('/users/' + encodeURIComponent(assigned.id) + '/contact');
                if (info.contact) APP.trackingContact = info.contact;
            } catch (_) { /* position indisponible */ }
        }
    }

    drawTrackingMarkers();
}

function initTrackingMap() {
    const element = document.getElementById('trackingMap');
    if (!element) return;
    initTrackingMapAsync(element);
}

async function initTrackingMapAsync(element) {
    try {
        stopTrackingMap();

        // Google Maps en priorité (si clé configurée), sinon Leaflet/OSM.
        const useGoogle = await loadGoogleMaps().catch(() => false);
        if (!document.getElementById('trackingMap')) return; // écran quitté entre-temps

        if (useGoogle && hasGoogleMaps()) {
            APP.mapProvider = 'google';
            APP.map = new google.maps.Map(element, {
                center: { lat: 14.7167, lng: -17.4677 },
                zoom: 12,
            });
            APP.gmapMarkers = [];
            APP.gmapCircles = [];
        } else if (typeof L !== 'undefined') {
            APP.mapProvider = 'leaflet';
            APP.map = L.map(element).setView([14.7167, -17.4677], 12);
            L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
                attribution: '© OpenStreetMap'
            }).addTo(APP.map);
            APP.mapLayer = L.layerGroup().addTo(APP.map);
        } else {
            element.innerHTML = '<div class="empty-state"><i class="fas fa-map"></i>Carte indisponible hors ligne.</div>';
            updateMapHint(0, false);
            return;
        }

        if (navigator.geolocation) {
            APP.mapWatchId = navigator.geolocation.watchPosition(
                (position) => {
                    APP.mapDriverPosition = {
                        latitude: position.coords.latitude,
                        longitude: position.coords.longitude,
                        accuracy: Number(position.coords.accuracy || 0)
                    };
                    drawTrackingMarkers();
                },
                () => updateMapHint(availableMechanics().filter(hasCoordinates).length, Boolean(APP.mapDriverPosition)),
                { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 }
            );
        }

        APP.mapRefreshTimer = setInterval(refreshTrackingMap, 15000);
        refreshTrackingMap();

        setTimeout(() => {
            if (APP.mapProvider === 'google' && hasGoogleMaps() && APP.map) {
                google.maps.event.trigger(APP.map, 'resize');
            } else if (APP.map && typeof APP.map.invalidateSize === 'function') {
                APP.map.invalidateSize();
            }
        }, 200);
    } catch (_) {
        element.innerHTML = '<div class="empty-state"><i class="fas fa-map"></i>Impossible de charger la carte.</div>';
    }
}

// ---------------------------------------------------------------------------
