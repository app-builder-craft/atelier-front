# Retrait des bibliothèques de l’atelier

Base #165 `94d42aaa`. Rôle `step-executor`. Périmètre approuvé par le titulaire dans sa demande. Branche `feat/retrait-bibliotheques`. Preuves locales sous Node 26.15.1, Bun 1.4.4 et TZ=UTC. Le retrait dépend de la réussite des mutations adverses, du navigateur et de l’évolution d’un produit existant.

## Carte avant modification

| Contrôle et objet protégé | Relais après retrait |
| --- | --- |
| Provenance du registre, versions, intégrité et transitives des dépendances ajoutées, scripts d’installation, audit | Porte #165, `product-support/dependencies.mjs` et Verify |
| Licences SPDX des dépendances livrées et ajoutées | Garder `tools/check-licenses.mjs` et `tools/license-lock-inventory.mjs`, livrés au produit |
| JSON(C) sans doublons, catalogue verrouillé et résolution contextuelle des transitives | `tools/check-bun-lock-catalog-integrity.mjs`, `tools/bun-lock.mjs` et `tools/dependency-lock.mjs` pour l’atelier et le générateur |
| Isolation des commandes produit, politique de lancement et archive du navigateur | `tools/generator-platform/core/` et `proof-support/`, avec l’essai de confinement produit |
| Marque, intégration native, rendu clair/sombre | Essais des feuilles de thème et preuve Chromium sur un produit neuf alimenté par la porte |
| Recettes, empreintes, compatibilités, bancs, fichiers gérés et retours de recette | Système retiré |
| Candidats jetables, bail, instantané, installation isolée pour la qualification, promotion, publication atomique et reprise de la qualification | Système retiré. Les transactions des produits ont leur propre contrôle |
| Impact CI propre aux bancs, à l’isolation des candidats et à la promotion | Système retiré. Garder l’impact Git des contrats et de la publication |

## Mesures et preuves

À relever avant et après le retrait.
