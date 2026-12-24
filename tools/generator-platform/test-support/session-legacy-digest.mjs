import { rm } from 'node:fs/promises';
import { bindSessionProtocols } from '../core/session-protocol.mjs';
import { sha256, stableStringify } from '../core/generation-manifest.mjs';
import { renderAngularApplicationSession } from '../renderers/angular-application-session-renderer.mjs';
import { renderReactApplicationSession } from '../renderers/react-application-session-renderer.mjs';
import { coqueSpecifiers } from '../renderers/external-product-layout.mjs';
import { createApplicationSessionFixture } from './application-session-fixture.mjs';
import { FIXTURE_PREFIX } from './application-design-fixture.mjs';
import { externalizeSession } from './session-protocol-fixture.mjs';

export function renderSessionFiles(stack, design, challenge) {
    const render =
        stack === 'angular'
            ? renderAngularApplicationSession
            : renderReactApplicationSession;
    const appName = 'tab-session';
    return render({
        design,
        experience: design.experiences[0],
        prefix: FIXTURE_PREFIX,
        appName,
        layout: coqueSpecifiers(appName),
        routePattern: '^/$',
        challenge,
    });
}

export async function legacyDigest(domain, stack, inspect) {
    const f = await createApplicationSessionFixture({ domain });
    try {
        const { document } = externalizeSession(
            f.design,
            'contracts/session.json'
        );
        f.design.schema_version = '1.4.0';
        await bindSessionProtocols(f.design, async () =>
            Buffer.from(JSON.stringify(document))
        );
        const files = await renderSessionFiles(stack, f.design);
        inspect?.({ design: f.design, document, files });
        return sha256(stableStringify(files));
    } finally {
        await rm(f.root, { recursive: true, force: true });
    }
}
