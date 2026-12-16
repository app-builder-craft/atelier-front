import assert from 'node:assert/strict';
import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
    failureCode,
    failureDetails,
} from '../public-contracts/native-diagnostic.mjs';
import { repositoryRoot } from './validate-ir.mjs';
import { reviewedCli } from '../public-contracts/native-product.mjs';
import { runExternalApplicationCommand } from './core/application-workspace.mjs';
import {
    commandSuffix,
    ProductCommandError,
    readCommandDiagnostic,
} from './core/product-command-error.mjs';

const app = 'demo-socle';
const line = (error) => '❌ ' + error.message + commandSuffix(error) + '\n';
const failed = 'PUBLIC_COMMAND_FAILED';

test('deux sorties auparavant identiques se distinguent dans SHELL_APPLY sans exposer le produit', async (t) => {
    const root = await realpath(await mkdtemp(join(tmpdir(), 'command-test-')));
    t.after(() => rm(root, { recursive: true, force: true }));
    await mkdir(join(root, 'libs'));
    const plan = 'a'.repeat(64);
    for (const [args, result, expected] of [
        [
            [
                'ngc',
                '-p',
                join(root, 'libs', '.candidate', 'tsconfig.lib.json'),
                '--noEmit',
            ],
            { status: 137, stdout: 'private' },
            { command: 'COMPILE_SOCLE', exit: 'EXIT_137', hint: 'NONE' },
        ],
        [
            ['nx', 'run', app + '-interface:lint'],
            { status: 1, stderr: 'private EROFS' },
            { command: 'LINT_INTERFACE', exit: 'EXIT_1', hint: 'ACCESS' },
        ],
    ]) {
        let stage;
        let output = '';
        const invoke = async (_, argv) => {
            if (argv.includes('--dry-run'))
                return { stdout: JSON.stringify({ plan_id: plan }) };
            assert.ok(argv.includes('--expect-plan'));
            try {
                await runExternalApplicationCommand(
                    process.execPath,
                    args,
                    root,
                    {
                        appName: app,
                        backend: 'macos',
                        output: {
                            write(data) {
                                output += data;
                            },
                        },
                        run(options) {
                            assert.equal(options.backend, 'macos');
                            assert.equal(options.candidate, root);
                            assert.equal(options.repository, repositoryRoot);
                            assert.equal(
                                options.hostExecutable,
                                process.execPath
                            );
                            assert.equal(
                                options.containerExecutable,
                                '/usr/local/bin/node'
                            );
                            assert.equal(options.nxRoot, '.');
                            assert.equal(options.allowSignals, true);
                            assert.ok(options.policy);
                            assert.equal(
                                Object.hasOwn(options, 'extraEnv'),
                                false
                            );
                            assert.equal(
                                Object.hasOwn(options, 'appName'),
                                false
                            );
                            assert.deepEqual(
                                options.argv,
                                args.map((arg) =>
                                    arg.replace(root + '/', '{{candidate}}/')
                                )
                            );
                            assert.equal(options.profile, 'execution');
                            assert.equal(options.allowLoopback, false);
                            assert.equal(options.timeoutMs, 600000);
                            assert.ok(
                                options.readOnlyCandidatePaths.includes('libs')
                            );
                            return result;
                        },
                    }
                );
            } catch (error) {
                assert.ok(error instanceof ProductCommandError);
                assert.ok(output.includes('private'));
                assert.equal(
                    failureCode({ stderr: output + error.message }),
                    failed
                );
                throw Object.assign(new Error('private'), {
                    code: 1,
                    stderr: 'ESLint TS2345 private\n' + output + line(error),
                });
            }
            assert.fail();
        };
        await assert.rejects(
            reviewedCli(
                'create-app',
                [],
                '--expect-plan',
                plan,
                (name) => {
                    stage = name;
                },
                invoke
            ),
            (error) => {
                assert.equal(stage, 'SHELL_APPLY');
                assert.deepEqual(failureDetails(stage, error), {
                    error: failed,
                    ...expected,
                });
                return true;
            }
        );
    }
});

test('les cibles et les indices restent fermés, même avec une sortie antérieure trompeuse', () => {
    for (const [args, command, stdout, hint] of [
        [
            [
                'tsc',
                '-p',
                '{{candidate}}/tmp/candidate-compiler-A/tsconfig.lib.json',
            ],
            'COMPILE_INTERFACE',
            'error TS2322: private',
            'TYPESCRIPT',
        ],
        [
            ['nx', 'run', app + ':build:production'],
            'BUILD_PRODUCTION',
            'exceeded maximum budget',
            'BUDGET',
        ],
        [
            ['nx', 'run', app + ':lint'],
            'LINT_SHELL',
            '@typescript-eslint/no-unused-vars',
            'ESLINT',
        ],
        [
            ['nx', 'run', app + '-socle:test'],
            'TEST_SOCLE',
            'AssertionError',
            'ASSERTION',
        ],
        [
            ['.atelier/support/check-workspace.mjs'],
            'WORKSPACE',
            'secret',
            'NONE',
        ],
        [
            ['nx', 'run', 'private:test'],
            'OTHER',
            'JavaScript heap out of memory',
            'HEAP_LIMIT',
        ],
    ]) {
        const error = new ProductCommandError(args, app, { status: 1, stdout });
        const prior = line(new ProductCommandError([], app, { status: 137 }));
        const stderr = prior + line(error);
        const code = ['TYPESCRIPT', 'ESLINT'].includes(hint)
            ? 'PUBLIC_COMMAND_' + hint
            : failed;
        assert.deepEqual(failureDetails('SHELL_APPLY', { code: 1, stderr }), {
            error: code,
            command,
            exit: 'EXIT_1',
            hint,
        });
        assert.equal(
            failureDetails('SHELL_REVIEW', { code: 1, stderr }).command,
            undefined
        );
        assert.equal(readCommandDiagnostic(stderr + 'private'), undefined);
        assert.equal(
            readCommandDiagnostic(
                stderr.replace(
                    '[' + command + ' ' + hint + ']',
                    '[PRIVATE ' + hint + ']'
                )
            ),
            undefined
        );
        assert.equal(
            readCommandDiagnostic(
                stderr.replace(
                    '[' + command + ' ' + hint + ']',
                    '[' + command + ' PRIVATE]'
                )
            ),
            undefined
        );
    }
    assert.equal(commandSuffix(new Error('private')), '');
    assert.deepEqual(
        readCommandDiagnostic(
            line(
                new ProductCommandError([], app, {
                    status: null,
                    signal: 'SIGKILL',
                })
            )
        ),
        { command: 'OTHER', exit: 'SIGNAL', hint: 'NONE' }
    );
});

for (const stream of ['stdout', 'stderr']) {
    test(
        'le milieu de ' +
            stream +
            ' conserve le diagnostic sans le texte du produit',
        () => {
            const padding = ' '.repeat(33000);
            const args = ['nx', 'run', app + ':build:production'];
            for (const marker of [
                'exceeded maximum budget',
                'exceeded \u001b[31mmaximum\u001b[0m budget',
            ]) {
                const value = 'private' + padding + marker + padding;
                const error = new ProductCommandError(args, app, {
                    status: 1,
                    [stream]: value,
                });
                assert.deepEqual(readCommandDiagnostic(value + line(error)), {
                    command: 'BUILD_PRODUCTION',
                    exit: 'EXIT_1',
                    hint: 'BUDGET',
                });
                assert.equal(JSON.stringify(error).includes('private'), false);
                assert.equal(
                    readCommandDiagnostic(line(error) + '❌ other\n'),
                    undefined
                );
            }
        }
    );
}
