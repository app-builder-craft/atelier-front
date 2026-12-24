import {
    fixtureDesign,
    sessionArtifact,
} from './application-session-fixture.mjs';
import {
    bytesOf,
    canonicalFixture,
    declaration,
} from './session-fixture-contract.mjs';
import {
    externalizeSession,
    withoutStages,
} from './session-protocol-fixture.mjs';
import { externalDesign } from './external-application-fixture.mjs';

const field = (name, type = 'string', extra = {}) => ({
    name,
    description: 'Synthetic value.',
    nullable: false,
    required: true,
    type: typeof type === 'string' ? { kind: 'primitive', name: type } : type,
    ...extra,
});
const optional = (f) => ({ ...f, required: false });
const value = (name, ...allowed_values) =>
    field(name, typeof allowed_values[0], { allowed_values });

const strings = { kind: 'primitive', name: 'string' };
const lists = { kind: 'array', items: strings };
// Ce que le service ajoute sans l'annoncer, et la clé libre d'une table.
export const UNKNOWN = 'ne-pas-garder';
export const FREE_KEY = 'cle-libre';

// Trois services fictifs. Noms, chemins, statuts et longueurs diffèrent.
const WITNESSES = {
    // A : tout au premier niveau, code numérique, sans renvoi.
    root: {
        domain: 'observatory',
        access: 'AuthenticationResult',
        owner: 'participant',
        proof: 'pass',
        key: 'receipt',
        marker: 'ChallengeName',
        unsupported: '/ChallengeName',
        choice: 'State',
        pending: 'pending',
        ready: 'issued',
        username: 'identity',
        password: 'passphrase',
        ticket: 'Reference',
        input: 'answer',
        code: '003751',
        numeric: true,
        path: '/gate',
        names: { enter: 'start', check: 'check', repeat: 'repeat' },
        statuses: { challenge: 202, bad: 400, expired: 403 },
        reference: { source: 'response', pointer: '/Session' },
        lifetime: '/lifetime',
        delay: '/wait',
        challenge: {
            fields: () => [
                value('ChallengeName', 'single'),
                field('Session'),
                field('lifetime', 'integer'),
            ],
            body: {
                ChallengeName: 'single',
                Session: 'temporary',
                lifetime: 120,
            },
        },
        denied: {
            fields: () => [field('Explanation')],
            body: { Explanation: 'no' },
        },
        limited: {
            fields: () => [optional(field('wait', 'integer'))],
            body: (seconds) => ({ wait: seconds }),
        },
    },
    // B : tout sous un objet, code alphanumérique, renvoi à délai déclaré.
    nested: {
        domain: 'equipment-hire',
        wrapper: 'suite',
        access: 'acces',
        owner: 'personne',
        proof: 'preuve',
        key: 'valeur',
        marker: 'verification',
        unsupported: '/suite/verification/genre',
        choice: 'phase',
        pending: false,
        ready: true,
        username: 'alias',
        password: 'phrase',
        ticket: 'dossier',
        input: 'saisie',
        code: '0T27',
        numeric: false,
        path: '/espace',
        names: { enter: 'ouvrir', check: 'confirmer', repeat: 'relancer' },
        closes: true,
        statuses: { challenge: 202, bad: 409, expired: 410 },
        reference: {
            source: 'response',
            pointer: '/suite/verification/numero',
        },
        lifetime: '/suite/verification/duree',
        delay: '/limite/secondes',
        challenge: {
            fields: (object) => [
                field(
                    'verification',
                    object('request', [
                        field('numero'),
                        value('genre', 'simple'),
                        field('duree', 'integer'),
                    ])
                ),
            ],
            body: {
                verification: {
                    numero: 'temporary',
                    genre: 'simple',
                    duree: 120,
                },
            },
        },
        denied: {
            fields: (object) => [
                field('cause', object('reason', [field('raison')])),
            ],
            body: { cause: { raison: 'non' } },
        },
        limited: {
            fields: (object) => [
                field(
                    'limite',
                    object('limit', [optional(field('secondes', 'integer'))])
                ),
            ],
            body: (seconds) => ({ limite: { secondes: seconds } }),
        },
    },
    // C : le compte est une adresse, et elle seule désigne la demande de code.
    // Deux champs communs entourent les issues. Le sujet porte des valeurs
    // nulles et une table de droits, le refus une table de messages. Chaque
    // objet reçoit un champ que le contrat ne déclare pas. La vérification
    // nomme ses propres modèles, à contenu égal.
    account: {
        domain: 'equipment-hire',
        wrapper: 'contenu',
        envelope: {
            fields: [field('reussite', 'boolean'), field('texte')],
            body: { reussite: true, texte: 'Bonjour' },
        },
        access: 'entree',
        owner: 'membre',
        proof: 'badge',
        key: 'chaine',
        marker: 'etape',
        unsupported: '/contenu/etape',
        choice: 'etat',
        pending: 'attente',
        ready: 'ouvert',
        username: 'courriel',
        password: 'secret',
        email: true,
        ticket: 'adresse',
        input: 'chiffres',
        code: '00482915',
        numeric: true,
        path: '/compte',
        names: { enter: 'entrer', check: 'valider', repeat: 'nouveau-code' },
        closes: true,
        statuses: { challenge: 201, bad: 422, expired: 404 },
        reference: { source: 'username' },
        lifetime: '/contenu/validite',
        subject: {
            fields: (object) => [
                field('courriel', 'string', { format: 'email' }),
                field('telephone', 'string', { nullable: true }),
                field(
                    'agence',
                    object(
                        'agency',
                        [
                            field('libelle'),
                            field('ville', 'string', { nullable: true }),
                        ],
                        strings
                    ),
                    { nullable: true }
                ),
                field('droits', object('rights', [], lists)),
            ],
            body: {
                courriel: 'visitor@example.test',
                telephone: null,
                agence: { libelle: 'Nord', ville: null, [FREE_KEY]: 'Est' },
                droits: { [FREE_KEY]: ['lire', 'ecrire'] },
            },
        },
        twin: true,
        loose: true,
        tables: ['droits', 'details'],
        challenge: {
            fields: () => [
                value('etape', 'code'),
                field('validite', 'integer'),
            ],
            body: { etape: 'code', validite: 300 },
        },
        denied: {
            fields: (object) => [
                field('motif'),
                field('details', object('details', [], lists)),
            ],
            body: { motif: 'refus', details: { [FREE_KEY]: ['Refus.'] } },
        },
    },
};

