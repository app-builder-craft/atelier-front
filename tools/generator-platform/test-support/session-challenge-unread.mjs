import assert from 'node:assert/strict';

import { FREE_KEY } from './session-challenge-fixture.mjs';

// Ce que la session ne lit pas n'empêche jamais d'entrer : absent, en trop, ou
// d'un autre type. Le journal de développement le dit, sans aucune valeur.
export async function unread({ f, r, store, login, reply, content, options }) {
    const n = f.names;
    const where = `${f.prefix}/${f.access}/${f.owner}`;
    const hidden = 'valeur-du-service';
    const said = async (expected) => {
        // Le contrat complet arrive par un import à la demande.
        for (let turn = 0; turn < 50 && !r.logged.length; turn++)
            await new Promise((done) => setTimeout(done, 2));
        const lines = r.logged.splice(0).join('\n');
        assert.match(lines, expected);
        assert.doesNotMatch(lines, new RegExp(`${hidden}|synthetic|Visitor`));
    };
    await new Promise((done) => setTimeout(done, 20));
    r.logged.splice(0);
    const item = (extra) => ({
        [n.label]: 'Accueil',
        [n.path]: '/dashboard',
        ...extra,
    });
    for (const [edit, expected, items = 0] of [
        [(p) => delete p.cle, `${where}/cle absent`],
        [(p) => (p.cle = 12), `${where}/cle : string attendu, number reçu`],
        [
            (p) => (p.cle = { [hidden]: 1 }),
            `${where}/cle : string attendu, objet reçu`,
        ],
        [(p) => (p[hidden] = hidden), `${where} : [12] champ`],
        [
            // Un groupe sans chemin, un lien sans le reste de ses champs.
            (p) =>
                (p[n.menu] = [{ [n.label]: 'Groupe', [n.children]: [item()] }]),
            `${where}/${n.menu}/\\*/${n.path} absent`,
            1,
        ],
        [
            // Un groupe sans chemin ni enfant est ignoré, comme à la connexion
            // directe ; un chemin qui n'en est pas un ne mène nulle part.
            (p) =>
                (p[n.menu] = [
                    { [n.label]: 'Vide' },
                    item({ [n.path]: 7 }),
                    item(),
                ]),
            `${where}/${n.menu}/\\*/${n.path} : string attendu, number reçu`,
            1,
        ],
        ...(f.loose
            ? [
                  [
                      (p) => (p.droits[FREE_KEY] = ['lire', 1]),
                      `${where}/droits/\\*/\\* : string attendu, number reçu`,
                  ],
                  // L'import OpenAPI ne garde pas le format de l'adresse.
                  ...(options.imported
                      ? []
                      : [
                            [
                                (p) => (p.courriel = 'visitor'),
                                `${where}/courriel : valeur hors`,
                            ],
                        ]),
              ]
            : []),
    ]) {
        const body = structuredClone(f.accepted);
        edit(content(body)[f.access][f.owner]);
        reply(body);
        assert.equal(await login(), '/dashboard', expected);
        assert.equal(store.connected(), true, expected);
        if (items) assert.equal(store.menu().length, items);
        const [kept] = r.storage.values.values();
        assert.ok(!kept.includes(hidden), 'rien d’inconnu au stockage');
        await said(new RegExp(expected));
        store.clear();
    }
    // Le modèle de l'issue vaut pour le journal : au fil, cette durée est
    // facultative, puisqu'une session n'en porte pas.
    const { lifetime_seconds_pointer: path, challenge_status } =
        f.protocol.challenge;
    const keys = path.slice(1).split('/');
    const last = keys.pop();
    const short = structuredClone(f.challenge);
    delete keys.reduce((node, key) => node[key], short)[last];
    reply(short, challenge_status);
    await login();
    assert.equal(store.connected(), false);
    await said(new RegExp(`${path} absent`));
    // Une réponse conforme ne dit rien.
    if (!f.loose) {
        reply(f.accepted);
        await login();
        await new Promise((done) => setTimeout(done, 20));
        assert.deepEqual(r.logged, []);
        store.clear();
    }
}
