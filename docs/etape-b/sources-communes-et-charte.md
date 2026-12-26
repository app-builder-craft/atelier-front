# Sources communes et charte du client

Une conception extérieure en version 1.4.0 déclare sa charte dans `theme.resolver_uri`. Un emplacement courant est `descriptions/theme/theme.resolver.json`. Le résolveur DTCG 2025.10 assemble `base.tokens.json`, `light.tokens.json` et `dark.tokens.json` dans le même dossier. Les rôles de couleur sont fixes et chacun reçoit une valeur claire et une valeur sombre. Les jetons de base définissent la typographie, les arrondis, les ombres et l’espacement.

Pour démarrer, les chartes de référence et de banc fournissent des exemples complets. Leurs couleurs viennent des palettes publiques Material (licence MIT). Material Theme Builder peut servir de point de départ. La validation du modèle juge les paires U1 à U7 et applique les seuils WCAG décrits dans l’ADR. Les deux coques chargent la feuille du socle avant leurs styles applicatifs et exposent les jetons sous `--socle-*`. Material utilise `focus` pour son anneau ordinaire et `inverse-primary` dans la barre de message. [ADR 0113](../adr/0113-charte-du-client.md)

## Repère du clavier et styles partagés

À l’arrivée, le contenu principal reçoit le focus sans contour. Les liens,
boutons et champs gardent leur repère au clavier. Sur un fond
`var(--socle-color-inverse-surface)`, poser `data-socle-focus="inverse"`
sur chaque contrôle concerné, en Angular comme en React. Le thème utilise
alors `inverse-primary` pour le contour. L’attribut ne change pas le fond.

Pour partager un style entre pages, garder une seule feuille dans le dossier
du composant commun. En React, l’importer dans ce composant (`import './commun.css'`).
En Angular, employer un sélecteur d’élément comme `app-commun` et un
`styleUrl: './commun.css'`. Si le bouton natif reste dans les pages, monter
le composant commun dans le cadre avec `encapsulation: ViewEncapsulation.None`.
Ses styles deviennent globaux. Les limiter à une classe précise, par exemple
`.action-commune`. Garder l’encapsulation habituelle si le bouton appartient au
composant.

## Fournir les logos et créer l’application

Le logo clair est facultatif et se déclare dans `theme.logo.light_uri`. Le logo sombre se déclare dans `theme.logo.dark_uri`. Les SVG doivent respecter le profil statique et la limite de 32 768 octets par fichier. Les fichiers admis sont copiés sous `public/logo.svg` et `public/logo-dark.svg`, puis servis par le produit sous la même origine. Les diagnostics `THEME_LOGO_*` désignent les refus de taille, de structure ou de contenu.

Depuis l’atelier, produire un plan avec la conception relative à la racine du produit. Relire le plan avant de lancer la seconde commande. Pour une coque React, ajouter `--profile react-spa` aux deux commandes.

```sh
bun run create-app --target-root "$produit" --design "$conception" --experience "$experience" --app "$appli" --dry-run
bun run create-app --target-root "$produit" --design "$conception" --experience "$experience" --app "$appli" --expect-plan "$plan_id"
```

La garde refuse une conception extérieure de version antérieure avec `EXTERNAL_DESIGN_VERSION`. Une conception d’atelier charge la charte de référence et refuse une charte déclarée avec `INTERNAL_DESIGN_THEME`.

## Modifier la charte ou le protocole

Quand des jetons ou un logo lié changent, les commandes consommatrices refusent le produit avec `APP_SOURCES_STALE`. Le contrôle de socle déclenché par `lint` signale le chemin avec `SOURCES_STALE`. La recompilation des documents sources reste possible. Le plan d’update-app revalide les entrées et montre les changements à publier.

```sh
bun run update-app --target-root "$produit" --dry-run
bun run update-app --target-root "$produit" --expect-plan "$plan_id"
```

En version 1.4.0, la session référence le fichier commun par `experiences[].session.protocol_ref.snapshot_uri`. Le protocole porte la projection, les étapes et les opérations protégées. La conception conserve les liaisons de pages et d’actions. Le protocole peut déclarer une opération de révocation appelée lors de la déconnexion explicite. Fermer l’onglet ne déclenche aucun appel. Un onglet de l’appli ouvert par une page d’une autre origine relève de la limite L3. Avant le lot 9, la « CI du produit rouge » désigne les scripts `lint` et `build` du produit.

## Lire le schéma de couleurs

L’interface lit les couleurs par `themeColor` depuis `@socle/<app>`. La coque peut écrire la préférence par `setPreference` depuis `@socle-coque/<app>`. La valeur `system` suit les changements du système. La clé locale est `socle-color-scheme-v1` et une valeur inconnue est effacée. La déclaration TypeScript voisine `theme.css.d.ts` couvre l’import latéral de la feuille React.

La garde des styles admet `transparent` et les valeurs calculées déclarées par le rendu de charte. Les couleurs de page se prennent dans les rôles de la charte. Le sélecteur de schéma, l’écran de démarrage et `extract:messages` relèvent du lot 4. Le lot 5 porte les règles d’interface dérivées de `THEME_ROLE_USAGE`. Le paramètre de thème des adaptateurs en produit extérieur relève du lot 9.

## Exemple de refus de contraste

Les CLI Angular et React ont refusé la même modification de la couleur `warning` avant toute écriture.

```text
THEME_CONTRAST warning sur surface-container-low (light) : 1 < 4.5 (U4, WCAG 1.4.3)
```
