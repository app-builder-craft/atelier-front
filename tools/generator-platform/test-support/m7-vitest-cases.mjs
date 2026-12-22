// Attentes indépendantes du rendu et des métadonnées du greffon v1.6.28.
export const disabled = 'vitest/no-disabled-tests';
const focused = 'vitest/no-focused-tests';
const todo = 'vitest/warn-todo';
const assertion = 'vitest/expect-expect';
export const mandatory = [disabled, focused, todo, assertion];

const refusal =
    "('refus attendu', () => { expect({ ok: false }.ok).toBe(false); });";
const each = "([false])('refus attendu', (ok) => { expect(ok).toBe(false); });";
const suite = "('groupe', () => { it" + refusal + ' });';
const unit = (names, body) =>
    'import { ' + names + " } from 'vitest';\n" + body + '\n';
const skip =
    'Disabled test - if you want to skip a test temporarily, use .todo() instead';
const pending = 'The use of `.todo` is not recommended.';

function neighbor(id) {
    // Même chaîne métier sans import de sa racine, même une méthode nommée it.
    const parts = id.split('.');
    const runner = parts[0] === 'test' ? 'it' : 'test';
    let value = '() => false';
    for (const name of parts.reverse())
        value = '{ ' + name + ': ' + value + ' }';
    return unit(
        'expect, ' + runner,
        [
            runner + "('refus vérifié', () => {",
            '    const dossier = ' + value + ';',
            '    expect(dossier.' + id + '()).toBe(false);',
            '});',
        ].join('\n')
    );
}

function sample(id, names, body, ruleId, message, mark) {
    const column = body.indexOf(mark) + 1;
    if (!column) throw new Error(id);
    return {
        id,
        good: neighbor(id),
        bad: unit(names, body),
        expected: { ruleId, message, line: 2, column },
    };
}

const ambient = (name) =>
    '\ndeclare global { const ' +
    name +
    ': (title: string, run: () => void) => void; }';

export const cases = [
    sample(
        'it.skip',
        'expect, it',
        'it.skip' + refusal,
        disabled,
        skip,
        'skip'
    ),
    sample(
        'it.only',
        'expect, it',
        'it.only' + refusal,
        focused,
        'Focused tests are not allowed',
        'only'
    ),
    // Le greffon reconnaît les noms globaux x. Vitest ne les exporte pas.
    // Type local à la spec de lint, sans masquer le nom par une liaison locale.
    sample(
        'xit',
        'expect',
        'xit' + refusal + ambient('xit'),
        disabled,
        skip,
        'xit'
    ),
    sample(
        'xdescribe',
        'expect, it',
        'xdescribe' + suite + ambient('xdescribe'),
        disabled,
        'Disabled test suite - if you want to skip a test suite temporarily, use .todo() instead',
        'xdescribe'
    ),
    ...['test.todo', 'it.todo', 'describe.todo', 'test.concurrent.todo'].map(
        (id) =>
            sample(
                id,
                id.split('.')[0],
                id + "('refus attendu');",
                todo,
                pending,
                'todo'
            )
    ),
    sample(
        'test.skip.each',
        'expect, test',
        'test.skip.each' + each,
        disabled,
        skip,
        'skip'
    ),
    sample(
        'it',
        'it',
        "it('refus attendu', () => { return { ok: false }; });",
        assertion,
        'Test has no assertions',
        'it('
    ),
];
export const healthy = unit(
    'expect, it, test',
    'it' +
        refusal +
        '\ntest.each' +
        each.replace('refus attendu', 'état vérifié')
);

// §26 V378, message indépendant #2139. La position désigne toujours
// la propriété du test, même si le voisin contient déjà le mot fails.
export const inversionMessage = 'Vérifier directement le refus métier.';
const restricted = 'no-restricted-syntax';

function scoped(name, after, option) {
    const member = option
        ? `function lire(${name}: (key: string, options: { fails: boolean }) => [string, boolean]) { return ${name}('objet', { fails: true }); }`
        : `function lire(${name}: { fails(): boolean }) { return ${name}.fails(); }`;
    const assertion = option
        ? "expect(lire((key, options) => [key, options.fails])).toEqual(['objet', true]);"
        : 'expect(lire({ fails: () => false })).toBe(false);';
    const render = (bad) => {
        const runner = name + (!option && bad ? '.fails' : '');
        const settings = option ? '{ fails: ' + bad + ' }, ' : '';
        const call = `${runner}('lecture', ${settings}() => { ${assertion} });`;
        const body = after ? [call, member] : [member, call];
        return unit('expect, ' + name, body.join('\n'));
    };
    // it.fails / test.fails ou it('lecture', { fails / test('lecture', { fails
    const column = name === 'it' ? 4 : 6;
    return {
        id:
            name +
            (option ? ' option fails' : '.fails') +
            (after ? ' avant le voisin' : ' après le voisin'),
        good: render(false),
        bad: render(true),
        expected: {
            ruleId: restricted,
            message: inversionMessage,
            line: after ? 2 : 3,
            column: option ? column + 13 : column,
        },
    };
}

export const inversions = ['it', 'test'].flatMap((name) => [
    sample(
        name + '.fails',
        'expect, ' + name,
        name + '.fails' + refusal,
        restricted,
        inversionMessage,
        'fails'
    ),
    scoped(name, false, false),
    scoped(name, true, false),
    scoped(name, false, true),
]);
