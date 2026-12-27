// Lot 2, étape D, commit 14 (v3 V3.7.7 « faux serveur du banc » ; v4 V4.7
// points 6 et 7) : faux serveur des preuves de session en navigateur, joint
// par le relais nginx (amont de ses chemins `/api/<service>/`). Il sert les
// opérations de la fixture de session d'UN domaine, aux chemins de son
// contrat : connexion publique, étapes et catalogue protégés. Données
// entièrement fictives.
// - Connexion : la réponse de la fixture (enveloppe comprise), avec un jeton
//   PROPRE à l'utilisateur (« un », « deux », « etape ») ; les prédicats des
//   étapes sont posés pour qu'aucune étape ne soit due, sauf, pour « etape »,
//   l'étape qui s'acquitte (`acknowledge`).
// - Opérations protégées : exigent le Bearer d'un jeton émis, sinon 401.
// - Modes : `normal` ; `expire` (toute opération protégée rend 401) ;
//   `refuse-une` (la PREMIÈRE opération protégée suivante rend 403).
// - Chaque requête est journalisée (méthode, chemin, Authorization).
import assert from 'node:assert/strict';
import { createServer } from 'node:http';

import { at, exampleRights } from '../core/session-example.mjs';
import { USERS, userInputs } from './session-browser-pages.mjs';

const json = (response, status, body) => {
    response.writeHead(status, {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
    });
    response.end(JSON.stringify(body));
};

// Écrit une valeur à un pointeur JSON (RFC 6901) d'un objet existant.
export function setPointer(document, pointer, value) {
    const parts = pointer
        .split('/')
        .slice(1)
        .map((part) => part.replaceAll('~1', '/').replaceAll('~0', '~'));
    let node = document;
    for (const part of parts.slice(0, -1)) {
        if (!node || typeof node !== 'object' || !(part in node))
            throw new Error(`pointeur absent : ${pointer}`);
        node = node[part];
    }
    const last = parts.at(-1);
    if (!node || typeof node !== 'object' || !(last in node))
        throw new Error(`pointeur absent : ${pointer}`);
    node[last] = value;
}

// Résultat de connexion d'un utilisateur, puis sa forme « en fil ».
export function loginResponse({ fixture, config }, user) {
    const result = structuredClone(fixture.sessionResult);
    setPointer(result, config.projection.token_pointer, `jeton-${user}`);
    for (const stage of config.stages) {
        const due =
            user === 'etape' && stage.completion.effect === 'acknowledge';
        const { pointer, operator } = stage.predicate;
        if (operator === 'is-null')
            setPointer(result, pointer, due ? null : '2026-01-01T00:00:00Z');
        else if (operator === 'is-true') setPointer(result, pointer, due);
        else throw new Error(`prédicat inconnu : ${operator}`);
    }
    if (config.menu?.actions_pointer) {
        const rights = exampleRights(
            config,
            fixture.examplePages ?? config.routes
        );
        const { menu_pointer, allowed_paths_pointer, permissions_pointer } =
            config.projection;
        rights.fill(
            at(result, menu_pointer),
            at(result, allowed_paths_pointer)
        );
        if (permissions_pointer)
            setPointer(result, permissions_pointer, rights.permissions);
    }
    const wire = fixture.wireResponse;
    const enveloped =
        wire !== fixture.sessionResult &&
        JSON.stringify(wire.payload) === JSON.stringify(fixture.sessionResult);
    return enveloped ? { ...structuredClone(wire), payload: result } : result;
}

// Démarre le faux serveur : `listen` (hôte) donné par l'appelant.
export async function startBackend({
    domain,
    contract,
    config,
    fixture,
    catalogue,
    host,
}) {
    const operation = (role) => {
        const found = contract.operations.find(
            (entry) => entry.id === `${domain}-${role}`
        );
        if (!found) throw new Error(`opération absente : ${domain}-${role}`);
        return found;
    };
    const routes = new Map(
        ['enter', 'agree', 'rotate', 'catalogue'].map((role) => {
            const entry = operation(role);
            return [`${entry.method} ${entry.path}`, role];
        })
    );
    if (config.logout_operation_ref) {
        const entry = operation('revoke');
        assert.equal(entry.id, config.logout_operation_ref.operation_id);
        routes.set(`${entry.method} ${entry.path}`, 'revoke');
    }
    const inputs = userInputs(fixture.enterInput);
    const issued = new Map();
    const requests = [];
    let mode = 'normal';
    const server = createServer((request, response) => {
        let body = '';
        request.setEncoding('utf8');
        request.on('data', (chunk) => (body += chunk));
        request.on('end', () => {
            const path = new URL(request.url ?? '/', 'http://banc').pathname;
            const role = routes.get(`${request.method} ${path}`);
            const authorization = request.headers.authorization ?? null;
            requests.push({
                method: request.method,
                path,
                role,
                authorization,
            });
            if (!role) return json(response, 404, { error: 'inconnu' });
            if (role === 'enter') {
                let sent;
                try {
                    sent = JSON.parse(body);
                } catch {
                    return json(response, 400, { error: 'corps' });
                }
                const user = USERS.find(
                    (name) =>
                        JSON.stringify(inputs[name]) === JSON.stringify(sent)
                );
                if (!user) return json(response, 401, { error: 'identité' });
                issued.set(`Bearer jeton-${user}`, user);
                return json(
                    response,
                    200,
                    loginResponse({ fixture, config }, user)
                );
            }
            if (!issued.has(authorization ?? '') || mode === 'expire')
                return json(response, 401, { error: 'jeton' });
            if (role === 'revoke' && mode === 'unavailable')
                return json(response, 503, { error: 'indisponible' });
            if (mode === 'refuse-une') {
                mode = 'normal';
                return json(response, 403, { error: 'étape non franchie' });
            }
            return json(
                response,
                200,
                role === 'catalogue' ? catalogue : fixture.commandResult
            );
        });
    });
    await new Promise((done) => server.listen(0, host, done));
    return {
        port: server.address().port,
        requests,
        setMode: (next) => {
            if (
                !['normal', 'expire', 'refuse-une', 'unavailable'].includes(
                    next
                )
            )
                throw new Error(`mode inconnu : ${next}`);
            mode = next;
        },
        close: () =>
            new Promise((done) => {
                server.closeAllConnections();
                server.close(() => done());
            }),
    };
}

// Seconde origine (S5 bis) : une page vide servie sur un autre port.
export async function startOtherOrigin(host = '127.0.0.1') {
    const server = createServer((request, response) => {
        response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        response.end(
            '<!doctype html><html lang="fr"><title>Y</title><p>autre origine</p></html>'
        );
    });
    await new Promise((done) => server.listen(0, host, done));
    return {
        origin: `http://${host}:${server.address().port}`,
        close: () =>
            new Promise((done) => {
                server.closeAllConnections();
                server.close(() => done());
            }),
    };
}
