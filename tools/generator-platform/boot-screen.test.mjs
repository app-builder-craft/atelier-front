import assert from 'node:assert/strict';
import test from 'node:test';
import { BOOT_SCREEN_GRAYS } from './core/boot-screen.mjs';

test('les gris de démarrage sont fixes', () => {
    assert.deepEqual(BOOT_SCREEN_GRAYS, { light: '#f0f0f0', dark: '#181818' });
    assert.ok(Object.isFrozen(BOOT_SCREEN_GRAYS));
});
