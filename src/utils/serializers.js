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

module.exports = {
    newId,
    mapUser,
    mapMechanic,
    mapIntervention,
    mapReview,
    mapMessage,
};
