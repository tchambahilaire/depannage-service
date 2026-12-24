const { randomUUID } = require('crypto');

const newId = () => randomUUID();

function mapUser(row) {
    if (!row) return null;
    return {
        id: row.id,
        phone: row.phone,
        email: row.email || null,
        name: row.name,
        role: row.role,
        workshop: row.workshop_name || '',
        basePrice: Number(row.base_price || 0),
        neighborhood: row.neighborhood || '',
        cniNumber: row.cni_number || null,
        profilePhoto: row.profile_photo || null,
        cniPhoto: row.cni_photo || null,
        verified: row.verified === true,
        emailVerified: row.email_verified === true,
        rating: Number(row.rating || 5),
        isAvailable: row.is_available !== false,
        latitude: row.latitude === null || row.latitude === undefined ? null : Number(row.latitude),
        longitude: row.longitude === null || row.longitude === undefined ? null : Number(row.longitude),
        lastLocationAt: row.last_location_at || null,
        lastSeenAt: row.last_seen_at || null,
        totalJobs: Number(row.total_jobs || 0),
        totalMoney: Number(row.total_money || 0),
        specialties: row.specialties || '',
        serviceRadiusKm: row.service_radius_km === null || row.service_radius_km === undefined ? null : Number(row.service_radius_km),
        bio: row.bio || '',
        availabilityNote: row.availability_note || '',
        createdAt: row.created_at || null,
    };
}

function mapMechanic(row) {
    if (!row) return null;
    return {
        id: row.id,
        name: row.name,
        phone: row.phone || null,
        workshop: row.workshop_name || '',
        basePrice: Number(row.base_price || 0),
        neighborhood: row.neighborhood || '',
        rating: Number(row.rating || 5),
        reviewCount: Number(row.review_count || 0),
        totalJobs: Number(row.total_jobs || 0),
        isAvailable: row.is_available !== false,
        verified: row.verified === true,
        latitude: row.latitude === null || row.latitude === undefined ? null : Number(row.latitude),
        longitude: row.longitude === null || row.longitude === undefined ? null : Number(row.longitude),
        lastLocationAt: row.last_location_at || null,
        lastSeenAt: row.last_seen_at || null,
        distanceKm: row.distance_km === null || row.distance_km === undefined ? undefined : Number(row.distance_km),
        etaMinutes: row.eta_minutes === null || row.eta_minutes === undefined ? undefined : Number(row.eta_minutes),
        score: row.score === null || row.score === undefined ? undefined : Number(row.score),
        specialties: row.specialties || '',
        serviceRadiusKm: row.service_radius_km === null || row.service_radius_km === undefined ? null : Number(row.service_radius_km),
        bio: row.bio || '',
        availabilityNote: row.availability_note || '',
    };
}

function mapIntervention(row) {
    if (!row) return null;
    return {
        id: row.id,
        driverId: row.driver_id,
        driverName: row.driver_name || null,
        driverPhone: row.driver_phone || null,
        mechanicId: row.mechanic_id,
        mechanicName: row.mechanic_name || null,
        mechanicPhone: row.mechanic_phone || null,
        status: row.status,
        panneType: row.panne_type,
        description: row.description || '',
        latitude: row.latitude === null || row.latitude === undefined ? null : Number(row.latitude),
        longitude: row.longitude === null || row.longitude === undefined ? null : Number(row.longitude),
        address: row.address || '',
        estimatedPrice: row.estimated_price === null || row.estimated_price === undefined
            ? null
            : Number(row.estimated_price),
        finalPrice: row.final_price === null || row.final_price === undefined
            ? null
            : Number(row.final_price),
        quotedPrice: row.quoted_price === null || row.quoted_price === undefined ? null : Number(row.quoted_price),
        quoteNote: row.quote_note || '',
        quoteStatus: row.quote_status || 'none',
        quotedAt: row.quoted_at || null,
        quotedBy: row.quoted_by || null,
        acceptedAt: row.accepted_at || null,
        enRouteAt: row.en_route_at || null,
        completedAt: row.completed_at || null,
        cancelledAt: row.cancelled_at || null,
        cancelReason: row.cancel_reason || null,
        cancelledBy: row.cancelled_by || null,
        paymentStatus: row.payment_status || 'unpaid',
        createdAt: row.created_at || null,
        updatedAt: row.updated_at || null,
    };
}

function mapReview(row) {
    if (!row) return null;
    return {
        id: row.id,
        interventionId: row.intervention_id || null,
        authorId: row.author_id,
        authorName: row.author_name || null,
        mechanicId: row.mechanic_id,
        mechanicName: row.mechanic_name || null,
        rating: Number(row.rating),
        comment: row.comment || '',
        createdAt: row.created_at || null,
    };
}

function mapMessage(row) {
    if (!row) return null;
    return {
        id: row.id,
        senderId: row.sender_id,
        senderName: row.sender_name || null,
        receiverId: row.receiver_id,
        receiverName: row.receiver_name || null,
        body: row.body,
        readAt: row.read_at || null,
        createdAt: row.created_at || null,
    };
}

function mapPayment(row) {
    if (!row) return null;
    return {
        id: row.id,
        interventionId: row.intervention_id || null,
        userId: row.user_id || null,
        provider: row.provider || 'manual',
        amount: Number(row.amount || 0),
        currency: row.currency || 'XAF',
        status: row.status || 'unpaid',
        reference: row.reference || null,
        idempotencyKey: row.idempotency_key || null,
        checkoutUrl: row.checkout_url || null,
        createdAt: row.created_at || null,
        updatedAt: row.updated_at || null,
        paidAt: row.paid_at || null,
    };
}

module.exports = {
    newId,
    mapUser,
    mapMechanic,
    mapIntervention,
    mapPayment,
    mapReview,
    mapMessage,
};
