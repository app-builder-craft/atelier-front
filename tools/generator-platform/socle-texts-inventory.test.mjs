import assert from 'node:assert/strict';
import test from 'node:test';
import { join } from 'node:path';
import { readFile } from 'node:fs/promises';
import { SOCLE_MESSAGES } from './core/socle-messages.mjs';
import { renderProductShell } from './core/application-workspace.mjs';
import {
    fixtureParent,
    shellFixture,
    TOOLS_ROOT,
} from './test-support/external-application-fixture.mjs';
import {
    sessionShellOptions,
    writeExternalActionDefinitions,
    writeExternalQueryDefinition,
    writeExternalSessionDesign,
} from './test-support/external-session-fixture.mjs';
import { addAllOperations } from './test-support/session-client-fixture.mjs';
import {
    computeExternalAngularActionRequestTarget,
    computeExternalReactActionRequestTarget,
} from './action-request-v2-targets.mjs';
import {
    computeExternalAngularListQueryTarget,
    computeExternalReactListQueryTarget,
} from './list-query-v2-targets.mjs';

const host = { module: '@fixture/session', token: 'APPLICATION_SESSION' };

const noScriptId = 'socle.noscript';
const commands = ['socle.error.pending', 'socle.error.request'];
const commandFallback =
    /class (?:ActionRequestPendingError|ActionRequestFailure|InvalidPayloadError) extends Error\s*\{[^}]*?super\(\s*['"`]/s;

function inventory(files) {
    const ids = new Set();
    for (const [path, content] of Object.entries(files)) {
        if (path.includes('/i18n/') || path.includes('.spec.')) continue;
        if (path.includes('/actions/'))
            assert.doesNotMatch(
                content,
                commandFallback,
                'SOCLE_TEXTE_EN_DUR ' + path
            );
        if (path.endsWith('.html')) {
            const body = /<noscript\b[^>]*>(.*?)<\/noscript\s*>/s.exec(
                content
            )?.[1];
            if (body && /<p\s+lang="fr"\s*>/.test(body)) {
                const message = body
                    .replace(/&#(\d+);/g, (_, number) =>
                        String.fromCodePoint(Number(number))
                    )
                    .replace(/\s+/g, ' ');
                assert.ok(
                    message.includes(SOCLE_MESSAGES[noScriptId].source),
                    path
                );
                ids.add(noScriptId);
            }
        }
        for (const [, id] of content.matchAll(/@@(socle\.[\w.-]+)/g))
            ids.add(id);
        for (const [, id] of content.matchAll(/m\[['"](socle\.[\w.-]+)['"]\]/g))
            ids.add(id);
    }
    for (const id of ids) assert.ok(Object.hasOwn(SOCLE_MESSAGES, id), id);
    return ids;
}

test('le catalogue correspond dans les deux sens aux coques, lectures et commandes rendues', async (t) => {
    const used = new Set();
    for (const profile of ['angular-pwa', 'react-spa']) {
        const fixture = await shellFixture(t, profile);
        const rendered = await renderProductShell({
            ...fixture.shell,
            productRoot: fixture.root,
            toolsRoot: TOOLS_ROOT,
            prefix: fixture.plan.manifest.identity.prefix,
        });
        for (const id of inventory({ ...rendered.files, ...rendered.seeds }))
            used.add(id);
        const root = await fixtureParent(t);
        const domain = 'observatory';
        const options = sessionShellOptions(
            await writeExternalSessionDesign(root, domain, (context) =>
                addAllOperations(context, domain)
            ),
            profile
        );
        const session = await renderProductShell({
            ...options,
            productRoot: root,
            toolsRoot: TOOLS_ROOT,
            prefix: 'ns',
        });
        const files = { ...session.files, ...session.seeds };
        const angular = profile === 'angular-pwa';
        const command = angular
            ? computeExternalAngularActionRequestTarget
            : computeExternalReactActionRequestTarget;
        const read = angular
            ? computeExternalAngularListQueryTarget
            : computeExternalReactListQueryTarget;
        const { definitions } = await writeExternalActionDefinitions(
            root,
            domain
        );
        const localized = session.inputs.some(({ genre }) => genre === 'texts');
        for (const [id, definitionPath] of Object.entries(definitions)) {
            const target = await command({
                artifactRoot: root,
                definitionPath: join(root, definitionPath),
                definitionDocument: await readFile(join(root, definitionPath)),
                localized,
                hostBindings: (model) => ({
                    services: { [model.actions[0].transport.service_id]: host },
                }),
            });
            for (const [path, content] of Object.entries(target.files))
                files['/actions/' + id + '/' + path] = content;
        }
        const queryPath = join(
            root,
            await writeExternalQueryDefinition(root, domain)
        );
        const query = await read({
            artifactRoot: root,
            definitionPath: queryPath,
            definitionDocument: await readFile(queryPath),
            localized,
            hostBindings: () => host,
        });
        Object.assign(files, query.files);
        const collected = inventory(files);
        for (const id of commands)
            assert.ok(collected.has(id), profile + ' ' + id);
        assert.ok(collected.has('socle.error.read'), profile);
        for (const id of collected) used.add(id);
    }
    assert.deepEqual([...used].sort(), Object.keys(SOCLE_MESSAGES).sort());
});
