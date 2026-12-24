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
            await mkdir(join(root, 'session'));
            await writeFile(join(root, 'package.json'), '{"type":"module"}');
            await writeFile(
                join(root, 'session/revocation.mjs'),
                js.replace("'../journal'", "'../journal.mjs'")
            );
            await writeFile(
                join(root, 'journal.mjs'),
                'export const said=[];export const warn=(message)=>{said.push(message);};'
            );
            await mkdir(join(root, 'client/session'), { recursive: true });
            const path = join(root, 'client', module);
            await writeFile(
                path,
                `import {from} from 'rxjs';
 export let calls=0;
 export let answer=()=>Promise.resolve(null);
 export const next=(value)=>{answer=value;};
 export class CloseSessionSource{
 execute(){calls++;return from(answer());}
 submit(){calls++;return answer();}
 }`
            );
            const { revoke } = await import(
                join(root, 'session/revocation.mjs')
            );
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
            const active = () => identity === current;
            const { said } = await import(join(root, 'journal.mjs'));
            assert.equal(await revoke(host, active), true);
            assert.equal(client.calls, 1, 'identité stable');
            assert.deepEqual(said, []);
            // Un refus du service, puis un service muet : dits, jamais levés.
            client.next(() => Promise.reject(new Error('secret-du-service')));
            assert.equal(await revoke(host, active), false);
            t.mock.timers.enable({ apis: ['setTimeout'] });
            client.next(() => new Promise(() => undefined));
            const silent = revoke(host, active);
            await new Promise((done) => setImmediate(done));
            t.mock.timers.tick(10_000);
            assert.equal(await silent, false);
            assert.equal(said.length, 2);
            assert.doesNotMatch(said.join(), /secret/);
        }
    );
