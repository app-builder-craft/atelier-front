import { readFileSync, writeFileSync, chmodSync, lstatSync } from 'node:fs';
import { join } from 'node:path';
import { parse, stringify } from 'yaml';
import {
    SIGNATURE_FILES,
    toolEnv,
} from '../generator-platform/core/atelier-signature.mjs';

export const configuration = '.github/projet.json';
const here = import.meta.dirname;
const output = (job) => `needs.selection.outputs.${job}`;
const expression = (code) => '${{ ' + code + ' }}';
const jobs = ['serveur', 'web', 'mobile', 'synchronisation'];

export function configure(root, { relecteur, pile }, refresh) {
    const read = (file) => readFileSync(join(root, file), 'utf8');
    const model = (side, type) => read(`${side}/.github/${type}.yml`);
    const emit = (file, bytes) => {
        const path = join(root, file);
        const stat = lstatSync(path, { throwIfNoEntry: false });
        if (stat && (!stat.isFile() || stat.nlink !== 1))
            throw new Error(`Fichier non local : ${file}`);
        if (stat && !refresh && read(file) !== bytes)
            throw new Error(`Fichier déjà occupé : ${file}`);
        if (!stat || refresh)
            writeFileSync(path, bytes, { flag: stat ? 'w' : 'wx' });
    };
    for (const file of [
        '.github',
        '.github/workflows',
        'serveur',
        'mobile',
        'web',
    ]) {
        if (!lstatSync(join(root, file)).isDirectory())
            throw new Error(`Dossier non local : ${file}`);
    }
    const garde = model('serveur', 'workflows/garde').replace(
        /^( +SERVICE:) \.(?= )/m,
        '$1 serveur'
    );
    if (!/^ +SERVICE: serveur /m.test(garde))
        throw new Error('SERVICE introuvable dans la garde.');
    const mobile = parse(model('mobile', 'workflows/verify')).jobs.verify;
    const web = parse(model('web', 'workflows/verify')).jobs['product-verify'];
    const serveur = parse(model('serveur', 'workflows/verify')).jobs.verify;
    for (const step of serveur.steps.filter((item) =>
        item.uses?.startsWith('./')
    )) {
        step.uses = step.uses.replace('./', './serveur/');
        step.with.service = 'serveur';
    }
    const webGuard = web.steps.find((step) =>
        step.run?.includes('Séparez la modification')
    );
    webGuard.run = webGuard.run.replace(
        '.github/*) controls',
        '.github/*|synchroniser|essayer|serveur/Makefile) controls'
    );
    delete mobile.name;
    mobile.defaults = { run: { 'working-directory': 'mobile' } };
    const checkout = web.steps[0];
    const selection = {
        'runs-on': web['runs-on'],
        outputs: Object.fromEntries(
            jobs.map((job) => [job, expression(`steps.choix.outputs.${job}`)])
        ),
        steps: [
            checkout,
            {
                id: 'choix',
                run: '.github/controle selection >> "$GITHUB_OUTPUT"',
            },
            web.steps.find((step) =>
                step.uses?.startsWith('actions/setup-node@')
            ),
            { run: `node web/${SIGNATURE_FILES.support}/scan-history.mjs` },
        ],
    };
    const synchronisation = {
        'runs-on': serveur['runs-on'],
        steps: [
            checkout,
            {
                id: 'source',
                run: `revision=$(jq -er '.web_revision | select(test("^[0-9a-f]{40}$"))' ${configuration})\nprintf 'revision=%s\\n' "$revision" >> "$GITHUB_OUTPUT"`,
            },
            {
                uses: checkout.uses,
                with: {
                    repository: 'app-builder-craft/atelier-web',
                    ref: expression('steps.source.outputs.revision'),
                    path: 'copie-web',
                    'persist-credentials': false,
                },
            },
            ...web.steps.filter((step) =>
                /^(actions\/setup-node|oven-sh\/setup-bun)@/.test(
                    step.uses ?? ''
                )
            ),
            ...serveur.steps.slice(1),
            {
                run: `export ${toolEnv('WEB')}="$RUNNER_TEMP/atelier-web"\nmv copie-web "$RUNNER_TEMP/atelier-web"\n(cd "$RUNNER_TEMP/atelier-web" && bun install --frozen-lockfile --ignore-scripts)\nPROJET_BASE=$(git rev-parse HEAD^1) ./synchroniser --verifier`,
            },
        ],
    };
    const workflow = {
        name: 'Contrôles du projet',
        on: { pull_request: { branches: ['main'] } },
        permissions: { contents: 'read' },
        env: { TZ: 'UTC' },
        jobs: {
            selection,
            ...Object.fromEntries(
                Object.entries({ serveur, web, mobile, synchronisation }).map(
                    ([job, settings]) => [
                        job,
                        {
                            ...settings,
                            needs: 'selection',
                            if: `${output(job)} == 'true'`,
                        },
                    ]
                )
            ),
            projet: {
                name: 'Projet',
                'runs-on': web['runs-on'],
                if: 'always()',
                needs: ['selection', ...jobs],
                steps: [
                    checkout,
                    {
                        env: Object.fromEntries([
                            ['SELECTION', expression('needs.selection.result')],
                            ...jobs.flatMap((job) => [
                                [job.toUpperCase(), expression(output(job))],
                                [
                                    `${job.toUpperCase()}_RESULTAT`,
                                    expression(`needs.${job}.result`),
                                ],
                            ]),
                        ]),
                        run:
                            '.github/controle verdict "$SELECTION" ' +
                            jobs
                                .map(
                                    (job) =>
                                        `"$${job.toUpperCase()}" "$${job.toUpperCase()}_RESULTAT"`
                                )
                                .join(' '),
                    },
                ],
            },
        },
    };
    const updates = ['serveur', 'mobile'].flatMap((side) =>
        parse(read(`${side}/.github/dependabot.yml`)).updates.map((entry) => {
            const directory = (path) =>
                path === '/' && entry['package-ecosystem'] === 'github-actions'
                    ? path
                    : `/${side}${path === '/' ? '' : path}`;
            if (entry.directories)
                entry.directories = entry.directories.map(directory);
            else entry.directory = directory(entry.directory);
            return entry;
        })
    );
    const { packages } = JSON.parse(
        read(`web/${SIGNATURE_FILES.workspaceManifest}`)
    );
    if (!packages || typeof packages !== 'object' || Array.isArray(packages))
        throw new Error('Paquets scellés absents du manifeste web.');
    updates.push({
        'package-ecosystem': 'bun',
        directory: '/web',
        schedule: { interval: 'weekly' },
        ignore: Object.keys(packages)
            .sort()
            .map((name) => ({ 'dependency-name': name })),
    });
    const watched = new Set();
    for (const entry of updates) {
        for (const directory of entry.directories ?? [entry.directory]) {
            const key = entry['package-ecosystem'] + ':' + directory;
            if (
                !directory?.startsWith('/') ||
                watched.has(key) ||
                !lstatSync(join(root, directory)).isDirectory()
            )
                throw new Error(
                    `Dossier Dependabot absent ou en double : ${key}`
                );
            watched.add(key);
        }
    }
    emit('.github/workflows/garde.yml', garde);
    emit('.github/workflows/projet.yml', stringify(workflow, { lineWidth: 0 }));
    emit(
        '.github/workflows/versions-atelier.yml',
        model('web', 'workflows/versions-atelier')
    );
    emit('.github/dependabot.yml', stringify({ version: 2, updates }));
    const owners = read('web/.github/CODEOWNERS');
    if (owners.trim() !== `* @${relecteur}`)
        throw new Error('Relecteur différent du modèle web.');
    emit('.github/CODEOWNERS', owners);
    if (pile === 'go')
        emit(
            '.github/gitleaks.toml',
            read('web/.gitleaks.toml') +
                '\n' +
                readFileSync(join(here, 'gitleaks-go.toml'), 'utf8')
        );
    for (const [source, file] of [
        ['AGENTS.md', 'AGENTS.md'],
        ['controle', '.github/controle'],
        ['synchroniser', 'synchroniser'],
        ['essayer', 'essayer'],
    ]) {
        const template = join(here, source);
        if (!lstatSync(template, { throwIfNoEntry: false })) continue;
        if (
            refresh &&
            file === 'AGENTS.md' &&
            lstatSync(join(root, file), { throwIfNoEntry: false })
        )
            continue;
        emit(file, readFileSync(template, 'utf8'));
        chmodSync(join(root, file), lstatSync(template).mode & 0o777);
    }
}
