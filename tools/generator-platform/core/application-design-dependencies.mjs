import { readInputBytes } from './input-limits.mjs';
import { createHash } from 'node:crypto';
import { lstat, realpath } from 'node:fs/promises';
import { relative, resolve, sep } from 'node:path';
import {
    validateBackendContract,
    verifyBackendContractSnapshots,
} from './backend-contract.mjs';
import { parseContractGraph } from './backend-contract-reader.mjs';

export async function safeSnapshot(root, uri, expectedHash, path) {
    const absolute = resolve(root, uri);
    if (absolute === root || !absolute.startsWith(`${root}${sep}`))
        throw new Error(`${path}: escapes workspace`);
    const parts = relative(root, absolute).split(sep).filter(Boolean);
    let current = root;
    for (const part of parts) {
        current = resolve(current, part);
        const metadata = await lstat(current);
        if (metadata.isSymbolicLink())
            throw new Error(`${path}: symbolic path forbidden`);
    }
    const metadata = await lstat(absolute);
    if (!metadata.isFile()) throw new Error(`${path}: expected regular file`);
    const content = await readInputBytes(absolute);
    const actual = createHash('sha256').update(content).digest('hex');
    if (actual !== expectedHash) throw new Error(`${path}: sha256 mismatch`);
    return content;
}

export async function loadApplicationDesignDependencies(
    design,
    workspaceRoot,
    backendContractSchema
) {
    const root = await realpath(resolve(workspaceRoot));
    const errors = [];
    const contracts = new Map();
    for (const [index, source] of (design.sources ?? []).entries()) {
        try {
            await safeSnapshot(
                root,
                source.snapshot_uri,
                source.sha256,
                `$.sources[${index}].snapshot_uri`
            );
        } catch (error) {
            errors.push(error.message);
        }
    }
    for (const [index, reference] of (
        design.backend_contracts ?? []
    ).entries()) {
        const path = `$.backend_contracts[${index}]`;
        try {
            const content = await safeSnapshot(
                root,
                reference.snapshot_uri,
                reference.sha256,
                `${path}.snapshot_uri`
            );
            // Lecture bornée du contrat (CI #389, X5).
            let contract;
            try {
                contract = parseContractGraph(content, root);
            } catch (error) {
                throw new Error(
                    `${path}: backend contract is not readable within limits (${error.message})`,
                    { cause: error }
                );
            }
            errors.push(
                ...validateBackendContract(contract, backendContractSchema).map(
                    (error) => `${path}: ${error}`
                )
            );
            errors.push(
                ...(await verifyBackendContractSnapshots(contract, root)).map(
                    (error) => `${path}: ${error}`
                )
            );
            if (contract.contract?.id !== reference.id)
                errors.push(`${path}.id: does not match backend contract id`);
            if (
                reference.role === 'reference' &&
                contract.contract?.status !== 'reference'
            )
                errors.push(
                    `${path}.role: reference role requires reference status`
                );
            if (
                reference.role === 'target' &&
                contract.contract?.status === 'reference'
            )
                errors.push(
                    `${path}.role: target role forbids reference status`
                );
            contracts.set(reference.id, { ...reference, contract });
        } catch (error) {
            errors.push(`${path}: ${error.message}`);
        }
    }
    return { contracts, errors: [...new Set(errors)].sort() };
}
