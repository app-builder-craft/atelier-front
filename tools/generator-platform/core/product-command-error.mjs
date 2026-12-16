import { stripVTControlCharacters } from 'node:util';
import { interfaceLibraryName, socleLibraryName } from './socle-names.mjs';

const targets = new Map([
    ['lint', 'LINT'],
    ['test', 'TEST'],
]);
const projects = (app) =>
    new Map([
        [app, 'SHELL'],
        [socleLibraryName(app), 'SOCLE'],
        [interfaceLibraryName(app), 'INTERFACE'],
    ]);

function commandCode([bin, verb, label], app) {
    if (verb === '-p') {
        if (label?.startsWith('{{candidate}}/tmp/candidate-compiler-'))
            return 'COMPILE_INTERFACE';
        if (label?.startsWith('{{candidate}}/libs/')) return 'COMPILE_SOCLE';
    }
    if (verb === 'run' && app && label) {
        if (label === app + ':build:production') return 'BUILD_PRODUCTION';
        const [name, target, extra] = label.split(':');
        const layer = projects(app).get(name);
        if (layer && targets.has(target) && extra === undefined)
            return targets.get(target) + '_' + layer;
    }
    if (bin?.endsWith('/check-workspace.mjs') && !verb) return 'WORKSPACE';
    return 'OTHER';
}

// Indices dans les seules sorties de la commande en échec. Un texte du
// produit ne prouve ni la cause d'un signal ni un épuisement de mémoire.
const hints = new Map([
    ['HEAP_LIMIT', /JavaScript heap out of memory/i],
    ['DISK_FULL', /\bENOSPC\b/],
    ['ACCESS', /\b(?:EACCES|EROFS|EPERM)\b/],
    ['FILE_LIMIT', /\b(?:EMFILE|ENFILE)\b/],
    ['MESSAGES', /\bMESSAGE_(?:CODE|CHECK)_/],
    ['STACK_LIMIT', /Maximum call stack size exceeded/],
    ['TYPESCRIPT', /\bTS\d{4,5}\b/],
    ['ANGULAR', /\bNG\d{3,5}\b/],
    ['BUDGET', /exceeded maximum budget/i],
    ['MODULE', /Cannot find (?:module|package)|Could not resolve/i],
    ['ESLINT', /\bESLint\b|@typescript-eslint\/|@angular-eslint\//i],
    ['ASSERTION', /\bAssertionError\b/],
    ['NX_GRAPH', /Failed to process project graph/i],
    ['NX_WORKER', /plugin worker/i],
    ['KILLED', /\bKilled\b/],
]);
const exits = new Set([1, 2, 125, 126, 127, 134, 137, 139, 143]);

// La capture du processus est déjà bornée. Limiter aussi la copie utilisée
// pour le diagnostic, en conservant le début et la fin de chaque flux.
function sample(text = '') {
    return text.length <= 65536
        ? text
        : text.slice(0, 32768) + '\n' + text.slice(-32768);
}

export class ProductCommandError extends Error {
    constructor(argv, app, { status, signal, stdout, stderr }) {
        super(
            `external application: product command failed under confinement (code ${status ?? 'null'}${signal ? `, signal ${signal}` : ''})`
        );
        const text = stripVTControlCharacters(
            sample(stderr) + '\n' + sample(stdout)
        );
        const hint =
            [...hints].find(([, pattern]) => pattern.test(text))?.[0] ?? 'NONE';
        this.diagnostic = [commandCode(argv, app), hint].join(' ');
    }
}

export function commandSuffix(error) {
    return error instanceof ProductCommandError
        ? ' [' + error.diagnostic + ']'
        : '';
}

const commands = new Set([
    'COMPILE_SOCLE',
    'COMPILE_INTERFACE',
    'BUILD_PRODUCTION',
    'WORKSPACE',
    'OTHER',
    ...[...targets.values()].flatMap((target) =>
        [...projects('app').values()].map((layer) => target + '_' + layer)
    ),
]);

// Seule la dernière ligne de create-app fait foi. Ne jamais renvoyer une
// capture libre, même si une commande précédente imite le suffixe.
export function readCommandDiagnostic(stderr) {
    if (typeof stderr !== 'string') return;
    const tail = stderr.slice(-256);
    const match =
        /❌ external application: product command failed under confinement \(code (null|\d{1,3})(?:, signal (SIG[A-Z]+))?\) \[([A-Z_]+) ([A-Z_]+)\]\n?$/.exec(
            tail
        );
    if (!match) return;
    const [, status, signal, command, hint] = match;
    if (!commands.has(command) || (hint !== 'NONE' && !hints.has(hint))) return;
    const exit = signal
        ? 'SIGNAL'
        : exits.has(Number(status))
          ? 'EXIT_' + Number(status)
          : 'OTHER';
    return { command, exit, hint };
}
