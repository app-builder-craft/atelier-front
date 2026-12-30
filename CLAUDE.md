---

# atelier-front — entrée Claude Code

@AGENTS.md @PROJECT_AUTHORITY.md

`AGENTS.md` fixe les règles opérationnelles et impose les autres lectures du
modèle d'agents. `PROJECT_AUTHORITY.md` fixe le cap produit courant. Ces deux
fichiers priment sur les journaux, audits et mémoires historiques.

Avant toute action, choisir exactement un rôle parmi les quatre skills projet
exposées sous `.claude/skills/`. Ces entrées Claude importent les skills
canoniques de `.agents/skills/` ; elles ne créent ni permissions ni règles
concurrentes.

Ne pas utiliser un journal, un audit, une décision supersédée ou un corpus
historique comme point de départ du cap courant. Ne jamais inventer un
comportement métier, un endpoint, une permission ou une preuve absente.
