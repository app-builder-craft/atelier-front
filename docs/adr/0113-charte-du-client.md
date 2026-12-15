# ADR 0113 — Charte du client

- Statut : acceptée
- Date : 2026-12-09

La conception extérieure 1.4 porte un résolveur DTCG et, facultativement, un
logo clair et un logo sombre. Le produit fournit une charte complète. La coque
de l’atelier charge la charte de référence committée. Les deux modes utilisent
la même composition de couleurs.

Les rôles de couleur sont fixes et chaque rôle a une valeur claire et sombre,
dont les douze rôles d’état et le rôle de focus. Le modèle dérive les paires
U1–U7 et compare les valeurs hexadécimales émises sans arrondi du rapport. U1–U5
appliquent WCAG 1.4.3, U6 applique 1.4.11, et U7 applique 1.4.11 et 2.4.7. Le
focus utilise le rôle focus sur les surfaces ordinaires et inverse-primary sur
une surface inverse. Le modèle donne cette règle aux consommateurs. Les couches
d’ombre sont neutres et translucides. Le rôle shadow reste une couleur opaque.

Le socle tient le schéma résolu. CSS utilise light-dark() et les propriétés sous
--socle-. L’interface accède en lecture au schéma et à themeColor. Seule la
coque peut initialiser ou écrire la préférence. La préférence locale utilise la
clé socle-color-scheme-v1 et l’accès au stockage peut échouer. La vérification
visuelle du schéma appartient au lot 4.

Le logo facultatif reste un SVG statique d’au plus 32 768 octets, copié pour
affichage par image de même origine. Les chemins dérivés sont public/logo.svg et
public/logo-dark.svg. La garde G5 refuse les couleurs littérales des styles
générés hors déclarations exactes du renderer et refuse de supprimer le contour
de focus. La révocation à la déconnexion relève du commit 4.

## Dette de fraîcheur des bancs de qualification

Les bancs figés peuvent diverger des coques produites par `create-app`. Leur
requalification vérifie les bibliothèques sur les fichiers présents et ne
détecte pas à elle seule une dérive du générateur. Le lot 9, consacré à
l’évolution des applications existantes, devra ajouter un test de fraîcheur. Il
régénérera chaque banc depuis sa conception et son profil, puis comparera les
fichiers et le manifeste avec les versions suivies. Tout écart devra être
expliqué ou corrigé par la commande de l’atelier avant requalification.
