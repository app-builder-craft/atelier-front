# ADR 0114 — Langues du produit

**Statut** — Acceptée

Le catalogue du produit déclare le français comme langue source et porte les traductions par identifiant. Les messages de conception, du socle et du code conservent leur origine. Le glossaire fournit les conventions rédactionnelles et l’empreinte de la liste de termes permet de repérer une approbation périmée.

Le générateur limite les messages au sous-ensemble ICU commun. Un diagnostic `ICU_*` signale une syntaxe ou une construction hors contrat. Les diagnostics `TEXTS_*` couvrent le catalogue, le glossaire et ses chemins. Les diagnostics `MESSAGE_*` couvrent l’extraction, dont les marqueurs Angular anonymes et les conflits d’identifiants. Les contrôles K4–K7 et K10 distinguent les refus des avertissements de typographie ou de glossaire.

Dans un produit Angular, l’interface place ses gabarits dans des fichiers HTML voisins. Le texte littéral visible et les attributs accessibles utilisent la règle ESLint native d’internationalisation. Les options sont déclarées dans la configuration racine du produit. L’analyse d’un gabarit ne suit pas les variables TypeScript à l’exécution. L’extraction native complète la garde de lint pour les identifiants.

La limite L3 désigne un onglet de l’appli ouvert par une page d’une autre origine. Avant le lot 9, la « CI du produit rouge » désigne les scripts `lint` et `build` du produit.