export const variants = Object.keys(WITNESSES).flatMap((shape) =>
    ['status', 'literal', 'members'].map((mode) => ({ shape, mode }))
);

export function challengeFixture({
    shape,
    mode,
    moved = false,
    resend = shape !== 'root',
    // La marque n'a pas de valeur au contrat : le protocole la déclare.
    declared: marked = false,
    staged = true,
}) {
    const w = WITNESSES[shape];
    const { domain, wrapper, owner, proof, access, code, statuses } = w;
    const declared = declaration(domain);
    const { models, operations, names: n } = declared;
    const id = (name) => domain + '-' + name;
    const model = (name) => models.find((m) => m.id === id(name));
    const object = (name, fields, table) => {
        models.push({
            ...model('token'),
            id: id(name),
            fields,
            ...(table ? { additional_properties: table } : {}),
        });
        return { kind: 'model', model_id: id(name) };
    };
    const link = (name, target) =>
        field(name, { kind: 'model', model_id: id(target) });
    // Un export natif nomme un modèle par opération, même à contenu égal.
    function twin(name) {
        const copy = (type) =>
            type.kind === 'model'
                ? {
                      ...type,
                      model_id: id(
                          twin(type.model_id.slice(domain.length + 1))
                      ),
                  }
                : type.kind === 'array'
                  ? { ...type, items: copy(type.items) }
                  : type;
        const { fields, additional_properties } = model(name);
        if (!model(name + '-bis'))
            object(
                name + '-bis',
                fields.map((f) => ({ ...f, type: copy(f.type) })),
                additional_properties
            );
        return name + '-bis';
    }
    const key = moved ? 'relocated' : w.key;
    const account = w.email ? { format: 'email' } : {};
    model('enter-input').fields = [
        field(w.username, 'string', account),
        field(w.password),
    ];
    model('token').fields = [field(key)];
    model('subject').fields.push(
        field('cle'),
        ...(w.subject?.fields(object) ?? [])
    );
    const sessionFields = [
        field(
            access,
            object('granted', [link(owner, 'subject'), link(proof, 'token')])
        ),
    ];
    const challengeFields = w.challenge.fields(object);
    const branch = (name, fields) => {
        const list = wrapper
            ? [
                  ...(w.envelope?.fields ?? []),
                  field(wrapper, object(name + '-inner', fields)),
              ]
            : fields;
        if (name === 'session-result') model(name).fields = list;
        else object(name, list);
    };
    const selector = (...values) =>
        mode === 'literal' ? [value(w.choice, ...values)] : [];
    branch('accepted', [...selector(w.ready), ...sessionFields]);
    branch('pending', [...selector(w.pending), ...challengeFields]);
    branch(
        'session-result',
        mode === 'status'
            ? sessionFields
            : [
                  ...selector(w.pending, w.ready),
                  ...[...sessionFields, ...challengeFields].map(optional),
              ]
    );
    if (marked)
        for (const { fields } of models)
            for (const entry of fields ?? [])
                if (entry.name === w.marker) delete entry.allowed_values;
    const confirmed = w.twin ? twin('accepted') : 'accepted';
    object('check-input', [
        field(w.ticket, 'string', account),
        field(w.input, 'string', {
            constraints: { min_length: code.length, max_length: code.length },
        }),
    ]);
    object('repeat-input', [field(w.ticket, 'string', account)]);
    object('sent', [value('accepted', true)]);
    object('denied', w.denied.fields(object));
    // Sans délai déclaré, le refus de limite a la forme des autres refus.
    if (w.limited) object('limited', w.limited.fields(object));
    const login = operations[0];
    // Une déconnexion protégée, sans corps, que la coque appelle elle-même.
    if (w.closes)
        operations.push({
            ...structuredClone(operations.find((o) => o.id === id('agree'))),
            id: id('close'),
            path: w.path + '/fermer',
        });
    const response = (status, name) => ({
        ...login.responses[0],
        status,
        outcome: status < 300 ? 'success' : 'error',
        body: {
            media_type: 'application/json',
            model_id: id(name),
            envelope: { kind: 'none' },
        },
    });
    const { bad, expired } = statuses;
    // Une panne que le contrat annonce reste une panne.
    const down = w.closes ? [response(503, 'denied')] : [];
    login.path = w.path + '/' + w.names.enter;
    login.responses = [
        response(200, 'session-result'),
        ...(mode === 'status' ? [response(statuses.challenge, 'pending')] : []),
        response(bad, 'denied'),
        ...down,
    ];
    for (const name of resend ? ['check', 'repeat'] : ['check']) {
        const repeat = name === 'repeat';
        operations.push({
            ...login,
            id: id(name),
            path: w.path + '/' + w.names[name],
            request: {
                parameters: [],
                body: { ...login.request.body, model_id: id(name + '-input') },
            },
            responses: [
                response(200, repeat ? 'sent' : confirmed),
                response(bad, 'denied'),
                response(expired, 'denied'),
                ...down,
                ...(repeat
                    ? [response(429, w.limited ? 'limited' : 'denied')]
                    : []),
            ],
        });
    }
    const { names: _, ...source } = declared;
    void _;
    const contract = canonicalFixture(
        declared,
        'fixtures/source.json',
        bytesOf(source),
        domain
    );
    const design = fixtureDesign(
        declared,
        sessionArtifact('contracts/backend.json', contract),
        Buffer.from('Synthetic'),
        domain
    );
    externalDesign(design, domain);
    const prefix = wrapper ? '/' + wrapper : '';
    const base = prefix + '/' + access;
    const local = design.experiences[0].session;
    for (const stage of local.stages)
        stage.predicate.pointer =
            base +
            '/' +
            owner +
            stage.predicate.pointer.slice(n.subject.length + 1);
    local.projection = {
        token_pointer: base + '/' + proof + '/' + key,
        subject_pointer: base + '/' + owner,
        menu_pointer: base + '/' + owner + '/' + n.menu,
        allowed_paths_pointer: base + '/' + owner + '/' + n.paths,
        permissions_pointer: base + '/' + owner + '/' + n.permissions,
    };
    const protocol = externalizeSession(
        design,
        'contracts/session.json'
    ).document;
    const page = design.pages[0];
    const step = (name, fields, result) => {
        const action = structuredClone(page.actions[0]);
        action.id = name;
        action.operation_ref.operation_id = id(name);
        action.input_bindings = fields.map((target_name, index) => {
            const control_id = name + '-' + index;
            page.controls.push({ ...page.controls[0], id: control_id });
            return { target_name, control_id, target_kind: 'body-field' };
        });
        page.actions.push(action);
        page.regions[0].elements.push({
            ...page.regions[0].elements[1],
            id: name,
            action_ids: [name],
            control_ids: action.input_bindings.map((b) => b.control_id),
        });
        return {
            operation_ref: structuredClone(action.operation_ref),
            response_status: 200,
            result_model_id: id(result),
        };
    };
    design.experiences[0].session.challenge = {
        verification_action_id: 'check',
        ...(resend ? { resend_action_id: 'repeat' } : {}),
    };
    protocol.schema_version = '1.1.0';
    if (w.closes)
        protocol.logout_operation_ref = {
            contract_id: contract.contract.id,
            operation_id: id('close'),
        };
    protocol.challenge = {
        envelope_pointer: prefix,
        username_field: w.username,
        password_field: w.password,
        challenge_status: mode === 'status' ? statuses.challenge : 200,
        session_model_id: id('accepted'),
        challenge_model_id: id('pending'),
        selection:
            mode === 'status'
                ? { mode }
                : mode === 'literal'
                  ? {
                        mode,
                        pointer: prefix + '/' + w.choice,
                        challenge_value: w.pending,
                        session_value: w.ready,
                    }
                  : {
                        mode,
                        challenge_pointer: prefix + '/' + w.marker,
                        session_pointer: base,
                        ...(marked
                            ? { challenge_value: w.challenge.body[w.marker] }
                            : {}),
                    },
        reference: structuredClone(w.reference),
        lifetime_seconds_pointer: w.lifetime,
        verification: {
            producer: step('check', [w.ticket, w.input], confirmed),
            reference_field: w.ticket,
            code_field: w.input,
            length: code.length,
            numeric: w.numeric,
            expired_status: expired,
        },
        ...(resend
            ? {
                  resend: {
                      producer: step('repeat', [w.ticket], 'sent'),
                      reference_field: w.ticket,
                      ...(w.delay ? { delay_seconds_pointer: w.delay } : {}),
                      expired_status: expired,
                  },
              }
            : {}),
    };
    if (!staged) withoutStages(design, protocol);
    const person = {
        name: 'Visitor',
        toString: 'Name',
        is_admin: false,
        cle: 'member',
        ...w.subject?.body,
        [n.privacy]: { [n.accepted]: 'accepted' },
        [n.rotate]: false,
        [n.menu]: w.loose
            ? [
                  {
                      [n.label]: 'Accueil',
                      [n.path]: '/dashboard',
                      [n.children]: [],
                      statut: 'visible',
                  },
              ]
            : [],
        [n.paths]: ['/dashboard'],
        [n.permissions]: [],
    };
    // Un champ de plus dans chaque objet, sauf dans une table.
    const send = (body) => {
        if (!w.loose || body === null || typeof body !== 'object') return body;
        if (Array.isArray(body)) return body.map(send);
        const entries = Object.entries(body).map(([name, entry]) => [
            name,
            w.tables.includes(name) ? entry : send(entry),
        ]);
        return { ...Object.fromEntries(entries), inconnu: UNKNOWN };
    };
    const wrap = (fields, state) => {
        const inner = {
            ...structuredClone(fields),
            ...(mode === 'literal' ? { [w.choice]: state } : {}),
        };
        return send(
            wrapper ? { ...w.envelope?.body, [wrapper]: inner } : inner
        );
    };
    const accepted = wrap(
        { [access]: { [owner]: person, [proof]: { [key]: 'synthetic' } } },
        w.ready
    );
    return {
        ...{ source, contract, design, protocol, accepted, person },
        ...{ code, key, owner, proof, access, prefix, bad, expired },
        ...{ id, resend, mode, wrapper, staged },
        challenge: wrap(w.challenge.body, w.pending),
        denied: send(w.denied.body),
        limited: w.limited?.body ?? (() => send(w.denied.body)),
        sent: send({ accepted: true }),
        closes: Boolean(w.closes),
        closed: { [n.error]: false, [n.message]: 'Au revoir', data: null },
        loose: Boolean(w.loose),
        delayed: Boolean(w.delay),
        lifetime: w.lifetime
            .slice(prefix.length + 1)
            .split('/')
            .reduce((node, name) => node[name], w.challenge.body),
        names: n,
        permissions: n.permissions,
        marker: w.marker,
        unsupported: w.unsupported,
        choice: w.choice,
        ready: w.ready,
        numeric: w.numeric,
        email: Boolean(w.email),
        input: w.input,
        ticket: w.ticket,
        username: w.username,
        password: w.password,
        // Le compte `who`, puis ce qui désigne sa demande de code.
        account: (who) => (w.email ? who + '@example.test' : who),
        reference: (who) =>
            w.reference.source === 'username'
                ? who + '@example.test'
                : 'temporary',
    };
}
