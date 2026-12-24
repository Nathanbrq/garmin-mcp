# garmin-mcp

[English](README.md) | **Français**

Connecteur MCP personnel pour parler de son entraînement avec Claude.

`Claude -> votre Cloudflare Worker -> Intervals.icu -> Garmin / MyWhoosh`

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/Nathanbrq/garmin-mcp)

Chacun déploie **sa propre copie**, avec ses propres clés. Aucune donnée ne passe par l'auteur.

## Ce que ça fait
- Lecture : profil, activités et leurs intervalles, bien-être (sommeil, VFC, charge), meilleures allures et puissances, calendrier.
- Écriture : créer, remplacer, supprimer une séance (course à pied, vélo, natation, musculation) ou une course (priorité A, B, C, triathlon compris).

## Prérequis
- Un compte [Intervals.icu](https://intervals.icu), relié à Garmin Connect (dans Settings, activer
  l'import des activités et du bien-être, et cocher **Upload planned workouts**).
- Des comptes Cloudflare et GitHub (ou GitLab).
- Un compte Claude permettant d'ajouter un connecteur personnalisé.

## Installation
1. Dans Intervals.icu, Settings > **Developer Settings** : notez la clé API et l'identifiant athlète.
2. Cliquez sur le bouton **Deploy to Cloudflare** et remplissez :
   | Secret | Valeur |
   |---|---|
   | `INTERVALS_API_KEY` | votre clé API |
   | `INTERVALS_ATHLETE_ID` | votre identifiant athlète |
   | `MCP_PASSWORD` | un mot de passe aléatoire que vous inventez (20 caractères minimum) |
3. Laissez **Cloudflare Access désactivé** (il bloquerait Claude).
4. Dans Claude : Réglages > Connecteurs > Ajouter un connecteur personnalisé :
   `https://<nom-du-worker>.<sous-domaine>.workers.dev/mcp` (OAuth, client enregistré automatiquement).
5. Cliquez sur **Connect** et saisissez `MCP_PASSWORD`.

**MyWhoosh** : connectez-le à Intervals.icu ; les séances vélo apparaissent dans son calendrier.

## Sécurité
- Aucun secret dans le code : ils restent chez Cloudflare. Ne commitez jamais `.dev.vars`.
- Seuls `claude.ai` et `claude.com` peuvent recevoir un jeton.
- 5 mots de passe faux bloquent l'adresse IP pendant 15 minutes (limite approximative).
- La clé API donne accès à tout votre compte Intervals.icu. Pour couper l'accès, régénérez-la.

## Exemples de prompts : briefing du matin
Dans Claude, demandez de créer une tâche planifiée (par exemple chaque jour à 7h30, heure de Paris) et collez ceci.
Remplacez les parties entre [crochets]. Le connecteur doit être activé pour la tâche.

```text
Tu es mon coach [triathlon]. Envoie-moi mon récap du matin, court et lisible sur téléphone.

Source : mon connecteur Garmin (Intervals.icu). S'il est indisponible ou en erreur, dis-le et n'invente aucune donnée.

Lis les valeurs à jour à chaque fois, sans rien supposer : poids (dernière pesée du bien-être, sinon profil), FTP
(profil), niveau à pied (meilleures allures des 90 derniers jours), courses et objectifs (calendrier sur 12 mois),
bien-être des 14 derniers jours, activités des 7 derniers jours, séances d'hier à J+2.

Mon objectif de sommeil : au moins [7] h. Mes contraintes : [ex. pas de course le midi certaines semaines].

1. État : sommeil de la nuit, VFC et FC au repos comparées à ma médiane sur 14 jours, forme (ctl), fatigue (atl).
   Verdict en une ligne : vert, orange ou rouge. Si la nuit n'est pas remontée, dis-le. Ignore les valeurs aberrantes.
2. Hier : prévu contre réalisé.
3. Séance(s) du jour avec les cibles, ou dis qu'il n'y en a pas.
4. Si sommeil < 6 h, VFC nettement sous la médiane, FC au repos +5 bpm ou fatigue très au-dessus de la forme,
   propose une version allégée. NE MODIFIE JAMAIS le calendrier sans mon accord.
5. Nutrition et hydratation du jour selon les séances.
6. UNIQUEMENT LE DIMANCHE : bilan de la semaine (volume et charge par sport, prévu contre réalisé, sommeil moyen,
   évolution de la fatigue) et propositions pour la suivante, à valider avant toute modification.

Termine en me demandant si j'ai une douleur ou une gêne. Ce ne sont pas des avis médicaux.
```

Les questions ponctuelles marchent aussi : « Quel est mon état de fatigue ? », « Quel chrono puis-je viser sur ma
prochaine course ? », « Planifie ma semaine et montre-la-moi avant de l'ajouter au calendrier. »

## Mise à jour
Votre copie ne se met pas à jour toute seule. Pour récupérer la dernière version, ouvrez l'onglet **Actions**
de votre dépôt, choisissez **Sync upstream** puis **Run workflow** (GitHub uniquement). Cela remplace `src/`,
`test/` et les fichiers `package` (après les tests) : vos modifications à ces endroits sont perdues. Votre `wrangler.jsonc` et
vos secrets sont conservés. Si le workflow est absent, copiez `.github/workflows/sync-upstream.yml` de ce
dépôt dans le vôtre.

## Développement
`npm install && npm test` (test de bout en bout avec un faux Intervals.icu).

## Avertissement
Projet personnel, non affilié à Garmin, Intervals.icu, MyWhoosh, Cloudflare ni Anthropic, fourni sans garantie.
Les analyses d'une IA ne sont pas un avis médical.

Licence [MIT](LICENSE).
