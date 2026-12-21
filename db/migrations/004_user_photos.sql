-- Photos profil / CNI pour les comptes chauffeurs et mécaniciens
ALTER TABLE users ADD COLUMN IF NOT EXISTS profile_photo TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS cni_photo TEXT;
