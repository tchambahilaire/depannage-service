const nodemailer = require('nodemailer');
const { maskEmail } = require('./logger');

function isMailConfigured() {
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
}

function isLoginMailEnabled() {
  if (process.env.LOGIN_MAIL_ENABLED === 'false') return false;
  return true;
}

function createTransporter() {
  if (!isMailConfigured()) return null;
  const port = Number(process.env.SMTP_PORT || 587);
  return nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure: process.env.SMTP_SECURE === 'true' || port === 465,
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS,
    },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
  });
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function sendLoginConfirmationEmail(toEmail, userName, meta = {}) {
  if (!isLoginMailEnabled()) {
    return { sent: false, reason: 'disabled' };
  }

  const transporter = createTransporter();
  if (!transporter) {
    console.warn('[mailer] SMTP non configuré: email de confirmation de connexion non envoyé.');
    return { sent: false, reason: 'smtp_not_configured' };
  }

  const from = process.env.MAIL_FROM || process.env.SMTP_USER;
  const appName = process.env.APP_NAME || 'Dépannage Service';
  const now = new Date().toLocaleString('fr-FR', { timeZone: 'Africa/Douala' });
  const safeName = escapeHtml(userName || 'utilisateur');
  const ip = meta.ip ? escapeHtml(meta.ip) : null;
  const ua = meta.userAgent ? escapeHtml(meta.userAgent.slice(0, 200)) : null;

  const subject = `Connexion à votre compte ${appName}`;

  const textLines = [
    `Bonjour ${userName || 'utilisateur'},`,
    '',
    `Une connexion à votre compte ${appName} a été détectée.`,
    `Date et heure : ${now} (Afrique/Douala)`,
  ];
  if (ip) textLines.push(`Adresse IP : ${ip}`);
  if (ua) textLines.push(`Appareil/Navigateur : ${ua}`);
  textLines.push('');
  textLines.push("Si vous êtes à l'origine de cette connexion, vous pouvez ignorer cet email.");
  textLines.push("Si ce n'était pas vous, sécurisez immédiatement votre compte en changeant votre mot de passe et en contactant le support.");
  textLines.push('');
  textLines.push(`— ${appName}`);

  const html = `
  <div style="font-family:Arial,sans-serif;line-height:1.6;color:#1f2937;max-width:560px;margin:0 auto;padding:24px">
    <h2 style="margin:0 0 12px">Connexion détectée</h2>
    <p>Bonjour ${safeName},</p>
    <p>Une connexion à votre compte <strong>${escapeHtml(appName)}</strong> a été détectée.</p>
    <table style="border-collapse:collapse;margin:16px 0">
      <tr><td style="padding:4px 12px 4px 0;color:#6b7280">Date et heure</td><td>${escapeHtml(now)} (Afrique/Douala)</td></tr>
      ${ip ? `<tr><td style="padding:4px 12px 4px 0;color:#6b7280">Adresse IP</td><td>${ip}</td></tr>` : ''}
      ${ua ? `<tr><td style="padding:4px 12px 4px 0;color:#6b7280">Appareil</td><td>${ua}</td></tr>` : ''}
    </table>
    <p style="margin-top:16px">Si vous êtes à l'origine de cette connexion, vous pouvez ignorer cet email.</p>
    <p style="color:#b91c1c"><strong>Si ce n'était pas vous</strong>, changez votre mot de passe immédiatement et contactez le support.</p>
    <hr style="border:none;border-top:1px solid #e5e7eb;margin:20px 0">
    <p style="font-size:12px;color:#6b7280;margin:0">Cet email a été envoyé automatiquement par ${escapeHtml(appName)}.</p>
  </div>`;

  const mailOptions = {
    from,
    to: toEmail,
    subject,
    text: textLines.join('\n'),
    html,
  };

  try {
    await transporter.sendMail(mailOptions);
    console.log(`[mailer] Email de confirmation de connexion envoyé à ${maskEmail(toEmail)}`);
    return { sent: true };
  } catch (err) {
    console.error('[mailer] Échec envoi email de confirmation:', err.message);
    return { sent: false, reason: 'send_failed' };
  }
}

