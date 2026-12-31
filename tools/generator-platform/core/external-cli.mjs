// CLI extérieures fermées (X3) : options exactes, plan relu obligatoire,
// messages sans pile ni chemin de l'atelier.
import { fileURLToPath } from 'node:url';

const ATELIER = fileURLToPath(new URL('../../../', import.meta.url));

// `keys` : option → clé ; `--dry-run` et `--apply <plan_id>` sont exclusifs et
// l'un des deux est obligatoire.
export function parseClosedArguments(arguments_, keys, label) {
    const options = {};
    const all = {
        ...keys,
        '--apply': 'expectedPlanId',
        '--repository-root': 'repositoryRoot',
    };
    for (let index = 0; index < arguments_.length; index += 1) {
        const argument = arguments_[index];
        if (argument === '--help') return { help: true };
        if (argument === '--dry-run') {
            if (options.dryRun) throw new Error('--dry-run is repeated');
            options.dryRun = true;
            continue;
        }
        if (!Object.hasOwn(all, argument))
            throw new Error(
                `argument not allowed with --target-root: ${argument}`
            );
        const value = arguments_[index + 1];
        if (!value || value.startsWith('--'))
            throw new Error(`${argument} requires a value`);
        if (Object.hasOwn(options, all[argument]))
            throw new Error(`${argument} is repeated`);
        options[all[argument]] = value;
        index += 1;
    }
    // M-8 : seules les options manquantes sont nommées.
    const missing = Object.keys(keys).filter(
        (argument) => !Object.hasOwn(options, keys[argument])
    );
    if (missing.length > 0)
        throw new Error(
            `${missing.join(', ')} ${missing.length > 1 ? 'are' : 'is'} required`
        );
    if (Boolean(options.dryRun) === Boolean(options.expectedPlanId))
        throw new Error(`${label} requires --dry-run or --apply <plan_id>`);
    return { external: true, ...options };
}

export function parseRecoveryPaths(argv, fail, keys) {
    const fields = { ...keys, '--repository-root': 'repositoryRoot' };
    const options = {};
    for (let index = 0; index < argv.length; index += 2) {
        const argument = argv[index];
        const value = argv[index + 1];
        if (!Object.hasOwn(fields, argument))
            fail(`Argument inconnu : ${argument}`);
        if (!value || value.startsWith('--')) fail('Valeur d’option requise.');
        const key = fields[argument];
        if (key in options) fail('Une option ne peut pas être répétée.');
        options[key] = value;
    }
    const required = Object.keys(keys);
    if (required.some((argument) => !options[keys[argument]]))
        fail(
            `${required.join(' et ')} ${required.length > 1 ? 'sont' : 'est'} requis.`
        );
    return options;
}

// Un refus du pipeline (une `Error` simple) dit son motif. Une erreur du
// système ou du programme n'en est pas un : elle peut citer autre chose que les
// entrées.
export function externalFailureText(error) {
    const { message } = error;
    if (/^(?:external |argument not allowed|--)/.test(message)) return message;
    if (message.startsWith('another generation owns'))
        return 'Une autre commande tient le verrou de cette application ; relancer quand elle est terminée.';
    const refusal =
        Object.getPrototypeOf(error) === Error.prototype && !('code' in error);
    return refusal
        ? `Génération extérieure refusée : ${message.replaceAll(ATELIER, '')}`
        : 'Génération extérieure refusée ; inspecter les entrées localement.';
}

export function reportExternalFailure(error) {
    // Rejouer une publication à jour n'est pas un échec : une suite de
    // commandes se relance telle quelle.
    if (error.message === 'external application: publication without change') {
        console.log(JSON.stringify({ status: 'unchanged' }, null, 2));
        return;
    }
    console.error(`❌ ${externalFailureText(error)}`);
    process.exitCode = 1;
}

export function publicationResult(result, appName, extra) {
    return {
        schema_version: '1.0.0',
        plan_id: result.plan_id,
        app_name: appName,
        ...extra,
        status: result.replayed ? 'already-published' : 'published',
        recovered: result.recovered,
    };
}

// I-1 : une nouvelle publication de la commande (ou de la lecture, X5) périme
// le plan et la composition des pages qui la consomment ; elles sont nommées,
// pas modifiées.
export function dependentPagesNotice(pages, subject = 'cette commande') {
    if (!pages?.length) return;
    const names = pages.map(
        ({ page_id, composition }) =>
            `${page_id} (plan${composition ? ', composition' : ''})`
    );
    console.error(
        `⚠ Pages qui consomment ${subject} : ${names.join(', ')}. Après publication, relancer compile:page-execution-plan puis generate:page-composition pour chacune.`
    );
}
