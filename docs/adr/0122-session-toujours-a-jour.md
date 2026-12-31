# 0122 — Session toujours à jour

Acceptée le 30 décembre 2026. Décisions du propriétaire aux §115 et §116 du
cadrage : le menu, les pages et les droits viennent du service, et un
changement se voit tout de suite. L’atelier n’ajoute ni bouton ni message.

Le moteur lisait ces accès une seule fois, à la connexion. Il les relit
maintenant quand le service le propose dans son OpenAPI, avec
`x-session-refresh` sur l’opération de relecture. Un signal sans contenu
demande une relecture. Un rythme de secours répare un signal perdu. Le même
contrat sert au web, au mobile et aux services.

Un service sans cette déclaration donne les mêmes fichiers qu’avant. Le serveur
reste seul juge d’un droit, à chaque appel. Le moteur annonce ce qui est retiré
avant de quitter une page, pour qu’un écran puisse garder un brouillon. Il
signale aussi qu’une nouvelle version du site est en ligne. Ces informations
n’affichent rien.

Cette décision complète l’[ADR 0106](./0106-session-gardee-dans-l-onglet.md) :
une réponse ne s’applique qu’à la session qui l’a demandée.

Le signal garde une connexion ouverte par onglet visible. Le relais doit servir
HTTP/2, ou le service publie la relecture seule.
[Mode d’emploi](../etape-b/session-relecture-web.md)

- Signal puis relecture. [Firebase Remote Config](https://firebase.google.com/docs/remote-config/web/real-time).
- Réponse inchangée sans corps. [RFC 9110, § 13.1.2](https://www.rfc-editor.org/rfc/rfc9110.html#section-13.1.2).
- Flux du navigateur. [HTML, Server-sent events](https://html.spec.whatwg.org/multipage/server-sent-events.html).
