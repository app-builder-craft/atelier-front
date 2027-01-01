# Assembler et suivre un projet réuni

Pars du besoin confirmé. Fais valider les choix d’usage par le propriétaire.
Garde les détails du contrat et les commandes dans le dossier du projet.

## Créer le projet

Crée un dossier neuf et dépose-y le texte confirmé dans `BESOIN.md`. La
confirmation suit le modèle du briefing : la date de l’accord, puis les mots du
propriétaire.

```markdown
**Confirmé par le propriétaire :** oui, le AAAA-MM-JJ : « je confirme »
```

Rassemble les sept choix confirmés. Depuis atelier-web, avec son Node et son Bun
qualifiés, lance la commande. Les valeurs qui suivent sont fictives.

```sh
./projet init ../studio-des-lucioles \
  --web angular-pwa --pile go --nom 'Studio des lucioles' \
  --android org.example.lucioles --service studio \
  --relecteur relecteur --github exemple/studio-des-lucioles
```

Le web accepte aussi `react-spa`. Le serveur accepte aussi `aspnet` et `axum`.
Par défaut, la commande lit `origin/main` dans les dépôts voisins
`atelier-server` et `atelier-mobile`. Utilise `--atelier-serveur` et
`--atelier-mobile` s’ils sont ailleurs.

Relis le plan web puis relance la même commande avec `--plan-web <plan_id>`.
Repars des mêmes choix confirmés après un arrêt. La commande reprend à l’étape
manquante. Le site attend encore le contrat, la conception et les textes
validés. Pour créer ses pages, suis le
[guide du produit web](../proprietaire/produit.md) avec
`--repository-root "$P" --target-root "$P/web"`, où `P` désigne le chemin absolu
du projet.

## Répercuter un changement du service

Depuis le projet, lance `./synchroniser` après l’export de
`serveur/contrat.json`. La commande utilise les outils de la pile serveur,
Python pour l’aperçu Android et la révision d’atelier-web indiquée dans
`.github/projet.json`. À défaut d’une copie voisine nommée `atelier-web`, passe
son chemin dans `ATELIER_WEB`.

Relis le contrat, les droits et les limites de lecture. Présente au propriétaire
les choix qui changent l’usage. Consigne la lecture dans
`web/descriptions/service/decision.json`. Ce fichier contient deux champs texte,
`decision` pour tes mots sur les droits et les limites de lecture et
`export_sha256` pour l’empreinte affichée par la commande. Une nouvelle
empreinte demande une nouvelle lecture.

Relance `./synchroniser` pour obtenir le plan, puis lance
`./synchroniser --appliquer <plan>`. Ajoute à Git le brut, la décision et les
projections produites. Pour la conception web, utilise la cible
`descriptions/service/cible.json`. Le plan reprend aussi les liaisons de
l’application existante quand elles changent. Vérifie avec
`./synchroniser --verifier`.

Quand les opérations exigent une session, décris aussi le protocole dans
`mobile/moteur/session.json` en suivant le guide Android. Relis ce fichier avec
le contrat et ajoute-le à Git avant de lancer le contrôle mobile.

Pour chaque version Android publiée, conserve l’export qu’elle a testé dans
`serveur/attentes/en-service/`. Fais valider un retrait dans une PR dédiée. Le
contrôle serveur compare toutes les archives encore présentes.

## Mettre à jour et essayer

Pars d’une branche propre. Lance `mettre-a-jour "$P/serveur"` depuis l’atelier
serveur et `mettre-a-jour "$P/mobile"` depuis l’atelier mobile. Pour chaque
côté, lis l’aperçu avant de relancer avec `--appliquer`. Dans atelier-web, lance
`bun run update-app --repository-root "$P" --target-root "$P/web" --dry-run`
puis remplace `--dry-run` par `--expect-plan <plan_id>` après relecture. Depuis
cette même révision d’atelier-web, lance `./projet config "$P"` pour reprendre
les réglages CI et les révisions livrées, puis relis le diff.

Une fois l’application créée et les outils du poste disponibles, lance
`./essayer` depuis le projet. Le site écoute sur `4200` et le serveur sur
`8150`. Pour ajouter Android, indique un AVD réservé à cet essai via
`PROJET_AVD`, indique le SDK via `ANDROID_HOME`, puis lance
`./essayer --mobile`. Ctrl-C termine l’essai et arrête ses processus.

## Publier le projet et le protéger

Le propriétaire seul crée un dépôt et change ses réglages. Prépare un fichier
qu’il lance en une ligne, avec un compte GitHub administrateur connecté dans
`gh`. Avant, vérifie toutes les branches qui vont partir : aucun secret, aucune
donnée réelle, aucune adresse personnelle, aucun chemin du poste. Le fichier
s’arrête à la première erreur et peut être relancé.

```sh
gh repo create exemple/studio-des-lucioles --public \
  --source "$P" --remote origin --push
gh api -X PUT repos/exemple/studio-des-lucioles/collaborators/relecteur \
  -f permission=push
bun run protect:main --projet exemple/studio-des-lucioles
```

Choisis `--public` ou `--private` d’après « Décisions prises ». Sur l’offre
gratuite, GitHub ne bloque aucune fusion dans un dépôt privé.
[Offres de GitHub](https://github.com/pricing)

Lis d’abord le résultat de `protect:main` avec `--dry-run`. Lance-la avant la
première PR : elle autorise aussi la garde. GitHub bloque `pull_request_target`
par défaut dans les dépôts publics, et la garde n’y démarrerait pas. La commande
l’autorise pour le seul fichier `.github/workflows/garde.yml`.
[Règle de GitHub](https://docs.github.com/en/actions/reference/security/securely-using-pull_request_target)

La commande active Actions et les issues, choisit le squash, protège `main` et
relit les réglages. Elle exige une PR à jour, les contrôles `garde` et `Projet`,
le CODEOWNER et la revue du dernier push par un tiers. Les anciens accords sont
révoqués. Les administrateurs suivent les mêmes règles. La protection empêche le
push forcé et la suppression de `main`.

[Protection des branches sur GitHub](https://docs.github.com/fr/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches)
