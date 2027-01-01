function headerHtml() {
    if (!APP.user) return '';
    const unread = APP.notifications.filter((n) => !n.read).length;
    const points = Number(APP.user.points || (APP.user.totalJobs ? APP.user.totalJobs * 10 : 0));
    return `
        <header class="app-header">
            <div class="brand-line">
                <div class="brand-mark brand-mark-logo"><img src="images/logo.svg" alt="Logo Dépannage Service" width="40" height="40"></div>
                <div>
                    <div class="brand-name">Dépannage Service</div>
                    <div class="brand-sub">${esc(roleName(APP.user.role))}${APP.guest ? ' · invité' : (APP.demo ? ' · démo' : '')}</div>
                </div>
            </div>
            <div class="header-actions">
                <span class="points-pill"><i class="fas fa-star"></i> ${points} pts</span>
                <button class="icon-btn" onclick="showChat()" aria-label="Messages">
                    <i class="fas fa-comment-dots"></i>
                </button>
                <button class="icon-btn" onclick="showNotifications()" aria-label="Notifications">
                    <i class="fas fa-bell"></i>
                    <span class="count" id="notifCount" style="${unread > 0 ? '' : 'display:none'}">${unread}</span>
                </button>
                <button class="icon-btn" onclick="toggleDarkMode()" aria-label="Changer de thème">
                    <i class="fas js-theme-icon ${isDark() ? 'fa-sun' : 'fa-moon'}"></i>
                </button>
                <div class="user-chip">
                    <span class="avatar">${initials(APP.user.name)}</span>
                    <span class="user-meta">
                        <strong>${esc(APP.user.name)}</strong>
                        <small>${APP.guest ? 'Mode invité' : esc(roleName(APP.user.role))}</small>
                    </span>
                </div>
                ${(!APP.guest && !APP.demo) ? `
                <button class="icon-btn" onclick="exportMyData()" aria-label="Exporter mes données" title="Exporter mes données">
                    <i class="fas fa-download"></i>
                </button>
                <button class="icon-btn" onclick="openDeleteAccountModal()" aria-label="Supprimer mon compte" title="Supprimer mon compte">
                    <i class="fas fa-user-xmark"></i>
                </button>
                <button class="icon-btn" onclick="openChangePasswordModal()" aria-label="Changer le mot de passe" title="Changer le mot de passe">
                    <i class="fas fa-key"></i>
                </button>` : ''}
                <button class="icon-btn" onclick="logout()" aria-label="Se déconnecter">
                    <i class="fas fa-right-from-bracket"></i>
                </button>
            </div>
        </header>
    `;
}

// ---------------------------------------------------------------------------
// Chargement des données
// ---------------------------------------------------------------------------

async function loadDashboardData() {
    if (APP.demo || APP.guest) return true;

    const mechQuery = (APP.user && APP.user.latitude !== null && APP.user.longitude !== null
        && APP.user.latitude !== undefined && APP.user.longitude !== undefined)
        ? '?lat=' + encodeURIComponent(APP.user.latitude) + '&lng=' + encodeURIComponent(APP.user.longitude)
        : '';

    const results = await Promise.allSettled([
        api('/mechanics' + mechQuery),
        api('/stats'),
        api('/interventions')
    ]).catch(() => [
        { status: 'rejected' },
        { status: 'rejected' },
        { status: 'rejected' }
    ]);
    fetchServerNotifications().catch(() => {});

    const mechanics = results[0];
    const stats = results[1];
    const interventions = results[2];

    if (mechanics.status === 'fulfilled') APP.mechanics = mechanics.value.mechanics || [];
    if (stats.status === 'fulfilled') APP.stats = stats.value.stats || APP.stats;
    if (interventions.status === 'fulfilled') APP.interventions = interventions.value.interventions || [];

    if (!APP.user) return false;

    if (results.every((result) => result.status === 'rejected')) {
        showToast('API indisponible : affichage des données locales.', true);
    }
    return true;
}

function statsCardsHtml(stats) {
    const data = stats || {};
    return `
        <div class="stats">
            <div class="stat-card">
                <span class="stat-ico"><i class="fas fa-car"></i></span>
                <div><span class="stat-value">${Number(data.drivers || 0)}</span><span class="stat-label">Chauffeurs</span></div>
            </div>
            <div class="stat-card">
                <span class="stat-ico"><i class="fas fa-wrench"></i></span>
                <div><span class="stat-value">${Number(data.mechanics || 0)}</span><span class="stat-label">Mécaniciens</span></div>
            </div>
            <div class="stat-card">
                <span class="stat-ico"><i class="fas fa-screwdriver-wrench"></i></span>
                <div><span class="stat-value">${Number(data.interventions || 0)}</span><span class="stat-label">Interventions</span></div>
            </div>
        </div>
    `;
}

function quickActionsHtml() {
    const actions = [
        ['showChat()', 'fa-comments', 'Discussion'],
        ['showSupport()', 'fa-headset', 'Support'],
        ['showReviews()', 'fa-star', 'Avis'],
        ['showSecuritySettings()', 'fa-shield-alt', 'Sécurité'],
        ['showVerification()', 'fa-id-card', 'Vérification'],
        ['showInvoices()', 'fa-file-invoice', 'Factures'],
        ['shareLocation()', 'fab fa-whatsapp', 'Partager'],
        ['sendSOS()', 'fa-exclamation-triangle', 'SOS'],
        ['showAdminDashboard()', 'fa-shields-admin', 'Admin']
    ];
    return `
        <div class="quick-actions">
            ${actions.map((action) => `
                <button class="quick-action${action[0] === 'sendSOS()' ? ' danger' : ''}" onclick="${action[0]}">
                    <i class="${action[1].startsWith('fab') ? action[1] : 'fas ' + action[1]}"></i> ${action[2]}
                </button>
            `).join('')}
        </div>
    `;
}

function serviceCardHtml(type) {
    const service = SERVICES[type];
    const selected = APP.selectedService === type;
    return `
        <div class="service-card${selected ? ' selected' : ''}" data-service="${type}" role="button" tabindex="0" aria-pressed="${selected}" aria-label="Choisir ${esc(service.label)}" onclick="selectService('${type}', ${service.price})" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();selectService('${type}', ${service.price})}">
            <span class="service-ico"><i class="fas ${service.icon}"></i></span>
            <span class="service-name">${esc(service.label)}</span>
            <span class="service-price">${formatCFA(service.price)}</span>
        </div>
    `;
}

function selectService(type, price) {
    APP.selectedService = type;
    APP.selectedPrice = Number(price || 0);
    document.querySelectorAll('.service-card').forEach((card) => {
        card.classList.toggle('selected', card.dataset.service === type);
    });
    const priceElement = document.getElementById('selectedPrice');
    if (priceElement) priceElement.textContent = formatCFA(APP.selectedPrice);
}

function mechanicDistanceLabel(mechanic) {
    if (mechanic.distanceKm !== null && mechanic.distanceKm !== undefined) {
        return ' · ~' + mechanic.distanceKm + ' km'
            + (mechanic.etaMinutes !== null && mechanic.etaMinutes !== undefined ? ' (~' + mechanic.etaMinutes + ' min)' : '');
    }
    if (hasCoordinates(mechanic) && APP.user && hasCoordinates(APP.user)) {
        const meters = distanceMeters(APP.user.latitude, APP.user.longitude, mechanic.latitude, mechanic.longitude);
        return ' · ~' + (Math.round(meters / 100) / 10) + ' km';
    }
    return '';
}

