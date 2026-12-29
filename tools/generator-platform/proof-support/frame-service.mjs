// Le faux service d'une application : il répond d'après le contrat et le
// protocole qu'elle a scellés, jamais d'après un nom connu d'avance. Chaque
// corps est synthétisé en entier depuis son modèle, puis reçoit les seules
// valeurs que la session lit. Ce qu'il ne sait pas fabriquer est un refus
// nommé : aucun essai n'est compté vert sans avoir été joué.
import assert from 'node:assert/strict';
import { at, exampleRights, put, tokens } from '../core/session-example.mjs';
import { synthesizeObject } from '../core/synthesize-contract.mjs';

// Ce que le service ajoute sans l'annoncer : la page ne doit jamais le montrer.
export const UNKNOWN = 'ne-pas-garder';
export const TOKEN = 'synthetic';
export const LIFETIME = 300;
export const REFERENCE = 'temporary';
const PASSWORD = 'fixture-value';
const SAID = 'Compte bloqué par le service';
const NUMBERS = '0048291537';
const LETTERS = '0T27K9M4XZ';

export { put };

function drop(document, pointer) {
    const parent = pointer.slice(0, pointer.lastIndexOf('/'));
    delete (parent ? at(document, parent) : document)?.[tokens(pointer).at(-1)];
}

// Texte qui respecte les longueurs du contrat.
function textFor(field, wanted) {
    if (field.allowed_values?.length) return field.allowed_values[0];
    const { min_length: min = 0, max_length: max = Infinity } =
        field.constraints ?? {};
    const text = wanted.padEnd(min, 'x').slice(0, max);
    if (field.format !== 'email') return text;
    const address = `${wanted}@example.test`;
    if (address.length > max)
        throw new Error(`une adresse ne tient pas dans ${max} caractères`);
    return address.length < min
        ? wanted.padEnd(min - '@example.test'.length, 'x') + '@example.test'
        : address;
}

export function models(contract) {
    const resolveModel = (id) => contract.models.find((m) => m.id === id);
    // Le synthétiseur part d'un objet : un modèle d'un autre genre est lu à
    // travers un champ.
    const complete = (id) =>
        synthesizeObject(
            id,
            {
                fields: [
                    { name: 'body', type: { kind: 'model', model_id: id } },
                ],
            },
            resolveModel
        ).value.body;
    const field = (id, name) =>
        resolveModel(id)?.fields?.find((entry) => entry.name === name);
    // Corps d'une réponse, dans l'enveloppe que le contrat annonce.
    function wire({ body }) {
        if (!body) return undefined;
        const data = complete(body.model_id);
        const { envelope } = body;
        return envelope?.kind === 'object'
            ? {
                  [envelope.error_field]: false,
                  [envelope.message_field]: 'OK',
                  [envelope.data_field]: data,
              }
            : data;
    }
    return { complete, field, wire };
}

export const success = (operation, status) =>
    operation.responses.find(
        (entry) =>
            entry.outcome === 'success' &&
            (status === undefined || entry.status === status)
    );

// Un refus annoncé : ni une panne, ni une limite, ni l'expiration du code.
const refusal = (operation, expired) =>
    operation.responses.find(
        ({ outcome, status }) =>
            outcome === 'error' &&
            status < 500 &&
            ![429, expired].includes(status)
    )?.status;

// Chaque objet reçoit un champ que le contrat ne déclare pas.
function strange(body) {
    if (Array.isArray(body)) return body.map(strange);
    if (body === null || typeof body !== 'object') return body;
    const entries = Object.entries(body).map(([name, value]) => [
        name,
        strange(value),
    ]);
    return { ...Object.fromEntries(entries), inconnu: UNKNOWN };
}