async function sendWelcomeEmail(toEmail, userName) {
  const transporter = createTransporter();
  if (!transporter) {
    console.warn('[mailer] SMTP non configuré: email de bienvenue non envoyé.');
    return { sent: false, reason: 'smtp_not_configured' };
  }

  const from = process.env.MAIL_FROM || process.env.SMTP_USER;
  const appName = process.env.APP_NAME || 'Dépannage Service';
  const safeName = escapeHtml(userName || 'utilisateur');
  const subject = `Bienvenue sur ${appName}`;

  const text = `Bonjour ${userName || 'utilisateur'},\n\nVotre compte ${appName} a été créé avec succès.\n\nVous pouvez maintenant vous connecter et utiliser nos services.\n\n— ${appName}`;
  const html = `
  <div style="font-family:Arial,sans-serif;line-height:1.6;color:#1f2937;max-width:560px;margin:0 auto;padding:24px">
    <h2 style="margin:0 0 12px">Bienvenue sur ${escapeHtml(appName)}</h2>
    <p>Bonjour ${safeName},</p>
    <p>Votre compte a été créé avec succès. Vous pouvez maintenant vous connecter et utiliser nos services.</p>
    <hr style="border:none;border-top:1px solid #e5e7eb;margin:20px 0">
    <p style="font-size:12px;color:#6b7280;margin:0">Cet email a été envoyé automatiquement par ${escapeHtml(appName)}.</p>
  </div>`;

  try {
    await transporter.sendMail({ from, to: toEmail, subject, text, html });
    console.log(`[mailer] Email de bienvenue envoyé à ${maskEmail(toEmail)}`);
    return { sent: true };
  } catch (err) {
    console.error('[mailer] Échec envoi email de bienvenue:', err.message);
    return { sent: false, reason: 'send_failed' };
  }
}

async function sendVerificationEmail(toEmail, userName, verifyToken) {
  const transporter = createTransporter();
  const appUrl = (process.env.APP_URL || 'http://localhost:5000').replace(/\/$/, '');
  const verifyUrl = `${appUrl}/?verifyEmailToken=${encodeURIComponent(verifyToken)}`;
  if (!transporter) {
    if (process.env.NODE_ENV === 'production') {
      console.warn('[mailer] SMTP non configuré: email de vérification non envoyé.');
      return { sent: false, reason: 'smtp_not_configured' };
    }
    console.warn('[mailer] SMTP non configuré (dev): email de vérification non envoyé.');
    console.info(`[mailer][DEV] Lien de vérification pour ${maskEmail(toEmail)} : ${verifyUrl}`);
    console.info(`[mailer][DEV] Token de vérification : ${verifyToken}`);
    return { sent: false, reason: 'logged_to_console' };
  }
  const from = process.env.MAIL_FROM || process.env.SMTP_USER;
  const appName = process.env.APP_NAME || 'Dépannage Service';
  const safeName = escapeHtml(userName || 'utilisateur');
  const subject = `Vérifiez votre email - ${appName}`;
  const text = `Bonjour ${userName || 'utilisateur'},\n\nVeuillez vérifier votre adresse email pour ${appName}.\n\nToken: ${verifyToken}\nLien: ${verifyUrl}\n\nCe lien expire dans 24 heures.\n\n— ${appName}`;
  const html = `
  <div style="font-family:Arial,sans-serif;line-height:1.6;color:#1f2937;max-width:560px;margin:0 auto;padding:24px">
    <h2 style="margin:0 0 12px">Vérification de l'email</h2>
    <p>Bonjour ${safeName},</p>
    <p>Veuillez confirmer votre adresse email pour <strong>${escapeHtml(appName)}</strong>.</p>
    <p style="padding:12px;background:#f3f4f6;border-radius:8px;word-break:break-all"><code>${escapeHtml(verifyToken)}</code></p>
    <p><a href="${escapeHtml(verifyUrl)}">Vérifier mon email</a></p>
    <p style="color:#6b7280">Ce lien expire dans 24 heures.</p>
  </div>`;
  try {
    await transporter.sendMail({ from, to: toEmail, subject, text, html });
    console.log(`[mailer] Email de vérification envoyé à ${maskEmail(toEmail)}`);
    return { sent: true };
  } catch (err) {
    console.error('[mailer] Échec envoi email de vérification:', err.message);
    return { sent: false, reason: 'send_failed' };
  }
}

