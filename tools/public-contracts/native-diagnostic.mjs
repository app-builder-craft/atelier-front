import { stripVTControlCharacters } from 'node:util';
import { readCommandDiagnostic } from '../generator-platform/core/product-command-error.mjs';
import { socleRoot } from '../generator-platform/core/socle-names.mjs';

const contractChecks = new Map([
    [
        'la fixture complète et typée est acceptée ; la sortie ne porte que les champs lus',
        'CONTRACT_FIXTURE',
    ],
    [
        'un champ non lu modifié, supprimé, ou un champ ajouté, est accepté et absent de la sortie',
        'CONTRACT_UNREAD_FIELD',
    ],
    ['un champ lu de mauvais type est refusé', 'CONTRACT_WRONG_TYPE'],
    ['un tableau à la place de l’objet est refusé', 'CONTRACT_WRONG_SHAPE'],
]);

function failedSocleTest(stderr, plan) {
    if (!plan) return;
    const root = socleRoot(plan.app_name) + '/';
    // Vitest affiche le chemin relatif au projet ou au produit. Le retour
    // provient de l'inventaire relu, sans titre, valeur ni chemin absolu.
    const failures =
        /^[ \t]*(?:[a-z0-9-]+:[ \t]+)?FAIL[ \t]+(?:(?:\|[a-z0-9-]+\||[a-z0-9-]+)[ \t]+)?((?:[a-z0-9_-][a-z0-9_.-]*\/)+[a-z0-9_-][a-z0-9_.-]*\.spec\.tsx?)(?::\d+)?([ \t].*)?\r?$/gim;
    for (const [, path, title = ''] of stripVTControlCharacters(
        stderr
    ).matchAll(failures)) {
        const file = path.startsWith(root) ? path : root + path;
        if (path.length > 240 || !Object.hasOwn(plan.files, file)) continue;
        const check = contractChecks.get(title.split(' > ').at(-1).trim());
        return check ? { test: file, check } : { test: file };
    }
}

export function failureDetails(stage, error, plan) {
    if (stage === 'SHELL_APPLY' && error?.code === 1 && !error.signal) {
        const details = readCommandDiagnostic(error.stderr);
        if (details) {
            const code = ['TYPESCRIPT', 'ESLINT'].includes(details.hint)
                ? 'PUBLIC_COMMAND_' + details.hint
                : 'PUBLIC_COMMAND_FAILED';
            const test =
                details.command === 'TEST_SOCLE'
                    ? failedSocleTest(error.stderr, plan)
                    : undefined;
            return { error: code, ...details, ...test };
        }
    }
    return { error: failureCode(error) };
}

// Ne jamais recopier une exception, même préfixée PUBLIC_, ni la sortie
// d'un outil du produit. Seuls les codes connus quittent la mesure.
const codes = new Set([
    'PUBLIC_PROJECTION_REFERENCE',
    'PUBLIC_PROJECTION_VARIANT',
    'PUBLIC_PROJECTION_TARGET',
    'PUBLIC_PROJECTION_SECURITY',
    'PUBLIC_PROJECTION_NONEMPTY_GET',
    'PUBLIC_PUBLICATION_PLAN',
    'PUBLIC_PUBLICATION_DIGEST',
    'PUBLIC_PRODUCT_REPORT',
    'PUBLIC_ENTITY_MISSING',
    'PUBLIC_PAGE',
    'PUBLIC_MODULE',
    'PUBLIC_REMOVAL_ORIGIN',
    'PUBLIC_REMOVAL_PROOF',
    'PUBLIC_CANONICAL_OPERATION',
    'PUBLIC_CANONICAL_ID',
    'PUBLIC_CANONICAL_MISSING',
    'PUBLIC_CLIENT_OPERATION',
    'PUBLIC_CLIENT_STATUS',
    'PUBLIC_CLIENT_MISSING',
    'PUBLIC_DENOMINATOR',
    'PUBLIC_CELL',
    'PUBLIC_METRICS',
    'PUBLIC_STABILITY',
    'PUBLIC_UNKNOWN_CAUSE',
    'PUBLIC_SIZE_OR_AMBIGUOUS',
    'PUBLIC_DUPLICATE_OR_MISSING_ID',
    'PUBLIC_INVALID_RENDERED',
    'PUBLIC_UNEXPLAINED_REMOVAL',
    'PUBLIC_UNEXPECTED_OPERATION',
    'PUBLIC_MISSING_OPERATION',
]);
const contextual = [
    'PUBLIC_UNKNOWN_CAUSE',
    'PUBLIC_ENTITY_GROUP',
    'PUBLIC_ENTITY_CHANGED',
    'PUBLIC_PROJECTION_OPERATION:',
    'PUBLIC_PROJECTION_ORIGIN:',
];
export function failureCode(error) {
    const message = error?.message;
    if (codes.has(message)) return message;
    if (typeof message === 'string')
        for (const code of contextual)
            if (message.startsWith(code + ' ')) return code.replace(':', '');
    if (error?.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER')
        return 'PUBLIC_CLI_BUFFER';
    if (error?.signal === 'SIGKILL') return 'PUBLIC_PROCESS_KILLED';
    if (error?.code === 'ERR_ASSERTION') return 'PUBLIC_ASSERTION';
    if (error instanceof SyntaxError) return 'PUBLIC_INVALID_JSON';
    if (typeof error?.stderr === 'string') {
        const output = error.stderr;
        if (
            output.includes(
                'external application: reviewed shell plan is stale'
            )
        )
            return 'PUBLIC_SHELL_STALE';
        if (
            output.includes(
                'external application: shell inputs changed during publication'
            )
        )
            return 'PUBLIC_SHELL_CHANGED';
        if (
            output.includes(
                'external application: product command failed under confinement'
            )
        ) {
            if (/\bTS[0-9]{4,5}\b/.test(output))
                return 'PUBLIC_COMMAND_TYPESCRIPT';
            if (/\bESLint\b/.test(output)) return 'PUBLIC_COMMAND_ESLINT';
            return 'PUBLIC_COMMAND_FAILED';
        }
        return 'PUBLIC_CLI_FAILED';
    }
    return 'PUBLIC_UNEXPECTED_FAILURE';
}
