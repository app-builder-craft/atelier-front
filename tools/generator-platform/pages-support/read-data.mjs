import assert from 'node:assert/strict';

export function validateExample(example, decode, label) {
    if (example.body === undefined) {
        assert.ok(
            (example.status >= 400 || example.status === 204) &&
                !example.reject &&
                !Object.hasOwn(example, 'decoded'),
            'CORPS_EXEMPLE_ABSENT ' + label
        );
        return { warning: 'EXEMPLE_NON_DECODE ' + label };
    }
    if (!decode) {
        assert.ok(
            !example.reject && !Object.hasOwn(example, 'decoded'),
            'DECODEUR_EXEMPLE_ABSENT ' + label
        );
        return { warning: 'EXEMPLE_NON_DECODE ' + label };
    }
    const wire = JSON.parse(JSON.stringify(example.body));
    if (example.reject) {
        assert.throws(
            () => decode(wire),
            (error) => {
                const field =
                    error.params?.path ?? error.path ?? error.diagnostic?.path;
                assert.ok(
                    (error.code === 'INVALID_PAYLOAD' ||
                        error.diagnostic?.kind === 'invalid-response') &&
                        field === example.reject,
                    'REJET_EXEMPLE_INATTENDU ' +
                        label +
                        ' (attendu ' +
                        example.reject +
                        ')'
                );
                return true;
            },
            'EXEMPLE_DEVRAIT_ETRE_REFUSE ' + label
        );
        return;
    }
    const value = decode(wire);
    if (Object.hasOwn(example, 'decoded'))
        assert.deepEqual(value, example.decoded, 'PROJECTION_EXEMPLE ' + label);
    return value;
}
