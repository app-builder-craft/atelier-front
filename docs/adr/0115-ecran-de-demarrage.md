# 0115 — Écran de démarrage

Les coques extérieures Angular et React affichent un écran statique dans leur élément racine jusqu’au premier rendu. Il reprend la forme de la page de connexion. Le logo déclaré dans la charte s’affiche avec sa variante sombre si elle existe. Sans logo, un indicateur utilise les couleurs de la charte.

La feuille externe déclare deux gris fixes, `#f0f0f0` et `#181818`. La garde des couleurs autorise ces littéraux pour cette seule feuille. L’écran suit le schéma du système avant le démarrage. La préférence d’apparence mémorisée entre en vigueur au démarrage de l’application.

L’écran est masqué aux lecteurs d’écran et respecte la préférence de réduction des animations.
