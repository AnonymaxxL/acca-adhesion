-- Registre des demandes d'adhésion (remplace l'onglet « Demandes » du Google Sheets).
CREATE TABLE demandes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  cree_le TEXT NOT NULL,
  prenom TEXT NOT NULL,
  nom TEXT NOT NULL,
  naissance TEXT NOT NULL,
  situation TEXT NOT NULL DEFAULT '',
  situation_autre TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL,
  telephone TEXT NOT NULL,
  adresse TEXT NOT NULL,
  code_postal TEXT NOT NULL,
  ville TEXT NOT NULL,
  motivation TEXT NOT NULL,
  connu TEXT NOT NULL DEFAULT '',
  connu_autre TEXT NOT NULL DEFAULT '',
  participation TEXT NOT NULL DEFAULT '',
  participation_autre TEXT NOT NULL DEFAULT '',
  statuts_acceptes INTEGER NOT NULL,
  droits_civiques INTEGER NOT NULL,
  consentement_donnees INTEGER NOT NULL,
  newsletter INTEGER NOT NULL DEFAULT 0,
  statut TEXT NOT NULL DEFAULT 'En attente'
    CHECK (statut IN ('En attente', 'Accepté', 'Refusé')),
  motif_refus TEXT NOT NULL DEFAULT '',
  mail_confirmation TEXT NOT NULL DEFAULT '',
  mail_secretariat TEXT NOT NULL DEFAULT '',
  decision_notifiee TEXT NOT NULL DEFAULT '',
  decide_le TEXT,
  decide_par TEXT
);

-- Une seule demande en attente ou acceptée par adresse e-mail.
-- Une nouvelle demande reste possible après un refus.
CREATE UNIQUE INDEX demandes_email_active ON demandes (email) WHERE statut <> 'Refusé';
CREATE INDEX demandes_cree_le ON demandes (cree_le);

-- Comptes de l'espace admin (membres du Comité de coordination).
-- mot_de_passe vide : compte invité qui n'a pas encore choisi son mot de passe.
CREATE TABLE admins (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE,
  nom TEXT NOT NULL,
  mot_de_passe TEXT NOT NULL DEFAULT '',
  cree_le TEXT NOT NULL
);

-- Liens à usage unique pour choisir un mot de passe (invitation ou mot de passe oublié).
-- On ne garde que l'empreinte du jeton.
CREATE TABLE jetons (
  jeton TEXT PRIMARY KEY,
  admin_id INTEGER NOT NULL REFERENCES admins (id) ON DELETE CASCADE,
  objet TEXT NOT NULL CHECK (objet IN ('invitation', 'reinitialisation')),
  expire_le TEXT NOT NULL
);

-- Sessions de connexion : on ne garde que l'empreinte du jeton, jamais le jeton.
CREATE TABLE sessions (
  jeton TEXT PRIMARY KEY,
  admin_id INTEGER NOT NULL REFERENCES admins (id) ON DELETE CASCADE,
  expire_le TEXT NOT NULL
);

-- Compteurs anti-abus (envois du formulaire, essais de mot de passe).
-- Effacés au bout d'un jour.
CREATE TABLE tentatives (
  cle TEXT NOT NULL,
  cree_le TEXT NOT NULL
);
CREATE INDEX tentatives_cle ON tentatives (cle, cree_le);
