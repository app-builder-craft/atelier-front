// X4-config, NGINX-FRAICHEUR (b) : fraîcheur de l'empreinte de l'image nginx,
// trois issues fermées, sans réseau (exécutable docker témoin). La forme du
// Dockerfile relève de (a) : check-nginx-image.test.mjs.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import {
    checkNginxDigest,
    configuredCooldownDays,
    writeStepOutput,
} from './check-nginx-digest.mjs';
import {
    pinnedNginxImage,
    readNginxHarnessDockerfile,
} from './check-nginx-image.mjs';
import { toolEnv } from './core/atelier-signature.mjs';

const dockerfile = readNginxHarnessDockerfile();
const pinned = pinnedNginxImage(dockerfile);
const inspect = (digest) => () => ({
    status: 0,
    signal: null,
    stdout: `Name:      docker.io/library/nginx:${pinned.tag}\nMediaType: application/vnd.oci.image.index.v1+json\nDigest:    ${digest}\n\nManifests:\n  Name: x\n`,
    stderr: '',
});

test('X4-config : concordance, empreinte périmée et vérification impossible', async () => {
    let seen;
    const ok = await checkNginxDigest(
        dockerfile,
        (args) => {
            seen = args;
            return inspect(pinned.digest)();
        },
        { cooldownDays: 0 }
    );
    assert.deepEqual(seen, [
        'buildx',
        'imagetools',
        'inspect',
        `nginx:${pinned.tag}`,
    ]);
    assert.deepEqual(ok, {
        code: 0,
        message: `${toolEnv('NGINX_DIGEST_OK')} nginx:${pinned.tag}`,
    });
    // Contre-test 1 : le tag a bougé, l'empreinte épinglée est périmée.
    const stale = await checkNginxDigest(
        dockerfile,
        inspect(`sha256:${'0'.repeat(64)}`),
        { cooldownDays: 0 }
    );
    assert.equal(stale.code, 1);
    assert.match(
        stale.message,
        new RegExp(`^${toolEnv('NGINX_DIGEST_STALE')} .* empreinte périmée$`)
    );
    // Contre-test 2 : registre en panne, délai dépassé, réponse illisible.
    const unverifiable = [
        () => ({
            status: 1,
            signal: null,
            stdout: '',
            stderr: 'registry unavailable',
        }),
        () => ({ status: null, signal: 'SIGTERM', stdout: '', stderr: '' }),
        () => ({ error: new Error('ETIMEDOUT'), status: null }),
        () => {
            throw new Error('spawn docker ENOENT');
        },
        () => ({
            status: 0,
            signal: null,
            stdout: 'pas de digest',
            stderr: '',
        }),
        () => ({
            status: 0,
            signal: null,
            stdout: `Digest: ${pinned.digest}\nDigest: sha256:${'1'.repeat(64)}\n`,
            stderr: '',
        }),
    ];
    // Un appel en échec qui imprime pourtant la bonne empreinte reste
    // « vérification impossible » : le code de sortie prime.
    unverifiable.push(() => ({
        status: 1,
        signal: null,
        stdout: `Digest: ${pinned.digest}\n`,
        stderr: 'registry error',
    }));
    for (const run of unverifiable) {
        const outcome = await checkNginxDigest(dockerfile, run, {
            cooldownDays: 0,
        });
        assert.equal(outcome.code, 2);
        assert.match(
            outcome.message,
            new RegExp(
                `^${toolEnv('NGINX_DIGEST_UNVERIFIABLE')} .* vérification impossible$`
            )
        );
    }
    assert.equal(
        (
            await checkNginxDigest(
                'FROM nginx:1.31-alpine\n',
                () => assert.fail('aucun appel'),
                { cooldownDays: 0 }
            )
        ).code,
        2
    );
});

const other = `sha256:${'0'.repeat(64)}`;
const DAY = 24 * 60 * 60 * 1000;

test('tolérance dérivée du cooldown : 0 jour = tout écart est périmé, sans lecture de date', async () => {
    const outcome = await checkNginxDigest(dockerfile, inspect(other), {
        cooldownDays: 0,
        lastUpdated: () => assert.fail('aucune date lue à 0 jour'),
    });
    assert.equal(outcome.code, 1);
});

test('tolérance dérivée du cooldown : N jours, écart dans le délai ou périmé, date illisible = 2', async () => {
    const now = Date.UTC(2026, 10, 30);
    const at = (daysAgo) => () => Promise.resolve(now - daysAgo * DAY);
    const run = (cooldownDays, lastUpdated) =>
        checkNginxDigest(dockerfile, inspect(other), {
            cooldownDays,
            lastUpdated,
            now,
        });
    const outcome = await run(3, at(2));
    assert.equal(outcome.code, 0);
    assert.match(outcome.message, /WITHIN_COOLDOWN/);
    assert.equal((await run(3, at(3))).code, 1);
    assert.equal((await run(3, at(5))).code, 1);
    for (const lastUpdated of [
        () => Promise.reject(new Error('HTTP 500')),
        () => Promise.resolve(Number.NaN),
        () => {
            throw new Error('réseau');
        },
    ])
        assert.equal((await run(3, lastUpdated)).code, 2);
    // Une concordance reste 0 sans lire de date.
    assert.equal(
        (
            await checkNginxDigest(dockerfile, inspect(pinned.digest), {
                cooldownDays: 3,
                lastUpdated: () => assert.fail('aucune date'),
            })
        ).code,
        0
    );
});

test('configuration Dependabot illisible ou sans cooldown valide : issue 2, jamais le défaut supposé', async () => {
    for (const cooldownDays of [null, undefined, -1, 0.5, '0', Number.NaN]) {
        const outcome = await checkNginxDigest(
            dockerfile,
            () => assert.fail('aucun appel sans tolérance lisible'),
            { cooldownDays }
        );
        assert.equal(outcome.code, 2, String(cooldownDays));
        assert.match(outcome.message, /cooldown\.default-days illisible/);
    }
    assert.equal(configuredCooldownDays(), 0, 'réel : 0 jour');
    const root = mkdtempSync(join(tmpdir(), 'nginx-cooldown-'));
    try {
        for (const [label, text] of [
            ['absent', 'version: 2\nupdates: []\n'],
            ['yaml invalide', 'updates: [\n'],
            [
                'sans cooldown',
                "version: 2\nupdates:\n  - package-ecosystem: docker\n    directory: '/tools/generator-platform/nginx-harness'\n",
            ],
        ]) {
            const path = join(root, 'dependabot.yml');
            writeFileSync(path, text);
            assert.equal(configuredCooldownDays(path), null, label);
        }
        assert.equal(configuredCooldownDays(join(root, 'absent.yml')), null);
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('sortie d’étape : le code est écrit dans GITHUB_OUTPUT, et nulle part sans lui', () => {
    const root = mkdtempSync(join(tmpdir(), 'nginx-output-'));
    try {
        const path = join(root, 'output');
        writeFileSync(path, 'autre=1\n');
        writeStepOutput(1, { GITHUB_OUTPUT: path });
        writeStepOutput(2, { GITHUB_OUTPUT: path });
        assert.equal(readFileSync(path, 'utf8'), 'autre=1\ncode=1\ncode=2\n');
        assert.doesNotThrow(() => writeStepOutput(1, {}));
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});