function mechanicItemsHtml() {
    let mechanics = availableMechanics();
    const query = (APP.mechanicSearch || '').trim().toLowerCase();
    if (query) {
        mechanics = mechanics.filter((m) =>
            `${m.name} ${m.workshop || ''} ${m.neighborhood || ''}`.toLowerCase().includes(query));
    }
    mechanics = [...mechanics].sort((a, b) => {
        const da = a.distanceKm !== null && a.distanceKm !== undefined ? Number(a.distanceKm) : Infinity;
        const db = b.distanceKm !== null && b.distanceKm !== undefined ? Number(b.distanceKm) : Infinity;
        if (da !== db) return da - db;
        return Number(b.rating || 0) - Number(a.rating || 0);
    });

    if (!mechanics.length) {
        return `<div class="empty-state"><i class="fas fa-wrench"></i>Aucun mécanicien vérifié disponible${query ? ' pour cette recherche' : ' pour le moment'}.</div>`;
    }

    return mechanics.map((mechanic) => `
        <div class="mechanic-item" style="flex-wrap:wrap">
            <div class="mechanic-main" role="button" tabindex="0" aria-label="Choisir ${esc(mechanic.name)}" onclick="openRequestModal('${esc(mechanic.id)}')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();openRequestModal('${esc(mechanic.id)}')}" style="cursor:pointer;flex:1">
                <span class="avatar">${initials(mechanic.name)}</span>
                <div>
                    <strong>${esc(mechanic.name)} ${mechanic.verified ? '<i class="fas fa-circle-check" style="color:#16a34a;font-size:.76rem" title="Vérifié"></i>' : ''}</strong>
                    <small>${esc(mechanic.workshop || 'Atelier')} · ${esc(mechanic.neighborhood || 'Yaoundé')}</small>
                    <br><small><i class="fas fa-star" style="color:#f59e0b"></i> ${Number(mechanic.rating || 5).toFixed(1)} (${Number(mechanic.reviewCount || 0)} avis)${hasCoordinates(mechanic) ? ' · <span style="color:#16a34a"><i class="fas fa-location-dot"></i> GPS</span>' : ''}${mechanicDistanceLabel(mechanic)}</small>
                </div>
            </div>
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;justify-content:flex-end">
                <div class="mechanic-price">${formatCFA(mechanic.basePrice || 5000)}</div>
                ${(!APP.demo && !APP.guest) ? `<button class="btn-ghost" style="width:auto;min-height:34px;margin:0;padding:0 10px;font-size:.74rem" onclick="event.stopPropagation(); startCall('${esc(mechanic.id)}', '${esc(mechanic.name)}', '${esc(mechanic.phone || '')}')" title="Appel audio (app)" aria-label="Appeler ${esc(mechanic.name)} via l'application"><i class="fas fa-phone"></i></button>` : ''}
                ${mechanic.phone ? `<a class="btn-ghost" style="width:auto;min-height:34px;margin:0;padding:0 10px;font-size:.74rem;text-decoration:none" href="tel:${esc(mechanic.phone)}" onclick="event.stopPropagation()" title="Appeler téléphone" aria-label="Appeler ${esc(mechanic.name)} par téléphone"><i class="fas fa-phone-volume"></i></a>` : ''}
                <button class="btn-ghost" style="width:auto;min-height:34px;margin:0;padding:0 10px;font-size:.74rem" onclick="event.stopPropagation(); startChatWith('${esc(mechanic.id)}')" title="Message" aria-label="Message à ${esc(mechanic.name)}"><i class="fas fa-message"></i></button>
                <button class="btn-ghost" style="width:auto;min-height:34px;margin:0;padding:0 10px;font-size:.74rem" onclick="event.stopPropagation(); toggleMechanicProfile('${esc(mechanic.id)}')" aria-expanded="false" id="mech-profile-btn-${esc(mechanic.id)}"><i class="fas fa-id-card"></i> Profil</button>
            </div>
            <div id="mech-profile-${esc(mechanic.id)}" class="mechanic-profile" hidden style="flex:1 1 100%">
                <small>
                    Atelier : ${esc(mechanic.workshop || '—')} · Zone : ${esc(mechanic.neighborhood || '—')}<br>
                    Interventions réalisées : ${Number(mechanic.totalJobs || 0)} · Tarif de base : ${formatCFA(mechanic.basePrice || 5000)}<br>
                    ${mechanic.specialties ? `Spécialités : ${esc(mechanic.specialties)}<br>` : ''}
                    ${mechanic.serviceRadiusKm ? `Rayon d'intervention : ${Number(mechanic.serviceRadiusKm)} km<br>` : ''}
                    ${mechanic.bio ? `${esc(mechanic.bio)}<br>` : ''}
                    ${mechanic.availabilityNote ? `Disponibilité : ${esc(mechanic.availabilityNote)}<br>` : `Disponibilité : ${mechanic.isAvailable ? 'Disponible' : 'Indisponible'}<br>`}
                    ${formatLastSeen(mechanic.lastSeenAt)}${mechanicDistanceLabel(mechanic)}
                </small>
                <div style="margin-top:8px">
                    <button class="btn-ghost" style="width:auto;min-height:32px;margin:0;padding:0 12px;font-size:.72rem" onclick="toggleMechanicReviews('${esc(mechanic.id)}')"><i class="fas fa-star"></i> Voir ses avis</button>
                </div>
                <div id="mech-reviews-${esc(mechanic.id)}" hidden style="margin-top:8px"></div>
            </div>
        </div>
    `).join('');
}

function mechanicsListHtml() {
    return `
        <label class="field" style="margin-bottom:10px">
            <span>Rechercher un mécanicien (nom, atelier, quartier)</span>
            <input id="mechanicSearch" type="search" value="${esc(APP.mechanicSearch || '')}" oninput="APP.mechanicSearch=this.value;refreshMechanicsList()" placeholder="Ex. Bastos, Garage Central…">
        </label>
        <div id="mechanicsList">${mechanicItemsHtml()}</div>
    `;
}

function refreshMechanicsList() {
    const list = document.getElementById('mechanicsList');
    if (list) list.innerHTML = mechanicItemsHtml();
}

function toggleMechanicProfile(id) {
    const panel = document.querySelector(`[id="mech-profile-${id}"]`);
    const btn = document.querySelector(`[id="mech-profile-btn-${id}"]`);
    if (!panel) return;
    panel.hidden = !panel.hidden;
    if (btn) btn.setAttribute('aria-expanded', String(!panel.hidden));
}

async function toggleMechanicReviews(id) {
    const box = document.querySelector(`[id="mech-reviews-${id}"]`);
    if (!box) return;
    if (!box.hidden) { box.hidden = true; return; }
    box.hidden = false;
    box.innerHTML = '<small>Chargement des avis…</small>';
    try {
        let reviews = [];
        if (APP.demo || APP.guest) {
            reviews = APP.reviews.filter((r) => r.mechanicId === id);
        } else {
            const data = await api('/reviews?mechanicId=' + encodeURIComponent(id) + '&limit=10');
            reviews = data.reviews || [];
        }
        box.innerHTML = reviews.length
            ? reviews.map(reviewItemHtml).join('')
            : '<small>Aucun avis publié pour ce mécanicien.</small>';
    } catch (_) {
        box.innerHTML = '<small>Avis indisponibles pour le moment.</small>';
    }
}

function statusTimelineHtml(statusOrItem) {
    const item = (statusOrItem && typeof statusOrItem === 'object') ? statusOrItem : { status: statusOrItem };
    const status = item.status;
    if (status === 'cancelled') {
        const reason = item.cancelReason ? `<div class="muted" style="margin-top:6px;font-size:12px">Motif : ${esc(item.cancelReason)}</div>` : '';
        return `<div class="status-timeline"><span class="tl-step cancelled">Annulée</span></div>${reason}`;
    }
    const steps = [
        ['pending', 'Demandée'],
        ['accepted', 'Acceptée'],
        ['en_route', 'En route'],
        ['completed', 'Terminée']
    ];
    const currentIndex = steps.findIndex(([key]) => key === status);
    return '<div class="status-timeline">' + steps.map(([key, label], index) => {
        const cls = index < currentIndex ? 'done' : (index === currentIndex ? 'current' : '');
        return `<span class="tl-step ${cls}">${label}</span>`;
    }).join('') + '</div>';
}

function interventionItemHtml(item, role) {
    let actions = '';
    const isMine = item.mechanicId && item.mechanicId === APP.user.id;
    const contactPhone = role === 'driver' ? item.mechanicPhone : item.driverPhone;
    const contactId = role === 'driver' ? item.mechanicId : item.driverId;
    const contactName = role === 'driver' ? (item.mechanicName || 'Mécanicien') : (item.driverName || 'Chauffeur');
    const contactActions = contactId ? `
        ${(!APP.demo && !APP.guest) ? `<button class="btn-ghost" style="width:auto;min-height:34px;margin:0;padding:0 10px;font-size:.74rem" onclick="startCall('${esc(contactId)}', '${esc(contactName)}', '${esc(contactPhone || '')}')" title="Appel audio (app)"><i class="fas fa-phone"></i></button>` : ''}
        ${contactPhone ? `<a class="btn-ghost" style="width:auto;min-height:34px;margin:0;padding:0 10px;font-size:.74rem;text-decoration:none" href="tel:${esc(contactPhone)}" title="Téléphone"><i class="fas fa-phone-volume"></i></a>` : ''}
        <button class="btn-ghost" style="width:auto;min-height:34px;margin:0;padding:0 10px;font-size:.74rem" onclick="startChatWith('${esc(contactId)}')" title="Message"><i class="fas fa-message"></i></button>
    ` : '';

    const trackBtn = (contactId && ['accepted','en_route'].includes(item.status))
        ? `<button class="btn-ghost" style="width:auto;min-height:34px;margin:0;padding:0 10px;font-size:.74rem" onclick="openTrackingModal('${esc(item.id)}')" title="Suivi live"><i class="fas fa-location-crosshairs"></i></button>`
        : '';
    const quoteBtnMechanic = (role === 'mechanic' && isMine && ['accepted','en_route'].includes(item.status))
        ? `<button class="btn-ghost" style="width:auto;min-height:34px;margin:0;padding:0 10px;font-size:.74rem" onclick="openQuoteModal('${esc(item.id)}')"><i class="fas fa-file-invoice-dollar"></i> Devis</button>`
        : '';
    const quoteBtnsDriver = (role === 'driver' && item.quoteStatus === 'proposed')
        ? `<button class="btn-success" style="width:auto;min-height:34px;margin:0;padding:0 10px;font-size:.74rem" onclick="respondQuote('${esc(item.id)}','accept')">Accepter devis</button>
           <button class="btn-ghost" style="width:auto;min-height:34px;margin:0;padding:0 10px;font-size:.74rem" onclick="respondQuote('${esc(item.id)}','decline')">Refuser</button>`
        : '';
    const payBtn = '';

    if (role === 'driver' && ['pending', 'accepted', 'en_route'].includes(item.status)) {
        actions = `${contactActions}${trackBtn}${quoteBtnsDriver}<button class="btn-ghost" style="width:auto;min-height:34px;margin:0;padding:0 12px;font-size:.74rem" onclick="cancelIntervention('${esc(item.id)}')">Annuler</button>`;
    } else if (role === 'mechanic' && item.status === 'pending') {
        actions = `${contactActions}<button class="btn-success" style="width:auto;min-height:34px;margin:0;padding:0 12px;font-size:.74rem" onclick="acceptIntervention('${esc(item.id)}')">Accepter</button>`;
    } else if (role === 'mechanic' && isMine && item.status === 'accepted') {
        actions = `${contactActions}${trackBtn}${quoteBtnMechanic}<button class="btn-primary" style="width:auto;min-height:34px;margin:0;padding:0 12px;font-size:.74rem" onclick="updateInterventionStatus('${esc(item.id)}', 'en_route')">En route</button>`;
    } else if (role === 'mechanic' && isMine && item.status === 'en_route') {
        actions = `${contactActions}${trackBtn}${quoteBtnMechanic}<button class="btn-success" style="width:auto;min-height:34px;margin:0;padding:0 12px;font-size:.74rem" onclick="openCompleteModal('${esc(item.id)}', ${Number(item.estimatedPrice || 0)})">Terminer</button>`;
    } else if (role === 'driver' && item.status === 'completed') {
        actions = `${contactActions}${payBtn}<button class="btn-primary" style="width:auto;min-height:34px;margin:0;padding:0 12px;font-size:.74rem" onclick="openReviewModal('${esc(item.id)}', '${esc(item.mechanicId || '')}')">Noter</button>`;
    } else {
        actions = `${contactActions}${trackBtn}`;
    }

    const personLabel = role === 'driver'
        ? (item.mechanicName ? 'Mécanicien : ' + esc(item.mechanicName) : 'En attente de mécanicien')
        : (item.driverName ? 'Chauffeur : ' + esc(item.driverName) : 'Chauffeur');

    const quoteInfo = item.quoteStatus && item.quoteStatus !== 'none'
        ? `<div><small>Devis: ${formatCFA(item.quotedPrice || 0)} · ${esc(item.quoteStatus)}</small></div>`
        : '';

    return `
        <div class="fleet-item" style="align-items:flex-start;">
            <div style="min-width:0">
                <strong style="font-size:.86rem">${esc(serviceLabel(item.panneType))}</strong>
                <div><small>${esc(item.address || item.description || 'Sans adresse')}</small></div>
                <div><small>${personLabel} · ${formatDate(item.createdAt)}</small></div>
                ${statusTimelineHtml(item)}
                ${quoteInfo}
            </div>
            <div style="display:flex;flex-direction:column;align-items:flex-end;gap:6px;flex:0 0 auto;">
                <span class="verification-badge ${statusBadge(item.status)}">${esc(statusLabel(item.status))}</span>
                <strong style="font-size:.82rem;color:var(--primary-strong)">${formatCFA(item.finalPrice !== null && item.finalPrice !== undefined ? item.finalPrice : item.estimatedPrice)}</strong>
                ${item.finalPrice !== null && item.finalPrice !== undefined ? `<div><small>estimé ${formatCFA(item.estimatedPrice)}</small></div>` : ''}
                <div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end">${actions}</div>
            </div>
        </div>
    `;
}

function interventionsHtml(list, role, emptyMessage) {
    if (!list.length) {
        return `<div class="empty-state"><i class="fas fa-inbox"></i>${esc(emptyMessage || 'Aucune intervention pour le moment.')}</div>`;
    }
    return list.map((item) => interventionItemHtml(item, role)).join('');
}

async function renderDashboard() {
    if (!APP.user) {
        renderAuth();
        return;
    }
    stopDashboardPolling();
    stopTrackingMap();
    closeModal();
    showWidget(true);
    updateBanners();
    connectSignaling();
    registerPushNotifications().catch(()=>{});

    try {
        if (APP.user.role === 'mechanic') return await renderMechanicDashboard();
        if (APP.user.role === 'admin') return await renderAdminDashboard();
        return await renderDriverDashboard();
    } catch (err) {
        console.error('[dashboard] erreur de rendu', err);
        const app = document.getElementById('app');
        if (app) {
            app.innerHTML = `
                <div class="card">
                    <div class="empty-state">
                        <i class="fas fa-triangle-exclamation"></i>
                        <p>Impossible d'afficher votre espace.</p>
                        <small style="color:var(--muted);word-break:break-word">${esc(err && err.message ? err.message : 'Erreur inconnue')}</small><br><br>
                        <button class="btn btn-primary" onclick="location.reload()">Réessayer</button>
                    </div>
                </div>`;
        }
    }
}

async function renderDriverDashboard() {
    if (!APP.user) return renderAuth();
    if (APP.demo || APP.guest) {
        if (!APP.demoLoaded) loadDemoData();
    } else {
        renderLoading('Chargement de votre espace…');
        try {
            await loadDashboardData();
        } catch (_) {
            // Ne jamais laisser l'écran bloqué sur le chargement.
        }
        if (!APP.user) return;
    }

    const interventions = APP.interventions;
    const app = document.getElementById('app');
    app.innerHTML = `
        <div class="app-page">
            ${headerHtml()}
            <section class="hero">
                <div>
                    <span class="eyebrow"><i class="fas fa-circle" style="font-size:7px"></i> Assistance disponible 24/7</span>
                    <h1>Bonjour ${esc((APP.user.name || 'Invité').split(' ')[0])}, besoin d'aide ?</h1>
                    <p>Sélectionnez votre panne : nous vous mettons en relation avec le mécanicien le plus proche.</p>
                </div>
                <button class="sos-fab" onclick="sendSOS()" aria-label="SOS : demander de l'aide immédiatement">SOS</button>
                <div class="hero-actions">
                    <button onclick="callUrgent()"><i class="fas fa-bolt"></i> Assistance rapide</button>
                    <button class="btn-ghost" onclick="showTrackingMap()"><i class="fas fa-location-dot"></i> Suivi GPS</button>
                </div>
            </section>

            <div class="dashboard-grid">
                <div class="dashboard-main">
                    <div class="card">
                        <div class="card-head">
                            <h3>Quel est votre problème ?</h3>
                            <span class="verification-badge verified"><i class="fas fa-shield-halved"></i> Professionnels vérifiés</span>
                        </div>
                        <div class="service-grid">
                            ${Object.keys(SERVICES).filter((type) => type !== 'sos').map(serviceCardHtml).join('')}
                        </div>
                        <div class="price-row">
                            <span>Estimation de l'intervention</span>
                            <span class="price" id="selectedPrice">${formatCFA(APP.selectedPrice)}</span>
                        </div>
                        <button class="emergency-btn" onclick="openRequestModal()">
                            <i class="fas fa-triangle-exclamation"></i> Demander une intervention
                        </button>
                    </div>

                    <div class="card">
                        <div class="card-head">
                            <h3>Mécaniciens disponibles</h3>
                            <span class="verification-badge verified">${availableMechanics().length} en ligne</span>
                        </div>
                        ${mechanicsListHtml()}
                    </div>

                    <div class="card">
                        <div class="card-head">
                            <h3>Mes demandes</h3>
                            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
                                ${liveBadgeHtml()}
                                <span class="verification-badge pending"><i class="fas fa-clock"></i> <span id="driverRequestsCount">${interventions.length} au total</span></span>
                            </div>
                        </div>
                        <div id="driverRequests">
                            ${interventionsHtml(interventions, 'driver', 'Vous n\'avez pas encore demandé d\'intervention.')}
                        </div>
                    </div>
                </div>

                <aside class="dashboard-side">
                    <div class="card">
                        <div class="card-head"><h3>Votre activité</h3></div>
                        ${statsCardsHtml(APP.stats)}
                    </div>
                    <div class="card">
                        <div class="card-head"><h3>Accès rapide</h3></div>
                        ${quickActionsHtml()}
                    </div>
                </aside>
            </div>

            <div class="app-footnote">Dépannage Service · Assistance routière 24/7 · Yaoundé, Cameroun</div>
        </div>
    `;

    startDashboardPolling();
}

async function renderMechanicDashboard() {
    if (!APP.user) return renderAuth();
    if (APP.demo || APP.guest) {
        if (!APP.demoLoaded) loadDemoData();
    } else {
        renderLoading('Chargement de votre espace…');
        try {
            await loadDashboardData();
        } catch (_) {
            // Ne jamais laisser l'écran bloqué sur le chargement.
        }
        if (!APP.user) return;
    }

    const isVerified = APP.user.verified === true;
    const pending = isVerified
        ? APP.interventions.filter((item) => item.status === 'pending' && (!item.mechanicId || item.mechanicId === APP.user.id))
        : [];
    const assigned = APP.interventions.filter((item) => item.mechanicId === APP.user.id && ['accepted', 'en_route'].includes(item.status));
    const online = APP.user.isAvailable !== false;

    const app = document.getElementById('app');
    app.innerHTML = `
        <div class="app-page">
            ${headerHtml()}
            <section class="hero">
                <div>
                    <span class="eyebrow"><i class="fas fa-circle" style="font-size:7px"></i> Tableau de bord</span>
                    <h1>Bonjour ${esc((APP.user.name || 'Mécanicien').split(' ')[0])}, prêt à intervenir ?</h1>
                    <p>Activez votre disponibilité pour recevoir les demandes des chauffeurs proches de vous.</p>
                </div>
                <div class="hero-actions">
                    <span class="verification-badge ${online ? 'verified' : 'pending'}">${online ? 'En ligne' : 'Hors ligne'}</span>
                    <button class="btn-ghost" onclick="toggleMechanicStatus()">
                        <i class="fas ${online ? 'fa-toggle-on' : 'fa-toggle-off'}"></i> ${online ? 'Passer hors ligne' : 'Passer en ligne'}
                    </button>
                </div>
            </section>

            <div class="dashboard-grid">
                <div class="dashboard-main">
                    <div class="card">
                        <div class="card-head">
                            <h3>Mon activité</h3>
                            ${isVerified
                                ? '<span class="verification-badge verified"><i class="fas fa-check"></i> Compte vérifié</span>'
                                : '<span class="verification-badge pending">Vérification en attente</span>'}
                        </div>
                        <div class="fleet-item">
                            <span><i class="fas fa-store" style="color:var(--primary-strong)"></i> Atelier</span>
                            <strong>${esc(APP.user.workshop || 'Mon Atelier')}</strong>
                        </div>
                        <div class="fleet-item">
                            <span><i class="fas fa-location-dot" style="color:var(--primary-strong)"></i> Quartier</span>
                            <strong>${esc(APP.user.neighborhood || 'Yaoundé')}</strong>
                        </div>
                        <div class="fleet-item">
                            <span><i class="fas fa-satellite-dish" style="color:var(--primary-strong)"></i> Position GPS</span>
                            <strong id="gpsStatus">${online
                                ? (hasCoordinates(APP.user)
                                    ? (APP.user.lastLocationAt ? 'Partagée à ' + formatTime(APP.user.lastLocationAt) : 'Position enregistrée')
                                    : 'En attente…')
                                : 'Hors ligne'}</strong>
                        </div>
                        <div class="fleet-item">
                            <span><i class="fas fa-tag" style="color:var(--primary-strong)"></i> Tarif de base</span>
                            <strong>${formatCFA(APP.user.basePrice || 5000)}</strong>
                        </div>
                        <div class="fleet-item">
                            <span><i class="fas fa-star" style="color:#f59e0b"></i> Note moyenne</span>
                            <strong>${Number(APP.user.rating || 5).toFixed(1)}</strong>
                        </div>
                        <div class="stats" style="margin-top:14px;">
                            <div class="stat-card">
                                <span class="stat-ico"><i class="fas fa-screwdriver-wrench"></i></span>
                                <div><span class="stat-value">${Number(APP.user.totalJobs || 0)}</span><span class="stat-label">Interventions</span></div>
                            </div>
                            <div class="stat-card">
                                <span class="stat-ico"><i class="fas fa-wallet"></i></span>
                                <div><span class="stat-value">${Number(APP.user.totalMoney || 0).toLocaleString('fr-FR')}</span><span class="stat-label">Gains (FCFA)</span></div>
                            </div>
                        </div>
                    </div>

                    <div class="card">
                        <div class="card-head">
                            <h3>Demandes reçues</h3>
                            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
                                ${liveBadgeHtml()}
                                <span class="verification-badge pending"><i class="fas fa-bell"></i> <span id="pendingRequestsCount">${pending.length}</span> en attente</span>
                            </div>
                        </div>
                        ${isVerified
                            ? `<div id="pendingRequests">${interventionsHtml(pending, 'mechanic', 'Aucune demande pour l\'instant.')}</div>`
                            : '<div class="empty-state"><i class="fas fa-shield-halved"></i>Votre compte doit être validé par un administrateur pour recevoir des demandes.</div>'}
                    </div>

                    <div class="card">
                        <div class="card-head">
                            <h3>Interventions en cours</h3>
                            <span class="verification-badge verified"><span id="assignedRequestsCount">${assigned.length}</span> active(s)</span>
                        </div>
                        <div id="assignedRequests">
                            ${interventionsHtml(assigned, 'mechanic', 'Aucune intervention en cours.')}
                        </div>
                    </div>
                </div>

                <aside class="dashboard-side">
                    <div class="card">
                        <div class="card-head"><h3>Réseau</h3></div>
                        ${statsCardsHtml(APP.stats)}
                    </div>
                    <div class="card">
                        <div class="card-head"><h3>Accès rapide</h3></div>
                        ${quickActionsHtml()}
                    </div>
                </aside>
            </div>

            <div class="app-footnote">Dépannage Service · Espace professionnel · Yaoundé, Cameroun</div>
        </div>
    `;

    startMechanicLocationTracking();
    startDashboardPolling();
}

async function renderAdminDashboard() {
    if (!APP.user) return renderAuth();
    if (APP.demo || APP.guest) {
        if (!APP.demoLoaded) loadDemoData();
    } else {
        renderLoading('Chargement de l\'administration…');
        await loadDashboardData();
        if (!APP.user) return;
        try {
            const data = await api('/users?limit=100');
            APP.users = data.users || [];
        } catch (_) {
            APP.users = [];
        }
        if (!APP.user) return;
    }

    const users = APP.users || [];
    const drivers = users.filter((user) => user.role === 'driver');
    const mechanics = users.filter((user) => user.role === 'mechanic');
    const pendingMechanics = mechanics.filter((user) => user.verified !== true);
    const verifiedMechanics = mechanics.filter((user) => user.verified === true);

    const app = document.getElementById('app');
    app.innerHTML = `
        <div class="app-page">
            ${headerHtml()}
            <section class="hero">
                <div>
                    <span class="eyebrow"><i class="fas fa-circle" style="font-size:7px"></i> Administration</span>
                    <h1>Vue d'ensemble du réseau</h1>
                    <p>Suivez l'activité de la plateforme, les comptes inscrits et les interventions en cours.</p>
                </div>
                <div class="hero-actions">
                    <button class="btn-ghost" onclick="showReviews()"><i class="fas fa-star"></i> Avis</button>
                    <button onclick="showInvoices()"><i class="fas fa-file-invoice"></i> Factures</button>
                </div>
            </section>

            <div class="dashboard-grid">
                <div class="dashboard-main">
                    <div class="card">
                        <div class="card-head">
                            <h3>Statistiques globales</h3>
                            <span class="verification-badge verified">${Number(APP.stats.completed || 0)} interventions terminées</span>
                        </div>
                        ${statsCardsHtml(APP.stats)}
                        <div class="price-row" style="margin-top:12px;">
                            <span>Chiffre d'affaires des interventions terminées</span>
                            <span class="price">${formatCFA(APP.stats.revenue || 0)}</span>
                        </div>
                    </div>

                    <div class="card">
                        <div class="card-head">
                            <h3>Validation des mécaniciens</h3>
                            <span class="verification-badge ${pendingMechanics.length ? 'pending' : 'verified'}">
                                <i class="fas ${pendingMechanics.length ? 'fa-hourglass-half' : 'fa-circle-check'}"></i>
                                ${pendingMechanics.length} à valider
                            </span>
                        </div>
                        ${pendingMechanics.length
                            ? pendingMechanics.map(adminMechanicRowHtml).join('')
                            : '<div class="empty-state"><i class="fas fa-shield-halved"></i>Tous les mécaniciens inscrits sont validés.</div>'}
                        ${verifiedMechanics.length ? `
                            <details style="margin-top:14px;">
                                <summary style="cursor:pointer;font-size:.8rem;font-weight:700;color:var(--muted)">
                                    Mécaniciens validés (${verifiedMechanics.length})
                                </summary>
                                <div style="margin-top:10px;">
                                    ${verifiedMechanics.map(adminMechanicRowHtml).join('')}
                                </div>
                            </details>
                        ` : ''}
                    </div>

                    <div class="card">
                        <div class="card-head">
                            <h3>Interventions récentes</h3>
                            <span class="verification-badge pending">${APP.interventions.length} au total</span>
                        </div>
                        ${interventionsHtml(APP.interventions, 'admin', 'Aucune intervention enregistrée.')}
                    </div>
                </div>

                <aside class="dashboard-side">
                    <div class="card">
                        <div class="card-head"><h3>Chauffeurs</h3></div>
                        ${drivers.length ? drivers.map((user) => `
                            <div class="fleet-item">
                                <span>${esc(user.name)}</span>
                                <small>${esc(user.phone || '—')}</small>
                            </div>
                        `).join('') : '<div class="empty-state"><i class="fas fa-users"></i>Aucun chauffeur.</div>'}
                    </div>
                    <div class="card">
                        <div class="card-head"><h3>Mécaniciens</h3></div>
                        ${mechanics.length ? mechanics.map((user) => `
                            <div class="fleet-item">
                                <div>
                                    <span>${esc(user.name)}</span>
                                    <div><small>${esc(user.workshop || 'Atelier')}</small></div>
                                </div>
                                <span class="verification-badge ${user.verified ? 'verified' : 'pending'}">${user.verified ? 'Validé' : 'En attente'}</span>
                            </div>
                        `).join('') : '<div class="empty-state"><i class="fas fa-wrench"></i>Aucun mécanicien.</div>'}
                    </div>
                </aside>
            </div>

            <div class="app-footnote">Dépannage Service · Administration · Yaoundé, Cameroun</div>
        </div>
    `;
}

function adminMechanicRowHtml(mechanic) {
    const verified = mechanic.verified === true;
    return `
        <div class="fleet-item admin-mechanic-row">
            <div style="min-width:0">
                <strong>${esc(mechanic.name)}</strong>
                <div><small>${esc(mechanic.workshop || 'Atelier')} · ${esc(mechanic.phone || '—')}</small></div>
                <div>
                    <span class="verification-badge ${verified ? 'verified' : 'pending'}">
                        <i class="fas ${verified ? 'fa-circle-check' : 'fa-hourglass-half'}"></i>
                        ${verified ? 'Validé' : 'En attente'}
                    </span>
                    ${hasCoordinates(mechanic)
                        ? `<small style="margin-left:6px;color:var(--muted)"><i class="fas fa-location-dot"></i> GPS ${mechanic.lastLocationAt ? formatTime(mechanic.lastLocationAt) : 'enregistré'}</small>`
                        : '<small style="margin-left:6px;color:var(--muted)">GPS non partagé</small>'}
                </div>
            </div>
            <button class="${verified ? 'btn-ghost' : 'btn-success'}"
                    style="width:auto;min-height:34px;margin:0;padding:0 12px;font-size:.74rem;flex:0 0 auto"
                    onclick="verifyMechanic('${esc(mechanic.id)}', ${verified ? 'false' : 'true'})">
                <i class="fas ${verified ? 'fa-xmark' : 'fa-check'}"></i> ${verified ? 'Retirer' : 'Valider'}
            </button>
        </div>
    `;
}

async function verifyMechanic(id, verified) {
    if (!APP.user || APP.user.role !== 'admin') {
        showToast('Action réservée à l’administration.', true);
        return;
    }

    try {
        if (APP.demo || APP.guest) {
            const mechanic = APP.mechanics.find((item) => item.id === id);
            const user = APP.users.find((item) => item.id === id);
            if (mechanic) mechanic.verified = verified;
            if (user) user.verified = verified;
            const verifications = readJson('demo_verifications', {});
            verifications[id] = verified;
            persistDemo('demo_verifications', verifications);
        } else {
            const data = await api('/users/' + encodeURIComponent(id) + '/verification', {
                method: 'PATCH',
                body: { verified: verified }
            });
            const mechanic = APP.mechanics.find((item) => item.id === id);
            const user = APP.users.find((item) => item.id === id);
            if (mechanic) mechanic.verified = data.user.verified;
            if (user) Object.assign(user, data.user);
        }

        showToast(verified ? 'Mécanicien validé avec succès.' : 'Validation retirée.');
        await renderAdminDashboard();
    } catch (error) {
        showToast(error.message, true);
    }
}

// ---------------------------------------------------------------------------
// Modale & interventions
// ---------------------------------------------------------------------------

function showModal(title, bodyHtml, footerHtml) {
    closeModal();
    const overlay = document.createElement('div');
    overlay.id = 'appModal';
    overlay.style.cssText = 'position:fixed;inset:0;z-index:200;display:flex;align-items:center;justify-content:center;padding:18px;background:rgba(11,18,32,.58);backdrop-filter:blur(4px);';
    overlay.innerHTML = `
        <div class="card" role="dialog" aria-modal="true" aria-labelledby="modalTitle" style="max-width:560px;width:100%;margin:0;max-height:90vh;overflow:auto;">
            <div class="card-head">
                <h3 id="modalTitle">${esc(title)}</h3>
                <button class="icon-btn" onclick="closeModal()" aria-label="Fermer"><i class="fas fa-xmark"></i></button>
            </div>
            <div>${bodyHtml}</div>
            ${footerHtml ? `<div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:16px;">${footerHtml}</div>` : ''}
        </div>
    `;
    overlay.addEventListener('click', (event) => {
        if (event.target === overlay) closeModal();
    });
    APP._modalReturnFocus = document.activeElement;
    document.body.appendChild(overlay);
    const focusTarget = overlay.querySelector('input,textarea,select') || overlay.querySelector('button:not([onclick*="closeModal"])') || overlay.querySelector('button');
    if (focusTarget) focusTarget.focus();
}

function cleanupRequestMap() {
    if (APP.requestMapProvider === 'leaflet' && APP.requestMap) {
        try { APP.requestMap.remove(); } catch (_) {}
    }
    APP.requestMap = null;
    APP.requestMapProvider = null;
    APP.requestMarker = null;
    APP.requestPosition = null;
    APP.requestAddressFromPin = '';
}

function closeModal() {
    cleanupRequestMap();
    const modal = document.getElementById('appModal');
    if (modal) modal.remove();
    if (APP._modalReturnFocus && document.contains(APP._modalReturnFocus)) {
        APP._modalReturnFocus.focus();
    }
    APP._modalReturnFocus = null;
}

function updateRequestGpsHint(text) {
    const hint = document.getElementById('reqGpsHint');
    if (hint) hint.innerHTML = '<i class="fas fa-location-dot" style="color:#16a34a"></i> ' + esc(text);
}

function setRequestPosition(latitude, longitude, accuracy, fromPin) {
    APP.requestPosition = {
        latitude: Number(latitude),
        longitude: Number(longitude),
        accuracy: Number(accuracy || 0),
    };
    const accuracyText = accuracy ? ' · précision ±' + Math.round(Number(accuracy)) + ' m' : '';
    updateRequestGpsHint(
        'Position : ' + Number(latitude).toFixed(6) + ', ' + Number(longitude).toFixed(6) + accuracyText
        + (fromPin ? ' · lieu ajusté sur la carte' : '')
    );
    reverseGeocodeRequestPin(Number(latitude), Number(longitude));
}

async function reverseGeocodeRequestPin(latitude, longitude) {
    if (!hasGoogleMaps() || !google.maps.Geocoder) return;
    try {
        const geocoder = new google.maps.Geocoder();
        const response = await geocoder.geocode({ location: { lat: latitude, lng: longitude } });
        const formatted = response && response.results && response.results[0]
            ? response.results[0].formatted_address
            : null;
        if (!formatted) return;
        // Ne pas écraser la position si l'utilisateur a bougé l'épingle entre-temps.
        if (!APP.requestPosition
            || Math.abs(APP.requestPosition.latitude - latitude) > 1e-9
            || Math.abs(APP.requestPosition.longitude - longitude) > 1e-9) return;
        APP.requestAddressFromPin = formatted;
        const input = document.getElementById('reqAddress');
        if (input && !input.value.trim()) input.value = formatted;
        updateRequestGpsHint('Lieu : ' + formatted + ' (' + latitude.toFixed(6) + ', ' + longitude.toFixed(6) + ')');
    } catch (_) { /* géocodage optionnel : les coordonnées restent valables */ }
}

async function initRequestMap() {
    const element = document.getElementById('requestMap');
    if (!element) return;
    APP.requestPosition = null;
    APP.requestAddressFromPin = '';
    const center = { lat: 14.7167, lng: -17.4677 };

    try {
        const useGoogle = await loadGoogleMaps().catch(() => false);
        if (!document.getElementById('requestMap')) return; // modale fermée entre-temps

        if (useGoogle && hasGoogleMaps()) {
            APP.requestMapProvider = 'google';
            APP.requestMap = new google.maps.Map(element, { center, zoom: 14 });
            APP.requestMarker = new google.maps.Marker({
                position: center,
                map: APP.requestMap,
                draggable: true,
                title: 'Lieu de la panne',
            });
            APP.requestMarker.addListener('dragend', () => {
                const pos = APP.requestMarker.getPosition();
                if (pos) setRequestPosition(pos.lat(), pos.lng(), 0, true);
            });
            APP.requestMap.addListener('click', (event) => {
                APP.requestMarker.setPosition(event.latLng);
                setRequestPosition(event.latLng.lat(), event.latLng.lng(), 0, true);
            });
        } else if (typeof L !== 'undefined') {
            APP.requestMapProvider = 'leaflet';
            APP.requestMap = L.map(element).setView([center.lat, center.lng], 14);
            L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
                attribution: '© OpenStreetMap'
            }).addTo(APP.requestMap);
            APP.requestMarker = L.marker([center.lat, center.lng], { draggable: true }).addTo(APP.requestMap);
            APP.requestMarker.on('dragend', () => {
                const latlng = APP.requestMarker.getLatLng();
                setRequestPosition(latlng.lat, latlng.lng, 0, true);
            });
            APP.requestMap.on('click', (event) => {
                APP.requestMarker.setLatLng(event.latlng);
                setRequestPosition(event.latlng.lat, event.latlng.lng, 0, true);
            });
            setTimeout(() => {
                try { if (APP.requestMap) APP.requestMap.invalidateSize(); } catch (_) {}
            }, 200);
        } else {
            element.innerHTML = '<div class="empty-state"><i class="fas fa-map"></i>Carte indisponible : votre GPS et l\'adresse saisie seront utilisés.</div>';
        }
    } catch (_) {
        element.innerHTML = '<div class="empty-state"><i class="fas fa-map"></i>Carte indisponible : votre GPS et l\'adresse saisie seront utilisés.</div>';
    }

    // Centrer sur la position GPS fraîche et précise dès qu'elle arrive.
    try {
        const position = await getBrowserPosition({ timeout: 10000, maximumAge: 0 });
        if (!document.getElementById('requestMap') || !APP.requestMap) return;
        setRequestPosition(position.latitude, position.longitude, position.accuracy, false);
        if (APP.requestMapProvider === 'google') {
            const latLng = { lat: position.latitude, lng: position.longitude };
            APP.requestMap.setCenter(latLng);
            APP.requestMap.setZoom(16);
            if (APP.requestMarker) APP.requestMarker.setPosition(latLng);
        } else if (APP.requestMapProvider === 'leaflet') {
            APP.requestMap.setView([position.latitude, position.longitude], 16);
            if (APP.requestMarker) APP.requestMarker.setLatLng([position.latitude, position.longitude]);
        }
    } catch (_) {
        updateRequestGpsHint('GPS indisponible : cliquez sur la carte pour placer l’épingle au lieu exact de la panne.');
    }
}

function openRequestModal(mechanicId) {
    if (!APP.user) return renderAuth();
    const mechanic = mechanicId ? APP.mechanics.find((item) => item.id === mechanicId) : null;
    const methods = [
        ['orange_money', 'Orange Money'],
        ['wave', 'Wave'],
        ['cash', 'Espèces']
    ];

    showModal('Demander une intervention', `
        <p style="margin-bottom:12px;">
            <strong>${esc(serviceLabel(APP.selectedService))}</strong> · <span class="price" style="font-size:1rem">${formatCFA(APP.selectedPrice)}</span>
            ${mechanic ? `<br><small>Mécanicien : ${esc(mechanic.name)}</small>` : ''}
        </p>
        <div id="requestMap" class="tracking-map" style="height:240px;margin:0 0 10px">
            <div class="empty-state"><i class="fas fa-location-crosshairs fa-spin"></i> Chargement de la carte…</div>
        </div>
        <p id="reqGpsHint" style="margin:-2px 0 12px;color:var(--muted);font-size:.74rem">
            <i class="fas fa-location-crosshairs fa-spin"></i> Localisation GPS en cours… Déplacez ensuite l’épingle pour indiquer le lieu exact de la panne.
        </p>
        <label class="field">
            <span>Adresse / repère</span>
            <input id="reqAddress" type="text" placeholder="Ex. Avenue Cheikh Anta Diop, près de la station">
        </label>
        <label class="field">
            <span>Description de la panne</span>
            <textarea id="reqDescription" placeholder="Décrivez brièvement le problème…"></textarea>
        </label>
        <div style="margin:-4px 0 12px;display:flex;gap:8px;align-items:center;flex-wrap:wrap">
            <button type="button" class="btn-ghost" style="width:auto;margin:0;min-height:34px;padding:0 12px;font-size:.76rem" onclick="runAiDiagnosis()"><i class="fas fa-wand-magic-sparkles"></i> Analyse IA</button>
            <small style="color:var(--muted)">Diagnostic + estimation auto</small>
        </div>
        <div id="aiDiagnosisResult" style="display:none;margin:0 0 12px;padding:10px 12px;border:1px solid var(--line);border-radius:12px;background:var(--surface-2);font-size:.82rem"></div>
        <label class="field">
            <span>Photo de la panne (optionnel)</span>
            <input id="reqPhoto" type="file" accept="image/*" capture="environment">
        </label>
    `, `
        <button class="btn-ghost" style="flex:1;margin:0" onclick="closeModal()">Annuler</button>
        <button class="btn-danger" id="submitRequestBtn" style="flex:1;margin:0" onclick="submitIntervention('${mechanic ? esc(mechanic.id) : ''}')">
            <i class="fas fa-bolt"></i> Envoyer la demande
        </button>
    `);
    initRequestMap();
}

// Compresse une image choisie (max 900 px, JPEG) pour l'envoyer en dataUrl.
function compressImageFile(file) {
    return new Promise((resolve, reject) => {
        if (!file || !(file.type || '').startsWith('image/')) return reject(new Error('Image invalide.'));
        const url = URL.createObjectURL(file);
        const img = new Image();
        img.onload = () => {
            try {
                const max = 900;
                const scale = Math.min(1, max / Math.max(img.width, img.height));
                const canvas = document.createElement('canvas');
                canvas.width = Math.max(1, Math.round(img.width * scale));
                canvas.height = Math.max(1, Math.round(img.height * scale));
                canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
                URL.revokeObjectURL(url);
                resolve(canvas.toDataURL('image/jpeg', 0.72));
            } catch (e) {
                URL.revokeObjectURL(url);
                reject(e);
            }
        };
        img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Image illisible.')); };
        img.src = url;
    });
}

function storeDemoMedia(interventionId, kind, dataUrl) {
    const all = readJson('demo_media', {});
    all[interventionId] = [...(all[interventionId] || []), { kind: kind, dataUrl: dataUrl, createdAt: new Date().toISOString() }];
    persistDemo('demo_media', all);
}

async function uploadInterventionPhoto(interventionId, kind, dataUrl) {
    if (!dataUrl || !interventionId) return;
    if (APP.demo || APP.guest) {
        storeDemoMedia(interventionId, kind, dataUrl);
        return;
    }
    await api('/interventions/' + encodeURIComponent(interventionId) + '/media', {
        method: 'POST',
        body: { kind: kind, dataUrl: dataUrl }
    });
}

async function runAiDiagnosis() {
    const box = document.getElementById('aiDiagnosisResult');
    const description = document.getElementById('reqDescription')?.value.trim() || '';
    const panneType = APP.selectedService || '';
    if (!box) return;
    box.style.display = 'block';
    box.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Analyse en cours…';
    try {
        let diagnosis;
        if (APP.demo || APP.guest) {
            diagnosis = localAiDiagnosis(panneType, description);
        } else {
            const data = await api('/ai/diagnose', { method: 'POST', body: { panneType, description, latitude: APP.requestPosition?.latitude, longitude: APP.requestPosition?.longitude } });
            diagnosis = data.diagnosis;
        }
        renderAiDiagnosis(diagnosis);
        if (diagnosis && diagnosis.panneType && SERVICES[diagnosis.panneType]) {
            // suggestion douce : on ne force pas, on affiche juste
        }
    } catch (error) {
        box.innerHTML = '<span style="color:#dc2626">Analyse indisponible : ' + esc(error.message || 'erreur') + '</span>';
    }
}

function localAiDiagnosis(panneType, description) {
    const text = (panneType + ' ' + description).toLowerCase();
    const rules = [
        [/pneu|crev|gonfl|roue/, 'pneu', 'medium', 'Crevaison/usure ou pression insuffisante.', ['Sécuriser le véhicule','Contrôler le pneu','Réparer/remplacer','Vérifier la pression']],
        [/batter|demarr|démarr|charge/, 'batterie', 'medium', 'Batterie déchargée ou alternateur défaillant.', ['Mesurer tension','Contrôler cosses','Tester alternateur','Booster/remplacer']],
        [/moteur|surchauff|fum|huile/, 'moteur', 'high', 'Surchauffe ou défaut mécanique.', ['Couper moteur','Vérifier huile/liquide','Inspecter fuites','Diagnostic atelier']],
        [/frein|plaquette|disque/, 'freins', 'high', 'Usure freinage ou fuite liquide.', ['Ne pas rouler','Contrôler plaquettes/disques','Vérifier liquide','Tester freinage']],
        [/remor|tract|accident/, 'remorquage', 'high', 'Véhicule immobilisé.', ['Sécuriser zone','Vérifier accrochage','Remorquage atelier']],
    ];
    const rule = rules.find(r => r[0].test(text)) || ['','autre','medium','Diagnostic sur place recommandé.',['Sécuriser','Décrire symptômes','Contrôle visuel']];
    const base = APP.selectedPrice || 5000;
    return { source:'rules', panneType: rule[1], severity: rule[2], likelyCause: rule[3], checklist: rule[4], estimatedPrice:{min:Math.round(base*0.8/100)*100, max:Math.round(base*1.25/100)*100, currency:'XAF'}, summary:`Panne probable: ${rule[1]}. ${rule[3]}` };
}

function renderAiDiagnosis(d) {
    const box = document.getElementById('aiDiagnosisResult');
    if (!box || !d) return;
    const sev = ({low:'Faible',medium:'Moyenne',high:'Élevée'})[d.severity] || d.severity || '—';
    const price = d.estimatedPrice ? `${formatCFA(d.estimatedPrice.min || 0)} – ${formatCFA(d.estimatedPrice.max || 0)}` : '—';
    const list = (d.checklist || []).map(x => `<li>${esc(x)}</li>`).join('');
    box.style.display = 'block';
    box.innerHTML = `
        <div style="display:flex;justify-content:space-between;gap:8px;align-items:flex-start;margin-bottom:6px">
            <strong><i class="fas fa-robot"></i> Diagnostic IA</strong>
            <span class="badge ${d.severity==='high'?'badge-red':d.severity==='medium'?'badge-orange':'badge-green'}">${esc(sev)}</span>
        </div>
        <div style="margin-bottom:6px">${esc(d.summary || d.likelyCause || 'Analyse effectuée.')}</div>
        <div style="margin-bottom:6px"><strong>Cause probable :</strong> ${esc(d.likelyCause || '—')}</div>
        <div style="margin-bottom:6px"><strong>Estimation :</strong> ${price}</div>
        ${list ? `<div><strong>Checklist mécano :</strong><ul style="margin:6px 0 0 18px">${list}</ul></div>` : ''}
        <small style="color:var(--muted);display:block;margin-top:6px">Source: ${esc(d.source || 'rules')}${d.fallback ? ' (fallback)' : ''}</small>`;
}

async function submitIntervention(mechanicId) {
    const address = document.getElementById('reqAddress')?.value.trim();
    const description = document.getElementById('reqDescription')?.value.trim();

    const submitButton = document.getElementById('submitRequestBtn');
    if (submitButton) {
        submitButton.disabled = true;
        submitButton.innerHTML = '<i class="fas fa-location-crosshairs fa-spin"></i> Localisation…';
    }

    const mechanic = mechanicId ? APP.mechanics.find((item) => item.id === mechanicId) : null;
    let latitude = null;
    let longitude = null;

    // Position exacte : épingle ajustée sur la carte en priorité,
    // sinon position GPS fraîche et haute précision (aucun cache approximatif).
    try {
        if (APP.requestPosition) {
            latitude = APP.requestPosition.latitude;
            longitude = APP.requestPosition.longitude;
        } else {
            const position = await getBrowserPosition({ timeout: 10000, maximumAge: 0 });
            latitude = position.latitude;
            longitude = position.longitude;
            if (position.accuracy > 150) {
                showToast('Précision GPS faible (±' + Math.round(position.accuracy) + ' m) : vérifiez l’adresse ou placez l’épingle sur la carte.', true);
            }
        }
    } catch (_) {
        // La demande reste possible sans GPS : l'adresse saisie sert de repère.
    }

    const finalAddress = address || APP.requestAddressFromPin || (latitude !== null
        ? 'Position GPS : ' + latitude.toFixed(6) + ', ' + longitude.toFixed(6)
        : null);

    const payload = {
        panneType: APP.selectedService,
        description: description || null,
        address: finalAddress,
        latitude: latitude,
        longitude: longitude,
        estimatedPrice: APP.selectedPrice
    };
    if (mechanic && !APP.demo) payload.mechanicId = mechanic.id;

    const photoInput = document.getElementById('reqPhoto');
    let photoDataUrl = null;
    if (photoInput && photoInput.files && photoInput.files[0]) {
        try { photoDataUrl = await compressImageFile(photoInput.files[0]); } catch (_) { photoDataUrl = null; }
    }
    let createdId = null;

    try {
        if (APP.demo || APP.guest) {
            const demoId = 'demo-int-' + Date.now();
            createdId = demoId;
            APP.interventions.unshift({
                id: demoId,
                driverId: APP.user.id,
                driverName: APP.user.name,
                mechanicId: mechanic ? mechanic.id : null,
                mechanicName: mechanic ? mechanic.name : null,
                status: 'pending',
                panneType: APP.selectedService,
                description: description || '',
                address: finalAddress || '',
                latitude: latitude,
                longitude: longitude,
                estimatedPrice: APP.selectedPrice,
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString()
            });
            persistDemo('demo_interventions', APP.interventions);
            refreshDemoStats();
        } else {
            const idem = (crypto && crypto.randomUUID) ? crypto.randomUUID() : ('idem-' + Date.now() + '-' + Math.random().toString(16).slice(2));
            const data = await api('/interventions', { method: 'POST', body: payload, headers: { 'Idempotency-Key': idem } });
            createdId = data.intervention ? data.intervention.id : null;
            APP.interventions.unshift(data.intervention);
            if (data.estimate && data.estimate.suggestedPrice) {
                showToast('Estimation auto: ' + formatCFA(data.estimate.suggestedPrice) + (data.estimate.distanceKm ? ' · ' + data.estimate.distanceKm + ' km' : ''));
            }
        }
        if (photoDataUrl && createdId) {
            try {
                await uploadInterventionPhoto(createdId, 'before', photoDataUrl);
            } catch (_) {
                showToast('Demande créée, mais la photo n\'a pas pu être envoyée.', true);
            }
        }
        closeModal();
        addNotification('Intervention', 'Votre demande a bien été envoyée.');
        showToast('Demande envoyée. Un mécanicien va vous répondre.');
        await renderDashboard();
    } catch (error) {
        if (submitButton) {
            submitButton.disabled = false;
            submitButton.innerHTML = '<i class="fas fa-bolt"></i> Envoyer la demande';
        }
        showToast(error.message, true);
    }
}

async function cancelIntervention(id) {
    if (!window.confirm('Annuler cette intervention ?')) return;
    const reason = window.prompt("Motif d'annulation (optionnel) :", '') || '';
    try {
        if (APP.demo || APP.guest) {
            const item = APP.interventions.find((intervention) => intervention.id === id);
            if (item) {
                item.status = 'cancelled';
                item.cancelReason = reason.trim() || null;
                item.cancelledAt = new Date().toISOString();
            }
            persistDemo('demo_interventions', APP.interventions);
            refreshDemoStats();
        } else {
            const data = await api('/interventions/' + encodeURIComponent(id) + '/status', {
                method: 'PATCH',
                body: { status: 'cancelled', cancelReason: reason.trim() || undefined }
            });
            const index = APP.interventions.findIndex((intervention) => intervention.id === id);
            if (index >= 0) APP.interventions[index] = data.intervention;
        }
        showToast('Intervention annulée.');
        await renderDashboard();
    } catch (error) {
        showToast(error.message, true);
    }
}

async function acceptIntervention(id) {
    try {
        if (APP.demo || APP.guest) {
            const item = APP.interventions.find((intervention) => intervention.id === id);
            if (item) {
                item.status = 'accepted';
                item.mechanicId = APP.user.id;
                item.mechanicName = APP.user.name;
            }
            persistDemo('demo_interventions', APP.interventions);
            refreshDemoStats();
        } else {
            const data = await api('/interventions/' + encodeURIComponent(id) + '/accept', { method: 'POST' });
            const index = APP.interventions.findIndex((intervention) => intervention.id === id);
            if (index >= 0) APP.interventions[index] = data.intervention;
        }
        addNotification('Intervention', 'Vous avez accepté une demande.');
        showToast('Intervention acceptée.');
        await renderDashboard();
    } catch (error) {
        showToast(error.message, true);
    }
}

function openCompleteModal(id, estimatedPrice) {
    showModal('Terminer l\'intervention', `
        <label class="field">
            <span>Prix final confirmé (FCFA) — modifiable, estimation : ${formatCFA(estimatedPrice || 0)}</span>
            <input id="completePrice" type="number" min="0" step="1" value="${Number(estimatedPrice || 0)}">
        </label>
        <label class="field">
            <span>Photo après réparation (optionnel)</span>
            <input id="completePhoto" type="file" accept="image/*" capture="environment">
        </label>
    `, `
        <button class="btn-ghost" style="flex:1;margin:0" onclick="closeModal()">Annuler</button>
        <button class="btn-success" style="flex:1;margin:0" onclick="submitCompleteIntervention('${esc(id)}')"><i class="fas fa-check"></i> Confirmer la fin</button>
    `);
}

async function submitCompleteIntervention(id) {
    const priceInput = document.getElementById('completePrice');
    const price = priceInput ? Number(priceInput.value) : NaN;
    if (priceInput && (priceInput.value === '' || !Number.isFinite(price) || price < 0)) {
        showToast('Indiquez le prix final (0 si gratuit).', true);
        return;
    }

    const photoInput = document.getElementById('completePhoto');
    if (photoInput && photoInput.files && photoInput.files[0]) {
        try {
            const dataUrl = await compressImageFile(photoInput.files[0]);
            await uploadInterventionPhoto(id, 'after', dataUrl);
        } catch (_) {
            showToast('Photo de fin non envoyée (suite de la clôture).', true);
        }
    }

    closeModal();
    await updateInterventionStatus(id, 'completed', Math.round(price));
}

async function updateInterventionStatus(id, status, finalPrice) {
    try {
        if (APP.demo || APP.guest) {
            const item = APP.interventions.find((intervention) => intervention.id === id);
            if (item) item.status = status;
            if (status === 'completed' && item) {
                if (finalPrice !== undefined && finalPrice !== null) item.finalPrice = Number(finalPrice);
                APP.user.totalJobs = Number(APP.user.totalJobs || 0) + 1;
                APP.user.totalMoney = Number(APP.user.totalMoney || 0) + Number(item.finalPrice ?? item.estimatedPrice ?? 0);
                saveUser();
            }
            persistDemo('demo_interventions', APP.interventions);
            refreshDemoStats();
        } else {
            const data = await api('/interventions/' + encodeURIComponent(id) + '/status', {
                method: 'PATCH',
                body: { status: status, ...(finalPrice !== undefined && finalPrice !== null ? { finalPrice: Math.round(Number(finalPrice)) } : {}) }
            });
            const index = APP.interventions.findIndex((intervention) => intervention.id === id);
            if (index >= 0) APP.interventions[index] = data.intervention;
            if (status === 'completed') {
                try {
                    const me = await api('/auth/me');
                    APP.user = me.user;
                    saveUser();
                } catch (_) { /* profil non actualisé */ }
            }
        }
        showToast('Statut mis à jour : ' + statusLabel(status));
        await renderDashboard();
    } catch (error) {
        showToast(error.message, true);
    }
}

function callUrgent() {
    return sendSOS();
}

function callMechanic(mechanicId) {
    if (mechanicId) {
        const mechanic = APP.mechanics.find((item) => item.id === mechanicId);
        if (mechanic && mechanic.phone) {
            window.location.href = 'tel:' + mechanic.phone;
            return;
        }
    }
    openRequestModal(mechanicId);
}

function startChatWith(peerId) {
    if (!peerId) return;
    APP.activePeer = peerId;
    showChat(peerId);
}

function acceptRequest(id) {
    if (id) acceptIntervention(id);
    else showToast('Aucune intervention sélectionnée.', true);
}

async function sendSOS() {
    if (!APP.user) return renderAuth();
    APP.selectedService = 'sos';
    APP.selectedPrice = SERVICES.sos.price;
    showToast('SOS — localisation en cours…');

    let mechanicId = '';
    try {
        const position = await getBrowserPosition({ timeout: 8000, maximumAge: 0 });
        APP.requestPosition = {
            latitude: position.latitude,
            longitude: position.longitude,
            accuracy: position.accuracy || 0
        };
        let best = null;
        let bestDistance = Infinity;
        availableMechanics().forEach((mechanic) => {
            if (!hasCoordinates(mechanic)) return;
            const d = distanceMeters(position.latitude, position.longitude, mechanic.latitude, mechanic.longitude);
            if (d < bestDistance) { bestDistance = d; best = mechanic; }
        });
        if (best) {
            mechanicId = best.id;
            showToast('Mécanicien le plus proche : ' + best.name + ' (~' + (Math.round(bestDistance / 100) / 10) + ' km)');
        }
    } catch (_) {
        showToast('GPS indisponible : placez l\'épingle sur la carte.', true);
    }

    openRequestModal(mechanicId || undefined);
}

// ---------------------------------------------------------------------------
// Temps réel : actualisation automatique des demandes
// ---------------------------------------------------------------------------

function stopDashboardPolling() {
    if (APP.pollTimer) {
        clearInterval(APP.pollTimer);
        APP.pollTimer = null;
    }
    APP.pollPrevious = null;
}

function snapshotInterventions(list) {
    const snapshot = {};
    (list || []).forEach((item) => {
        if (item && item.id) snapshot[item.id] = item.status;
    });
    return snapshot;
}

function startDashboardPolling() {
    stopDashboardPolling();
    if (!APP.user || APP.demo || APP.guest) return;
    if (!['driver', 'mechanic'].includes(APP.user.role)) return;

    APP.pollPrevious = snapshotInterventions(APP.interventions);
    APP.lastProfileRefreshAt = 0;

    if (!APP.visibilityBound) {
        document.addEventListener('visibilitychange', () => {
            if (!document.hidden) pollDashboardData();
        });
        APP.visibilityBound = true;
    }

    APP.pollTimer = setInterval(pollDashboardData, 12000);
}

async function pollDashboardData() {
    if (!APP.user || APP.demo || APP.guest || !APP.pollTimer) return;
    if (document.hidden) return;

    try {
        const data = await api('/interventions');
        if (!APP.user) return;

        const next = Array.isArray(data.interventions) ? data.interventions : [];
        notifyRealtimeChanges(APP.pollPrevious, next);
        APP.pollPrevious = snapshotInterventions(next);
        APP.interventions = next;
        updateDashboardSections();

        // Un mécanicien peut être validé par l'admin pendant qu'il est connecté.
        if (APP.user.role === 'mechanic' && Date.now() - APP.lastProfileRefreshAt > 30000) {
            APP.lastProfileRefreshAt = Date.now();
            try {
                const profile = await api('/users/me');
                if (!APP.user) return;
                const wasVerified = APP.user.verified === true;
                // Ne pas écraser une position GPS plus récente avec celle du serveur.
                const user = Object.assign({}, profile.user, {
                    latitude: APP.user.latitude,
                    longitude: APP.user.longitude,
                    lastLocationAt: APP.user.lastLocationAt
                });
                APP.user = user;
                saveUser();
                if (wasVerified !== (APP.user.verified === true)) {
                    await renderDashboard();
                }
            } catch (_) { /* profil non actualisé pour cette fois */ }
        }
    } catch (_) {
        // Une erreur réseau passagère ne doit pas interrompre le tableau de bord.
    }
}

function notifyRealtimeChanges(previous, next) {
    if (!APP.user) return;
    const before = previous || {};

    if (APP.user.role === 'mechanic' && APP.user.verified === true) {
        const fresh = next.filter((item) => item.status === 'pending'
            && !Object.prototype.hasOwnProperty.call(before, item.id));
        if (fresh.length === 1) {
            const item = fresh[0];
            addNotification('Nouvelle demande', serviceLabel(item.panneType)
                + (item.address ? ' · ' + item.address : ''), 'urgent');
        } else if (fresh.length > 1) {
            addNotification('Nouvelles demandes', fresh.length + ' demandes viennent d’arriver.', 'urgent');
        }
    }

    if (APP.user.role === 'driver') {
        const changed = next.filter((item) => before[item.id]
            && before[item.id] !== item.status
            && item.status !== 'pending');
        changed.slice(0, 3).forEach((item) => {
            addNotification(
                'Intervention ' + statusLabel(item.status).toLowerCase(),
                serviceLabel(item.panneType) + (item.mechanicName ? ' · ' + item.mechanicName : ''),
                item.status === 'completed' ? 'success' : 'info'
            );
        });
    }
}

function setHtmlIfExists(id, html) {
    const element = document.getElementById(id);
    if (element) element.innerHTML = html;
}

function setTextIfExists(id, text) {
    const element = document.getElementById(id);
    if (element) element.textContent = text;
}

function updateDashboardSections() {
    if (!APP.user) return;

    if (APP.user.role === 'driver') {
        setHtmlIfExists('driverRequests', interventionsHtml(
            APP.interventions,
            'driver',
            'Vous n\'avez pas encore demandé d\'intervention.'
        ));
        setTextIfExists('driverRequestsCount', APP.interventions.length + ' au total');
        return;
    }

    if (APP.user.role === 'mechanic') {
        const isVerified = APP.user.verified === true;
        const pending = isVerified
            ? APP.interventions.filter((item) => item.status === 'pending' && (!item.mechanicId || item.mechanicId === APP.user.id))
            : [];
        const assigned = APP.interventions.filter((item) => item.mechanicId === APP.user.id
            && ['accepted', 'en_route'].includes(item.status));

        setHtmlIfExists('pendingRequests', interventionsHtml(pending, 'mechanic', 'Aucune demande pour l\'instant.'));
        setTextIfExists('pendingRequestsCount', String(pending.length));
        setHtmlIfExists('assignedRequests', interventionsHtml(assigned, 'mechanic', 'Aucune intervention en cours.'));
        setTextIfExists('assignedRequestsCount', String(assigned.length));
    }
}

// ---------------------------------------------------------------------------
// Géolocalisation du mécanicien
// ---------------------------------------------------------------------------

function startMechanicLocationTracking() {
    if (!APP.user || APP.user.role !== 'mechanic') return;
    if (!navigator.geolocation) {
        updateGpsStatus('Indisponible');
        return;
    }
    if (APP.locationWatchId !== null) return;

    APP.locationWatchId = navigator.geolocation.watchPosition(
        handleMechanicPosition,
        (error) => {
            updateGpsStatus(error && error.code === 1 ? 'Refusée' : 'Indisponible');
        },
        { enableHighAccuracy: true, maximumAge: 15000, timeout: 15000 }
    );
}

function stopMechanicLocationTracking() {
    if (APP.locationWatchId !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(APP.locationWatchId);
    }
    APP.locationWatchId = null;
    APP.locationLastSentAt = 0;
    APP.locationLastSent = null;
}

function updateGpsStatus(text) {
    const element = document.getElementById('gpsStatus');
    if (element) element.textContent = text;
}

function persistDemoLocation(mechanic) {
    if (!mechanic) return;
    const locations = readJson('demo_locations', {});
    locations[mechanic.id] = {
        latitude: mechanic.latitude,
        longitude: mechanic.longitude,
        lastLocationAt: mechanic.lastLocationAt
    };
    persistDemo('demo_locations', locations);
}

function shareMechanicLocation(latitude, longitude) {
    if (!APP.user || APP.user.role !== 'mechanic') return;
    if (APP.demo || APP.guest || APP.user.isAvailable === false) return;

    const nowMs = Date.now();
    const moved = !APP.locationLastSent
        || distanceMeters(APP.locationLastSent.latitude, APP.locationLastSent.longitude, latitude, longitude) >= 25;

    if (!moved && nowMs - APP.locationLastSentAt < 20000) return;

    APP.locationLastSentAt = nowMs;
    APP.locationLastSent = { latitude: latitude, longitude: longitude };
    api('/users/me/location', {
        method: 'PATCH',
        body: { latitude: latitude, longitude: longitude }
    }).catch(() => { /* position non enregistrée, nouvelle tentative plus tard */ });
}

function handleMechanicPosition(position) {
    if (!APP.user || APP.user.role !== 'mechanic' || !position || !position.coords) return;

    const latitude = Number(position.coords.latitude);
    const longitude = Number(position.coords.longitude);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return;

    const now = new Date();
    APP.user.latitude = latitude;
    APP.user.longitude = longitude;
    APP.user.lastLocationAt = now.toISOString();
    saveUser();

    const mechanic = APP.mechanics.find((item) => item.id === APP.user.id);
    if (mechanic) {
        mechanic.latitude = latitude;
        mechanic.longitude = longitude;
        mechanic.lastLocationAt = APP.user.lastLocationAt;
    }

    const online = APP.user.isAvailable !== false;
    updateGpsStatus(online ? 'Partagée à ' + formatTime(APP.user.lastLocationAt) : 'Hors ligne');

    if (APP.demo || APP.guest) {
        persistDemoLocation(mechanic);
        return;
    }
    if (!online) return;

    shareMechanicLocation(latitude, longitude);
}

// ---------------------------------------------------------------------------
// Vue générique (sous-pages)
// ---------------------------------------------------------------------------

function renderSubview(title, subtitle, bodyHtml) {
    if (!APP.user) return renderAuth();
    stopDashboardPolling();
    stopTrackingMap();
    stopChatPolling();
    closeModal();
    showWidget(true);
    const app = document.getElementById('app');
    app.innerHTML = `
        <div class="app-page">
            ${headerHtml()}
            <section class="hero">
                <div>
                    <span class="eyebrow"><i class="fas fa-circle" style="font-size:7px"></i> ${esc(roleName(APP.user.role))}</span>
                    <h1>${esc(title)}</h1>
                    <p>${esc(subtitle || '')}</p>
                </div>
                <div class="hero-actions">
                    <button class="btn-ghost" onclick="renderDashboard()"><i class="fas fa-arrow-left"></i> Retour</button>
                </div>
            </section>
            <div class="card">${bodyHtml}</div>
            <div class="app-footnote">Dépannage Service · Assistance routière 24/7 · Yaoundé, Cameroun</div>
        </div>
    `;
    window.scrollTo({ top: 0, behavior: 'smooth' });
}

// ---------------------------------------------------------------------------
// Discussion
// ---------------------------------------------------------------------------

function chatContacts() {
    const contacts = [];
    if (APP.user.role === 'driver') {
        availableMechanics().forEach((mechanic) => {
            contacts.push({ id: mechanic.id, name: mechanic.name, subtitle: mechanic.workshop || 'Mécanicien' });
        });
    } else if (APP.user.role === 'mechanic') {
        const drivers = new Map();
        APP.interventions.forEach((item) => {
            if (item.driverId && item.driverId !== APP.user.id) {
                drivers.set(item.driverId, { id: item.driverId, name: item.driverName || 'Chauffeur', subtitle: 'Chauffeur' });
            }
        });
        if (APP.demo || APP.guest) {
            drivers.set(DEMO_USERS.driver.id, { id: DEMO_USERS.driver.id, name: DEMO_USERS.driver.name, subtitle: 'Chauffeur' });
        }
        APP.mechanics.filter((mechanic) => mechanic.id !== APP.user.id).forEach((mechanic) => {
            if (!drivers.has(mechanic.id)) {
                drivers.set(mechanic.id, { id: mechanic.id, name: mechanic.name, subtitle: 'Mécanicien' });
            }
        });
        contacts.push(...drivers.values());
    } else {
        APP.users.forEach((user) => {
            if (user.id !== APP.user.id && user.role !== 'admin') {
                contacts.push({ id: user.id, name: user.name, subtitle: roleName(user.role) });
            }
        });
    }
    return contacts;
}

function messageBubbleHtml(message) {
    const mine = message.senderId === APP.user.id;
    const ticks = mine ? (message.readAt ? ' ✓✓' : ' ✓') : '';
    return `
        <div class="chat-message ${mine ? 'sent' : ''}">
            <div class="message-bubble ${mine ? '' : 'received'}">
                ${esc(message.body)}
                <br><small style="font-size:.64rem;opacity:.7">${formatDate(message.createdAt)} · ${formatTime(message.createdAt)}${ticks}</small>
            </div>
        </div>
    `;
}

function stopChatPolling() {
    if (APP.chatTimer) {
        clearInterval(APP.chatTimer);
        APP.chatTimer = null;
    }
}

async function refreshChatMessages() {
    if (!APP.user || !APP.activePeer || APP.demo || APP.guest) return;
    const container = document.getElementById('chatMessages');
    if (!container) return;
    try {
        const data = await api('/messages?with=' + encodeURIComponent(APP.activePeer));
        const messages = data.messages || [];
        container.innerHTML = messages.length
            ? messages.map(messageBubbleHtml).join('')
            : `<div class="empty-state"><i class="fas fa-message"></i>Aucun message pour le moment.</div>`;
        container.scrollTop = container.scrollHeight;
    } catch (_) { /* silencieux */ }
}

function refreshChat() {
    return showChat(APP.activePeer);
}


// -----------------------------
// Devis / Paiement / Suivi live (avancé)
// -----------------------------
async function openQuoteModal(interventionId) {
    const it = (APP.interventions || []).find(i => i.id === interventionId);
    const current = it ? Number(it.quotedPrice || it.estimatedPrice || 0) : 0;
    showModal('Proposer un devis', `
        <label class="field"><span>Montant (XAF)</span><input id="quoteAmount" type="number" min="0" step="100" value="${current}"></label>
        <label class="field"><span>Note (optionnel)</span><textarea id="quoteNote" placeholder="Détails du devis…"></textarea></label>
    `, `
        <button class="btn-ghost" style="flex:1;margin:0" onclick="closeModal()">Annuler</button>
        <button class="btn-primary" style="flex:1;margin:0" onclick="submitQuote('${esc(interventionId)}')">Envoyer le devis</button>
    `);
}

async function submitQuote(interventionId) {
    const quotedPrice = Number(document.getElementById('quoteAmount')?.value || 0);
    const note = document.getElementById('quoteNote')?.value.trim() || '';
    try {
        if (APP.demo || APP.guest) {
            const it = (APP.interventions || []).find(i => i.id === interventionId);
            if (it) { it.quotedPrice = quotedPrice; it.quoteStatus = 'proposed'; it.quoteNote = note; }
            persistDemo('demo_interventions', APP.interventions);
        } else {
            const data = await api('/interventions/' + encodeURIComponent(interventionId) + '/quote', { method:'POST', body:{ quotedPrice, note } });
            const idx = (APP.interventions||[]).findIndex(i => i.id === interventionId);
            if (idx >= 0) APP.interventions[idx] = data.intervention;
        }
        closeModal();
        showToast('Devis envoyé.');
        renderDashboard();
    } catch (e) { showToast(e.message || 'Erreur devis', true); }
}

async function respondQuote(interventionId, action) {
    try {
        if (APP.demo || APP.guest) {
            const it = (APP.interventions || []).find(i => i.id === interventionId);
            if (it) { it.quoteStatus = action === 'accept' ? 'accepted' : 'declined'; if (action==='accept') it.estimatedPrice = it.quotedPrice; }
            persistDemo('demo_interventions', APP.interventions);
        } else {
            const data = await api('/interventions/' + encodeURIComponent(interventionId) + '/quote/respond', { method:'POST', body:{ action } });
            const idx = (APP.interventions||[]).findIndex(i => i.id === interventionId);
            if (idx >= 0) APP.interventions[idx] = data.intervention;
        }
        showToast(action === 'accept' ? 'Devis accepté.' : 'Devis refusé.');
        renderDashboard();
    } catch (e) { showToast(e.message || 'Erreur devis', true); }
}

// Tableau de bord administrateur
function showAdminDashboard() {
    if (APP.user.role !== 'admin') {
        showToast('Accès administrateur requis.', true);
        return;
    }
    showModal('Tableau de bord Administrateur', `
        <div style="max-height:400px;overflow:auto">
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:16px">
                <div style="background:var(--card);padding:16px;border-radius:12px">
                    <div style="font-size:2rem;color:var(--primary-strong)" id="adminTotalUsers">Chargement...</div>
                    <div style="font-size:.78rem;color:var(--muted)" id="adminUsersLabel">Utilisateurs</div>
                </div>
                <div style="background:var(--card);padding:16px;border-radius:12px">
                    <div style="font-size:2rem;color:var(--primary-strong)" id="adminTotalInterventions">Chargement...</div>
                    <div style="font-size:.78rem;color:var(--muted)" id="adminInterventionsLabel">Interventions</div>
                </div>
                <div style="background:var(--card);padding:16px;border-radius:12px">
                    <div style="font-size:2rem;color:var(--primary-strong)" id="adminTotalRevenue">Chargement...</div>
                    <div style="font-size:.78rem;color:var(--muted)" id="adminRevenueLabel">Revenus</div>
                </div>
                <div style="background:var(--card);padding:16px;border-radius:12px">
                    <div style="font-size:2rem;color:var(--primary-strong)" id="adminOnlineMechanics">Chargement...</div>
                    <div style="font-size:.78rem;color:var(--muted)" id="adminMechanicsLabel">Mécanos en ligne</div>
                </div>
            </div>
            <hr style="margin:12px 0">
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
                <div>
                    <small>Dernières interventions</small>
                    <div id="adminRecentInterventions" style="height:150px;overflow:auto"></div>
                </div>
                <div>
                    <small>Derniers utilisateurs</small>
                    <div id="adminRecentUsers" style="height:150px;overflow:auto"></div>
                </div>
            </div>
        </div>
   `, `
        <button class="btn-primary" style="width:100%;margin:8px 0" onclick="refreshAdminDashboard()">Actualiser</button>
        <button class="btn-ghost" style="width:100%;margin:8px 0" onclick="closeModal()">Fermer</button>
    `);
    refreshAdminDashboard();
}

function refreshAdminDashboard() {
    if (APP.user.role !== 'admin') return;
    
    // Récupérer les stats
    api('/api/admin/stats')
        .then(res => {
            const s = res.success ? res.stats : null;
            document.getElementById('adminTotalUsers').textContent = s ? s.users.total : 'N/A';
            document.getElementById('adminTotalInterventions').textContent = s ? s.interventions.total : 'N/A';
            document.getElementById('adminTotalRevenue').textContent = s ? formatCFA(s.revenue.total) : 'N/A';
            document.getElementById('adminOnlineMechanics').textContent = s ? s.mechanics.available : 'N/A';
        })
        .catch(() => showToast('Erreur lors du chargement des stats.', true));
    
    // Récupérer les dernières interventions
    api('/api/admin/interventions?limit=5')
        .then(res => {
            const t = res.success ? res.interventions : [];
            const container = document.getElementById('adminRecentInterventions');
            if (!t || t.length === 0) {
                container.innerHTML = '<div style="padding:8px"><span style="color:var(--muted)">Aucune intervention</span></div>';
                return;
            }
            container.innerHTML = t.map(i => `
                <div style="padding:6px 8px;margin:4px 0;border-radius:6px;background:var(--surface-1)">
                    <strong>${esc(i.panneType || 'N/A')}</strong> · ${esc(i.status)} ${i.mechanic ? `· Méc. ${esc(i.mechanic.name)}` : ''}
                    <br><small>${formatDate(i.createdAt)}</small>
                </div>
            `).join('') || '<div style="padding:8px"><span style="color:var(--muted)">Aucune intervention</span></div>';
        })
        .catch(() => showToast('Erreur lors du chargement des interventions.', true));
    
    // Récupérer les derniers utilisateurs
    api('/api/admin/users?limit=5')
        .then(res => {
            const t = res.success ? res.users : [];
            const container = document.getElementById('adminRecentUsers');
            if (!t || t.length === 0) {
                container.innerHTML = '<div style="padding:8px"><span style="color:var(--muted)">Aucun utilisateur</span></div>';
                return;
            }
            container.innerHTML = t.map(u => `
                <div style="padding:6px 8px;margin:4px 0;border-radius:6px;background:var(--surface-1)">
                    <strong>${esc(u.name)} (${esc(u.role)})</strong> · ${esc(u.phone)}
                    <br><small>${formatDate(u.createdAt)}</small>
                </div>
            `).join('') || '<div style="padding:8px"><span style="color:var(--muted)">Aucun utilisateur</span></div>';
        })
        .catch(() => showToast('Erreur lors du chargement des utilisateurs.', true));
}

function formatDate(str) {
    if (!str) return 'N/A';
    return new Date(str).toLocaleDateString('fr-FR', { year: 'numeric', month: '2-digit', day: '2-digit' });
}

// ---- Suivi live ----
let TRACK = { map:null, marker:null, meMarker:null, watchId:null, interventionId:null, peerId:null };

function stopTracking() {
    if (TRACK.watchId && navigator.geolocation) navigator.geolocation.clearWatch(TRACK.watchId);
    TRACK.watchId = null;
    TRACK.interventionId = null;
    TRACK.peerId = null;
}

async function openTrackingModal(interventionId) {
    const it = (APP.interventions || []).find(i => i.id === interventionId);
    if (!it) return showToast('Intervention introuvable.', true);
    const peerId = (APP.user.id === it.driverId) ? it.mechanicId : it.driverId;
    TRACK.interventionId = interventionId;
    TRACK.peerId = peerId;
    showModal('Suivi en direct', `
        <div id="trackMap" class="tracking-map" style="height:300px;margin:0 0 10px">
            <div class="empty-state"><i class="fas fa-location-crosshairs fa-spin"></i> Chargement carte…</div>
        </div>
        <div id="trackMeta" style="font-size:.82rem;color:var(--muted)">En attente de position…</div>
    `, `
        <button class="btn-ghost" style="flex:1;margin:0" onclick="stopTracking();closeModal()">Fermer</button>
        <button class="btn-primary" style="flex:1;margin:0" onclick="startLiveTracking()"><i class="fas fa-location-arrow"></i> Partager ma position</button>
    `);
    setTimeout(() => initTrackingMap(it), 50);
}

function initTrackingMap(it) {
    const el = document.getElementById('trackMap');
    if (!el || !window.L) { if (el) el.innerHTML = '<div class="empty-state">Carte indisponible.</div>'; return; }
    const lat = Number(it.latitude || (APP.user && APP.user.latitude) || 3.848);
    const lng = Number(it.longitude || (APP.user && APP.user.longitude) || 11.502);
    TRACK.map = L.map(el).setView([lat, lng], 13);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '&copy; OpenStreetMap' }).addTo(TRACK.map);
    if (it.latitude && it.longitude) {
        L.marker([Number(it.latitude), Number(it.longitude)]).addTo(TRACK.map).bindPopup('Lieu de panne').openPopup();
    }
}

function startLiveTracking() {
    if (!navigator.geolocation) return showToast('Géolocalisation indisponible.', true);
    if (TRACK.watchId) return showToast('Partage déjà actif.');
    TRACK.watchId = navigator.geolocation.watchPosition((pos) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        const meta = document.getElementById('trackMeta');
        if (meta) meta.textContent = `Ma position: ${lat.toFixed(5)}, ${lng.toFixed(5)} (±${Math.round(pos.coords.accuracy)}m)`;
        if (TRACK.map && window.L) {
            if (!TRACK.meMarker) TRACK.meMarker = L.marker([lat, lng]).addTo(TRACK.map).bindPopup('Moi');
            else TRACK.meMarker.setLatLng([lat, lng]);
        }
        if (typeof signalSendSafe === 'function' && TRACK.peerId) {
            signalSendSafe({ type:'intervention:track', to: TRACK.peerId, interventionId: TRACK.interventionId, latitude: lat, longitude: lng });
        }
        // aussi persister côté serveur (best effort)
        if (!APP.demo && !APP.guest && APP.token) {
            api('/users/me/location', { method:'PATCH', body:{ latitude: lat, longitude: lng } }).catch(() => {});
        }
    }, () => showToast('Impossible de lire la position.', true), { enableHighAccuracy:true, maximumAge:2000, timeout:10000 });
    showToast('Partage de position activé.');
}

function handleInterventionTrack(msg) {
    if (!msg || (TRACK.interventionId && msg.interventionId && msg.interventionId !== TRACK.interventionId)) {
        // hors modal: simple toast discret
        return;
    }
    const lat = Number(msg.latitude); const lng = Number(msg.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
    const meta = document.getElementById('trackMeta');
    if (meta) meta.textContent = `Position partenaire: ${lat.toFixed(5)}, ${lng.toFixed(5)} · ${new Date(msg.ts || Date.now()).toLocaleTimeString()}`;
    if (TRACK.map && window.L) {
        if (!TRACK.marker) TRACK.marker = L.marker([lat, lng]).addTo(TRACK.map).bindPopup('Partenaire');
        else TRACK.marker.setLatLng([lat, lng]);
        try { TRACK.map.panTo([lat,lng]); } catch (_) {}
    }
}
