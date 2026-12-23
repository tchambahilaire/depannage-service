-- Profil mécanicien enrichi (phase long terme : dispatch/confiance)
ALTER TABLE users ADD COLUMN IF NOT EXISTS specialties TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS service_radius_km INTEGER;
ALTER TABLE users ADD COLUMN IF NOT EXISTS bio TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS availability_note VARCHAR(255);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'users_service_radius_km_check'
  ) THEN
    ALTER TABLE users
      ADD CONSTRAINT users_service_radius_km_check
      CHECK (service_radius_km IS NULL OR (service_radius_km >= 1 AND service_radius_km <= 500));
  END IF;
END $$;
