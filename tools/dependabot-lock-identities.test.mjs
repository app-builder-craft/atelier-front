import assert from 'node:assert/strict';
import test from 'node:test';

import { lockIdentityPolicyErrors } from './dependabot-lock-identities.mjs';

test('le verrou refuse un autre paquet sous une clé imbriquée', () => {
    const packages = {
        exceljs: [
            'exceljs@4.4.0',
            '',
            { dependencies: { unzipper: '^0.12.5' } },
        ],
        unzipper: ['unzipper@0.12.5'],
        'exceljs/unzipper': ['is-number@7.0.0'],
        '@scope/parent': ['@scope/parent@1.0.0'],
        '@scope/parent/@scope/child': ['@scope/child@2.0.0'],
    };
    assert.match(
        lockIdentityPolicyErrors({}, { packages }).join('\n'),
        /exceljs\/unzipper.*is-number@7\.0\.0/
    );
    packages['exceljs/unzipper'] = ['unzipper@0.12.5'];
    assert.deepEqual(lockIdentityPolicyErrors({}, { packages }), []);
});

test('seul un alias npm déclaré permet une identité différente', () => {
    const pkg = { devDependencies: { alias: 'npm:@scope/target@^1.0.0' } };
    const metadata = { optionalDependencies: { helper: 'npm:actual@^2.0.0' } };
    const packages = {
        alias: ['@scope/target@1.0.0'],
        consumer: ['consumer@1.0.0', '', metadata],
        'consumer/helper': ['actual@2.0.0'],
    };
    assert.deepEqual(lockIdentityPolicyErrors(pkg, { packages }), []);
    assert.match(
        lockIdentityPolicyErrors({}, { packages }).join('\n'),
        /"alias".*@scope\/target/
    );
    metadata.optionalDependencies.helper = 'npm:another@^2.0.0';
    assert.match(
        lockIdentityPolicyErrors(pkg, { packages }).join('\n'),
        /"consumer\/helper".*actual/
    );
});
