// Ce que `check:frame` dit d'une application : les refus en deux phrases, une
// fois chacun, puis ce qui est absent et permis, ou pas joué et pourquoi.
import { refusalText } from './frame-refusals.mjs';

const FORMS = {
    code: 'connexion par code',
    direct: 'connexion directe',
    none: 'sans session',
};
// Ce que chaque forme laisse hors du jeu.
const OUTSIDE = {
    code: [],
    direct: [
        'refus et panne de la connexion : la page les dit elle-même, le moteur ne la conduit pas',
    ],
    none: ['menu, déconnexion et connexion : cette application n’en a pas'],
};

// Le même geste manqué se dit une fois, sauf s'il porte un élément précis.
const EACH = new Set([
    ...['field', 'submit', 'link', 'language', 'focus', 'accessible'],
    ...['arrival', 'page-broken'],
]);
// Une faute du code se dit une fois, avec les écrans où elle s'est vue.
const SCREENS = new Set(['page-error', 'foreign', 'undeclared', 'secret']);
const several = (names) => {
    const shown = [...names].slice(0, 3).map((name) => `« ${name} »`);
    const more = names.size - shown.length;
    return shown.join(', ') + (more ? ` et ${more} de plus` : '');
};

export function frameReport({ subject, played }, { details = false } = {}) {
    const refusals = new Map();
    const stopped = [];
    const notes = new Set(OUTSIDE[subject.form]);
    const unnamed = played.some(({ refusals: found }) =>
        found.some(({ gesture }) => gesture === 'field')
    );
    for (const { name, refusals: found, notes: said, gaps } of played) {
        for (const note of said) notes.add(note);
        for (const [id, reason] of gaps)
            notes.add(`réponse de « ${id} » : ${reason}`);
        if (found.length) stopped.push(name);
        for (const refusal of found) {
            // Un champ sans nom est déjà dit, avec le nom attendu.
            if (refusal.rule === 'label' && unnamed) continue;
            const key = EACH.has(refusal.gesture)
                ? `${refusal.gesture} ${refusal.name}`
                : refusal.gesture;
            const known = refusals.get(key) ?? {
                ...{ refusal, names: new Set(), causes: [] },
            };
            known.names.add(refusal.name ?? subject.text('app.title'));
            known.causes.push(`${name} ${refusal.cause}`);
            refusals.set(key, known);
        }
    }
    const lines = [
        `check:frame ${subject.app} : ${FORMS[subject.form]}, ${subject.languages[0].name}`,
    ];
    for (const { refusal, names, causes } of refusals.values()) {
        const text = refusalText(
            subject,
            SCREENS.has(refusal.gesture)
                ? { ...refusal, name: several(names) }
                : refusal
        );
        lines.push(
            '',
            ...text.split('\n').map((l, i) => (i ? '  ' : 'REFUS ') + l)
        );
        if (details) lines.push(...causes.map((cause) => `  (${cause})`));
    }
    if (refusals.size || notes.size) lines.push('');
    for (const note of notes) lines.push(`NON JOUÉ ${note}`);
    if (played.some(({ plain }) => plain))
        lines.push(
            'À SAVOIR le choix de l’apparence est absent : c’est permis'
        );
    lines.push(
        refusals.size
            ? `REFUSÉ ${refusals.size} point(s) ; essais en cause : ${stopped.join(', ')}`
            : `ACCEPTÉ ${played.length} essais sur ${played.length}`
    );
    return {
        accepted: refusals.size === 0,
        gestures: [...refusals.values()].map(({ refusal }) => refusal.gesture),
        text: lines.join('\n') + '\n',
    };
}
