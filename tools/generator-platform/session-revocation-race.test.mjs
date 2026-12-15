import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Injector } from '@angular/core';
import ts from 'typescript';
import { lazyRevocation } from './renderers/session-revocation-renderer.mjs';
import { TOOLS_ROOT } from './test-support/external-application-fixture.mjs';

for (const profile of ['angular-pwa', 'react-spa'])
    test(
        profile + ' : la révocation différée abandonne une identité remplacée',
        async (t) => {
            const root = await mkdtemp(join(tmpdir(), 'revocation-'));
            t.after(() => rm(root, { recursive: true, force: true }));
            await symlink(
                join(TOOLS_ROOT, 'node_modules'),
                join(root, 'node_modules'),
                'dir'
            );
            const module = 'session/close-session';
            const operation = { contract_id: 'test', operation_id: 'revoke' };
            const rendered = lazyRevocation(profile, operation, {
                'client-report.json': JSON.stringify({
                    operations: [
                        {
                            ...operation,
                            status: 'rendered',
                            verb: 'command',
                            client_id: 'close-session',
                            module,
                        },
                    ],
                }),
                [module + '.ts']: '',
            });
            const js = ts.transpileModule(rendered, {
                compilerOptions: {
                    module: ts.ModuleKind.ESNext,
                    target: ts.ScriptTarget.ES2022,
                },
            }).outputText;
            await writeFile(join(root, 'package.json'), '{"type":"module"}');
            await writeFile(join(root, 'coque.mjs'), js);
            await mkdir(join(root, 'client/session'), { recursive: true });
            const path = join(root, 'client', module);
            await writeFile(
                path,
                `import {of} from 'rxjs';
 export let calls=0;
 export class CloseSessionSource{
 execute(){calls++;return of(null);}
 async submit(){calls++;}
 }`
            );
            const { revoke } = await import(join(root, 'coque.mjs'));
            const host =
                profile === 'angular-pwa'
                    ? Injector.create({ providers: [] })
                    : {};
            let identity = {};
            const previous = identity;
            // Le module est encore en attente de résolution au premier await.
            const pending = revoke(host, () => identity === previous);
            identity = {};
            await pending;
            const client = await import(path);
            assert.equal(
                client.calls,
                0,
                'révocation sous la nouvelle identité'
            );
            const current = identity;
            await revoke(host, () => identity === current);
            assert.equal(client.calls, 1, 'identité stable');
        }
    );
