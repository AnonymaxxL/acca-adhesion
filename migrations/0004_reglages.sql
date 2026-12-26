-- Réglages modifiables depuis l'espace admin, sans toucher au code.
-- Première utilisation : le lien de paiement HelloAsso, qui change à chaque saison.
-- Sans ligne ici, le site utilise la valeur de wrangler.toml (HELLOASSO_URL).
CREATE TABLE reglages (
  cle TEXT PRIMARY KEY,
  valeur TEXT NOT NULL,
  modifie_le TEXT NOT NULL,
  modifie_par TEXT NOT NULL
);
