import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { readFile } from 'node:fs/promises';
import { sessionApp } from './test-support/external-publication-fixture.mjs';
import {
    sessionCoverage,
    editSessionClientInputs,
} from './test-support/session-client-fixture.mjs';
import {
    addEntityCommands,
    COMMAND_ROLES,
} from './test-support/session-command-fixture.mjs';
import { pageContractPath } from './core/application-ownership.mjs';
import { planApplicationUpdate } from './core/application-update.mjs';
import { publishApplicationUpdate } from './core/application-update-transaction.mjs';
import { resolvePageReference } from './core/page-session-reference.mjs';

for (const profile of ['angular-pwa', 'react-spa'])
    test(
        profile +
            ' : update-app renouvelle la référence de page avec le protocole puis conserve les octets',
        async (t) => {
            const domain = 'observatory';
            const product = await sessionApp(t, domain, undefined, profile);
            const read = (path) => readFile(join(product.root, path));
            const path = pageContractPath(
                product.shell.appName,
                product.input.entryPage.id
            );
            const before = await read(path);
            const reference = (bytes) => {
                const doc = JSON.parse(bytes);
                assert.equal(doc.schema_version, '1.1.0');
                assert.ok(!Object.hasOwn(doc.experience, 'session'));
                return doc.experience.session_ref.configuration_sha256;
            };
            const initial = reference(before);
            await resolvePageReference(before, read);
            await editSessionClientInputs(
                product,
                domain,
                ({ contract, protocol }) => {
                    addEntityCommands(contract, domain);
                    protocol.protected_operations.push(
                        ...sessionCoverage(
                            contract,
                            COMMAND_ROLES.map((role) => domain + '-' + role)
                        )
                    );
                }
            );
            await assert.rejects(
                resolvePageReference(before, read),
                /PAGE_SESSION_HASH/
            );
            const update = async () => {
                const options = {
                    workspaceRoot: product.base.workspaceRoot,
                    targetRoot: product.root,
                };
                const plan = await planApplicationUpdate(options);
                await publishApplicationUpdate(
                    { ...options, expectedPlanId: plan.plan_id },
                    { run: () => undefined }
                );
                return read(path);
            };
            const after = await update();
            assert.notEqual(reference(after), initial);
            await resolvePageReference(after, read);
            await assert.rejects(update, {
                message: 'external application: update without change',
            });
            assert.deepEqual(await read(path), after);
        }
    );
