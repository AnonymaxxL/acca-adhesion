# Formulaire d'adhésion de l'ACCA

Nouvelle version du formulaire, sans Google Apps Script ni Google Sheets :

- **Le formulaire** est le même qu'avant (mêmes étapes, même design, mêmes vérifications).
- **Les demandes** sont enregistrées dans une vraie base de données (Cloudflare D1).
- **L'espace admin** (`/admin/`) remplace le tableau : liste, recherche, boutons Accepter / Refuser, export Excel.
- **Les e-mails** partent par Brevo, depuis l'adresse de l'association, authentifiée par son domaine.
- **L'hébergement** est sur Cloudflare : gratuit, et le site ne se met jamais en veille.

## 1. Tester sur ton PC

Il faut Node.js (déjà installé).

```bash
npm install
npm run db:local
npm run admin:creer -- --email ton.adresse@exemple.fr --nom "Ton Nom"
npm run dev
```

- La 3e commande crée ton compte admin et **affiche ton mot de passe une seule fois** : note-le.
- Ouvre ensuite <http://localhost:8787> pour le formulaire et <http://localhost:8787/admin/> pour l'espace admin.

Sans clé Brevo, **aucun e-mail ne part**. Ils s'affichent dans le terminal, et l'espace admin affiche « Mode test ».

Tests automatiques : `npm test`.

## 2. Envoyer de vrais e-mails (le test anti-spam)

C'est ce test qui dit si les mails arrivent bien dans la boîte de réception.

1. Crée un compte gratuit sur [brevo.com](https://www.brevo.com).
2. Dans Brevo, ajoute le domaine `dorient-c-moukila.com` (rubrique des expéditeurs et domaines), puis clique sur « Authentifier ».
3. Brevo affiche plusieurs enregistrements DNS (code Brevo, DKIM, DMARC). Ajoute-les **tous** dans la zone DNS du domaine chez Hostinger, puis reviens dans Brevo cliquer sur « Vérifier ». La prise en compte peut prendre quelques heures.
4. Ajoute l'expéditeur `contact@dorient-c-moukila.com`.
5. Crée une clé API (rubrique « SMTP & API », onglet « Clés API »).
6. Copie le fichier `.dev.vars.example` sous le nom `.dev.vars` et colles-y la clé. **Ce fichier ne doit jamais être partagé** (il est ignoré par git).
7. Relance `npm run dev`, puis envoie une demande avec tes propres adresses (Gmail, Outlook, Yahoo…).

**Vérifier un mail reçu dans Gmail** : ouvre-le, puis ⋮ > « Afficher l'original ». Les lignes **SPF**, **DKIM** et **DMARC** doivent toutes indiquer `PASS`. Si l'une ne passe pas, il manque un enregistrement DNS.

## 3. Mettre en ligne sur Cloudflare

1. Crée un compte gratuit sur [cloudflare.com](https://dash.cloudflare.com/sign-up), puis connecte-toi depuis le terminal :
   ```bash
   npx wrangler login
   ```
2. Crée la base en ligne :
   ```bash
   npx wrangler d1 create acca-adhesion
   ```
   Copie le `database_id` affiché dans `wrangler.toml`, à la place de `00000000-0000-0000-0000-000000000000`.
3. Prépare la base, enregistre la clé Brevo, puis mets en ligne :
   ```bash
   npm run db:distant
   npx wrangler secret put BREVO_API_KEY
   npm run deploy
   ```
   L'adresse du site s'affiche à la fin, du type `https://acca-adhesion.<ton-compte>.workers.dev`.
4. Crée les comptes admin en ligne (le président, le secrétaire…) :
   ```bash
   npm run admin:creer -- --email president@exemple.fr --nom "Prénom Nom" --en-ligne
   ```
   Chaque personne reçoit son mot de passe de ta part.

**Changer un mot de passe** : relance la même commande pour la même adresse. Un nouveau mot de passe est créé, et les sessions ouvertes de ce compte sont fermées.

## Réglages

Tout se règle dans `wrangler.toml`, rubrique `[vars]`. Après une modification, relance `npm run deploy`.

| Réglage | Rôle |
|---|---|
| `MAIL_FROM` | Adresse d'envoi des e-mails (son domaine doit être authentifié dans Brevo) |
| `MAIL_FROM_NAME` | Nom affiché comme expéditeur |
| `MAIL_SIGNATURE` | Nom en signature des e-mails |
| `SECRETARY_EMAIL` | Reçoit les nouvelles demandes, et reçoit les réponses des candidats |
| `HELLOASSO_URL` | Lien de paiement envoyé quand une demande est acceptée |
| `STATUTES_URL`, `PRIVACY_NOTICE_URL` | Liens des statuts et de la notice. Si l'un des deux est vide, le formulaire reste fermé |

## Quand l'ACCA aura son propre domaine

1. Authentifie le nouveau domaine dans Brevo (comme à l'étape 2).
2. Change `MAIL_FROM` et `SECRETARY_EMAIL` dans `wrangler.toml`, puis relance `npm run deploy`.
3. Si tu veux, rattache aussi le domaine au site dans Cloudflare (Workers > acca-adhesion > Domaines). Le formulaire aura alors une adresse comme `adhesion.acca06.fr`.

## Ce qui change par rapport à Apps Script

- **Le refus** : le motif est demandé au moment de refuser. Il n'y a plus de cas « motif à renseigner ».
- **Les e-mails ratés** : un bouton permet de les renvoyer. La liste les signale par « ⚠ À vérifier ».
- **Deux personnes qui traitent la même demande en même temps** : c'est bloqué, il ne part qu'un seul e-mail.
- **Les doublons** : c'est la base elle-même qui bloque une deuxième demande active pour la même adresse.
- **Contre les robots** : au plus 5 demandes par heure depuis une même connexion. Ça évite que des robots fassent envoyer des accusés de réception à des inconnus, ce qui abîmerait la réputation de l'adresse d'envoi.
- **Les horloges mal réglées** : l'anti-robot mesure la durée de remplissage dans le navigateur. Une horloge d'ordinateur mal réglée ne bloque plus un candidat.
- **La suppression** : une demande peut être supprimée depuis l'espace admin, par exemple pour une demande d'effacement (RGPD).
