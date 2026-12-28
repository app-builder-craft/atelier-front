import { matchOperation } from '../pages-support/simulator.mjs';
import { models, success } from './frame-service.mjs';

export function frameOther({ contracts = new Map() }) {
    const operations = [...contracts.values()].flatMap(({ contract }) =>
        contract.operations.map((operation) => ({
            contract,
            operation,
            method: operation.method,
            path: '/api/' + operation.service_id + operation.path,
        }))
    );
    return (method, path) => {
        if (method !== 'GET') return undefined;
        const found = matchOperation(operations, { method, path });
        if (!found) return undefined;
        const response = success(found.operation);
        const id = found.operation.id;
        try {
            const body = models(found.contract).wire(response);
            return { id, status: response.status, body };
        } catch (error) {
            return { id, status: 500, reason: String(error.message) };
        }
    };
}
