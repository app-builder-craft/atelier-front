import assert from 'node:assert/strict';
import test from 'node:test';
import {
    classifySecurityOverrides,
    lockRangePolicyErrors,
    securityResolutionPolicyErrors,
} from './security-override-policy.mjs';

function fixture() {
    const pkg = { overrides: { 'brace-expansion': '^5.0.12' } };
    const lock = {
        overrides: { ...pkg.overrides },
        packages: {
            'brace-expansion': ['brace-expansion@5.0.12'],
            nanoid: ['nanoid@3.3.19'],
            consumer: [
                'consumer@1.0.0',
                '',
                {
                    dependencies: {
                        'brace-expansion': '^2.0.0',
                        nanoid: '^3.3.0',
                    },
                },
            ],
        },
    };
    return { pkg, lock };
}

test('SURCHARGES : le forçage requis ne peut pas être retiré', () => {
    const { pkg, lock } = fixture();
    assert.equal(
        classifySecurityOverrides(lock)['brace-expansion'].kind,
        'forcing'
    );
    assert.match(
        securityResolutionPolicyErrors({}, lock).join('\n'),
        /overrides\.brace-expansion.*FORÇAGE/
    );
    assert.deepEqual(lockRangePolicyErrors(pkg, lock), []);
});

test('SURCHARGES : le plancher est appliqué sans surcharge', () => {
    const { pkg, lock } = fixture();
    lock.packages.nanoid = ['nanoid@3.3.18'];
    assert.match(
        securityResolutionPolicyErrors(pkg, lock).join('\n'),
        /nanoid@3\.3\.18.*plancher sûr 3\.3\.19/
    );
});

test('SURCHARGES : resolutions est interdit', () => {
    const { pkg, lock } = fixture();
    assert.match(
        securityResolutionPolicyErrors({ ...pkg, resolutions: {} }, lock).join(
            '\n'
        ),
        /resolutions est interdit/
    );
});

test('SURCHARGES : une arête hors plage compatible avec le minimum est refusée', () => {
    const { pkg, lock } = fixture();
    lock.packages.consumer[2].dependencies.nanoid = '^4.0.0';
    assert.match(
        lockRangePolicyErrors(pkg, lock).join('\n'),
        /consumer -> nanoid.*hors plage/
    );
});
