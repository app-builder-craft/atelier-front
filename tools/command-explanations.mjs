import {
    SIGNATURE_FILES,
    signatureName,
} from './generator-platform/core/atelier-signature.mjs';

const RUNBOOK = 'docs/proprietaire/produit.md';

const explanations = {
    'create-app': {
        schema_version: '1.0.0',
        command: 'create-app',
        summary:
            "Crée un shell Angular/PWA ou React SPA à partir d'un application design validé.",
        runbook: RUNBOOK,
        invocations: [
            'bun run create-app --design <design.json> --experience <id> --app <nom>',
            'bun run create-app --design <design.json> --experience <id> --app <nom> --dry-run --max-input-bytes <octets> --max-input-depth <niveaux>',
            'bun run create-app --design <design.json> --experience <id> --app <nom> --dry-run',
            'bun run create-app --design <design.json> --experience <id> --app <nom> --expect-plan <plan_id>',
            'bun run create-app --design <design.json> --experience <id> --app <nom> --profile react-spa',
            'bun run create-app --target-root <racine préparée> --design <entrée relative au produit> --experience <id> --app <nom> --profile <profil> --dry-run',
            'bun run create-app --target-root <racine préparée> --design <entrée relative au produit> --experience <id> --app <nom> --profile <profil> --expect-plan <plan_id>',
        ],
        ownership: {
            creates: ['apps/<app>/**'],
            modifies: [],
            protects: [
                'le design source et ses contrats backend',
                'tout fichier hors de apps/<app>/',
            ],
            temporary: [
                'apps/.<app>.create-app-candidate-<plan_id>/**',
                'apps/.<app>.generation-lock/**',
                '<target-root>/apps/.<app>.external-candidate-<plan_id>/**',
            ],
        },
        phases: [
            {
                id: 'preconditions',
                description:
                    'Valider les arguments, le profil, le tombstone et le design avec ses contrats.',
            },
            {
                id: 'render',
                description:
                    'Rendre les fichiers, calculer leur plan et vérifier le plan attendu s’il est fourni.',
            },
            {
                id: 'candidate-checks',
                description:
                    'Écrire le candidat exact, compiler avec le compilateur natif du profil et refuser toute dérive.',
            },
            {
                id: 'publication',
                description:
                    'Publier atomiquement, puis exécuter build et lint ciblés avant la confirmation finale.',
            },
        ],
        checks: [
            'application-design schema + backend contracts',
            'inventaire et SHA-256 de chaque fichier',
            'Angular ngc --noEmit ou TypeScript tsc --noEmit selon le profil',
            'Nx build:production',
            'Nx lint',
            'mode extérieur : verrou/versions du produit, build/lint/test locaux et fermeture des entrées',
        ],
        transaction: {
            journal: null,
            lock: 'apps/.<app>.generation-lock/',
            recovery:
                'Relancer la même commande directe : le verrou mort est récupéré et un candidat ou une sortie exacts sont revérifiés.',
            resume_command: null,
            abort_command: null,
        },
    },
    'add-library': {
        schema_version: '1.0.0',
        command: 'add-library',
        summary:
            'Applique à une application un adaptateur de bibliothèque déjà qualifié.',
        runbook: RUNBOOK,
        invocations: [
            'bun run add-library --app <nom> --library <id> --dry-run',
            'bun run add-library --app <nom> --library <id>',
            'bun run add-library --app <nom> --library <id> --expect-plan <library-plan:id>',
        ],
        ownership: {
            creates: ['un commit Git fast-forward sur la branche courante'],
            modifies: ['apps/<app>/**'],
            protects: [
                'package.json et bun.lock à la racine',
                'tout fichier hors de apps/<app>/',
                'la branche courante avant la publication finale',
            ],
            temporary: [
                `<os-temp>/${signatureName('library-apply-')}*/workspace/**`,
                `<os-temp>/${signatureName('library-home-')}*/**`,
            ],
        },
        phases: [
            {
                id: 'preconditions',
                description:
                    'Exiger un dépôt propre, une branche attachée et aucune ancienne transaction.',
            },
            {
                id: 'qualified-track',
                description:
                    'Vérifier versions, paquets, provenance, attestation et adaptateur qualifié.',
            },
            {
                id: 'candidate',
                description: 'Créer un worktree Git détaché et jetable.',
            },
            {
                id: 'adapter',
                description:
                    "Appliquer l'adaptateur plateforme dans le candidat uniquement.",
            },
            {
                id: 'install-without-scripts',
                description:
                    'Installer depuis le lockfile gelé, sans scripts de dépendances.',
            },
            {
                id: 'targeted-checks',
                description:
                    "Formater puis exécuter les targets disponibles de l'application.",
            },
            {
                id: 'plan',
                description:
                    'Calculer le change-set applicatif et le plan reproductible.',
            },
            {
                id: 'publication',
                description:
                    'Créer le commit candidat puis publier par fast-forward Git.',
            },
        ],
        checks: [
            'piste compatible unique et verified',
            'empreintes de qualification et adaptateur exactes',
            'bun install --frozen-lockfile --ignore-scripts',
            'Nx build obligatoire',
            'Nx lint si présent',
            'Nx test si présent',
            'change-set limité à apps/<app>/',
            'HEAD inchangé avant fast-forward',
        ],
        transaction: {
            journal: null,
            lock: null,
            recovery:
                'Avant le fast-forward, le workspace principal reste intact et la commande peut être relancée ; après, le commit est complet.',
            resume_command: null,
            abort_command: null,
        },
    },
};

