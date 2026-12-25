// Connexion DIRECTE (première application réelle, F29) : la réponse n'est jugée
// que sur ce que la session lit. Un champ non lu, absent, en trop ou d'un autre
// type, ne ferme plus l'entrée et n'est pas gardé ; un champ lu et faux la
// ferme toujours. Les autres commandes jugent chaque champ déclaré. Commandes publiées
// dans un produit extérieur, sur les deux piles, puis exécutées.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';

import '@angular/localize/init';
import ts from 'typescript';

import { sessionRenderConfiguration } from './core/application-design-session.mjs';
import { validateActionRequestV2ExecutionModel } from './core/action-request-v2-compiler.mjs';
import {
    planExternalActionRequest,
    sessionApplication,
} from './core/external-action-request.mjs';
import { opensSession } from './core/published-session.mjs';
import { composedSession } from './core/session-protocol.mjs';
import { renderSessionProjection } from './renderers/angular-application-session-renderer.mjs';
import { pascalCase } from './renderers/shared.mjs';
import { createApplicationSessionFixture } from './test-support/application-session-fixture.mjs';
import { sessionApp } from './test-support/external-publication-fixture.mjs';
import { writeExternalActionDefinitions } from './test-support/external-session-fixture.mjs';
import {
    CHALLENGE_APP,
    createChallengeProduct,
} from './test-support/session-challenge-product.mjs';

// Les textes du produit ne sont pas l'objet de cette preuve.
const TEXTS =
    'data:text/javascript,export const m = new Proxy({}, { get: () => () => "texte" });';

// Modules purs, transpilés et chargés tels quels.
async function load(t, files) {
    const root = await mkdtemp(join(tmpdir(), 'session-reading-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    for (const [path, content] of Object.entries(files)) {
        const { outputText } = ts.transpileModule(content, {
            compilerOptions: {
                module: ts.ModuleKind.ESNext,
                target: ts.ScriptTarget.ES2022,
            },
        });
        const target = join(root, path.replace(/\.ts$/, '.mjs'));
        await mkdir(dirname(target), { recursive: true });
        await writeFile(
            target,
            outputText
                .replace(/from '(\.\/[^']+)'/g, "from '$1.mjs'")
                .replace(/from '(?:\.\.\/)+i18n\/messages'/, `from '${TEXTS}'`)
        );
    }
    return (path) => import(pathToFileURL(join(root, path + '.mjs')).href);
}

async function command(t, product, definitionPath) {
    const plan = await planExternalActionRequest({
        ...product.base,
        definitionPath,
    });
    const at = `/actions/${plan.action_id}/`;
    const local = Object.fromEntries(
        Object.entries(plan.files)
            .filter(([path]) => path.includes(at))
            .map(([path, content]) => [path.split(at)[1], content])
    );
    const model = JSON.parse(local['execution-model.json']);
    const open = await load(
        t,
        Object.fromEntries(
            Object.entries(local).filter(([path]) =>
                /^src\/(?:response|models|.+\.decoder)[^/]*\.ts$/.test(path)
            )
        )
    );
    const decoder = await open(`src/${plan.action_id}.decoder`);
    return {
        model,
        files: local,
        decode: decoder[`decode${pascalCase(plan.action_id)}Response`],
    };
}

// Toutes les places d'une réponse, tables et listes comprises.
const places = (value, path = []) =>
    value && typeof value === 'object'
        ? Object.entries(value).flatMap(([key, entry]) => [
              [...path, key],
              ...places(entry, [...path, key]),
          ])
        : [];
const at = (value, path) => path.reduce((node, key) => node[key], value);

