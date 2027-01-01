import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { configuration } from './configuration.mjs';
import {
    SIGNATURE,
    SIGNATURE_FILES,
} from '../generator-platform/core/atelier-signature.mjs';
import { safeRelativePath } from '../generator-platform/core/external-application-paths.mjs';

const atelier = join(import.meta.dirname, '../..');
const read = (file) => fs.readFileSync(file, 'utf8');
const json = (file) => JSON.parse(read(file));
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
const format = (value) => JSON.stringify(value, null, 2) + '\n';
function requireThat(condition, message) {
    if (!condition) throw new Error(message);
}
function command(cwd, args, { allow = [], input, quiet = false } = {}) {
    const [program, ...params] = args;
    const result = spawnSync(program, params, {
        cwd,
        input,
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024,
    });
    if (!quiet && result.stderr) process.stderr.write(result.stderr);
    if (!quiet && result.status !== 0 && result.stdout)
        process.stderr.write(result.stdout);
    requireThat(
        [0, ...allow].includes(result.status),
        `Étape arrêtée : ${program} ${params[0] ?? ''} (${result.error ?? result.status}).`
    );
    return result;
}
const git = (cwd, ...args) => command(cwd, ['git', ...args]).stdout;
const stat = (file) => fs.lstatSync(file, { throwIfNoEntry: false });

function copyProject(root, copy, verify) {
    const tracked = new Set(
        git(root, 'ls-files', '-z', '--cached').split('\0').filter(Boolean)
    );
    const files = new Set([
        ...tracked,
        ...git(root, 'ls-files', '-z', '--others', '--exclude-standard')
            .split('\0')
            .filter(Boolean),
    ]);
    for (const file of files) {
        const from = join(root, file);
        if (!stat(from)) {
            requireThat(!verify, `Fichier suivi absent : ${file}`);
            continue;
        }
        requireThat(
            stat(from).isFile() && fs.realpathSync(from) === from,
            `Fichier non local : ${file}`
        );
        fs.mkdirSync(dirname(join(copy, file)), { recursive: true });
        fs.copyFileSync(from, join(copy, file));
    }
    git(copy, 'init', '-q', '-b', 'main');
    git(copy, 'add', '-A');
    git(
        copy,
        '-c',
        'user.name=Synchronisation',
        '-c',
        'user.email=sync@example.invalid',
        'commit',
        '-qm',
        'Entrées'
    );
    return tracked;
}

function exportContract(copy, pile) {
    const server = join(copy, 'serveur');
    if (pile === 'go')
        return command(server, ['go', 'run', '.', 'contrat']).stdout;
    if (pile === 'axum')
        return command(server, [
            'cargo',
            'run',
            '--locked',
            '--quiet',
            '--',
            'contrat',
        ]).stdout;
    requireThat(pile === 'aspnet', 'Pile serveur inconnue.');
    const out = join(copy, '.git/export');
    command(server, [
        'dotnet',
        'build',
        'Service',
        '-t:Rebuild',
        '-p:OpenApiGenerateDocumentsOnBuild=true',
        `-p:OpenApiDocumentsDirectory=${out}`,
    ]);
    return read(join(out, 'contrat.json'));
}

const methods = new Set([
    'get',
    'put',
    'post',
    'delete',
    'options',
    'head',
    'patch',
    'trace',
]);
function routes(openapi) {
    return Object.entries(openapi.paths).flatMap(([path, item]) =>
        Object.keys(item)
            .filter((method) => methods.has(method))
            .map((method) => `${method.toUpperCase()} ${path}`)
    );
}
const contractRoutes = (contract) =>
    contract.operations.map(({ method, path }) => `${method} ${path}`);

function assertOperations(expected, actual) {
    for (const route of expected)
        requireThat(actual.has(route), `Opération perdue : ${route}`);
}

function stagedPatch(copy) {
    git(copy, 'add', '-A');
    return git(
        copy,
        'diff',
        '--cached',
        '--no-ext-diff',
        '--binary',
        '--full-index',
        'HEAD',
        '--'
    );
}

