import { sha256, stableStringify } from './generation-manifest.mjs';
import { sessionRenderConfiguration } from './application-design-session.mjs';
import { bindSessionProtocols } from './session-protocol.mjs';
import { safeRelativePath } from './external-application-paths.mjs';
import { parseInputJson } from './input-limits.mjs';

// La couverture est un ensemble. Les étapes, elles, sont un parcours ordonné.
export function configurationDigest(configuration) {
    const operations = configuration.protected_operations.map((operation) => [
        stableStringify(operation),
        operation,
    ]);
    operations.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return sha256(
        stableStringify({
            ...configuration,
            protected_operations: operations.map(([, op]) => op),
        })
    );
}

export function sessionReference(design, experience) {
    return {
        experience_id: experience.id,
        configuration_sha256: configurationDigest(
            sessionRenderConfiguration(design, experience)
        ),
    };
}

function fail(code) {
    throw new Error('PAGE_SESSION_' + code);
}

const bindings = new WeakMap();

export async function resolvePageReference(document, read) {
    const digest = sha256(document);
    const contract = parseInputJson(Buffer.from(document), 'page');
    const experience = contract.experience;
    const ref = experience?.session_ref;
    if (contract.schema_version === '1.0.0') {
        if (Object.hasOwn(experience ?? {}, 'session_ref')) fail('AMBIGUOUS');
        return undefined;
    }
    if (contract.schema_version !== '1.1.0') fail('VERSION');
    if (Object.hasOwn(experience ?? {}, 'session')) fail('AMBIGUOUS');
    if (
        !ref ||
        typeof ref !== 'object' ||
        Object.keys(ref).length !== 2 ||
        typeof ref.configuration_sha256 !== 'string'
    )
        fail('REFERENCE');
    if (!experience.id || ref.experience_id !== experience.id)
        fail('EXPERIENCE');
    const path = safeRelativePath(contract.design_ref?.path);
    const bytes = await read(path);
    if (sha256(bytes) !== contract.design_ref.sha256) fail('DESIGN_HASH');
    const design = parseInputJson(bytes, 'design');
    if (
        design.design.id !== contract.design.id ||
        design.design.version !== contract.design.version
    )
        fail('DESIGN');
    const matches = design.experiences.filter((e) => e.id === experience.id);
    if (
        matches.length !== 1 ||
        !matches[0].session ||
        !matches[0].page_ids.includes(contract.page.id)
    )
        fail('EXPERIENCE');
    const page = design.pages.find((p) => p.id === contract.page.id);
    if (!page || stableStringify(page) !== stableStringify(contract.page))
        fail('PAGE');
    await bindSessionProtocols(design, read);
    const config = sessionRenderConfiguration(design, matches[0]);
    if (configurationDigest(config) !== ref.configuration_sha256) fail('HASH');
    const ticket = Object.freeze({});
    bindings.set(ticket, { digest, config });
    return ticket;
}

export function boundPageSession(contract, digest, ticket) {
    if (contract.schema_version === '1.0.0') {
        if (
            Object.hasOwn(contract.experience ?? {}, 'session_ref') ||
            ticket !== undefined
        )
            fail('AMBIGUOUS');
        return contract.experience?.session;
    }
    if (Object.hasOwn(contract.experience ?? {}, 'session')) fail('AMBIGUOUS');
    if (!contract.experience?.session_ref) fail('REFERENCE');
    const entry = bindings.get(ticket);
    if (!entry || entry.digest !== digest) fail('UNBOUND');
    return structuredClone(entry.config);
}
