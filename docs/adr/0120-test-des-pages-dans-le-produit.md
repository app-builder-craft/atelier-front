# 0120 — Test des pages dans le produit

**Statut** proposé, 28 décembre 2026.

## Décision

Le produit Angular ou React reçoit `test:pages`. La commande appelle
`playwright test` sur sa construction de production. Chaque essai possède son
contexte Chromium et un simulateur. La session suit son protocole habituel.

### Contrôles de l’atelier

L’atelier ouvre chaque page de l’expérience en succès dans les langues déclarées
et aux largeurs 360, 768 et 1280. Il bascule en clair puis en sombre avant les
contrôles. Il éprouve la session, les chemins reçus du service, les permissions
de route et les étapes obligatoires. Il vérifie l’adresse, les erreurs, la
politique de sécurité, le trafic, le débordement, les violations axe graves ou
critiques, la taille tactile et un repère de focus visible à l’écran. Les autres
violations axe donnent des avertissements.

Le simulateur répond à toute opération reconnue, y compris aux lectures
enchaînées ou filtrées. Il choisit un exemple du projet ou synthétise le corps
depuis le contrat. Il génère aussi l’identifiant de l’adresse selon le type
déclaré et le reprend dans la réponse liée. Un échec de synthèse nomme
l’opération et le champ. Un sélecteur périmé fait échouer l’exemple. Un corps
sans décodeur est signalé. Les contrôles suivent la livraison réseau et le rendu.

Le rapporteur compare les cas dus avec les essais découverts et terminés. Une
omission, un saut ou un doublon rend le bilan rouge. `verify` et la CI jouent
la suite entière. `test:pages` accepte un filtre de titre, un fichier ou
`--headed` pour un essai local signalé comme partiel, sans bilan complet.
Les cas du cadre restent livrés au produit. Les contrôles du dessin exact de
l’atelier restent dans son banc.

### Parcours de l’application

L’interface choisit ce qu’un écran doit montrer pour une réponse donnée, en
succès, en vide ou en erreur. Ses parcours utilisent `connecter`, `ouvrir`,
`servir`, `refuser`, `appels` et les assertions Playwright. `connecter` peut
retirer plusieurs droits et fixer les champs scalaires déclarés du sujet de
session. `preparerDeconnexion` met la réponse de session en attente du clic.
`verifierVisuel` reprend le contrôle axe et le débordement de la matrice sur
l’état courant et rapporte ses alertes, en conservant le focus du parcours.
Un écart de corps indique sa présence et le premier chemin différent. Un
paramètre de page invalide indique son type attendu.
Des pièces `.ts` sans tests peuvent être importées par chemin relatif dans
l’arbre `src/essais`. Elles suivent les interdits des parcours. Les contrôles
d’intégrité refusent les parcours sautés, isolés, sans assertion exécutée ou qui
contournent le simulateur.

Une écriture déclarée ou importée d’une façade exige une réussite et un refus
dans les parcours. Le rapporteur prend les réponses réellement livrées dans le
seul journal accepté, celui de la fixture, et exige qu’une assertion du fichier
du parcours réussisse après chaque réponse prise en compte. Le crédit appartient
à l’opération. Un HTTP 5xx compte comme erreur de lecture, même hors contrat.
Le refus d’une écriture reste lié aux issues déclarées par le contrat. Le simulateur classe les
refus HTTP 200 selon la condition de réussite déclarée ou, à défaut,
l’indication `issue: 'refus'` dans `servir`. Une lecture sans erreur éprouvée et
une liste sans vide éprouvé donnent des avertissements nommés.
