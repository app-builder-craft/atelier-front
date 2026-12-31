# Relecture d’une session Web

Le moteur active la relecture quand le document OpenAPI 3.1 du service qui ouvre
la session déclare `x-session-refresh`. Le document fait partie des sources
scellées du contrat. Les acteurs du produit mettent à jour la source et son
contrat, puis passent par `update-app`. Le protocole de session, les
compositions et les interfaces déjà publiées gardent leur API.

La relecture et le signal exploitent Fetch, la visibilité du document, les
événements de connectivité et les flux de réponse. Le jeton accompagne chaque
appel dans l’en-tête Bearer. Le navigateur garde l’ETag en mémoire pour ce
jeton. Le relais dédié au signal traite le flux en HTTP/1.1 vers le service,
avec un délai de lecture de 45 secondes. La terminaison TLS peut proposer HTTP/2
aux navigateurs. Un statut 401 à l’ouverture du signal expire immédiatement la
session qui a lancé l’appel. Une autre erreur ou une coupure laisse la session
ouverte et déclenche une relecture. Le délai entre les reconnexions au flux
augmente tant qu’aucun flux n’a tenu dix secondes avec un signal ou un
battement.

Pour le déploiement, les délais d’inactivité de chaque relais intermédiaire
doivent dépasser les 15 secondes du battement. Les déploiements où les
connexions par origine sont saturées peuvent publier la relecture seule.

## Lire le changement

Les boutons qui lisent déjà leurs autorisations via leur composition de page et
le menu du cadre suivent la nouvelle projection. Les commandes gardent le
contrôle de droit du serveur. La relecture n’avance pas l’époque de session, ce
qui laisse en place la saisie et les opérations de l’écran qui reste ouvert.

- **Angular.** Injecter `ApplicationSession` depuis `@socle/<appli>`. Lire
  `change()` pour le dernier changement et `updateAvailable()` si une version
  est détectée.
- **React.** Lire `change` et `updateAvailable` dans `useSessionSnapshot()`
  depuis `@socle/<appli>`. `useApplicationSession()` donne accès au rappel avant
  changement.

Dans les deux piles, `beforeSessionChange(change => …)` appelle l’écran encore
monté, avant l’application de la projection et la navigation. Conserver la
fonction de désinscription et l’appeler à la destruction. Le rappel peut copier
la saisie dans l’état en mémoire que le produit a prévu pour la retrouver. Il
s’exécute de façon synchrone. Il reçoit les chemins et droits retirés
(`removedPaths`, `removedPermissions`), les identifiants des pages devenues
inaccessibles (`removedPageIds`) et l’indicateur d’expiration (`expired`). Le
moteur quitte une page devenue inaccessible dès que le rappel a rendu la main.

Avec la relecture, l’accueil suit aussi les droits du service, sauf si la
conception le déclare accessible à toute personne connectée
(`any_signed_in_user`). Si l’accueil est interdit, la connexion et la navigation
choisissent la première page permise dans l’ordre du menu du service, puis dans
l’ordre de ses chemins, puis parmi les pages ouvertes à toute personne
connectée. Si aucune page n’est permise, l’accueil sert de dernier écran : son
retrait est signalé, le service refuse ses données et l’écran décide quoi
montrer. Quand une page redevient permise, le rappel est appelé avant de quitter
ce dernier écran.

La génération vérifie les champs indispensables de la projection et indique le
pointeur à corriger côté service si, par exemple, le libellé d’un élément peut
être absent ou nul. Un libellé vide disparaît du menu affiché sans empêcher
l’application des droits. Le stockage dans l’onglet garde uniquement les champs
du menu lus par la session.

## Lire la version déployée

Le moteur vérifie le document de l’application avec Fetch, depuis le premier
plan et à la reprise. Il compare les adresses des points d’entrée de la
construction avec celles du document déjà chargé. Une fois le premier ETag
connu, il suit aussi les modifications du document lui-même. La coque garde son
service worker et ses en-têtes de cache. L’information est lisible jusqu’au
rechargement du document.
