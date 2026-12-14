import { inputBudget } from './input-budget-options.mjs';
import { checkSize, checkYamlDepth, checkDepth } from './input-limits.mjs';
import { parseDocument } from 'yaml';

export function parseStructuredSource(content, label = 'source') {
    checkSize(Buffer.byteLength(content), label);
    const text = Buffer.isBuffer(content) ? content.toString('utf8') : content;
    checkYamlDepth(text, label);
    let document;
    try {
        document = parseDocument(text, {
            maxAliasCount: 0,
            prettyErrors: true,
            strict: true,
            uniqueKeys: true,
        });
    } catch (error) {
        if (error instanceof RangeError)
            checkDepth(inputBudget().depth + 1, label);
        throw error;
    }
    if (document.errors.length > 0) {
        throw new Error(
            `${label}: invalid JSON/YAML:\n${document.errors.map((error) => error.message).join('\n')}`
        );
    }
    const value = document.toJS({ maxAliasCount: 0 });
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
        throw new Error(`${label}: root must be an object`);
    }
    return value;
}
