# 0116 — Taille des contrats et ressources de génération

## Décision

L’atelier admet les données métier dans les budgets de ressources annoncés. Le [guide du produit](../proprietaire/produit.md) indique comment les régler. Les critères suivants s’appliquent à chaque profil qui utilise la capacité concernée.

1. Associer chaque protection à une ressource ou à une expansion dangereuse. Les entrées, la pile, le stockage et les commandes natives sont bornés séparément.
2. Mesurer les octets dès la lecture, avec une règle commune aux fichiers et aux entrées en mémoire.
3. Contrôler la profondeur de la syntaxe et les pas de résolution. Refuser les alias YAML avant expansion.
4. Parcourir toutes les entités déclarées, y compris dans les observations. Conserver les contraintes métier et les diagnostics de forme.
5. Générer les opérations et les modèles dans des modules distincts. Choisir le groupe par le premier tag puis, à défaut, par le premier segment après le préfixe commun ou par le groupe par défaut.
6. Mesurer le paquet initial et les pages différées avec les outils de chaque pile. La coque ne charge pas tout le client au démarrage. Une opération protégée possède une déclaration originale liée à son service, sa méthode, son chemin et son schéma de sécurité. Le serveur vérifie les droits.
7. Normaliser la nullabilité à la lecture. Une valeur exclusivement nulle conserve son type propre. Une alternative avec une seule branche non nulle peut exprimer un type nullable.
8. Mesurer GitHub et Stripe sur chaque pile à partir des versions épinglées et vérifiées. Conserver les identités des refus avec leur étape et leur cause. Comparer la mesure au verrou proposé et les refus à la base de fusion.

## Protections en vigueur

Les réglages portent sur les ressources utilisées. Le nombre de champs, d’opérations, de modèles ou d’éléments d’une collection ne constitue pas un motif de refus à lui seul. Le lot 10 est intégré. Les contraintes métier déclarées dans le contrat restent applicables.

| Repère | Unité, valeur par défaut et réglage |
| --- | --- |
| G1 | 67108864 octets par entrée. Régler `--max-input-bytes` ou `ATELIER_MAX_INPUT_BYTES`. Le dépassement produit `INPUT_TOO_LARGE`. |
| G2 | 500 niveaux de profondeur. Régler `--max-input-depth`. Le dépassement produit `INPUT_TOO_DEEP`. |
| G3 | 500 pas de résolution par défaut, alignés sur `--max-input-depth`. Un cycle garde son diagnostic propre. |
| G4 | 0 alias YAML. Développer les références dans le document avant de le soumettre. |
| G5 | 67108864 octets de réponse effectivement lus, même sans longueur annoncée. Régler `responseBytesLimit` sur la fabrique de transport. Profondeur de réponse de 500 niveaux. |
| G6 | 2621440 unités UTF-16 pour la session sérialisée dans l’onglet. Une entrée trop grande est purgée avant décodage. La session active peut rester en mémoire seule. |
| G7 | Le lanceur borne une commande à 10 minutes par défaut et 15 minutes au maximum, avec 64 Mio de sortie. Sous Docker, il borne aussi les processus à 128 et l’espace temporaire à 128 Mio. |

Un jeton reste soumis aux règles de forme. La taille de la session sérialisée détermine si elle peut être conservée dans l’onglet. Une commande peut transmettre plus de 32 champs déclarés. Une clé étrangère est refusée.

Un motif de plus de 512 caractères est accepté si sa syntaxe est valide. Le temps de recherche peut rester excessif (ReDoS). Ni la longueur ni la validité syntaxique ne bornent ce temps. Examiner les motifs du contrat avant usage.

Les contrôles `Public contracts plan (angular-pwa)` et `Public contracts plan (react-spa)` comparent séparément les opérations de GitHub et Stripe à leur verrou. Une amélioration doit retirer les refus correspondants du verrou dans le même changement. Une opération qui devient impossible ne peut pas être compensée par le succès d’une autre.
## Retraits des seuils de quantité

Les identifiants ci-dessous permettent de retrouver les essais de frontière. Un contrat peut imposer ses propres contraintes métier.

| Repères | Ce qui est accepté | Ce qui reste vérifié |
| --- | --- | --- |
| T1, T12, T19 | Contrats, définitions et artefacts de page au-delà des anciennes tailles propres à chaque lecteur | Même budget d’entrée sur disque et en mémoire, empreinte et racine autorisée |
| T2 à T5 | Observations avec de nombreux jetons ou nœuds, tableaux et objets larges, chaînes longues | Octets, profondeur, forme et provenance des observations |
| T6, T18 | Sources nombreuses ou volumineuses à la lecture et à l’adoption | Intégrité de chaque source et budget de l’opération |
| T7, T8 | Modèles nombreux dans le contrat ou atteints par résolution | Références connues et détection des cycles |
| T9, T10 | Champs et énumérations de grande taille | Types, noms distincts et appartenance aux valeurs permises |
| T11, T13 | Échecs typés, présentations et opérations en nombre variable | Correspondance entre statut, corps et présentation |
| T14, T15 | Pages, routes, étapes et opérations protégées nombreuses | Transitions cohérentes et opérations déclarées dans le protocole de session |
| T16 | Sources du socle générées dont la provenance est vérifiée | La zone libre conserve un plafond de 800 lignes par fichier source, y compris après renommage |
| T17, T20 | Chemins, identifiants, noms de champ et pointeurs longs | Grammaire, unicité et absence de collision dans les chemins rendus |
| T21 | Commandes comportant de nombreux champs déclarés et des clés longues | Refus avant envoi des clés étrangères et des symboles |

## Diagnostic d’un refus

Pour un dépassement, comparer la mesure à la valeur annoncée et ajuster uniquement le réglage concerné. Refaire la prévisualisation avec le nouveau budget et publier avec le nouvel identifiant de plan. Pour une source modifiée, relire le contrat et republier la source correcte. Augmenter le budget ne répare ni une empreinte divergente ni une référence cyclique.

Pour OpenAPI, une paire composée d’un type et de `null` exprime la nullabilité. Une union de plusieurs types non nuls exige une capacité distincte. Le rapport sépare les refus du document brut, les retraits explicites de projection et les refus du client. Une variante enrichie mesure les seules opérations de cette variante.

Une page avec session en version 1.1.0 référence l’expérience et l’empreinte de sa configuration. Le lecteur vérifie aussi le chemin et l’empreinte de la conception avant de lier les effets. Il peut encore lire une page 1.0.0 avec session embarquée. Les deux représentations ensemble sont ambiguës. Après un changement de protocole, utiliser `update-app` pour régénérer les références liées. Une configuration devenue incompatible invalide la session conservée dans l’onglet et demande une reconnexion.

### Portée de la décision

Les budgets ne dépendent ni du nom du produit ni d’un service particulier. Les contrats publics sont des témoins de génération. Aucune requête métier vers ces services n’est nécessaire. La variante GitHub dépourvue de point de service reste distincte de celle qui ajoute une session. Les données de projection et les rapports de mesure restent hors du dépôt.

Le premier relevé exige les six cellules de mesure. Il est permis si la base de fusion vérifiée ne contient encore ni programme de mesure ni verrou. Ensuite, une base illisible, une identité perdue ou une nouvelle cause invalide la comparaison. Le contrôle rapide couvre le plan de création. La publication et les contrôles des paquets demandent une qualification native distincte.

Les nouveaux espaces appliquent ces règles à la génération. Un espace antérieur requiert le plan d’évolution du lot 9 avant actualisation des applications. Les sources initiales et leurs empreintes permettent de vérifier chaque étape de la migration.
