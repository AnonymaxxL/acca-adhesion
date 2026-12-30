# Formulaire d'adhésion de l'ACCA

**En ligne** : <https://acca-adhesion.acca-adhesion.workers.dev> (formulaire) et <https://acca-adhesion.acca-adhesion.workers.dev/admin/> (espace admin).

Nouvelle version du formulaire, sans Google Apps Script ni Google Sheets :

- **Le formulaire** est le même qu'avant (mêmes étapes, même design, mêmes vérifications).
- **Les demandes** sont enregistrées dans une vraie base de données (Cloudflare D1, stockée dans l'Union européenne).
- **L'espace admin** (`/admin/`) remplace le tableau : liste, recherche, boutons Accepter / Refuser, export Excel, gestion de l'équipe.
- **Les e-mails** partent par Brevo, depuis l'adresse de l'association.
- **L'hébergement** est sur Cloudflare : gratuit, et le site ne se met jamais en veille.

## Une seule adresse partout : contact.acca01@gmail.com

Cette adresse sert à tout :

- elle envoie les e-mails (accusé de réception, décision, invitations, mots de passe) ;
- elle reçoit les réponses des candidats ;
- elle reçoit l'avis de chaque nouvelle demande ;
- c'est le contact affiché sur le formulaire, la page fermée, la politique de confidentialité et les mentions légales.

Elle n'est écrite qu'à un seul endroit : `ACCA_EMAIL` dans `wrangler.toml`. Les pages la reçoivent automatiquement. Pour la changer un jour, il suffit de modifier cette ligne puis de remettre en ligne.

## 1. Tester sur ton PC

Il faut Node.js (déjà installé).

> Sous Windows, si le terminal PowerShell affiche « l'exécution de scripts est désactivée », écris `npm.cmd` au lieu de `npm` et `npx.cmd` au lieu de `npx`. Ou bien autorise les scripts une fois pour toutes : `Set-ExecutionPolicy -Scope CurrentUser -ExecutionPolicy RemoteSigned`.

```bash
npm install
npm run db:local
npm run admin:creer -- --email ton.adresse@exemple.fr --nom "Ton Nom"
npm run dev
```

- La 3e commande crée ton compte admin et **affiche ton mot de passe une seule fois** : note-le. Tu pourras le changer ensuite dans l'espace admin (« Mon mot de passe »).
- Ouvre ensuite <http://localhost:8787> pour le formulaire et <http://localhost:8787/admin/> pour l'espace admin.

Sans clé Brevo, **aucun e-mail ne part**. Ils s'affichent dans le terminal (avec les liens d'invitation et de mot de passe), et l'espace admin affiche « Mode test ».

Tests automatiques : `npm test`.

## 2. Envoyer de vrais e-mails avec Brevo

C'est le même principe que pour Joxial : une adresse Gmail comme expéditeur, sans nom de domaine, donc **aucun réglage DNS**.

