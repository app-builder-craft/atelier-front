# ADR 0114 — Langues du produit

**Statut** — Acceptée

Chaque application possède un catalogue distinct, y compris lorsque deux expériences utilisent la même conception. Le glossaire peut rester commun. Avant publication, l’extraction qualifie le nom du catalogue avec celui de l’application. À la publication, le manifeste lie le fichier effectivement utilisé. Un catalogue fourni directement au chemin déclaré reste accepté pour une seule application. La création refuse une seconde liaison au même fichier. Le contrôle Angular K9b lit uniquement le catalogue de l’application extraite et continue de détecter les messages de code retirés.

Après publication, seul un catalogue effectivement lié conserve son chemin nu. Toute nouvelle URI reçoit le nom de l’application, y compris lors d’une extraction individuelle. Le type du document distingue le catalogue du glossaire dans les sources liées. Le plan lie le chemin et l’empreinte du catalogue repris quand la destination est absente.

Le catalogue de chaque application déclare le français comme langue source et porte les traductions par identifiant. Les messages de conception, du socle et du code conservent leur origine. Le glossaire fournit les conventions rédactionnelles et l’empreinte de la liste de termes permet de repérer une approbation périmée.

Le générateur limite les messages au sous-ensemble ICU commun. Un diagnostic `ICU_*` signale une syntaxe ou une construction hors contrat. Les diagnostics `TEXTS_*` couvrent le catalogue, le glossaire et ses chemins. Les diagnostics `MESSAGE_*` couvrent l’extraction, dont les marqueurs Angular anonymes et les conflits d’identifiants. Les contrôles K4–K7 et K10 distinguent les refus des avertissements de typographie ou de glossaire.

Dans un produit Angular, l’interface place ses gabarits dans des fichiers HTML voisins. Le texte littéral visible et les attributs accessibles utilisent la règle ESLint native d’internationalisation. Les options sont déclarées dans la configuration racine du produit. L’analyse d’un gabarit ne suit pas les variables TypeScript à l’exécution. L’extraction native complète la garde de lint pour les identifiants.

La limite L3 désigne un onglet de l’appli ouvert par une page d’une autre origine. Avant le lot 9, la « CI du produit rouge » désigne les scripts `lint` et `build` du produit.
