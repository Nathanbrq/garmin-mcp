# garmin-mcp

Connecteur MCP personnel : Claude -> Cloudflare Worker -> Intervals.icu -> Garmin.

## Installation
1. Dépôt GitHub **privé** contenant ces fichiers.
2. Cloudflare > Workers & Pages > Create > Import a repository. Nom du Worker : `garmin-mcp`.
   Commande de déploiement : `npx wrangler deploy`.
3. Worker > Settings > Variables and Secrets, type **Secret** :
   - `INTERVALS_API_KEY`
   - `INTERVALS_ATHLETE_ID`
   - `MCP_PASSWORD` (aléatoire, 20 caractères minimum)
4. Claude > Réglages > Connecteurs > Ajouter un connecteur personnalisé :
   `https://garmin-mcp.<sous-domaine>.workers.dev/mcp`

## Outils
Lecture : profil, activités, bien-être, meilleures allures, calendrier.
Écriture : créer, remplacer, supprimer une séance (catégorie WORKOUT uniquement).

## Sécurité
- Aucun secret dans le code : ils restent chez Cloudflare.
- Seuls claude.ai et claude.com peuvent recevoir un jeton.
- 5 mots de passe faux bloquent l'adresse IP pendant 15 minutes (limite approximative).
- Pour couper l'accès : supprimer la clé API dans Intervals.icu.

## Test local
`npm install && npm test`