async function sendPasswordResetEmail(toEmail, userName, resetToken) {
  const transporter = createTransporter();
  const appUrl = (process.env.APP_URL || 'http://localhost:5000').replace(/\/$/, '');
  const resetUrl = `${appUrl}/?resetToken=${encodeURIComponent(resetToken)}`;
  if (!transporter) {
    if (process.env.NODE_ENV === 'production') {
      console.warn('[mailer] SMTP non configuré: email de réinitialisation non envoyé.');
      return { sent: false, reason: 'smtp_not_configured' };
    }
    console.warn('[mailer] SMTP non configuré (dev): email de réinitialisation non envoyé.');
    console.info(`[mailer][DEV] Lien de réinitialisation pour ${maskEmail(toEmail)} : ${resetUrl}`);
    console.info(`[mailer][DEV] Token de réinitialisation : ${resetToken}`);
    return { sent: false, reason: 'logged_to_console' };
  }

  const from = process.env.MAIL_FROM || process.env.SMTP_USER;
  const appName = process.env.APP_NAME || 'Dépannage Service';
  const safeName = escapeHtml(userName || 'utilisateur');
  const subject = `Réinitialisation de votre mot de passe ${appName}`;

  const text = `Bonjour ${userName || 'utilisateur'},\n\nVous avez demandé la réinitialisation de votre mot de passe ${appName}.\n\nToken de réinitialisation : ${resetToken}\nLien : ${resetUrl}\n\nCe lien/token expire dans 1 heure. Si vous n'êtes pas à l'origine de cette demande, ignorez cet email.\n\n— ${appName}`;
  const html = `
  <div style="font-family:Arial,sans-serif;line-height:1.6;color:#1f2937;max-width:560px;margin:0 auto;padding:24px">
    <h2 style="margin:0 0 12px">Réinitialisation du mot de passe</h2>
    <p>Bonjour ${safeName},</p>
    <p>Vous avez demandé la réinitialisation de votre mot de passe <strong>${escapeHtml(appName)}</strong>.</p>
    <p>Utilisez ce token dans l'application :</p>
    <p style="padding:12px;background:#f3f4f6;border-radius:8px;word-break:break-all"><code>${escapeHtml(resetToken)}</code></p>
    <p><a href="${escapeHtml(resetUrl)}">Ouvrir la page de réinitialisation</a></p>
    <p style="color:#6b7280">Ce token expire dans 1 heure. Si vous n'êtes pas à l'origine de cette demande, ignorez cet email.</p>
    <hr style="border:none;border-top:1px solid #e5e7eb;margin:20px 0">
    <p style="font-size:12px;color:#6b7280;margin:0">Cet email a été envoyé automatiquement par ${escapeHtml(appName)}.</p>
  </div>`;

  try {
    await transporter.sendMail({ from, to: toEmail, subject, text, html });
    console.log(`[mailer] Email de réinitialisation envoyé à ${maskEmail(toEmail)}`);
    return { sent: true };
  } catch (err) {
    console.error('[mailer] Échec envoi email de réinitialisation:', err.message);
    return { sent: false, reason: 'send_failed' };
  }
}

const INTERVENTION_EVENTS = {
  created: {
    subject: 'Demande d’intervention enregistrée',
    intro: (d) => 'Votre demande d’intervention a bien été enregistrée. Nous recherchons un mécanicien vérifié disponible.',
  },
  accepted: {
    subject: 'Un mécanicien a accepté votre intervention',
    intro: (d) => d.mechanicName
      ? `Bonne nouvelle : ${d.mechanicName} a accepté votre intervention et va prendre le relais.`
      : 'Bonne nouvelle : un mécanicien a accepté votre intervention et va prendre le relais.',
  },
  en_route: {
    subject: 'Votre mécanicien est en route',
    intro: () => 'Votre mécanicien est en route vers le lieu de l’intervention. Merci de rester joignable.',
  },
  completed: {
    subject: 'Intervention terminée',
    intro: () => 'Votre intervention est terminée. Merci d’avoir utilisé Dépannage Service — pensez à laisser un avis sur votre mécanicien.',
  },
  cancelled: {
    subject: 'Intervention annulée',
    intro: (d) => d.recipientRole === 'mechanic'
      ? 'L’intervention qui vous était assignée a été annulée. Vous ne devez plus vous déplacer pour cette demande.'
      : 'L’intervention a été annulée. Si vous avez encore besoin d’aide, vous pouvez créer une nouvelle demande.',
  },
};

function formatInterventionRows(details) {
  const rows = [];
  if (details.panneType) rows.push(['Type de panne', String(details.panneType)]);
  if (details.address) rows.push(['Adresse', String(details.address)]);
  if (details.estimatedPrice !== null && details.estimatedPrice !== undefined) {
    rows.push(['Prix estimé', `${Number(details.estimatedPrice).toLocaleString('fr-FR')} FCFA`]);
  }
  if (details.createdAt) {
    const date = new Date(details.createdAt);
    if (!Number.isNaN(date.getTime())) {
      rows.push(['Créée le', date.toLocaleString('fr-FR', { timeZone: 'Africa/Douala' })]);
    }
  }
  return rows;
}

