import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { interfaceReferences, profileRows } from './core/interface-rules.mjs';

const published = new URL(
    '../../docs/agents/regles-interface.md',
    import.meta.url
);
const profiles = ['angular-pwa', 'react-spa'];
const missions = {
    pages: 'Créer une page, choisir ses imports et vérifier ses types',
    vues: 'Écrire des textes traduits et des contrôles accessibles',
    services: 'Lire des données ou lancer une commande du socle',
    charte: 'Choisir les rôles de présentation et composer la mise en page',
    fichiers: 'Ajouter une source ou préparer une mise à jour',
    journal: 'Observer un événement en développement',
    essais: 'Écrire un test unitaire ou un parcours',
    conseils: 'Examiner un avis dans le contexte de la page',
};

// Ces liens orientent vers les contrôles. Le catalogue reste seul à décider
// du contenu des fiches et de leur portée.
function witnesses({ family, group, id }) {
    switch (family) {
        case 'fichiers':
            return ['interface-file-types'];
        case 'journal':
            return ['journal-socle', 'journal-build-native'];
        case 'essais':
            if (group === 'U') return ['interface-m7-vitest'];
            return [
                id === 'promesse'
                    ? 'interface-c6-journey-promises'
                    : 'interface-c6-journey-rules',
            ];
        case 'conseils':
            return id === 'a-href-internal'
                ? ['interface-m7-advice', 'interface-m8-advice']
                : ['interface-m8-advice'];
        case 'charte':
            if (group === 'S')
                return ['interface-m7-style', 'interface-compiled-styles'];
            return ['interface-m7-code', 'interface-eslint'];
        case 'services':
            if (id === 'client') return ['interface-m7-client'];
            if (id === 'coque') return ['client-import-boundary'];
            if (id.startsWith('relais'))
                return ['interface-relay', 'interface-eslint'];
            return ['interface-m7-code', 'interface-eslint'];
        case 'vues':
            if (group === 'R tsx') return ['react-text-lint-rules'];
            if (['A ts', 'A html'].includes(group)) return ['text-lint-rules'];
            if (['alternative', 'clavier'].includes(id))
                return ['interface-c6-accessibility'];
            return ['interface-m7-code', 'interface-eslint'];
        case 'pages':
            if (group === 'A ts') return ['text-lint-rules'];
            if (['meta', 'vite-glob'].includes(id))
                return ['session-source-boundary'];
            if (id === 'silence') return ['external-library-frontiers'];
            if (group === 'AR code')
                return ['external-library-boundaries', 'interface-imports'];
            return ['interface-m7-code', 'interface-rules'];
        default:
            throw new Error('INTERFACE_DOCS_MISSION ' + family);
    }
}

// Le corpus refuse au moins une faute par fiche bloquante des pages.
function judged({ family, level }) {
    return level === 'E' && !['fichiers', 'essais'].includes(family)
        ? ['interface-corpus']
        : [];
}

const fields = {
    family: 'Mission',
    group: 'Groupe',
    profiles: 'Profils',
    level: 'Niveau',
    severity: 'Effet',
    decision: 'Décision',
    mechanism: 'Mécanisme',
    risk: 'Risque',
    message: 'Message',
    example: 'Exemple',
    solution: 'Solution',
};

