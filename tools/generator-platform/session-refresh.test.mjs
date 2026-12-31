import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sessionRefreshConfiguration } from './core/session-refresh.mjs';
import { sessionRenderConfiguration } from './core/application-design-session.mjs';
import {
    renderExternalRelayFiles,
    RELAY_FILES,
} from './renderers/external-relay-renderer.mjs';
import {
    REFRESH_CONTRACTS,
    refreshDesign,
    refreshOpenApi,
} from './test-support/session-refresh-fixture.mjs';

function discover(document, design = refreshDesign()) {
    return sessionRefreshConfiguration(
        design,
        design.experiences[0],
        REFRESH_CONTRACTS,
        () => JSON.stringify(document)
    );
}

test('la source OpenAPI scellée livre la relecture, avec ou sans signal', async () => {
    const openapi = refreshOpenApi();
    const both = await discover(openapi);
    assert.deepEqual(both, {
        contract_id: 'studio',
        service_id: 'studio-service',
        path: '/sessions',
        pollSeconds: 5,
        signalPath: '/sessions/signal',
    });
    delete openapi.paths['/sessions'].get['x-session-refresh']
        .signalOperationId;
    const { signalPath: _signal, ...poll } = both;
    assert.deepEqual(await discover(openapi), poll);
    delete openapi.paths['/sessions'].get['x-session-refresh'];
    assert.equal(await discover(openapi), undefined);
});

// Chaque pile exporte son contrat avec son outil natif : l'en-tête facultatif
// admet parfois null, et Retry-After est une chaîne ou un entier.
test('les formes natives des en-têtes sont lues sans règle par pile', async () => {
    const openapi = refreshOpenApi();
    const attendu = await discover(openapi);
    openapi.paths['/sessions'].get.parameters[0].required = false;
    openapi.paths['/sessions'].get.parameters[0].schema = {
        type: ['string', 'null'],
    };
    const { headers } = openapi.paths['/sessions/signal'].get.responses[429];
    headers['Retry-After'].schema = { type: 'string' };
    assert.deepEqual(await discover(openapi), attendu);
    headers['Retry-After'].schema = { type: 'boolean' };
    await assert.rejects(discover(openapi), /SESSION_REFRESH_BINDING/);
});

const sabotages = {
    'signal non unique': (api) => {
        api.paths['/autre'] = api.paths['/sessions/signal'];
    },
    'signal sur un hôte externe': (api) => {
        api.paths['/sessions/signal'].servers = [
            { url: 'https://autre.example' },
        ];
    },
    'chemin normalisé par le navigateur': (api) => {
        api.paths['/sessions/../signal'] = api.paths['/sessions/signal'];
        delete api.paths['/sessions/signal'];
    },
    'signal public': (api) => {
        api.paths['/sessions/signal'].get.security = [];
    },
    'flux JSON': (api) => {
        api.paths['/sessions/signal'].get.responses[200].content = {
            'application/json': {},
        };
    },
    'pas de validateur pour 304': (api) => {
        api.paths['/sessions'].get.responses[304].headers = {};
    },
    'pas de déclaration des actions': (api) => {
        delete api.paths['/sessions'].get.responses[200].content[
            'application/json'
        ].schema.properties.menu.items.properties.actions;
    },
};

for (const [name, sabotage] of Object.entries(sabotages)) {
    test('OpenAPI refuse ' + name, async () => {
        const api = refreshOpenApi();
        sabotage(api);
        await assert.rejects(discover(api), /SESSION_REFRESH_BINDING/);
    });
}

test('le relais dédié propage le signal et garde les réglages des appels ordinaires', async () => {
    const design = refreshDesign();
    const config = {
        ...sessionRenderConfiguration(design, design.experiences[0]),
        refresh: await discover(refreshOpenApi()),
    };
    for (const profile of ['angular-pwa', 'react-spa']) {
        const { files } = renderExternalRelayFiles({
            appName: 'studio',
            config,
            prefix: 'app',
            profile,
        });
        const template = files[RELAY_FILES.template];
        const signal =
            /location = \/api\/studio-service\/sessions\/signal \{([^}]+\}[^}]+)}/.exec(
                template
            )?.[1];
        assert.ok(signal);
        for (const directive of [
            'proxy_pass ${APP_UPSTREAM_STUDIO_SERVICE}sessions/signal;',
            'proxy_http_version 1.1;',
            'proxy_set_header Authorization $http_authorization;',
            'proxy_buffering off;',
            'proxy_cache off;',
            'gzip off;',
            'proxy_read_timeout 45s;',
        ])
            assert.ok(signal.includes(directive), directive);
        assert.match(template, /http2 on;/);
        assert.match(template, /proxy_read_timeout 60s;/);
        assert.equal(template.match(/proxy_buffering off;/g).length, 1);
    }
});

test('la projection obligatoire refuse les valeurs nulles ou absentes avec leur pointeur', async () => {
    for (const [pointer, alter] of [
        [
            '/titre',
            (root) => {
                root.properties.menu.items.properties.titre.type = [
                    'string',
                    'null',
                ];
            },
        ],
        [
            '/titre',
            (root) => {
                root.properties.menu.items.required = ['chemin', 'actions'];
            },
        ],
        [
            '/personne',
            (root) => {
                root.properties.personne.type = ['object', 'null'];
            },
        ],
        [
            '/personne',
            (root) => {
                delete root.type;
            },
        ],
        [
            '/menu',
            (root) => {
                root.properties.menu.items.type = ['object', 'null'];
            },
        ],
        [
            '/chemins',
            (root) => {
                root.properties.chemins.items.type = ['string', 'null'];
            },
        ],
        [
            '/menu',
            (root) => {
                root.required = ['personne', 'chemins'];
            },
        ],
    ]) {
        const api = refreshOpenApi();
        // Le témoin réutilise le schéma chaîne. Une mutation ne change qu’un champ.
        const media =
            api.paths['/sessions'].get.responses[200].content[
                'application/json'
            ];
        media.schema = JSON.parse(JSON.stringify(media.schema));
        alter(media.schema);
        await assert.rejects(discover(api), (error) =>
            error.message.startsWith(
                'SESSION_REFRESH_BINDING: ' + pointer + ':'
            )
        );
    }
});
