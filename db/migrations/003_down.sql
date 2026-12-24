-- Down migration: Remove payment system
-- Drop payments table
DROP TABLE IF EXISTS payments CASCADE;

-- Remove payment_status column from interventions
ALTER TABLE interventions DROP COLUMN IF EXISTS payment_status;

-- Remove payment-related statistics (optional - keep if you want, but data will be lost)
-- DROP INDEX IF EXISTS idx_payments_intervention;
-- DROP INDEX IF EXISTS idx_payments_user;
-- DROP INDEX IF EXISTS idx_payments_idempotency;

-- Remove idempotency keys related to payments (optional)
-- DELETE FROM idempotency_keys WHERE route LIKE '%payment%';

-- Comment: This migration removes the complete payment system.
-- Run with: node scripts/migrate.js down 20240101 or directly apply SQL