function quote(value) {
    if (!value || /[\r\n]/.test(value)) throw new Error('INTERFACE_DOCS_VALUE');
    const fence = '`'.repeat(
        Math.max(0, ...Array.from(value.matchAll(/`+/g), (m) => m[0].length)) +
            1
    );
    const pad = value.includes('`') ? ' ' : '';
    return fence + pad + value + pad + fence;
}

function card(entry) {
    const lines = Object.entries(fields).map(([key, label]) => {
        const value =
            key === 'profiles'
                ? entry.profiles.map(quote).join(', ')
                : quote(entry[key]);
        return '- ' + label + ' ' + value;
    });
    const proofs = [...witnesses(entry), ...judged(entry)].map((name) => {
        const file = name + '.test.mjs';
        return '[' + file + '](../../tools/generator-platform/' + file + ')';
    });
    return [
        '### ' + entry.id,
        '',
        ...lines,
        '- Preuves ' + proofs.join(', '),
        '',
        '<!-- fin-fiche -->',
    ].join('\n');
}

export function renderGuide() {
    const refs = interfaceReferences();
    const byProfile = profiles.map((profile) => {
        const rows = profileRows([{ variants: refs }], profile);
        return new Set(
            rows.flatMap((row) => row.variants.map((entry) => entry.id))
        );
    });
    const groups = new Map();
    for (const [i, profile] of profiles.entries())
        if (!byProfile[i].size)
            throw new Error('INTERFACE_DOCS_PROFILE ' + profile);
    for (const entry of refs) {
        const family = entry.family;
        if (!Object.hasOwn(missions, family))
            throw new Error('INTERFACE_DOCS_MISSION ' + family);
        const scope = profiles.filter((_, i) => byProfile[i].has(entry.id));
        if (!scope.length)
            throw new Error('INTERFACE_DOCS_PROFILE ' + entry.id);
        if (!groups.has(family)) groups.set(family, []);
        groups.get(family).push({ ...entry, profiles: scope });
    }
    const index = [];
    const body = [];
    for (const [family, task] of Object.entries(missions)) {
        const rows = groups.get(family);
        if (!rows?.length) throw new Error('INTERFACE_DOCS_EMPTY ' + family);
        index.push(
            '- [' + family + '](#mission-' + family + ') — ' + task + '.'
        );
        body.push('## Mission ' + family, ...rows.map(card));
    }
    return [intro, index.join('\n'), limits, ...body].join('\n\n') + '\n';
}

const intro = `# Règles de l’interface

Avant de concevoir une page, choisissez la mission puis le profil du produit.
Depuis la racine de l’atelier, cette commande lit uniquement les fiches publiées
de la mission demandée et affiche les chemins des contrôles correspondants.

\`\`\`sh
node tools/generator-platform/interface-docs.mjs vues angular-pwa
node tools/generator-platform/interface-docs.mjs services react-spa
\`\`\`

Lisez le risque, comparez l’exemple à votre cas et choisissez une solution
conforme au contrat de l’application. Après la modification, vérifiez la page
et son voisin sain. Les solutions proposées laissent place à d’autres choix
conformes. Un lien de preuve indique le fichier à examiner. Seul le résultat
sur la version et la pile concernées peut attester une vérification.

## Choisir une mission`;

const limits = `## Lire une fiche

- **E** désigne une obligation. Un écart peut être refusé par le contrôle
  d’arbre, le lint ou un autre contrôle indiqué par le mécanisme.
- **W** désigne un conseil. La cible séparée \`lint-advice\` conserve les
  occurrences. Le lint obligatoire garde ses propres exigences, y compris
  lorsqu’une règle d’un préréglage officiel émet un avertissement.
- **N** décrit une configuration à préserver. Son absence doit être examinée
  même si aucune ligne de la page ne produit de diagnostic.

Le profil détermine la portée. Dans les groupes de vue, Angular utilise
le gabarit HTML et React le TSX. Les groupes S, U et P concernent respectivement
les styles, les essais unitaires et les parcours. Les repères de décision et
les libellés sont repris du [catalogue](../../tools/generator-platform/core/interface-rules.mjs).
Les exemples montrent une forme à examiner, les solutions un cas de comparaison.

## Avant de conclure

Une page de lecture peut accepter un rechargement qui ferait perdre le brouillon
d’un formulaire. L’agent neutre examine les effets du conseil, regroupe seulement
les cas de même cause et de même comportement et recherche aussi les risques
sans avertissement. Il demande au constructeur de corriger un défaut démontré,
puis vérifie la nouvelle version avant sa synthèse à Soumaila. Les décisions
d’usage, de coût ou de périmètre reviennent au propriétaire.

Conservez la décision, sa raison, son périmètre, la version et la preuve.
Réutilisez un avis seulement si le besoin, le chemin, la règle et les dépendances
pertinentes restent identiques. En cas de doute, réexaminez le cas. Chaque
contrôle obligatoire reste dû. Le nombre de conseils ne mesure pas la qualité.
Documentez les défauts récurrents et leurs contre-exemples avant de proposer
une évolution du catalogue à la revue.

## Portée et limites des contrôles

Pour les applications extérieures, le socle gère la session et l’interface
n’écrit rien dans le stockage du navigateur (Q4). React emploie
\`eslint-plugin-jsx-a11y-x\` 0.2.1 (Q5). Les styles libres sont en CSS seul
sur les deux piles (Q6). Vérifiez les versions réellement installées, les
contrôles résolus et le rapport du parcours sur le produit concerné.

Les valeurs calculées et les alias, l’étalement JSX, les définitions Ivy
écrites à la main et certains filtres CSS ou SVG peuvent échapper à l’analyse.
Examinez aussi le constructeur \`Function\` atteint par une chaîne de propriétés
et une clé \`http-equiv\` calculée. En TypeScript, \`event.view\` et
\`event.source\` restent lisibles, car ces noms servent aussi aux données. Le
contrôle juge alors l’usage de la fenêtre obtenue, par exemple son stockage.

Dans un gabarit Angular, \`$event.location\` et \`$event.parent\` sont refusés même
si l’événement porte une donnée métier. Transmettez \`$event\` au composant, qui lit
le champ.

Dans le corpus historique, 17 sondes ne rencontraient que
\`@typescript-eslint/no-explicit-any\`. Ce diagnostic porte sur la forme
explicite de \`any\`. Il ne prouve rien sur l’accès indirect une fois le type
retiré. Le refus d’un sous-chemin non exporté de \`rxjs/dist/esm/\` dépend
du respect des exports par le paquetage et reste à vérifier.

La politique de sécurité du contenu (CSP) intervient à l’exécution. Une
directive \`style-src 'unsafe-inline'\` ne garantit pas le refus des styles
en ligne. Vérifiez séparément le comportement, le rendu et l’usage au clavier.

Pour un format absent, décrivez le besoin, les solutions admises envisagées,
les contraintes et les vérifications de mise à jour. Soumettez la proposition
à une revue indépendante. Le refus reste applicable dans l’intervalle.
Pour une application existante, examinez le plan de mise à jour du lot 9
avant de modifier l’espace. Comparez ensemble \`package.json\`, \`bun.lock\`,
les scripts de support \`check-interface-styles.mjs\` et \`check-workspace.mjs\`,
les fichiers scellés de l’interface et leurs empreintes. Le guide ne réalise
aucune migration.

## Entretenir le guide

Après une modification du catalogue, générez le document depuis la racine
de l’atelier et examinez le diff. La seconde commande compare le document
publié au rendu complet.

\`\`\`sh
node tools/generator-platform/interface-docs.mjs --print > docs/agents/regles-interface.md
node tools/generator-platform/interface-docs.mjs --check
\`\`\``;

function unquote(text) {
    const fence = /^`+/.exec(text)?.[0];
    if (!fence) throw new Error('INTERFACE_DOCS_FIELD');
    const length = fence.length + (fence.length > 1 ? 1 : 0);
    const value = text.slice(length, -length);
    if (quote(value) !== text) throw new Error('INTERFACE_DOCS_FIELD');
    return value;
}

// Lire les lignes visibles, sans compléter une fiche depuis la table.
// L’appelant peut ainsi distinguer doublon, oubli et dérive de contenu.
export function parseGuide(text) {
    const [, ...blocks] = text.split(/^### /m);
    return blocks.map((block) => {
        const [content, ...rest] = block.split('\n\n<!-- fin-fiche -->');
        const [id, space, ...lines] = content.split('\n');
        const entry = { id };
        if (!id || space !== '' || rest.length !== 1)
            throw new Error('INTERFACE_DOCS_CARD ' + id);
        function take(label) {
            const line = lines.shift();
            const prefix = '- ' + label + ' ';
            if (!line?.startsWith(prefix))
                throw new Error('INTERFACE_DOCS_FIELD ' + id + ' ' + label);
            return line.slice(prefix.length);
        }
        for (const [key, label] of Object.entries(fields)) {
            const raw = take(label);
            entry[key] =
                key === 'profiles'
                    ? raw.split(', ').map(unquote)
                    : unquote(raw);
        }
        entry.proofs = take('Preuves')
            .split(', ')
            .map((link) => {
                const match =
                    /^\[([\w-]+\.test\.mjs)\]\(\.\.\/\.\.\/(tools\/generator-platform\/\1)\)$/.exec(
                        link
                    );
                if (!match) throw new Error('INTERFACE_DOCS_PROOF ' + id);
                return match[2];
            });
        if (lines.length) throw new Error('INTERFACE_DOCS_EXTRA ' + id);
        return entry;
    });
}

export function selectGuide(entries, family, profile) {
    if (!Object.hasOwn(missions, family) || !profiles.includes(profile))
        throw new Error('INTERFACE_DOCS_SELECTION');
    return entries.filter(
        (row) => row.family === family && row.profiles.includes(profile)
    );
}

function main(args) {
    if (args.length === 1 && args[0] === '--print')
        return process.stdout.write(renderGuide());
    const text = readFileSync(published, 'utf8');
    if (args.length === 1 && args[0] === '--check') {
        if (text !== renderGuide()) throw new Error('INTERFACE_DOCS_STALE');
        parseGuide(text);
        return;
    }
    if (args.length !== 2)
        throw new Error(
            'usage: interface-docs.mjs <mission> <angular-pwa|react-spa> | --print | --check'
        );
    for (const row of selectGuide(parseGuide(text), ...args)) {
        console.log(
            [
                row.id + ' [' + row.level + '] ' + row.message,
                'Risque — ' + row.risk,
                'Exemple — ' + row.example,
                'Solution — ' + row.solution,
                'Décision — ' + row.decision,
                ...row.proofs,
                '',
            ].join('\n')
        );
    }
}

if (process.argv[1] === fileURLToPath(import.meta.url))
    main(process.argv.slice(2));
