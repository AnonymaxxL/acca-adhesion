-- État des services extérieurs (aujourd'hui : Brevo), affiché en alerte dans l'espace admin.
-- ok = 1 : tout va bien ; ok = 0 : les e-mails ne partent plus, message explique quoi faire.
CREATE TABLE etat_services (
  nom TEXT PRIMARY KEY,
  ok INTEGER NOT NULL,
  message TEXT NOT NULL DEFAULT '',
  verifie_le TEXT NOT NULL
);
