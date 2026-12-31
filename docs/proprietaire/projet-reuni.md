# Réunir le site, le mobile et le serveur

Le projet a un seul dépôt Git. Le propriétaire confirme le besoin dans
`BESOIN.md`, puis choisit un relecteur. Chaque dossier a son guide et ses
propres outils. Pour une correction Android, travaille dans `mobile/` avec le
JDK et le SDK Android.

## Créer le projet

Crée un dossier neuf et dépose-y le texte confirmé dans `BESOIN.md`. La
confirmation prend cette forme, avec la date réelle de ton accord.

```markdown
**Confirmé par le propriétaire :** oui, le AAAA-MM-JJ
```

Donne les sept choix à l’IA. Depuis atelier-web, avec son Node et son Bun
qualifiés, elle lance cette commande. Les valeurs qui suivent sont fictives.

```sh
./projet init ../studio-des-lucioles \
  --web angular-pwa --pile go --nom 'Studio des lucioles' \
  --android org.example.lucioles --service studio \
  --relecteur relecteur --github exemple/studio-des-lucioles
```

Le web accepte aussi `react-spa`. Le serveur accepte aussi `aspnet` et `axum`.
Les options `--atelier-serveur` et `--atelier-mobile` désignent les copies
voisines qui contiennent les révisions `origin/main` à employer. Par défaut, la
commande cherche `atelier-backend-instantane` et `atelier-mobile-ajour` à côté
d’atelier-web.

Relis le plan web puis relance la même commande avec `--plan-web <plan_id>`.
Après un arrêt, la même commande reprend à l’étape manquante. Le site attend
encore le contrat, la conception et les textes validés. Pour créer ses pages,
suis le [guide du produit web](./produit.md) avec
`--repository-root "$P" --target-root "$P/web"`, où `P` désigne le chemin absolu
du projet.

## Répercuter un changement du service

Depuis le projet, lance `./synchroniser` après l’export de
`serveur/contrat.json`. La commande utilise les outils de la pile serveur,
Python pour l’aperçu Android et la révision d’atelier-web indiquée dans
`.github/projet.json`. À défaut d’une copie voisine nommée `atelier-web`, passe
son chemin dans `ATELIER_WEB`.

Relis les changements et indique ta décision dans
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

## Protéger la branche principale

Sur le dépôt GitHub, donne au relecteur le droit d’écriture et active Actions,
les issues pour la veille et les mises à jour de versions Dependabot. Attends un
premier passage des deux contrôles avant de les rendre obligatoires.

Dans la protection de `main`, impose une PR, une approbation du CODEOWNER,
l’annulation des approbations périmées et l’approbation du dernier push par une
autre personne. Exige les contrôles GitHub Actions `garde` et `Projet`, ainsi
qu’une branche à jour. Bloque les suppressions, les push forcés et les
contournements, administrateurs compris. Si tu exiges un historique linéaire,
active le squash ou le rebase dans les réglages du dépôt.

Sur GitHub Free, ces protections sont disponibles pour les dépôts publics.
[Réglages de protection GitHub](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches)
