import assert from 'node:assert/strict';
import test from 'node:test';
import { messagesCheck } from './renderers/product-messages-check.mjs';

test('le support scellé signale les textes ajoutés, modifiés et retirés', async () => {
    const { messageDrifts } = await import(
        'data:text/javascript;base64,' +
            Buffer.from(messagesCheck()).toString('base64')
    );
    const catalog = {
        messages: {
            ok: { source: 'Bonjour {NAME}', origin: 'code' },
            stale: { source: 'Avant', origin: 'code' },
            removed: { source: 'Absent', origin: 'code' },
            react: { source: 'Autre pile', origin: 'catalogue' },
        },
    };
    assert.deepEqual(
        messageDrifts(
            {
                ok: 'Bonjour {$NAME}',
                stale: 'Après',
                missing: 'Nouveau',
                '@locale': 'fr',
            },
            catalog
        ),
        [
            'MESSAGE_CODE_MISSING missing',
            'MESSAGE_CODE_REMOVED removed',
            'MESSAGE_CODE_STALE stale',
        ]
    );
});
