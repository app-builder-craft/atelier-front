import { pascalCase } from './shared.mjs';

const property = (name) => JSON.stringify(name);

export const clientFailureResponses = (action) =>
    action.clientFailureBodies
        ? action.failures.http_responses.filter(
              ({ body_model_id }) => body_model_id
          )
        : [];

const decoderName = (action) => `decode${pascalCase(action.id)}Failure`;

export function facadeDiagnostic(action) {
    const decoder = decoderName(action);
    return clientFailureResponses(action).length
        ? {
              type: `ReturnType<typeof ${decoder}>`,
              decoderImport: ', type ' + decoder,
              modelImport: '',
          }
        : {
              type: 'ActionRequestDiagnostic',
              decoderImport: '',
              modelImport: ', ActionRequestDiagnostic',
          };
}

function bodyProjection({ body_model_id, envelope }, graphName) {
    const model = graphName(body_model_id);
    const decode = (value) => `decodeModel${model}(${value}, budget)`;
    if (envelope.kind !== 'object')
        return { type: model, declaration: '', value: decode('payload') };

    const { data_field, error_field, message_field } = envelope;
    const data = property(data_field);
    const flag = property(error_field);
    const message = property(message_field);
    return {
        type: `{ readonly ${data}: ${model}; readonly ${flag}: boolean; readonly ${message}: string }`,
        declaration: 'const outer = asRecord(payload);',
        value: `freezeRecord({
                    [${data}]: ${decode(`readOwn(outer, ${data})`)},
                    [${flag}]: decodeBoolean(readOwn(outer, ${flag}), budget),
                    [${message}]: decodeString(readOwn(outer, ${message}), budget),
                })`,
    };
}

export function renderActionFailure(action, graphName) {
    const cases = clientFailureResponses(action);
    const generic =
        "diagnostic(status === 401 ? 'unauthenticated' : status === 403 ? 'forbidden' : status === 0 ? 'transport' : 'request', status)";
    if (cases.length) {
        const projections = cases.map((item) => ({
            status: item.status,
            ...bodyProjection(item, graphName),
        }));
        const response = projections
            .map(
                ({ status, type }) =>
                    `{ readonly status: ${status}; readonly body: ${type} }`
            )
            .join(' | ');
        const decoded = projections
            .map(
                ({ status, declaration, value }) => `        case ${status}: {
            try {
                const budget = newBudget(true);
                ${declaration}
                const body = ${value};
                return freezeRecord({ ...fallback, response: freezeRecord({ status: ${status} as const, body }) });
            } catch { return fallback; }
        }`
            )
            .join('\n');
        return `export function ${decoderName(action)}(status: number, payload: unknown): ActionRequestDiagnostic & { readonly response?: ${response} } {
    if (!Number.isInteger(status) || status < 0 || status > 599) return diagnostic('invalid-response', 0);
    const fallback = ${generic};
    switch (status) {
${decoded}
        default: return fallback;
    }
}`;
    }
    const decodeErrors = action.error_presentations.map((presentation) => {
        const fields =
            presentation.fields_pointer === undefined
                ? ''
                : `
                const rawMap = at(payload, ${property(presentation.fields_pointer)});
                const fieldMap = rawMap === undefined || rawMap === null ? Object.freeze(Object.create(null)) : asRecord(rawMap);
                for (const binding of INPUT_BINDINGS) {
                    const raw = readOwn(fieldMap, binding.wire);
                    if (raw === undefined) continue;
                    if (!Array.isArray(raw)) invalid();
                    Object.defineProperty(fields, binding.input, { value: Object.freeze(raw.map((entry: unknown) => { if (typeof entry !== 'string') invalid(); return text(entry); })), enumerable: true });
                }`;
        return `        case ${presentation.status}: {
            try {
${presentation.status_pointer === undefined ? '' : `                if (at(payload, ${property(presentation.status_pointer)}) !== status) invalid();\n`}${presentation.error_flag_pointer === undefined ? '' : `                if (at(payload, ${property(presentation.error_flag_pointer)}) !== true) invalid();\n`}                const message = at(payload, ${property(presentation.message_pointer)});
                if (message !== undefined && message !== null && typeof message !== 'string') invalid();
                const fields: Record<string, readonly string[]> = Object.create(null);${fields}
                return diagnostic(Object.keys(fields).length ? 'fields' : ${presentation.status === 401 ? "'unauthenticated'" : presentation.status === 403 ? "'forbidden'" : "'request'"}, status, typeof message === 'string' ? message : undefined, fields);
            } catch { return diagnostic('invalid-response', status); }
        }`;
    });
    return `export function ${decoderName(action)}(status: number, payload: unknown): ActionRequestDiagnostic {
    if (!Number.isInteger(status) || status < 0 || status > 599) return diagnostic('invalid-response', 0);
${action.error_presentations.length ? '' : '    void payload;\n'}    switch (status) {
${decodeErrors.join('\n')}
        default: return ${generic};
    }
}`;
}
