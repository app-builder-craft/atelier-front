# 0121 — Fautes surprises dans les produits

Acceptée le 29 décembre 2026. Décision du propriétaire au §72 du cadrage.

Un agent neuf choisit et gèle des fautes plausibles avant de lire les essais.
La commande du produit compare la suite entière sur un témoin vert et sur
les groupes de fautes qui passent construction et lint. Le guide précise
les déclencheurs et les suites à donner aux fautes graves et moyennes
manquées. La revue juge la cause des échecs. Elle utilise le pourcentage
pour information. Le passage entier est limité à 30 minutes.

Cette décision remplace les seuils de 80 % de lignes et de branches par page,
le seuil de détection de 70 %, Stryker et les essais Vitest de l’interface
prévus au cadrage de novembre. Le test des pages conserve l’ouverture de
chaque page et les deux issues des écritures.

Un groupe peut masquer une faute et un parcours rouge peut l’être pour une
autre raison. Le passage ne mesure ni la fréquence des incidents en
production ni l’efficacité générale de la suite. Le choix à l’aveugle et
l’essai obligatoire pour une faute grave manquée sont des décisions locales.

- Google, pertinence des fautes pendant la revue et effet observé sur les essais. [Practical Mutation Testing at Scale](https://arxiv.org/abs/2102.11378), [Does mutation testing improve testing practices?](https://arxiv.org/abs/2103.07189).
- Meta, fautes plausibles, preuve rouge puis verte et sélection par risque. [ACH](https://arxiv.org/abs/2501.12862), [JiTTesting](https://engineering.fb.com/2026/10/29/security/catching-bugs-before-they-land-jittestings-human-on-the-loop-approach-at-full-scale/).
- Couverture et limites des mesures. [What It Would Take to Use Mutation Testing in Industry](https://arxiv.org/abs/2010.13464), [Code Coverage at Google](https://homes.cs.washington.edu/~rjust/publ/google_coverage_fse_2019.pdf), [Inozemtseva et Holmes](https://www.cs.ubc.ca/~rtholmes/papers/icse_2014_inozemtseva.pdf), [Boehm et Port](https://users.ece.cmu.edu/~koopman/dsnwdb/wdb02_boehm.pdf).
