-- 003: fonctionnalités avancées (dispatch/timeline, devis, paiements, audit, idempotence, médias)

-- Timeline intervention (SLA / suivi)
ALTER TABLE interventions ADD COLUMN IF NOT EXISTS accepted_at TIMESTAMPTZ;
ALTER TABLE interventions ADD COLUMN IF NOT EXISTS en_route_at TIMESTAMPTZ;
ALTER TABLE interventions ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ;
ALTER TABLE interventions ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ;

-- Devis / tarification
ALTER TABLE interventions ADD COLUMN IF NOT EXISTS quoted_price INTEGER;
ALTER TABLE interventions ADD COLUMN IF NOT EXISTS quote_note TEXT;
ALTER TABLE interventions ADD COLUMN IF NOT EXISTS quote_status VARCHAR(20) NOT NULL DEFAULT 'none'
    CHECK (quote_status IN ('none', 'proposed', 'accepted', 'declined'));
ALTER TABLE interventions ADD COLUMN IF NOT EXISTS quoted_at TIMESTAMPTZ;
ALTER TABLE interventions ADD COLUMN IF NOT EXISTS quoted_by UUID REFERENCES users(id) ON DELETE SET NULL;

-- Paiement
ALTER TABLE interventions ADD COLUMN IF NOT EXISTS payment_status VARCHAR(20) NOT NULL DEFAULT 'unpaid'
    CHECK (payment_status IN ('unpaid', 'pending', 'paid', 'failed', 'refunded'));

CREATE TABLE IF NOT EXISTS payments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    intervention_id UUID NOT NULL REFERENCES interventions(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    provider VARCHAR(40) NOT NULL DEFAULT 'manual',
    amount INTEGER NOT NULL CHECK (amount >= 0),
    currency VARCHAR(10) NOT NULL DEFAULT 'XAF',
    status VARCHAR(20) NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'paid', 'failed', 'cancelled', 'refunded')),
    reference TEXT UNIQUE,
    idempotency_key TEXT,
    checkout_url TEXT,
    raw_payload JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    paid_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_payments_intervention ON payments (intervention_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payments_user ON payments (user_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_payments_idempotency
    ON payments (user_id, idempotency_key) WHERE idempotency_key IS NOT NULL;

-- Journal d'audit
CREATE TABLE IF NOT EXISTS audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    actor_id UUID REFERENCES users(id) ON DELETE SET NULL,
    action VARCHAR(80) NOT NULL,
    entity_type VARCHAR(40) NOT NULL,
    entity_id UUID,
    metadata JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON audit_logs (entity_type, entity_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_actor ON audit_logs (actor_id, created_at DESC);

-- Idempotence générique (création intervention, etc.)
CREATE TABLE IF NOT EXISTS idempotency_keys (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    key TEXT NOT NULL,
    route VARCHAR(120) NOT NULL,
    response_status INTEGER NOT NULL,
    response_body JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (user_id, key, route)
);
CREATE INDEX IF NOT EXISTS idx_idempotency_created ON idempotency_keys (created_at);

-- Médias: support stockage fichier/URL (en plus du data_url historique)
ALTER TABLE intervention_media ADD COLUMN IF NOT EXISTS storage_url TEXT;
ALTER TABLE intervention_media ADD COLUMN IF NOT EXISTS mime_type VARCHAR(100);
ALTER TABLE intervention_media ADD COLUMN IF NOT EXISTS size_bytes INTEGER;