function synchronize(root, copy, mode, approved) {
    const verify = mode === '--verifier';
    requireThat(
        git(root, 'rev-parse', '--show-toplevel').trim() === root,
        'Lancez la commande à la racine du projet.'
    );
    const tracked = copyProject(root, copy, verify);
    const {
        service,
        pile,
        web_revision: revision,
    } = json(join(copy, configuration));
    requireThat(
        /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(service),
        'Identifiant de service invalide.'
    );
    requireThat(
        git(atelier, 'rev-parse', 'HEAD').trim() === revision,
        `Utilisez la révision web ${revision}.`
    );
    requireThat(
        read(join(copy, `serveur/${SIGNATURE.dir}-pile`)).trim() === pile,
        'La pile diffère de celle du projet.'
    );
    const web = join(copy, 'web');
    // Git ne conserve pas les dossiers vides réclamés par le manifeste.
    for (const path of json(join(web, SIGNATURE_FILES.workspaceManifest))
        .directories)
        fs.mkdirSync(join(web, safeRelativePath(path)), { recursive: true });
    const paths = ['--repository-root', copy, '--target-root', web];
    const directory = 'descriptions/service';
    const [raw, reference, decision, definition, target] = [
        'export',
        'reference',
        'decision',
        'adoption',
        'cible',
    ].map((name) => `${directory}/${name}.json`);
    const mobile = `mobile/moteur/contrats/${service}.json`;
    const mobileFile = join(copy, mobile);
    if (verify)
        for (const file of [
            'serveur/contrat.json',
            ...[raw, reference, decision, definition, target].map(
                (path) => 'web/' + path
            ),
            mobile,
        ])
            requireThat(
                tracked.has(file) && stat(join(copy, file)),
                `Projection absente ou non suivie : ${file}`
            );
    const rawExport = exportContract(copy, pile);
    const exportHash = digest(rawExport);
    const committed = read(join(copy, 'serveur/contrat.json'));
    const openapi = JSON.parse(rawExport);
    const previous =
        process.env.PROJET_BASE &&
        JSON.parse(
            git(root, 'show', `${process.env.PROJET_BASE}:serveur/contrat.json`)
        );
    const operations = new Set(routes(openapi));
    fs.mkdirSync(join(web, directory), { recursive: true });
    fs.mkdirSync(dirname(mobileFile), { recursive: true });
    const oldReference =
        stat(join(web, reference)) && json(join(web, reference));
    fs.writeFileSync(join(web, raw), rawExport);
    if (oldReference) fs.unlinkSync(join(web, reference));
    command(atelier, [
        'node',
        'tools/read-service.mjs',
        ...paths,
        '--openapi',
        join(web, raw),
        '--out',
        join(web, reference),
        ...(openapi[SIGNATURE.openapiExtension + 'contract']
            ? []
            : ['--service', service]),
    ]);
    const normalized = json(join(web, reference));
    requireThat(
        normalized.services.length === 1 &&
            normalized.services[0].id === service,
        'Identité du service différente.'
    );
    if (!verify) {
        console.log('Web · référence calculée');
        process.stdout.write(
            git(copy, 'diff', '--no-ext-diff', '--', 'web/' + reference) ||
                (!oldReference
                    ? normalized.operations
                          .map(({ method, path }) => `+ ${method} ${path}\n`)
                          .join('')
                    : 'Aucun écart.\n')
        );
        console.log('Mobile · aperçu');
        if (stat(mobileFile))
            process.stdout.write(
                command(join(copy, 'mobile'), [
                    './suivre-service',
                    service,
                    join(web, reference),
                    '--tout',
                ]).stdout
            );
        else for (const route of operations) console.log(`+ ${route}`);
    }
    assertOperations(operations, new Set(contractRoutes(normalized)));
    const readingPrefix = `${SIGNATURE.openapiExtension}reading `;
    const reading = normalized.services[0].evidence.find(({ locator }) =>
        locator.startsWith(readingPrefix)
    );
    requireThat(
        !reading ||
            JSON.parse(reading.locator.slice(readingPrefix.length))
                .access_undescribed === 0,
        'Le lecteur OpenAPI a trouvé un accès non décrit.'
    );
    if (oldReference)
        assertOperations(contractRoutes(oldReference), operations);
    if (stat(mobileFile))
        assertOperations(contractRoutes(json(mobileFile)), operations);
    if (previous) assertOperations(routes(previous), operations);
    requireThat(
        rawExport === committed,
        'Export serveur périmé. Régénérez serveur/contrat.json.'
    );
    const decisionFile = join(web, decision);
    const adoption = stat(decisionFile) && json(decisionFile);
    requireThat(
        adoption?.export_sha256 === exportHash &&
            typeof adoption.decision === 'string' &&
            adoption.decision.trim(),
        `Décision de lecture requise dans web/${decision}. Empreinte export_sha256 : ${exportHash}`
    );
    fs.writeFileSync(
        join(web, definition),
        format({
            schema_version: '1.1.0',
            kind: 'backend-contract-definition',
            contract: { ...normalized.contract, status: 'planned' },
            source: { id: 'adoption', authority: 'declared' },
            basis: {
                snapshot_uri: reference,
                sha256: digest(read(join(web, reference))),
            },
            decision: {
                snapshot_uri: decision,
                sha256: digest(read(decisionFile)),
            },
        })
    );
    const compile = [
        'node',
        'tools/compile-backend-contract.mjs',
        ...paths,
        '--adapter',
        'structured',
        '--adopt-reference',
        '--definition',
        definition,
        '--out',
        target,
    ];
    const plan = command(atelier, [...compile, '--dry-run']);
    command(atelier, [...compile, '--apply', JSON.parse(plan.stdout).plan_id]);
    assertOperations(
        operations,
        new Set(contractRoutes(json(join(web, target))))
    );
    if (stat(mobileFile))
        command(join(copy, 'mobile'), [
            './suivre-service',
            service,
            join(web, reference),
            '--adopter',
        ]);
    else
        fs.copyFileSync(
            join(web, reference),
            mobileFile,
            fs.constants.COPYFILE_EXCL
        );
    let webUpdate;
    let webReview;
    if (
        stat(join(web, 'apps')) &&
        fs
            .readdirSync(join(web, 'apps'), { withFileTypes: true })
            .some((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
    ) {
        command(web, [
            'bun',
            'install',
            '--frozen-lockfile',
            '--ignore-scripts',
        ]);
        const update = ['node', 'tools/update-app.mjs', ...paths];
        const result = command(atelier, [...update, '--dry-run'], {
            allow: [1],
            quiet: true,
        });
        if (result.status === 0) {
            requireThat(
                !verify,
                'Liaisons web périmées. Relancez la synchronisation après revue.'
            );
            const next = JSON.parse(result.stdout);
            requireThat(
                next.kind !== 'workspace',
                'Mettez d’abord à jour l’espace web avec update-app.'
            );
            process.stdout.write(result.stdout);
            webUpdate = [...update, '--expect-plan', next.plan_id];
            // Le plan natif reste lié à sa propre copie physique.
            webReview = JSON.stringify(next.apps);
        } else
            requireThat(
                result.stderr.trim() ===
                    'external application: update without change',
                result.stderr.trim()
            );
    }
    const patch = stagedPatch(copy);
    if (verify)
        requireThat(
            !patch,
            `Projections périmées ou modifiées :\n${git(copy, 'diff', '--cached', '--name-only')}`
        );
    if (!patch && !webUpdate)
        return console.log('Contrat et projections à jour.');
    const id = digest(
        JSON.stringify([
            git(copy, 'rev-parse', 'HEAD^{tree}'),
            patch,
            webReview ?? null,
        ])
    );
    console.log(git(copy, 'diff', '--cached', '--stat').trim());
    console.log(`Plan : ${id}`);
    if (mode === '--appliquer') {
        requireThat(approved === id, 'Plan modifié. Relisez un nouvel aperçu.');
        if (webUpdate) command(atelier, webUpdate);
        command(root, ['git', 'apply', '--whitespace=nowarn', '-'], {
            input: webUpdate ? stagedPatch(copy) : patch,
        });
        console.log('Plan appliqué.');
    }
}

try {
    const [root, mode, plan, ...extra] = process.argv.slice(2);
    requireThat(
        !extra.length &&
            (mode === undefined ||
                (mode === '--verifier' && !plan) ||
                (mode === '--appliquer' && /^[a-f0-9]{64}$/.test(plan ?? ''))),
        'Usage : ./synchroniser [--verifier | --appliquer <plan>]'
    );
    const copy = fs.mkdtempSync(
        join(fs.realpathSync(tmpdir()), 'projet-sync-')
    );
    try {
        synchronize(root, copy, mode, plan);
    } finally {
        fs.rmSync(copy, { recursive: true, force: true });
    }
} catch (error) {
    console.error(error.message);
    process.exitCode = 1;
}
