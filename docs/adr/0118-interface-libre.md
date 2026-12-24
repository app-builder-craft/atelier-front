# 0118 — Interface libre : le moteur à l’atelier, le dessin à l’application

**Statut** : acceptée (2026-12-24).

## Contexte

Les pages d’une application extérieure appartiennent à l’application, mais
l’en-tête, le menu, la déconnexion et la page de connexion par code étaient
dessinés par la coque scellée. Deux applications avaient donc la même
apparence, et un défaut de dessin ne se corrigeait que dans l’atelier.

## Décision

1. **Moteur, au socle, scellé** (`libs/<app>-socle/src/cadre/`). Il porte la
   session vue du cadre, le menu du service, l’élément courant, les groupes, le
   focus, l’avis de session, l’apparence, les langues, la déconnexion et la
   connexion par code. Il ne rend rien. Il vit dans la coque, au-dessus du
   cadre : l’expiration et la déconnexion marchent encore si le cadre manque.
   - React : `useFrame()` et `useSignIn()`. Ce qu’il faut poser sur un élément
     arrive en attributs à étaler.
   - Angular : `ApplicationFrame` et `injectSignIn()`, en signaux. Ce qu’il faut
     poser sur un élément est une directive sans gabarit.
2. **Modèle, à l’interface, libre** (`libs/<app>-interface/src/cadre/` et le
   dossier de la page de connexion par code). `create-app` le pose une fois,
   comme une amorce de page. L’atelier ne le réécrit jamais. Il est jugé par les
   mêmes règles que les pages, et ses textes sont ceux du catalogue de
   l’application.
3. **Coque, scellée**. Elle monte le cadre autour des pages gardées. Elle ne
   dessine que deux écrans : le démarrage, gardé jusqu’à l’arrivée du cadre, et
   « page non chargée ». Si le cadre manque ou lève une erreur, la personne peut
   réessayer et se déconnecter. Une page en erreur ne fait pas tomber le cadre.
4. **`update-app`** pose le modèle dans une application créée avant lui, dans la
   même transaction que la coque, et le dit (`CADRE: MODÈLE POSÉ`). Un cadre
   présent n’est jamais touché. Un chemin déjà pris est un refus, jamais un
   écrasement.

5. **`check:frame`** refuse une interface cassée. La commande joue l’application
   construite dans un navigateur, avec un faux service tiré de son contrat. Elle
   trouve chaque élément par son rôle et par le nom de la description, jamais
   par une classe : le dessin reste libre, les noms essentiels non. Rien n’est
   ajouté à la conception : ce qui est exigé se déduit de ce qu’elle décrit.

Toute application extérieure a un cadre. Sans session, il porte seulement
l’apparence et les langues, et chaque page garde son contenu principal.

## Ce qu’un cadre ne peut pas faire

Ajouter une entrée au menu, qui vient toujours du service. Retirer la
déconnexion, l’avis de session ou l’accès au contenu.

## Alternatives écartées

- **Des réglages sur un cadre scellé** : chaque besoin de dessin redevient une
  demande à l’atelier.
- **Un composant de menu dans le socle** : il impose son dessin. Il vit dans le
  modèle.
- **Le moteur dans le cadre** : un cadre en panne emporterait l’expiration et la
  déconnexion.

## Conséquences

- L’API du socle ne donne plus `SessionMenu` ni `ApplicationSessionMenu`. Une
  page qui les employait est nommée par `RAPPORT_INTERFACE`.
- Une correction du modèle n’arrive pas aux applications existantes.
- La feuille de la coque React ne vise plus `nav`, `header` ni `main` : une page
  qui recevait ces styles sans les demander les perd.
- La règle qui refuse `href="#…"` vit dans la configuration de l’application,
  pas dans l’espace du produit, que `update-app` ne change jamais.
- `check:frame`, les règles et les tests ne voient ni un avis masqué à l’œil, ni
  un ordre visuel différent de l’ordre du document. L’essai du propriétaire et
  les images les jugent.
