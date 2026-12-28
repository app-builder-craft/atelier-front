import assert from 'node:assert/strict';
import { appendFileSync, readFileSync } from 'node:fs';
import { JSONC, semver } from 'bun';

const SEVEN_DAYS = 7 * 24 * 60 * 60 * 1000;
const PACKAGE = /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/;
const VERSION =
    /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;
const stableVersion = (version) => {
    const match = VERSION.exec(version);
    return match && !match[4];
};

function exceptionDeadline(name, exception) {
    const date = Date.parse(exception.reviewOn);
    assert.ok(
        Number.isSafeInteger(exception.major) &&
            exception.major > 0 &&
            typeof exception.reason === 'string' &&
            exception.reason.trim() &&
            Number.isFinite(date) &&
            new Date(date).toISOString().slice(0, 10) === exception.reviewOn,
        `Exception sans majeure, raison ou date de réexamen valide : ${name}`
    );
    return date;
}

async function comparePackage(lock, name, exception, now, fetch) {
    const identity = lock.packages?.[name]?.[0];
    assert.ok(
        identity?.startsWith(name + '@'),
        `Paquet absent du verrou : ${name}`
    );
    const locked = identity.slice(name.length + 1);
    assert.ok(VERSION.test(locked), `Version verrouillée invalide : ${name}`);

    const response = await fetch(
        'https://registry.npmjs.org/' + encodeURIComponent(name),
        {
            method: 'GET',
            headers: { Accept: 'application/json' },
            redirect: 'error',
            signal: AbortSignal.timeout(45_000),
        }
    );
    assert.ok(response.ok, `registre npm : ${name}, HTTP ${response.status}`);
    const metadata = await response.json();
    assert.equal(metadata.name, name, 'Identité du paquet au registre');
    const npmLatest = metadata['dist-tags']?.latest;
    assert.ok(
        VERSION.test(npmLatest) &&
            Object.hasOwn(metadata.versions ?? {}, npmLatest),
        `Étiquette latest absente ou invalide : ${name}`
    );
    const stable = Object.keys(metadata.versions)
        .filter(stableVersion)
        .sort(semver.order);
    const latest = stableVersion(npmLatest) ? npmLatest : stable.at(-1);
    assert.ok(latest, `Version stable absente du registre : ${name}`);

    const deadline = exception ? exceptionDeadline(name, exception) : 0;
    const actionable = stable.filter(
        (version) =>
            semver.order(version, locked) > 0 &&
            semver.order(version, latest) <= 0 &&
            !(
                now < deadline &&
                Number(version.split('.')[0]) === exception.major
            )
    );
    const dates = actionable.map((version) => {
        const date = Date.parse(metadata.time?.[version]);
        assert.ok(
            Number.isFinite(date) && date <= now,
            `Date de publication invalide : ${name}@${version}`
        );
        return date;
    });
    const first = Math.min(...dates);
    const overdue =
        now - first > SEVEN_DAYS
            ? {
                  version: actionable.at(-1),
                  since: new Date(first).toISOString().slice(0, 10),
              }
            : null;
    return { name, locked, latest, overdue };
}

export async function compareDependencies(
    lock,
    { packages, exceptions },
    { now = Date.now(), fetch = globalThis.fetch } = {}
) {
    assert.ok(
        packages.length &&
            new Set(packages).size === packages.length &&
            packages.every((name) => PACKAGE.test(name)),
        'Liste des paquets suivis invalide'
    );
    for (const name of Object.keys(exceptions))
        assert.ok(packages.includes(name), `Exception hors suivi : ${name}`);

    // Un registre incomplet fait échouer le lot entier. Le suivi ne reçoit
    // une comparaison qu’une fois tous les paquets lus.
    return Promise.all(
        packages.map((name) =>
            comparePackage(
                lock,
                name,
                Object.hasOwn(exceptions, name) ? exceptions[name] : undefined,
                now,
                fetch
            )
        )
    );
}

if (import.meta.main) {
    const settings = JSON.parse(
        readFileSync('conventions/dependency-freshness.json', 'utf8')
    );
    const lock = JSONC.parse(readFileSync('bun.lock', 'utf8'));
    const report = await compareDependencies(lock, settings);
    process.stdout.write(JSON.stringify(report, null, 2) + '\n');
    if (process.env.GITHUB_OUTPUT)
        appendFileSync(
            process.env.GITHUB_OUTPUT,
            'report=' + JSON.stringify(report) + '\n'
        );
}
