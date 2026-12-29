import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { stripVTControlCharacters } from 'node:util';

const read = (path) => fs.readFileSync(path, 'utf8');
const json = (path) => JSON.parse(read(path));

export function catalogue(bytes, root) {
    const faults = JSON.parse(bytes);
    assert(
        Array.isArray(faults) && faults.length > 0 && faults.length <= 24,
        'Liste attendue de 1 à 24 fautes.'
    );
    const groups = new Map();
    const numbers = new Set();
    for (const fault of faults) {
        const { numero, groupe, fichier, origine, fautif } = fault ?? {};
        const check = (ok, message) =>
            assert(ok, 'Faute ' + numero + ' : ' + message);
        check(
            Number.isSafeInteger(numero) && numero > 0,
            'numéro positif requis.'
        );
        check(!numbers.has(numero), 'numéro répété.');
        check([1, 2, 3, 4].includes(groupe), 'groupe entier de 1 à 4 requis.');
        for (const name of ['fichier', 'regle', 'effet'])
            check(
                typeof fault[name] === 'string' && fault[name].trim(),
                name + ' requis.'
            );
        check(
            typeof origine === 'string' && origine.length,
            'origine requise.'
        );
        check(typeof fautif === 'string', 'texte fautif requis.');
        check(
            ['grave', 'moyenne', 'légère'].includes(fault.gravite),
            'gravité invalide.'
        );
        check(
            /^libs\/[^/]+-interface\/src\/(?!.*\\).+/.test(fichier),
            'fichier hors interface.'
        );
        check(
            !fichier
                .split('/')
                .some((part) => ['', '.', '..', 'essais'].includes(part)) &&
                !fichier.endsWith('.e2e.ts'),
            'chemin ou fichier d’essai interdit.'
        );
        check(origine !== fautif, 'texte fautif identique.');
        const path = join(root, fichier);
        check(
            fs.lstatSync(path, { throwIfNoEntry: false })?.isFile(),
            'fichier absent ou lien.'
        );
        check(fs.realpathSync(path) === path, 'lien interdit.');
        const text = read(path);
        const start = text.indexOf(origine);
        const end = start + origine.length;
        check(start >= 0, 'origine absente.');
        check(text.indexOf(origine, start + 1) < 0, 'origine répétée.');
        const group = groups.get(groupe) ?? [];
        check(group.length < 6, 'six fautes au plus par groupe.');
        const overlap = group.some(
            (edit) => edit.path === path && start < edit.end && end > edit.start
        );
        check(!overlap, 'emplacements qui se recouvrent dans le même groupe.');
        group.push({ path, fichier, start, end, fautif });
        groups.set(groupe, group);
        numbers.add(numero);
    }
    return groups;
}

function apply(root, edits) {
    for (const { fichier, start, end, fautif } of edits.sort(
        (a, b) => b.start - a.start
    )) {
        const path = join(root, fichier);
        const text = read(path);
        fs.writeFileSync(path, text.slice(0, start) + fautif + text.slice(end));
    }
}

async function run(cwd, signal, command, ...args) {
    signal.throwIfAborted();
    const child = spawn(command, args, {
        cwd,
        detached: true,
        stdio: 'inherit',
        env: { ...process.env, NX_DAEMON: 'false', NX_NO_CLOUD: 'true' },
    });
    const kill = (name) => {
        if (!child.pid) return;
        try {
            process.kill(-child.pid, name);
        } catch (error) {
            if (error.code !== 'ESRCH') throw error;
        }
    };
    let stopped;
    const stop = () => {
        kill('SIGTERM');
        stopped = delay(1000).then(() => kill('SIGKILL'));
    };
    signal.addEventListener('abort', stop, { once: true });
    try {
        const code = await new Promise((done, fail) => {
            child.once('error', fail);
            child.once('close', done);
        });
        await stopped;
        signal.throwIfAborted();
        return code;
    } finally {
        signal.removeEventListener('abort', stop);
    }
}

const banc = (message) => 'Panne du banc : ' + message;
const browserError =
    /browserType\.launch|browser.*(?:closed|crashed)|worker process exited/i;

function passage(root, code, expected) {
    const file = join(root, 'tmp/pages/bilan.json');
    assert(fs.existsSync(file), banc('bilan des pages absent.'));
    const { ok, status, erreursBanc, due, finished } = json(file);
    assert(
        ['passed', 'failed'].includes(status) && erreursBanc?.length === 0,
        banc(erreursBanc?.[0] ?? 'erreur générale.')
    );
    const titles = due.map(({ title }) => title).sort();
    assert(
        titles.length === Object.keys(finished).length && titles.length,
        banc('suite incomplète.')
    );
    if (expected)
        assert.deepEqual(titles, expected, banc('suite différente du témoin.'));
    const rouges = [];
    for (const titre of titles) {
        const [test] = finished[titre] ?? [];
        assert(finished[titre]?.length === 1 && test.retry === 0, banc(titre));
        if (test.status === 'passed') continue;
        const message = stripVTControlCharacters(test.premierMessage ?? '');
        assert(
            test.status === 'failed' && message && !browserError.test(message),
            banc(titre + ' — ' + message)
        );
        rouges.push({ titre, message });
    }
    assert(
        ok ? code === 0 && !rouges.length : code === 1 && rouges.length,
        banc('résultat des pages incohérent.')
    );
    return { ok, titles, rouges };
}

const cell = (value) =>
    String(value).replaceAll('|', '\\|').replace(/\s+/g, ' ');