1. Crée un compte gratuit sur [brevo.com](https://www.brevo.com), de préférence avec `contact.acca01@gmail.com` : le compte appartiendra ainsi à l'association.
2. Dans Brevo, va dans la rubrique des **expéditeurs** et ajoute :
   - nom : `Association Congolaise de la Côte d’Azur (ACCA)` ;
   - adresse : `contact.acca01@gmail.com`.
   Brevo envoie un code ou un lien de confirmation dans la boîte Gmail : valide-le.
3. Crée une clé API (rubrique « SMTP & API », onglet « Clés API ») : choisis « Restricted », donne seulement **Transactional email : All**, et pas d'expiration.
4. Copie le fichier `.dev.vars.example` sous le nom `.dev.vars` et colles-y la clé. **Ce fichier ne doit jamais être partagé** (il est ignoré par git).
5. Relance `npm run dev`, puis envoie des demandes avec des adresses de test chez **Gmail, Outlook et Yahoo**.

**Ce qu'il faut regarder** : dans quel dossier arrive chaque e-mail (boîte de réception ou courrier indésirable). C'est ce test qui compte.

Si un e-mail arrive dans les indésirables, clique sur « Non spam » et ajoute `contact.acca01@gmail.com` aux contacts : les suivants arriveront mieux. La page de succès du formulaire conseille d'ailleurs aux candidats d'ajouter l'adresse à leurs contacts.

## 3. Mettre en ligne sur Cloudflare

1. Crée un compte gratuit sur [cloudflare.com](https://dash.cloudflare.com/sign-up), puis connecte-toi depuis le terminal :
   ```bash
   npx wrangler login
   ```
2. Crée la base en ligne, **dans l'Union européenne** (c'est ce que dit la politique de confidentialité) :
   ```bash
   npx wrangler d1 create acca-adhesion --jurisdiction eu
   ```
   Copie le `database_id` affiché dans `wrangler.toml`, à la place de `00000000-0000-0000-0000-000000000000`.
3. Prépare la base, enregistre la clé Brevo, puis mets en ligne :
   ```bash
   npm run db:distant
   npx wrangler secret put BREVO_API_KEY
   npm run deploy
   ```
   L'adresse du site s'affiche à la fin, du type `https://acca-adhesion.<ton-compte>.workers.dev`.
4. Crée **le premier compte admin** en ligne (le tien, ou celui du secrétaire) :
   ```bash
   npm run admin:creer -- --email secretaire@exemple.fr --nom "Prénom Nom" --en-ligne
   ```
   Les autres membres du Comité s'ajoutent ensuite depuis l'espace admin, bouton « Équipe ». Plus besoin du terminal.
5. Dans Brevo, Settings > Security : désactive le blocage des adresses IP inconnues (les serveurs de Cloudflare changent d'adresse).
6. Envoie une demande de test avec ta propre adresse et vérifie que l'accusé de réception arrive.

**Passer la main** : celui qui a créé le premier compte invite le président avec « Équipe ». Le président reçoit un lien et choisit lui-même son mot de passe. Une fois connecté, il peut retirer le compte de celui qui l'a invité (personne ne peut retirer son propre compte : il reste donc toujours au moins un admin). À chaque nouvelle saison, il colle lui-même le lien de la nouvelle campagne HelloAsso dans « Lien de paiement ».

## 4. L'espace admin

- **Demandes** : onglets En attente / Acceptées / Refusées, recherche, détail d'une demande, Accepter, Refuser (le motif est demandé), Remettre en attente, renvoyer un e-mail raté, supprimer une demande, export Excel.
- **Équipe** : inviter une personne (nom + adresse). Elle reçoit un e-mail avec un lien pour choisir son mot de passe, valable 3 jours. Le lien s'affiche aussi à l'écran, avec un bouton « Copier » : si l'e-mail n'arrive pas, tu peux le lui envoyer par WhatsApp ou SMS. On peut aussi renvoyer une invitation, envoyer un lien de nouveau mot de passe, ou retirer l'accès de quelqu'un.
- **Lien de paiement** : le lien HelloAsso envoyé aux candidats acceptés. La campagne d'adhésion HelloAsso change à chaque saison : dès que la nouvelle est ouverte, on colle son adresse ici, sans toucher au code. Le site vérifie que c'est bien une campagne d'adhésion de l'ACCA sur HelloAsso et ajoute `/widget` à la fin, pour que le lien ouvre directement le choix de la formule. La fenêtre indique qui a changé le lien et quand.
- **Mon mot de passe** : chacun change son propre mot de passe. Les autres appareils connectés sont alors déconnectés.
- **Mot de passe oublié ?** (sur l'écran de connexion) : un lien valable 1 heure est envoyé par e-mail. Il ne sert qu'une fois.

### La carte de membre

1. Quand une demande est acceptée, le candidat reçoit le lien HelloAsso pour payer sa cotisation, avec un guide en 5 étapes. Le guide insiste sur le récapitulatif HelloAsso : une « contribution à HelloAsso » y est ajoutée par défaut, et le candidat peut la mettre à 0 € avec « Modifier », puis « Autre montant ». Le texte du guide se trouve dans `src/emails.js` (`PAYMENT_STEPS`).
2. Quand HelloAsso prévient que le paiement est reçu, l'admin clique sur **« Envoyer la carte »** (dans la liste, sous « Accepté ») ou sur **« Cotisation reçue : envoyer la carte »** (dans la fiche). Il confirme que la cotisation est réglée.
3. Le membre reçoit un e-mail avec sa carte **en pièce jointe** : un PDF au format carte bancaire (85,6 × 54 mm, pas de page A4), avec son nom, son **numéro de membre** (ACCA-0001, ACCA-0002…), sa date d'adhésion, le QR code et sa photo s'il en a mis une. Le PDF est écrit par `src/carte-pdf.js`, sans bibliothèque ; le logo qu'il contient vient de `src/logo-pdf.js`, à refaire avec `node scripts/logo-pdf.mjs` si le logo change.
4. Le **QR code** ouvre la page de la carte sur le site de l'ACCA, qui indique en direct **« Membre de l'ACCA »** ou **« Carte non valide »**. Une capture d'écran trafiquée ne trompe donc personne. Cette mention n'apparaît qu'à celui qui scanne : sur le lien du membre, la page montre seulement la carte.
5. **Photo facultative** : le bouton « Ajouter ma photo » de l'e-mail ouvre la page de la carte avec un lien qui se termine par `#cle=…`. Avec ce lien, le membre voit un cadre « + Photo » sur sa carte et peut ajouter, changer ou retirer sa photo (recadrée et réduite dans le navigateur, 450 × 600, gardée dans la base), puis **« Télécharger »** sa carte à jour en PDF. Le QR code ne contient pas cette clé : quelqu'un qui scanne la carte voit la photo, mais ne peut ni la changer ni télécharger la carte. « Voir la carte » et « Copier le lien de la carte » (espace admin) donnent le lien avec la clé : l'admin peut ainsi mettre la photo pour un membre qui la lui envoie. Sans photo, la carte s'affiche simplement sans cadre.

La carte n'a pas de date de fin : elle reste valable tant que la personne est membre.

- **Radiation** (par exemple 6 mois de cotisation impayée, article 6 des statuts) : dans la fiche, **« Désactiver la carte »**. La carte affiche alors « Carte non valide ». « Réactiver la carte » la rend de nouveau valable.
- **Membre qui a perdu son e-mail** : « Renvoyer la carte » (même numéro, même lien, PDF à jour avec la photo), ou « Copier le lien de la carte » pour l'envoyer par WhatsApp.
- Une demande remise en attente rend aussi la carte non valide. Une demande supprimée supprime sa carte. Un numéro de membre n'est jamais réutilisé.
- L'export Excel indique pour chacun le numéro de membre, la date de cotisation et l'état de la carte.

Les mots de passe font au moins 10 caractères. Après 5 essais ratés, la connexion est bloquée 15 minutes pour ce compte.

## 5. Entretien automatique

Chaque nuit (vers 4 h ou 5 h, heure de Paris), le site fait le ménage tout seul :

- les demandes **refusées depuis plus d'un an** sont supprimées (comme annoncé dans la politique de confidentialité) ;
- les sessions et liens expirés sont effacés ;
- les traces anti-robots de plus de 24 heures sont effacées ;
- Brevo est interrogé (simple lecture, aucun e-mail envoyé) pour vérifier que la clé fonctionne toujours.

Les demandes acceptées et en attente ne sont jamais supprimées automatiquement.

## Si les e-mails ne partent plus

Si Brevo refuse la clé (supprimée, expirée) ou bloque le site, **un bandeau rouge s'affiche en haut de l'espace admin**. Il apparaît après la vérification de nuit, ou dès le premier envoi refusé. Les demandes, elles, continuent d'être enregistrées.

- **« Brevo bloque les envois du site… adresses IP »** : dans Brevo, Settings > Security, désactive le blocage des adresses IP inconnues. Les serveurs de Cloudflare changent d'adresse, ils ne peuvent pas être autorisés un par un.
- **« Brevo refuse la clé API »** : crée une nouvelle clé dans Brevo (comme à l'étape 2), puis enregistre-la en ligne :
  ```bash
  npx wrangler secret put BREVO_API_KEY
  ```
  Colle la clé quand c'est demandé. Pense aussi à la mettre dans `.dev.vars` sur ton PC.
- **« La clé Brevo n'a pas le droit… »** : dans Brevo, donne à la clé la permission « Transactional email : All ».

Ensuite, clique sur **« Vérifier maintenant »** dans le bandeau : il disparaît si tout est réglé. Ouvre enfin les demandes marquées « ⚠ À vérifier » et clique sur « Renvoyer ».

## Les pages du site

| Adresse | Contenu |
|---|---|
| `/` | Le formulaire |
| `/confidentialite` | La politique de confidentialité |
| `/mentions-legales` | Les mentions légales |
| `/statuts.pdf` | Les statuts de l'ACCA |
| `/admin/` | L'espace admin |
| `/carte/<lien personnel>` | La carte de membre d'un adhérent (lien envoyé par e-mail, aussi dans le QR code) ; `/photo` à la suite : sa photo ; `/pdf` : la carte en PDF (carte valide seulement) |

## Réglages

Tout se règle dans `wrangler.toml`, rubrique `[vars]`. Après une modification, relance `npm run deploy`.

| Réglage | Rôle |
|---|---|
| `ACCA_EMAIL` | L'adresse unique de l'association (voir plus haut). Elle doit être validée comme expéditeur dans Brevo |
| `MAIL_FROM_NAME` | Nom affiché comme expéditeur des e-mails |
| `MAIL_SIGNATURE` | Signature des e-mails (« Le secrétariat de l'ACCA ») |
| `HELLOASSO_URL` | Lien de paiement de départ. Dès qu'un admin enregistre un lien dans l'espace admin (« Lien de paiement »), c'est ce dernier qui est envoyé : à chaque nouvelle saison, change le lien là-bas plutôt qu'ici. Il sert aussi à vérifier qu'un lien collé est bien celui de l'ACCA (même association sur HelloAsso) |
| `STATUTES_URL`, `PRIVACY_NOTICE_URL` | Liens des statuts et de la politique de confidentialité. Si l'un des deux est vide, le formulaire reste fermé |

La clé Brevo n'est **jamais** dans `wrangler.toml` : elle est dans `.dev.vars` sur ton PC, et dans les secrets Cloudflare en ligne.

## Quand l'ACCA aura son propre domaine

1. Dans Brevo, ajoute le domaine et clique sur « Authentifier ». Ajoute dans la zone DNS du domaine **tous** les enregistrements que Brevo affiche, puis reviens cliquer sur « Vérifier ».
2. Ajoute la nouvelle adresse comme expéditeur dans Brevo.
3. Change `ACCA_EMAIL` dans `wrangler.toml`, puis relance `npm run deploy`. Tout le site suit.
4. Si tu veux, rattache aussi le domaine au site dans Cloudflare (Workers > acca-adhesion > Domaines).

## Ce qui change par rapport à Apps Script

- **Une seule adresse** pour tout, au lieu d'un alias Gmail d'envoi et d'une adresse de secrétariat séparée.
- **Des comptes personnels** pour chaque membre du Comité, au lieu d'un Google Sheets partagé.
- **Le refus** : le motif est demandé au moment de refuser. Il n'y a plus de cas « motif à renseigner ».
- **Les e-mails ratés** : un bouton permet de les renvoyer. La liste les signale par « ⚠ À vérifier ».
- **Deux personnes qui traitent la même demande en même temps** : c'est bloqué, il ne part qu'un seul e-mail.
- **Les doublons** : c'est la base elle-même qui bloque une deuxième demande active pour la même adresse.
- **Contre les robots** : au plus 5 demandes par heure depuis une même connexion. Ça évite que des robots fassent envoyer des accusés de réception à des inconnus, ce qui abîmerait la réputation de l'adresse d'envoi.
- **Les horloges mal réglées** : l'anti-robot mesure la durée de remplissage dans le navigateur. Une horloge d'ordinateur mal réglée ne bloque plus un candidat.
- **La suppression** : une demande peut être supprimée depuis l'espace admin, par exemple pour une demande d'effacement (RGPD). Les refus de plus d'un an partent tout seuls.
- **Les statuts, la politique de confidentialité et les mentions légales** sont hébergés sur le site, avec un pied de page sur chaque page.
