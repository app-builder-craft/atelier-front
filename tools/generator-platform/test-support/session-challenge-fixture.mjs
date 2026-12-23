import {
    fixtureDesign,
    sessionArtifact,
} from './application-session-fixture.mjs';
import {
    bytesOf,
    canonicalFixture,
    declaration,
} from './session-fixture-contract.mjs';
import { externalizeSession } from './session-protocol-fixture.mjs';
import { externalDesign } from './external-application-fixture.mjs';

export const variants = ['root', 'nested'].flatMap((shape) =>
    ['status', 'literal', 'members'].map((mode) => ({ shape, mode }))
);

export function challengeFixture({
    shape,
    mode,
    moved = false,
    resend = shape === 'nested',
}) {
    const nested = shape === 'nested';
    const domain = nested ? 'equipment-hire' : 'observatory';
    const declared = declaration(domain);
    const { models, operations, names: n } = declared;
    const id = (name) => domain + '-' + name;
    const model = (name) => models.find((m) => m.id === id(name));
    const object = (name, fields) => {
        models.push({ ...model('token'), id: id(name), fields });
        return { kind: 'model', model_id: id(name) };
    };
    const field = (name, type = 'string', extra = {}) => ({
        name,
        description: 'Synthetic value.',
        nullable: false,
        required: true,
        type:
            typeof type === 'string' ? { kind: 'primitive', name: type } : type,
        ...extra,
    });
    const optional = (f) => ({ ...f, required: false });
    const link = (name, target) =>
        field(name, { kind: 'model', model_id: id(target) });
    const value = (name, ...allowed_values) =>
        field(name, typeof allowed_values[0], { allowed_values });
    const key = moved ? 'relocated' : nested ? 'valeur' : 'receipt';
    const ref = nested ? 'numero' : 'Session';
    const owner = nested ? 'personne' : 'participant';
    const proof = nested ? 'preuve' : 'pass';
    const access = nested ? 'acces' : 'AuthenticationResult';
    const marker = nested ? 'verification' : 'ChallengeName';
    const choice = nested ? 'phase' : 'State';
    const pending = nested ? false : 'pending';
    const ready = nested ? true : 'issued';
    const code = nested ? '0T27' : '003751';
    const input = nested ? 'saisie' : 'answer';
    const ticket = nested ? 'dossier' : 'Reference';
    const username = nested ? 'alias' : 'identity';
    const password = nested ? 'phrase' : 'passphrase';
    model('enter-input').fields = [field(username), field(password)];
    model('token').fields = [field(key)];
    model('subject').fields.push(field('cle'));
    const sessionFields = [
        field(
            access,
            object('granted', [link(owner, 'subject'), link(proof, 'token')])
        ),
    ];
    const challengeFields = nested
        ? [
              field(
                  marker,
                  object('request', [
                      field(ref),
                      value('genre', 'simple'),
                      field('duree', 'integer'),
                  ])
              ),
          ]
        : [value(marker, 'single'), field(ref), field('lifetime', 'integer')];
    const branch = (name, fields) => {
        const list = nested
            ? [field('suite', object(name + '-inner', fields))]
            : fields;
        if (name === 'session-result') model(name).fields = list;
        else object(name, list);
    };
    const selector = (...values) =>
        mode === 'literal' ? [value(choice, ...values)] : [];
    branch('accepted', [...selector(ready), ...sessionFields]);
    branch('pending', [...selector(pending), ...challengeFields]);
    branch(
        'session-result',
        mode === 'status'
            ? sessionFields
            : [
                  ...selector(pending, ready),
                  ...[...sessionFields, ...challengeFields].map(optional),
              ]
    );
    object('check-input', [
        field(ticket),
        field(input, 'string', {
            constraints: { min_length: code.length, max_length: code.length },
        }),
    ]);
    object('repeat-input', [field(ticket)]);
    object('sent', [value('accepted', true)]);
    object(
        'denied',
        nested
            ? [field('cause', object('reason', [field('raison')]))]
            : [field('Explanation')]
    );
    object(
        'limited',
        nested
            ? [
                  field(
                      'limite',
                      object('limit', [optional(field('secondes', 'integer'))])
                  ),
              ]
            : [optional(field('wait', 'integer'))]
    );
    const login = operations[0];
    const path = nested ? '/espace' : '/gate';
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
    login.path = path + (nested ? '/ouvrir' : '/start');
    const bad = nested ? 409 : 400;
    const expired = nested ? 410 : 403;
    login.responses = [
        response(200, 'session-result'),
        ...(mode === 'status' ? [response(202, 'pending')] : []),
        response(bad, 'denied'),
    ];
    for (const name of resend ? ['check', 'repeat'] : ['check']) {
        const repeat = name === 'repeat';
        operations.push({
            ...login,
            id: id(name),
            path:
                path +
                (nested ? (repeat ? '/relancer' : '/confirmer') : '/' + name),
            request: {
                parameters: [],
                body: { ...login.request.body, model_id: id(name + '-input') },
            },
            responses: [
                response(200, repeat ? 'sent' : 'accepted'),
                response(bad, 'denied'),
                response(expired, 'denied'),
                ...(repeat ? [response(429, 'limited')] : []),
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
    const prefix = nested ? '/suite' : '';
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
    protocol.challenge = {
        envelope_pointer: prefix,
        username_field: username,
        password_field: password,
        challenge_status: mode === 'status' ? 202 : 200,
        session_model_id: id('accepted'),
        challenge_model_id: id('pending'),
        selection:
            mode === 'status'
                ? { mode }
                : mode === 'literal'
                  ? {
                        mode,
                        pointer: prefix + '/' + choice,
                        challenge_value: pending,
                        session_value: ready,
                    }
                  : {
                        mode,
                        challenge_pointer: prefix + '/' + marker,
                        session_pointer: base,
                    },
        reference_pointer: nested ? '/suite/verification/numero' : '/Session',
        lifetime_seconds_pointer: nested
            ? '/suite/verification/duree'
            : '/lifetime',
        verification: {
            producer: step('check', [ticket, input], 'accepted'),
            reference_field: ticket,
            code_field: input,
            length: code.length,
            numeric: !nested,
            expired_status: expired,
        },
        ...(resend
            ? {
                  resend: {
                      producer: step('repeat', [ticket], 'sent'),
                      reference_field: ticket,
                      delay_seconds_pointer: nested
                          ? '/limite/secondes'
                          : '/wait',
                      expired_status: expired,
                  },
              }
            : {}),
    };
    const person = {
        name: 'Visitor',
        toString: 'Name',
        is_admin: false,
        cle: 'member',
        [n.privacy]: { [n.accepted]: 'accepted' },
        [n.rotate]: false,
        [n.menu]: [],
        [n.paths]: ['/dashboard'],
        [n.permissions]: [],
    };
    const wrap = (fields, state) => {
        const inner = {
            ...fields,
            ...(mode === 'literal' ? { [choice]: state } : {}),
        };
        return nested ? { suite: inner } : inner;
    };
    const challenge = wrap(
        nested
            ? {
                  verification: {
                      numero: 'temporary',
                      genre: 'simple',
                      duree: 120,
                  },
              }
            : { ChallengeName: 'single', Session: 'temporary', lifetime: 120 },
        pending
    );
    const accepted = wrap(
        { [access]: { [owner]: person, [proof]: { [key]: 'synthetic' } } },
        ready
    );
    const denied = nested
        ? { cause: { raison: 'non' } }
        : { Explanation: 'no' };
    return {
        source,
        contract,
        design,
        protocol,
        challenge,
        accepted,
        denied,
        person,
        code,
        key,
        owner,
        proof,
        access,
        marker,
        prefix,
        choice,
        ready,
        pending,
        ref,
        input,
        ticket,
        username,
        password,
        bad,
        expired,
        id,
        nested,
        resend,
        mode,
        limited: (seconds) =>
            nested ? { limite: { secondes: seconds } } : { wait: seconds },
    };
}