async function sendInterventionNotificationEmail(toEmail, userName, details = {}) {
  const transporter = createTransporter();
  if (!transporter) {
    console.warn('[mailer] SMTP non configuré: email d’intervention non envoyé.');
    return { sent: false, reason: 'smtp_not_configured' };
  }

  const from = process.env.MAIL_FROM || process.env.SMTP_USER;
  const appName = process.env.APP_NAME || 'Dépannage Service';
  const safeName = escapeHtml(userName || 'utilisateur');
  const event = INTERVENTION_EVENTS[details.event] || INTERVENTION_EVENTS.created;
  const subject = `${event.subject} — ${appName}`;
  const intro = event.intro(details);
  const rows = formatInterventionRows(details);

  const textLines = [
    `Bonjour ${userName || 'utilisateur'},`,
    '',
    intro,
    '',
    ...rows.map(([label, value]) => `${label} : ${value}`),
    '',
    `— ${appName}`,
  ];

  const htmlRows = rows
    .map(([label, value]) => `<tr><td style="padding:4px 12px 4px 0;color:#6b7280">${escapeHtml(label)}</td><td>${escapeHtml(value)}</td></tr>`)
    .join('');

  const html = `
  <div style="font-family:Arial,sans-serif;line-height:1.6;color:#1f2937;max-width:560px;margin:0 auto;padding:24px">
    <h2 style="margin:0 0 12px">${escapeHtml(event.subject)}</h2>
    <p>Bonjour ${safeName},</p>
    <p>${escapeHtml(intro)}</p>
    ${htmlRows ? `<table style="border-collapse:collapse;margin:16px 0">${htmlRows}</table>` : ''}
    <hr style="border:none;border-top:1px solid #e5e7eb;margin:20px 0">
    <p style="font-size:12px;color:#6b7280;margin:0">Cet email a été envoyé automatiquement par ${escapeHtml(appName)}.</p>
  </div>`;

  try {
    await transporter.sendMail({ from, to: toEmail, subject, text: textLines.join('\n'), html });
    console.log(`[mailer] Email d’intervention (${details.event || 'created'}) envoyé à ${maskEmail(toEmail)}`);
    return { sent: true };
  } catch (err) {
    console.error('[mailer] Échec envoi email d’intervention:', err.message);
    return { sent: false, reason: 'send_failed' };
  }
}

async function sendMechanicValidationEmail(toEmail, userName, validated) {
  const transporter = createTransporter();
  if (!transporter) {
    console.warn('[mailer] SMTP non configuré: email de validation mécanicien non envoyé.');
    return { sent: false, reason: 'smtp_not_configured' };
  }

  const from = process.env.MAIL_FROM || process.env.SMTP_USER;
  const appName = process.env.APP_NAME || 'Dépannage Service';
  const safeName = escapeHtml(userName || 'utilisateur');
  const subject = validated
    ? `Votre compte mécanicien a été validé — ${appName}`
    : `Validation de votre compte mécanicien retirée — ${appName}`;
  const intro = validated
    ? 'Votre compte mécanicien a été validé par notre équipe. Vous pouvez maintenant recevoir et accepter des interventions.'
    : 'La validation de votre compte mécanicien a été retirée par notre équipe. Vous ne pouvez plus recevoir d’interventions pour le moment. Contactez le support si vous pensez qu’il s’agit d’une erreur.';

  const text = `Bonjour ${userName || 'utilisateur'},\n\n${intro}\n\n— ${appName}`;
  const html = `
  <div style="font-family:Arial,sans-serif;line-height:1.6;color:#1f2937;max-width:560px;margin:0 auto;padding:24px">
    <h2 style="margin:0 0 12px">${validated ? 'Compte mécanicien validé' : 'Validation retirée'}</h2>
    <p>Bonjour ${safeName},</p>
    <p>${escapeHtml(intro)}</p>
    <hr style="border:none;border-top:1px solid #e5e7eb;margin:20px 0">
    <p style="font-size:12px;color:#6b7280;margin:0">Cet email a été envoyé automatiquement par ${escapeHtml(appName)}.</p>
  </div>`;

  try {
    await transporter.sendMail({ from, to: toEmail, subject, text, html });
    console.log(`[mailer] Email de validation mécanicien (${validated ? 'validé' : 'retiré'}) envoyé à ${maskEmail(toEmail)}`);
    return { sent: true };
  } catch (err) {
    console.error('[mailer] Échec envoi email de validation mécanicien:', err.message);
    return { sent: false, reason: 'send_failed' };
  }
}

module.exports = {
  sendLoginConfirmationEmail,
  sendWelcomeEmail,
  sendPasswordResetEmail,
  sendVerificationEmail,
  sendInterventionNotificationEmail,
  sendMechanicValidationEmail,
  isMailConfigured,
  isLoginMailEnabled,
};
