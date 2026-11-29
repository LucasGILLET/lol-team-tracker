# Team Tracker LoL

Suivi des scrims et tournois de l'équipe : tableaux de match, stats d'équipe et par joueur, planning des disponibilités.
Le design est repris de `lol-team-tracker-v60.html`. Les données viennent du client LoL via `scripts/scrim_export.py`.

## Architecture

```
Navigateur (React + Vite)  →  /api/*  (Netlify Function : netlify/functions/api.ts → server/app.ts)  →  Postgres (Neon)
```

- **Front** : `src/` (React, TypeScript). Le CSS de la v60 est repris tel quel dans `src/styles/v60.css`.
- **API** : `server/app.ts`, une seule fonction serverless avec un petit routeur. La session passe par un cookie HttpOnly signé (JWT) et les mots de passe sont chiffrés avec bcrypt.
- **Base** : `server/schema.ts`, créée automatiquement au premier appel. En local, sans `DATABASE_URL`, une base Postgres embarquée (PGlite) est stockée dans `.data/`.

### Rôles

| Rôle | Droits |
|---|---|
| Joueur | Tout consulter, modifier **ses** disponibilités |
| Coach | En plus : saisir, importer, modifier et supprimer scrims et tournois, gérer le roster |
| Admin | En plus : inviter des membres, changer les rôles, lier un compte à un joueur, reprendre une sauvegarde v60 |

L'accès se fait sur invitation uniquement : l'admin crée un lien (valable 7 jours, à usage unique) dans **Admin**.

## Développement local

```powershell
npm install
npm run dev
```

Ouvre http://localhost:5173. Au premier lancement, l'app demande de créer le compte admin.
Pour repartir de zéro : arrête le serveur, supprime `.data/pglite`, puis relance.

## Importer des parties

1. Client LoL ouvert : `python scripts/scrim_export.py --all` (crée `exports/summary_*.json`).
2. Optionnel, pendant une partie : `python scripts/live_recorder.py` pour enregistrer les timers d'items (`exports/live_*.json`).
3. Dans l'app, onglet **Importer** : dépose les fichiers, vérifie l'association des joueurs, indique l'adversaire et le regroupement en séries, puis importe.

Renseigne le **Riot ID** de chaque joueur (**+ Saisir → Équipe**) pour que l'association soit automatique.
Une partie déjà importée est refusée, grâce à son identifiant de partie LoL.

## Déploiement (Netlify + Neon)

1. **Neon** : crée un projet sur neon.tech et copie la *connection string* (`postgresql://…`).
2. **GitHub** : pousse ce dossier dans un dépôt (privé de préférence).
3. **Netlify** : *Add new site → Import an existing project →* choisis le dépôt. Les réglages de build sont lus dans `netlify.toml`.
4. Dans Netlify, *Site configuration → Environment variables* :
   - `DATABASE_URL` : la connection string Neon ;
   - `SESSION_SECRET` : une longue chaîne aléatoire (32 caractères minimum).
5. Déploie, ouvre l'URL du site, crée le compte admin, puis invite les joueurs depuis **Admin**.

Pour générer un `SESSION_SECRET` :

```powershell
[Convert]::ToBase64String((1..48 | ForEach-Object { Get-Random -Maximum 256 }))
```
