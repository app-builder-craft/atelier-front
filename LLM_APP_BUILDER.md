# Construire dans un produit extérieur

Après la [charte](./PROJECT_AUTHORITY.md), pars du [besoin confirmé](#partir-du-besoin) et choisis une ligne.

1. **Nouvelle application** → [préparer le produit, créer la coque, réaliser la première page](./docs/proprietaire/produit.md#1-créer-une-application).
2. **Module ou service dans une application existante** → [export, cible, session, page](./docs/agents/module.md).
3. **Page sur un service déjà lié** → [décrire la page](./docs/agents/module.md#4-décrire-la-page-et-ses-deux-opérations), puis suivre les étapes 5 à 7.
4. **Correction d’écran** → [reproduire, corriger l’interface, essayer](./docs/agents/module.md#7-dessiner-et-essayer).
5. **Mise à jour de l’atelier** → [actualiser les outils puis le produit](./docs/proprietaire/produit.md#actualiser-les-outils-et-le-produit).

**L’atelier** parle au service, gère la session, applique les droits et fournit
les états. Laisse intacts la coque, le socle, le démarrage et l’écran de page
non chargée. **Tu dessines** les écrans dans `libs/<app>-interface/src/`,
connexion, en-tête, menu et déconnexion compris. Le service fournit les entrées
du menu et les chemins permis. Aucun accès réseau, jeton ou droit maison.
Un champ caché n’est pas protégé : une donnée réservée à un droit ne doit pas
arriver dans la réponse du service. Si elle arrive, signale-le. Les calculs de
l’écran aident, le service décide. Il dit aussi, [pour chaque élément](./docs/agents/module.md#gestes-permis-sur-un-élément),
les gestes permis à la personne.

## Partir du besoin

`BESOIN.md`, à la racine du projet entier, dit ce que l’application fait. S’il
manque, ou si la fonction demandée n’y figure pas avec le oui du propriétaire,
mène ou demande un briefing avec le skill [`briefing`](https://github.com/app-builder-craft/atelier-skills),
ou celui que le propriétaire choisit. Ne construis rien avant son oui et n’ajoute
rien qui n’y figure pas. Une question d’usage découverte ensuite y entre sous
« Encore ouvert » avec ta recommandation et attend sa réponse. Un libellé, un
détail d’écran, une correction ou une mise à jour n’attend pas.

Lis ensuite la fiche du projet dans `descriptions/` et ouvre deux pages voisines
dans `libs/<app>-interface/src/`. Note dans cette fiche le scénario, les
accès et les conventions observées avec les composants à réutiliser
(tableau, notifications, ton des messages). Reprends-les dès la première
version. Nomme lectures et actions dans la conception. Fais valider par les agents la carte puis chaque
page avant réalisation. Hors du besoin, seul un fait métier introuvable justifie
de revenir au propriétaire. Il juge l’aspect à l’essai et décide des coûts et de
la mise en production. Respecte les autorisations de création, publication et accès réel.

Lance les commandes depuis l’atelier avec `--target-root` absolu. Pour
`create-app`, après revue, remplace `--dry-run` par `--expect-plan <plan_id>`.

## Ajouter une bibliothèque

Note le besoin dans le briefing et commence par le navigateur puis la pile officielle.
Lis la documentation officielle de la version choisie et vérifie ses compatibilités.
Installe avec `bun add --exact --ignore-scripts <paquet>@<version>` dans le produit.
Pour un outil de compilation, ajoute `--dev`.
Place les réglages PostCSS dans `.postcssrc.json` et les styles dans `application.scss`.
Importe le thème déjà livré dans `libs/<app>-socle/src/theme/`.
Garde la coque, la construction et la politique de sécurité livrées.
Lance `bun run verify` et essaie la page en clair et en sombre.
En ligne, lance aussi `bun audit --audit-level=high` avant de soumettre le changement.
Pour retirer, enlève les usages et lance `bun remove <paquet>`.

## Décrire le service au strict nécessaire

Garde le brut. Si la description est fausse, corrige à la source ce que la
page consomme, puis réexporte. Précise les éléments sans type, rectifie le
format d’un fichier déclaré JSON et décris la ligne commune d’un historique
si ses deux branches renvoient les mêmes champs.
Pour un identifiant obligatoire à la fois dans le chemin et la requête, vérifie
d’où le service prend la valeur avant de faire enlever un doublon documentaire.
Ne masque rien par une lecture tolérante. Un message seul ne prouve pas que
les données attendues sont lisibles.

| Si l’opération exige… | Pourquoi s’arrêter |
| --- | --- |
| Un premier segment variable comme `/{id}/notes` | Il pourrait détourner l’authentification vers une autre route. |
| Une redirection de connexion, la délivrance ou révocation OAuth, un relais d’intégration | Ces échanges relèvent de la session, de la délégation ou du serveur. |
| Des en-têtes de réponse pour exploiter une tuile | Le fichier seul ne traite pas le cache. |
| Une liste de canaux contraints par élément ou une suppression groupée `ids[]` | Le format ou la contrainte ne se transporte pas comme un champ simple. Ne décompose pas l’action. |

Bloque seulement l’opération concernée. Si une opération standard exacte reste
impossible à appeler ou un droit impossible à appliquer, rapporte le refus avec sa commande et
son contrat minimal. Tout confort d’affichage reste à ta charge.
