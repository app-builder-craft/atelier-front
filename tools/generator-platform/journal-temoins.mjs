import assert from 'node:assert/strict';

export const messages = Object.freeze({
    debug: 'C2_JOURNAL_EXEMPLE_DEBUG_NUAGE',
    info: 'C2_JOURNAL_EXEMPLE_INFO_GALERIE',
    warn: 'C2_JOURNAL_EXEMPLE_WARN_PASSERELLE',
});

export function emitWitnesses(journal) {
    for (const [level, message] of Object.entries(messages)) {
        assert.equal(
            typeof journal?.[level],
            'function',
            `API journal.${level}`
        );
        journal[level](message);
    }
}

export function assertJournalTrace(mode, calls) {
    assert.ok(
        mode === 'development' || mode === 'production',
        'mode explicite requis'
    );
    const expected =
        mode === 'development'
            ? Object.entries(messages).map(([level, message]) => [
                  level,
                  [message],
              ])
            : [];
    assert.deepEqual(calls, expected, `trace du journal en ${mode}`);
}

export function assertProductionArtifacts(files) {
    assert.ok(
        files.some(
            ({ path, bytes }) =>
                /\.[cm]?js$/.test(path) &&
                Buffer.isBuffer(bytes) &&
                bytes.length > 0
        ),
        'preuve incomplète : aucun JavaScript produit'
    );
    for (const { path, bytes } of files) {
        assert.ok(
            Buffer.isBuffer(bytes),
            `preuve incomplète : fichier illisible ${path}`
        );
        for (const message of Object.values(messages)) {
            assert.ok(
                !bytes.includes(message),
                `message de journal dans ${path} : ${message}`
            );
        }
    }
}