explanations['prepare:application-workspace'] = {
    schema_version: '1.0.0',
    command: 'prepare:application-workspace',
    summary:
        'Prépare un workspace Nx/Bun séparé, possédé et lié à un plan explicite, sans installer ni créer une application.',
    runbook: RUNBOOK,
    invocations: [
        'bun run prepare:application-workspace --target-root <absolu> --profiles angular-pwa,react-spa --github-repository <owner/repo> --review-owner <login> [--prefix <préfixe>] --dry-run',
        'bun run prepare:application-workspace --target-root <absolu> --profiles angular-pwa,react-spa --github-repository <owner/repo> --review-owner <login> [--prefix <préfixe>] --apply <plan_id>',
    ],
    ownership: {
        creates: [
            `<target-root>/{package.json,nx.json,tsconfig.base.json,configurations,${SIGNATURE_FILES.support}/**}`,
        ],
        modifies: [],
        protects: [
            'atelier et autres dépôts',
            'entrées et applications existantes du produit',
            'tout fichier étranger',
        ],
        temporary: [
            '<parent>/.<product>.workspace-candidate-<plan_id>/**',
            '<parent>/.<product>.generation-lock/**',
        ],
    },
    phases: [
        {
            id: 'preconditions',
            description:
                'Vérifier chemin physique, séparation, profils, identités et provenance des outils.',
        },
        {
            id: 'render',
            description:
                'Rendre les seuls fichiers techniques, qualifier leurs versions et calculer le plan lié à la destination.',
        },
        {
            id: 'publication',
            description:
                'En apply seulement, vérifier le plan, verrouiller et publier le candidat exact sans écraser un arbre étranger.',
        },
        {
            id: 'ownership',
            description:
                'Revérifier les octets possédés ; prepared ne signifie ni installation ni compilation réussie.',
        },
    ],
    checks: [
        'chemin absolu physique',
        'aucun dépôt imbriqué',
        'aucun lien',
        'provenance SHA-256',
        'versions directes exactes',
        'ownership et inventaire fermés',
    ],
    transaction: {
        journal: null,
        lock: '<parent>/.<product>.generation-lock/',
        recovery:
            'Reprendre le même plan : candidat partiel exact complété, arbre étranger préservé ; aucune suppression automatique.',
        resume_command: null,
        abort_command: null,
    },
};

explanations['read:service'] = {
    schema_version: '1.0.0',
    command: 'read:service',
    summary:
        'Lit un service OpenAPI et écrit son contrat hors du parcours de génération.',
    runbook: RUNBOOK,
    invocations: [
        'bun run read:service --openapi <fichier> --service <nom> --out <contrat.json>',
        'bun run read:service --openapi <source.json> --openapi-overlay <overlay.json> --out <contrat.json>',
    ],
    ownership: {
        creates: ['<contrat.json>'],
        modifies: [
            '<contrat.json> si le contrat existant décrit le même service',
        ],
        protects: [
            'la source, le complément, ses pièces et les fichiers étrangers',
        ],
        temporary: ['<dossier de sortie>/.read-service-*/contract.json'],
    },
    phases: [
        {
            id: 'reading',
            description:
                'Lire les fichiers dans les limites du compilateur, établir l’identité et suivre le mode de lecture du contrat.',
        },
        {
            id: 'publication',
            description:
                'Vérifier la sortie existante, puis publier le contrat complet de façon atomique.',
        },
    ],
    checks: [
        'fichiers physiques, sans lien symbolique',
        'budgets de taille et de profondeur',
        'empreintes de la source et des preuves du complément',
        'schéma du contrat canonique',
        'identité du service avant remplacement',
    ],
    transaction: {
        journal: null,
        lock: null,
        recovery:
            'Relancer avec les mêmes entrées pour obtenir le même contrat.',
        resume_command: null,
        abort_command: null,
    },
};

export const EXPLAINED_COMMANDS = Object.freeze(Object.keys(explanations));

export function commandExplanation(command) {
    if (!Object.hasOwn(explanations, command)) {
        throw new Error(`Commande non explicable : ${command}`);
    }
    return structuredClone(explanations[command]);
}

export function formatCommandExplanation(command) {
    return `${JSON.stringify(commandExplanation(command), null, 2)}\n`;
}