function save(dir, result) {
    const { commit, sha256, groupes, erreur } = result;
    const rows = groupes.flatMap(({ groupe, rouges }) =>
        rouges.length
            ? rouges.map(({ titre, message }) => [groupe, titre, message])
            : [[groupe, 'Aucun', '']]
    );
    const table = [
        '# Fautes surprises',
        '',
        'Commit `' + commit + '`',
        'Liste SHA-256 `' + sha256 + '`',
        '',
        ...(erreur ? [cell(erreur), ''] : []),
        '| Groupe | Parcours rouge | Premier message |',
        '|---|---|---|',
        ...rows.map((row) => '| ' + row.map(cell).join(' | ') + ' |'),
    ];
    fs.writeFileSync(
        join(dir, 'bilan.json'),
        JSON.stringify(result, null, 2) + '\n'
    );
    fs.writeFileSync(join(dir, 'bilan.md'), table.join('\n') + '\n');
}

async function campagne([file, option, value, ...extra], interruption) {
    const debut = performance.now();
    const minutes = option === undefined ? 30 : Number(value);
    assert(
        file &&
            !extra.length &&
            (option === undefined || option === '--limite-minutes'),
        'Usage : bun run test:fautes <fautes.json> [--limite-minutes <minutes>]'
    );
    assert(minutes > 0 && minutes <= 30, 'Limite hors de 0 à 30 minutes.');
    const limit = Math.floor(minutes * 60000);
    const deadline = AbortSignal.timeout(limit);
    const signal = AbortSignal.any([deadline, interruption]);
    const root = fs.realpathSync(process.cwd());
    const env = { ...process.env, GIT_OPTIONAL_LOCKS: '0' };
    const gitOptions = { encoding: 'utf8', timeout: 10000, env };
    const git = (...args) => execFileSync('git', args, gitOptions).trim();
    const gitRoot = fs.realpathSync(git('rev-parse', '--show-toplevel'));
    assert(gitRoot === root, 'Lancer depuis la racine du produit.');
    const commit = git('rev-parse', 'HEAD');
    const dirty = git('status', '--porcelain', '-uall');
    assert(!dirty, 'Changements non enregistrés.');
    const bytes = fs.readFileSync(file);
    const tmp = join(root, 'tmp');
    fs.mkdirSync(tmp, { recursive: true });
    assert(fs.realpathSync(tmp) === tmp, 'Dossier tmp non physique.');
    const dir = fs.mkdtempSync(join(tmp, 'fautes-'));
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const result = { commit, sha256, groupes: [] };
    console.log(dir);
    const parent = fs.realpathSync(tmpdir());
    const work = fs.mkdtempSync(join(parent, 'atelier-fautes-'));
    const archive = join(work, 'source.tar');
    const checked = async (path, label, ...args) => {
        assert((await run(path, signal, ...args)) === 0, label + ' rouge.');
    };
    const copy = async (name) => {
        const path = join(work, String(name));
        fs.mkdirSync(path);
        await checked(path, 'Copie du commit', 'tar', '-xf', archive);
        return path;
    };
    const build = async (path, label) => {
        await checked(
            path,
            label + ' : installation',
            'bun',
            'install',
            '--frozen-lockfile',
            '--ignore-scripts',
            '--backend=copyfile'
        );
        for (const script of ['build', 'lint'])
            await checked(path, label + ' : ' + script, 'bun', 'run', script);
    };
    const pages = async (path, titles) => {
        const code = await run(path, signal, 'bun', 'run', 'test:pages');
        return passage(path, code, titles);
    };
    try {
        git('archive', '-o', archive, commit);
        const start = performance.now();
        const witness = await copy('temoin');
        const groups = catalogue(bytes, witness);
        await build(witness, 'Témoin');
        const pagesStart = performance.now();
        const { ok, titles } = await pages(witness);
        const pagesTime = performance.now() - pagesStart;
        assert(ok, 'Témoin rouge.');
        const elapsed = performance.now() - debut;
        const estimate = elapsed + (performance.now() - start) * groups.size;
        console.log(`Durée totale estimée : ${Math.ceil(estimate / 1000)} s.`);
        assert(
            estimate <= limit,
            'Estimation au-delà de la limite : réduisez les groupes ou faites plusieurs passages.'
        );
        for (const [groupe, edits] of groups) {
            const path = await copy(groupe);
            apply(path, edits);
            await build(path, 'Groupe ' + groupe);
        }
        assert(
            performance.now() - debut + pagesTime * groups.size <= limit,
            'Durée restante insuffisante après les constructions.'
        );
        for (const groupe of groups.keys()) {
            const { rouges } = await pages(join(work, String(groupe)), titles);
            result.groupes.push({ groupe, rouges });
        }
    } catch (error) {
        const reason = deadline.aborted
            ? 'Limite de durée atteinte.'
            : error.message;
        result.erreur = 'Passage incomplet. ' + reason;
        throw new Error(result.erreur, { cause: error });
    } finally {
        fs.rmSync(work, { recursive: true, force: true });
        save(dir, result);
    }
}

if (
    process.argv[1] &&
    pathToFileURL(process.argv[1]).href === import.meta.url
) {
    const interruption = new AbortController();
    for (const name of ['SIGINT', 'SIGTERM'])
        process.on(name, () =>
            interruption.abort(new Error('Passage interrompu : ' + name))
        );
    try {
        await campagne(process.argv.slice(2), interruption.signal);
    } catch (error) {
        console.error(error.message);
        process.exitCode = 1;
    }
}
