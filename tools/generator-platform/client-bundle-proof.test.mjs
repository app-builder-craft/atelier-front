import test from 'node:test';
import assert from 'node:assert/strict';
import {
    measureAngular,
    checkPage,
} from './proof-support/client-bundle-proof.mjs';

function graph() {
    return {
        outputs: {
            'main.js': {
                bytes: 100,
                inputs: {},
                imports: [
                    { path: 'shared.js', kind: 'import-statement' },
                    { path: 'page.js', kind: 'dynamic-import' },
                ],
                cssBundle: 'style.css',
            },
            'shared.js': {
                bytes: 20,
                inputs: {},
                imports: [],
                cssBundle: 'style.css',
            },
            'page.js': {
                bytes: 40,
                inputs: {
                    'libs/example/src/client/books/list.ts': {
                        bytesInOutput: 23,
                    },
                    'libs/example/src/client/models/api/book.ts': {
                        bytesInOutput: 17,
                    },
                },
                imports: [{ path: 'shared.js', kind: 'import-statement' }],
                cssBundle: 'page.css',
            },
            'style.css': { bytes: 6, inputs: {}, imports: [] },
            'page.css': { bytes: 8, inputs: {}, imports: [] },
        },
    };
}
test('fermeture statique avec CSS dédupliqué et coût propre de la page', () => {
    const stats = graph();
    const result = measureAngular(stats, ['main.js', 'style.css']);
    assert.equal(result.initial.size, 126);
    assert.equal(result.deferred.get('page.js').size, 48);
    checkPage(result, 'page.js', 'books');
    stats.outputs['page.js'].inputs['libs/example/src/client/music/list.ts'] = {
        bytesInOutput: 1,
    };
    assert.throws(
        () => checkPage(measureAngular(stats, ['main.js']), 'page.js', 'books'),
        /BUNDLE_OTHER_GROUP/
    );
});
test('une dépendance transitive du client dans la coque échoue', () => {
    const stats = graph();
    stats.outputs['shared.js'].imports.push({
        path: 'page.js',
        kind: 'import-statement',
    });
    assert.throws(
        () => measureAngular(stats, ['main.js']),
        /BUNDLE_INITIAL_CLIENT/
    );
});
