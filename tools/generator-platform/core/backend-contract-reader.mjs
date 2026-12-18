import { inputBudget } from './input-budget-options.mjs';
import { checkSize } from './input-limits.mjs';
import { cachedContract } from './contract-read-cache.mjs';
import { observationInputPrimitives as io } from './runtime-observation-evidence.mjs';

export const CONTRACT_GRAPH_LIMITS = Object.freeze({
    get documentBytes() {
        return inputBudget().bytes;
    },
    get depth() {
        return inputBudget().depth;
    },
});

export function parseContractGraph(
    document,
    root = process.cwd(),
    limits = CONTRACT_GRAPH_LIMITS
) {
    checkSize(
        Buffer.byteLength(document),
        'backend contract',
        limits.documentBytes
    );
    return cachedContract(document, root, limits, () =>
        io.parse(Buffer.from(document), limits)
    );
}
