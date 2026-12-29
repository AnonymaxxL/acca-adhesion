-- Photo facultative sur la carte de membre, ajoutée par l'adhérent.
-- cle_photo : clé secrète du lien envoyé à l'adhérent (après « # »), jamais dans le QR code :
-- quelqu'un qui scanne la carte la voit, mais ne peut pas changer la photo.
ALTER TABLE cartes ADD COLUMN cle_photo TEXT NOT NULL DEFAULT '';
UPDATE cartes SET cle_photo = lower(hex(randomblob(24))) WHERE cle_photo = '';

CREATE TABLE photos (
  carte_numero INTEGER PRIMARY KEY REFERENCES cartes(numero) ON DELETE CASCADE,
  -- JPEG recadré et réduit dans le navigateur (450 × 600 pixels).
  image BLOB NOT NULL,
  maj_le TEXT NOT NULL
);
