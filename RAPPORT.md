# Retrait du système de bibliothèques

Rôle `step-executor`. Base #165 `94d42aaa`, branche
`feat/retrait-bibliotheques`. Mesures locales sous Node 26.15.1, Bun 1.4.4 et
TZ=UTC.

## Carte établie avant le retrait

| Contrôle et objet protégé                                                                                                  | Relais                                                                                                             |
| -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Versions directes, registre npm, scripts d’installation, licences et audit des ajouts                                      | Porte #165, `product-support/dependencies.mjs` et Verify                                                           |
| Transitifs altérés ou inatteignables dans le verrou d’origine                                                              | `application-workspace-toolchain.mjs` rétablit le refus tant que le produit utilise ses seules dépendances de base |
| Licences SPDX de l’atelier et des produits                                                                                 | `tools/check-licenses.mjs` et `tools/license-lock-inventory.mjs`                                                   |
| JSON(C) strict, catalogue, fermeture Bun, sources et intégrité des paquets                                                 | `tools/bun-lock.mjs`, `tools/dependency-lock.mjs` et `tools/check-resolution-policy.mjs`                           |
| Exécution confinée des commandes produit et archives Chromium épinglées                                                    | `generator-platform/core/sandbox.mjs` et `proof-support/browser-provisioning.mjs`                                  |
| Marque et rendu Tailwind/Material                                                                                          | Feuilles livrées, essais de thème conservés et `check:product-themes` sur produit neuf                             |
| Recettes, empreintes de qualification, bail, candidats, instantanés, promotion et reprise de publication des bibliothèques | Système seul                                                                                                       |
| Calcul d’impact des bancs et de leur isolation                                                                             | Système seul. `tools/git-diff.mjs` sert toujours aux contrats publics et à la durabilité                           |

J’ai gardé l’exception Gitleaks bornée aux empreintes publiques des anciennes
matrices, car le scan relit l’historique. Dependabot conserve ses groupes
partagés. La configuration ne contenait aucune entrée dédiée aux bancs.

## Mesures et preuves

| Étape                                                    |                     Avant |    Après |
| -------------------------------------------------------- | ------------------------: | -------: |
| Qualification / politique des dépendances, local         |                   88,38 s |   7,20 s |
| Intégration des bancs #165 / produit réel Chromium local |                      72 s | 288,06 s |
| Isolation Linux / macOS #165                             | 14 / 11 s, suites sautées |  Retirée |
| `ngc` des deux bancs, local                              |                   29,38 s |   Retiré |
| Impact Mac, local                                        |                    2,98 s |   0,97 s |
| Impact contrats publics, local                           |                    1,47 s |   0,86 s |

Les promotions Nx et la nightly n’ont pas tourné sur #165. Le test Chromium sert
aussi aux migrations Nx.

Les mutants du registre, du verrou, des licences, des scripts, du confinement,
des archives et des styles hors charte déclenchent leurs refus.

`check:docs`, `check:identity-sources`, `check:ci-wiring`, Knip, contrat
d’espace, ESLint et Prettier passent localement.

Chromium 1260 a mesuré le primaire des deux composants en clair
(`rgb(80, 0, 164)`) et en sombre (`rgb(236, 220, 255)`). Les quatre anciennes
révisions purgées à l’installation ont été restaurées.

Anciens chemins, 129 → 0 fichiers. Dépôt suivi, 1259 → 1133 fichiers et 311046 →
288001 lignes textuelles.

Le témoin public React de #165 passe les deux plans `update-app` et `verify`
avec 9 essais Chromium. Le témoin initial de session manquait de parcours
réalisés.