export function frameService(subject) {
    const { contracts, design, session } = subject;
    const address = ({ service_id, path }) => `/api/${service_id}${path}`;
    const operations = [...contracts.entries()].flatMap(
        ([contractId, { contract }]) =>
            contract.operations.map((operation) => ({
                contract,
                operation,
                id: contractId + '/' + operation.id,
                method: operation.method,
                path: address(operation),
            }))
    );
    const operation = ({ contract_id, operation_id }) =>
        operations.find(({ id }) => id === contract_id + '/' + operation_id)
            ?.operation;

    if (!session) return { assertPlayable: () => undefined };

    const reference = design.pages
        .find(({ id }) => id === session.producer.page_id)
        .actions.find(({ id }) => id === session.producer.action_id);
    const { contract } = contracts.get(reference.operation_ref.contract_id);
    const { complete, field, wire } = models(contract);
    const login = operation(reference.operation_ref);
    const sessionModel =
        session.challenge?.session_model_id ?? session.producer.result_model_id;
    const c = session.challenge;
    const step = (producer) =>
        producer &&
        operation(
            design.pages
                .find(({ id }) => id === producer.page_id)
                .actions.find(({ id }) => id === producer.action_id)
                .operation_ref
        );
    const steps = {
        enter: login,
        check: step(c?.verification.producer),
        repeat: step(c?.resend?.producer),
        close:
            session.logout_operation_ref &&
            operation(session.logout_operation_ref),
    };

    // Entrées du menu, à la forme que le protocole déclare.
    const { label_pointer, path_pointer, children_pointer } = session.menu;
    const menuItem = ({ label, path, children = [] }) => {
        const item = {};
        put(item, label_pointer, label);
        if (path) put(item, path_pointer, path);
        if (children_pointer)
            put(item, children_pointer, children.map(menuItem));
        return item;
    };
    const rights = exampleRights(session, subject.pages);
    const permissions = rights?.permissions ?? [
        ...new Set(
            subject.pages.flatMap(({ access, actions }) => [
                ...access.permissions,
                ...actions.flatMap(
                    ({ authorization }) => authorization?.permissions ?? []
                ),
            ])
        ),
    ];
    // La session ouverte : `menu` et `paths` du service, étape `due` ou aucune.
    function opened({
        menu = [],
        paths = [],
        due,
        edit,
        without,
        withoutPath,
        subject: identity = {},
        ...unknown
    } = {}) {
        assert.deepEqual(Object.keys(unknown), [], 'OPTION_SESSION_INCONNUE');
        const response = success(login, session.producer.response_status);
        let body = complete(sessionModel);
        const { projection } = session;
        const person = at(body, projection.subject_pointer);
        for (const [name, value] of Object.entries(identity)) {
            assert.ok(
                person && Object.hasOwn(person, name),
                'CHAMP_IDENTITE_INCONNU ' + name
            );
            assert.ok(
                ['string', 'number', 'boolean'].includes(typeof value) &&
                    typeof value === typeof person[name],
                'VALEUR_IDENTITE_INVALIDE ' + name
            );
            person[name] = value;
        }
        const removed = new Set(Array.isArray(without) ? without : [without]);
        put(body, projection.token_pointer, TOKEN);
        const allowed = [...new Set([subject.landing.path, ...paths])].filter(
            (path) => path !== withoutPath
        );
        const items = menu.map(menuItem);
        rights?.fill(items, allowed, removed);
        put(body, projection.menu_pointer, items);
        put(body, projection.allowed_paths_pointer, allowed);
        if (projection.permissions_pointer)
            put(
                body,
                projection.permissions_pointer,
                permissions.filter((name) => !removed.has(name))
            );
        for (const { id, predicate } of session.stages) {
            const waiting = id === due;
            if (predicate.operator === 'is-true')
                put(body, predicate.pointer, waiting);
            else if (waiting) put(body, predicate.pointer, null);
        }
        if (c?.selection.mode === 'literal')
            put(body, c.selection.pointer, c.selection.session_value);
        body = strange(body);
        edit?.(body);
        const { envelope } = response.body;
        return envelope?.kind === 'object'
            ? {
                  [envelope.error_field]: false,
                  [envelope.message_field]: 'OK',
                  [envelope.data_field]: body,
              }
            : body;
    }
    // Un champ que la session ne lit pas, absent ; un autre, d'un autre type.
    function deviant(body) {
        const { subject_pointer } = session.projection;
        const person = at(body, subject_pointer);
        const read = [
            ...Object.values(session.projection),
            ...session.stages.map(({ predicate }) => predicate.pointer),
        ];
        const unread = Object.keys(person).filter(
            (name) =>
                !read.some((pointer) =>
                    pointer.startsWith(`${subject_pointer}/${name}`)
                )
        );
        if (unread.length) delete person[unread[0]];
        if (unread.length > 1) person[unread[1]] = { [UNKNOWN]: 12 };
    }
    // Une valeur lue d'un mauvais type ferme l'entrée.
    const broken = (body) =>
        put(body, session.projection.allowed_paths_pointer, '/');

    const inputModel = login.request.body?.model_id;
    const account = (who) => textFor(field(inputModel, c.username_field), who);
    const secret = () => textFor(field(inputModel, c.password_field), PASSWORD);
    const code = () =>
        (c.verification.numeric ? NUMBERS : LETTERS)
            .repeat(Math.ceil(c.verification.length / NUMBERS.length))
            .slice(0, c.verification.length);
    const named = (who) =>
        c.reference.source === 'username' ? account(who) : REFERENCE;
    function pending(lifetime = LIFETIME) {
        const body = complete(c.challenge_model_id);
        if (c.selection.mode === 'literal')
            put(body, c.selection.pointer, c.selection.challenge_value);
        if (
            c.selection.challenge_value !== undefined &&
            c.selection.challenge_pointer
        )
            put(
                body,
                c.selection.challenge_pointer,
                c.selection.challenge_value
            );
        if (c.reference.source === 'response')
            put(body, c.reference.pointer, REFERENCE);
        if (c.lifetime_seconds_pointer)
            put(body, c.lifetime_seconds_pointer, lifetime);
        return strange(body);
    }
    // Un refus dont le corps porte un texte : l'écran ne le redit jamais.
    function denied(name, status) {
        const response = steps[name].responses.find((r) => r.status === status);
        const speak = (value) =>
            typeof value === 'string'
                ? SAID
                : Array.isArray(value)
                  ? value.map(speak)
                  : value && typeof value === 'object'
                    ? Object.fromEntries(
                          Object.entries(value).map(([k, v]) => [k, speak(v)])
                      )
                    : value;
        return response?.body ? speak(wire(response)) : { inconnu: SAID };
    }
    function limited(seconds) {
        const pointer = c.resend?.delay_seconds_pointer;
        const body = denied('repeat', 429);
        if (pointer)
            if (seconds === undefined) drop(body, pointer);
            else put(body, pointer, seconds);
        return body;
    }
    // Connexion écrite par une page : ses champs et leur nom, tels que la
    // description lie chacun au corps de la commande.
    const page = design.pages.find(({ id }) => id === session.producer.page_id);
    const directFields = () =>
        reference.input_bindings.map(({ target_name, control_id }) => {
            const entry = field(inputModel, target_name);
            const { label } = page.controls.find(({ id }) => id === control_id);
            if (entry?.type.name !== 'string')
                throw new Error(
                    `le champ « ${label} » n’est pas un texte (${entry?.type.name ?? entry?.type.kind})`
                );
            return {
                name: target_name,
                label,
                value: textFor(entry, PASSWORD),
            };
        });
    const closed = () => {
        const response = success(steps.close);
        return { status: response.status, body: wire(response) };
    };
    const sent = () => strange(wire(success(steps.repeat)));
    const first = () => {
        opened();
        if (c) return [pending(), account('visitor'), secret()];
        return directFields();
    };
    function assertPlayable() {
        for (const [name, build] of [
            ['enter', first],
            ['repeat', sent],
            ['close', closed],
        ])
            try {
                if (steps[name]) build();
            } catch (error) {
                throw new Error(
                    `external application: rien n’est joué : le contrat ne permet pas de fabriquer la réponse de « ${steps[name].id} » (${error.message})`,
                    { cause: error }
                );
            }
    }
    return {
        ...{ steps, address, opened, deviant, broken },
        actionPaths: rights?.paths ?? [],
        ...{ denied, limited, pending, code, account, secret, said: SAID },
        closes: Boolean(steps.close),
        ...{ closed, sent },
        // Statuts que le contrat annonce, ou rien.
        refused: {
            enter: refusal(login),
            check: c && refusal(steps.check, c.verification.expired_status),
        },
        expired: c?.verification.expired_status,
        delayed: Boolean(c?.resend?.delay_seconds_pointer),
        email: c && field(inputModel, c.username_field).format === 'email',
        credentials: (who) => ({
            [c.username_field]: account(who),
            [c.password_field]: secret(),
        }),
        proof: (who) => ({
            [c.verification.reference_field]: named(who),
            [c.verification.code_field]: code(),
        }),
        again: (who) => ({ [c.resend.reference_field]: named(who) }),
        directFields,
        // Chaque réponse de la session se fabrique, ou rien n'est joué.
        assertPlayable,
        submit: reference.label,
        // Ce que la page ne garde nulle part hors de sa mémoire.
        secrets: () => [TOKEN, ...(c ? [REFERENCE, code(), secret()] : [])],
        challengeStatus: c?.challenge_status,
    };
}
