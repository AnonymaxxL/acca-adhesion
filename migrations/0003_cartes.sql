-- Cartes de membre numériques : une par adhérent, créée quand l'admin confirme
-- que la cotisation est réglée. La carte n'a pas de date de fin : elle reste valable
-- tant que la demande est acceptée et que la carte n'a pas été désactivée (radiation).
CREATE TABLE cartes (
  -- AUTOINCREMENT : un numéro de membre n'est jamais réutilisé, même après une suppression.
  numero INTEGER PRIMARY KEY AUTOINCREMENT,
  demande_id INTEGER NOT NULL UNIQUE REFERENCES demandes(id) ON DELETE CASCADE,
  -- Lien personnel de la carte (/carte/<jeton>), aussi contenu dans le QR code.
  jeton TEXT NOT NULL UNIQUE,
  cotisation_le TEXT NOT NULL,
  confirmee_par TEXT NOT NULL,
  -- « Envoyé le … », « Simulé le … » ou « Échec : … », comme pour les autres e-mails.
  envoi TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1,
  desactivee_le TEXT
);