for (const [profile, domain] of [
    ['angular-pwa', 'observatory'],
    ['react-spa', 'equipment-hire'],
])
    test(`${profile} : la connexion directe ne juge que ce que la session lit`, async (t) => {
        const product = await sessionApp(t, domain, undefined, profile);
        const { definitions, enter } = await writeExternalActionDefinitions(
            product.root,
            domain
        );
        const login = await command(t, product, enter);
        assert.equal(
            login.model.actions[0].transport.response_reading,
            'session'
        );
        assert.deepEqual(
            validateActionRequestV2ExecutionModel(login.model),
            []
        );
        const fixture = await createApplicationSessionFixture({ domain });
        t.after(() => rm(fixture.root, { recursive: true, force: true }));
        const config = sessionRenderConfiguration(
            fixture.design,
            fixture.design.experiences[0]
        );
        const session = await (
            await load(t, {
                'session.projection.ts': renderSessionProjection(
                    false,
                    false,
                    true
                ),
            })
        )('session.projection');
        const { wireResponse: wire, names: n } = fixture;
        const prefix = wire === fixture.sessionResult ? [] : ['payload'];
        const enterWith = (body) => {
            const result = login.decode(body);
            // Comme la composition : seuls les champs présents sont transmis.
            const canonical = Object.create(null);
            for (const { name, source_field } of login.model.actions[0]
                .result_model.fields)
                if (result[name] !== undefined)
                    canonical[source_field] = result[name];
            return JSON.parse(
                session.serializeTabSession(
                    session.projectSession(session.snapshot(canonical), config),
                    'app',
                    'digest'
                )
            );
        };
        const expected = enterWith(wire);
        assert.equal(expected.token, 'fixture-token-value');
        const label = (item) => item[n.label];
        assert.deepEqual(expected.menu.map(label), ['Catalogue']);
        assert.deepEqual(
            Object.keys(expected.menu[0]).sort(),
            [n.label, n.path, n.children].sort(),
            'le menu gardé n’a que ce qui est lu'
        );
        // Chaque place de la réponse, retirée, puis d'un autre type : la même
        // session, ou aucune. Ce qui est lu ferme, le reste jamais.
        const pointers = [
            ...Object.values(config.projection),
            ...config.stages.map(({ predicate }) => predicate.pointer),
        ].map((pointer) => [...prefix, ...pointer.slice(1).split('/')]);
        const inside = (path, parent) =>
            parent.every((key, index) => path[index] === key);
        const isRead = (path) =>
            path.length <= prefix.length ||
            (prefix.length && path[0] !== prefix[0]) ||
            pointers.some(
                (pointer) =>
                    inside(pointer, path) ||
                    (inside(path, pointer) &&
                        // Sous le sujet et le menu, seules leurs lectures.
                        ![n.menu, n.subject].includes(pointer.at(-1))) ||
                    (pointer.at(-1) === n.menu &&
                        inside(path, pointer) &&
                        (path.length === pointer.length ||
                            [n.label, n.path, n.children].includes(
                                path.at(-1)
                            ) ||
                            /^\d+$/.test(path.at(-1))))
            );
        const unread = places(wire).filter((path) => !isRead(path));
        assert.ok(unread.length >= 6, JSON.stringify(unread));
        for (const path of unread)
            for (const change of [
                (parent, key) => delete parent[key],
                (parent, key) => (parent[key] = { autre: ['type'] }),
                (parent, key) => (parent[key + '-en-trop'] = 'inconnu'),
            ]) {
                const body = structuredClone(wire);
                change(at(body, path.slice(0, -1)), path.at(-1));
                assert.deepEqual(enterWith(body), expected, path.join('/'));
            }
        for (const pointer of pointers)
            for (const change of [
                (parent, key) => delete parent[key],
                (parent, key) => (parent[key] = 12),
            ]) {
                // Un prédicat « is-null » lit toute valeur ; seule l'absence
                // le contredit. Le menu absent vaut un menu vide.
                const body = structuredClone(wire);
                change(at(body, pointer.slice(0, -1)), pointer.at(-1));
                const removed = at(body, pointer) === undefined;
                const tolerated = removed
                    ? pointer.at(-1) === n.menu
                    : pointer.at(-1) === n.accepted;
                if (tolerated) assert.ok(enterWith(body));
                else
                    assert.throws(
                        () => enterWith(body),
                        undefined,
                        pointer.join('/')
                    );
            }
        for (const body of [
            null,
            [],
            'texte',
            {},
            { ...wire, [n.token]: null },
        ])
            if (prefix.length === 0 || !body?.payload)
                assert.throws(() => enterWith(body));
        if (prefix.length) {
            // L'enveloppe dit le refus, avec son message ; le reste n'est pas lu.
            assert.throws(
                () =>
                    enterWith({ ...wire, [n.error]: true, [n.message]: 'Non' }),
                (error) => error.diagnostic.message === 'Non'
            );
            assert.deepEqual(
                enterWith({ ...wire, [n.message]: null, version: 3 }),
                expected
            );
        }
        // Une autre commande du même produit juge chaque champ déclaré, et
        // ignore ceux que le contrat ne déclare pas.
        const other = Object.keys(definitions).find(
            (id) => !id.endsWith('-enter')
        );
        const strict = await command(t, product, definitions[other]);
        assert.ok(
            !Object.hasOwn(
                strict.model.actions[0].transport,
                'response_reading'
            )
        );
        const { commandResult } = fixture;
        const answered = { ...strict.decode(commandResult) };
        assert.deepEqual(
            { ...strict.decode({ ...commandResult, enTrop: 1 }) },
            answered
        );
        for (const key of Object.keys(commandResult))
            assert.throws(() =>
                strict.decode({ ...commandResult, [key]: { faux: true } })
            );
    });

test('avec un code, la commande de connexion garde la règle des autres commandes', async (t) => {
    const root = await realpath(await mkdtemp(join(tmpdir(), 'avec-code-')));
    t.after(() => rm(root, { recursive: true, force: true }));
    const { fixture } = await createChallengeProduct(root, 'react-spa', {
        shape: 'account',
        mode: 'members',
    });
    const { pages, experiences } = fixture.design;
    const { page_id, action_id } = composedSession(
        experiences[0].session
    ).producer;
    const { operation_ref } = pages
        .find(({ id }) => id === page_id)
        .actions.find(({ id }) => id === action_id);
    assert.equal(
        await opensSession(await sessionApplication(root, CHALLENGE_APP), {
            backend_contract: { id: operation_ref.contract_id },
            actions: [
                { transport: { operation_id: operation_ref.operation_id } },
            ],
        }),
        false
    );
});
