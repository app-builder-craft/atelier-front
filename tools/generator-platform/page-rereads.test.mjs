// Après une écriture réussie, le moteur relit lui-même les lectures que l'action
// déclare : dans la composition des deux piles, après le contrôle de session,
// jamais pour une écriture qui n'en déclare aucune. Les specs générées en font la
// preuve dans le produit.
import assert from 'node:assert/strict';
import { rm } from 'node:fs/promises';
import test from 'node:test';

import { renderAngularPageComposition } from './renderers/angular-page-composition-renderer.mjs';
import { rereadBy } from './renderers/page-rereads.mjs';
import { renderReactPageComposition } from './renderers/react-page-composition-renderer.mjs';
import { camelCase, pascalCase } from './renderers/shared.mjs';
import {
    createApplicationSessionFixture,
    SESSION_FIXTURE_DOMAINS,
} from './test-support/application-session-fixture.mjs';
import { compositionNodes } from './test-support/composition-nodes.mjs';

const SESSION = '../../../../session';
const STACKS = {
    angular: {
        render: renderAngularPageComposition,
        session: 'APPLICATION_SESSION',
        online: 'ApplicationConnectivity',
        reload: (name) => `this.${name}Facade.reload();`,
    },
    react: {
        render: renderReactPageComposition,
        session: 'useSocle',
        online: 'useOnline',
        reload: (name) => `this.facades.${name}.reload();`,
    },
};

// La page de la liste, à laquelle s'ajoute une écriture sans effet de session.
async function listWithWrite(t, domain, invalidates) {
    const fixture = await createApplicationSessionFixture({ domain });
    t.after(() => rm(fixture.root, { recursive: true, force: true }));
    const plans = [...fixture.pages.values()].flatMap(({ plan }) =>
        plan ? [structuredClone(plan)] : []
    );
    const plan = plans.find(({ query_nodes }) => query_nodes.length > 0);
    const [command] = plans.flatMap(({ command_nodes }) => command_nodes);
    const [query] = plan.query_nodes;
    plan.command_nodes = [
        { ...command, id: 'ranger', invalidates: invalidates(query) },
    ];
    plan.session.effects = [];
    return { plan, query };
}
const files = (stack, plan) => {
    const { render, session, online } = STACKS[stack];
    const { rendered, externalNodes } = compositionNodes(plan);
    return render(
        plan,
        rendered,
        {
            schema_version: '1.1.0',
            kind: `${stack}-page-host-bindings`,
            session: { module: SESSION, token: session },
            connectivity: { module: `${SESSION}/connectivity`, token: online },
            services: {},
        },
        { externalNodes }
    ).files;
};

for (const stack of Object.keys(STACKS))
    test(`${stack} : un succès relit la liste déclarée, et la spec générée le prouve`, async (t) => {
        for (const domain of SESSION_FIXTURE_DOMAINS) {
            const { plan, query } = await listWithWrite(t, domain, ({ id }) => [
                id,
            ]);
            const name = camelCase(query.id);
            const linked = files(stack, plan);
            const source = linked['src/page-composition.ts'];
            const reload = STACKS[stack].reload(name);
            // Juste après le contrôle de session, donc après le succès.
            const after = new RegExp(
                `PAGE_SESSION_CHANGED'\\);\\s*(?:void result;\\s*)?${RegExp.escape(reload)}`
            );
            assert.match(source, after);
            const spec = linked['src/page-composition.contract.spec.ts'];
            assert.ok(
                spec.includes(
                    `"ranger : un succès relit ${name}, un échec non"`
                )
            );
            assert.ok(
                spec.includes(
                    `vi.spyOn(${pascalCase(query.id)}NodeFacade.prototype, 'reload')`
                )
            );
            // Une écriture qui ne déclare rien ne relit rien.
            const alone = files(
                stack,
                (await listWithWrite(t, domain, () => [])).plan
            );
            assert.doesNotMatch(alone['src/page-composition.ts'], after);
            assert.doesNotMatch(
                alone['src/page-composition.contract.spec.ts'],
                /relit|throwError/
            );
        }
    });

test('une lecture absente de la page est refusée', () => {
    assert.throws(
        () => rereadBy({ id: 'ranger', invalidates: ['ailleurs'] }, []),
        /ranger invalidates missing query node ailleurs/
    );
});
