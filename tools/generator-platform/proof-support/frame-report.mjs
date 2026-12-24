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
    ...['field', 'submit', 'link', 'language', 'focus', 'page', 'accessible'],
]);

export function frameReport({ subject, played }, { details = false } = {}) {
    const refusals = new Map();
    const stopped = [];
    const notes = new Set(OUTSIDE[subject.form]);
    const unnamed = played.some(({ refusal }) => refusal?.gesture === 'field');
    for (const { name, refusal, cause, notes: said, gaps } of played) {
        for (const note of said) notes.add(note);
        for (const [id, reason] of gaps)
            notes.add(`réponse de « ${id} » : ${reason}`);
        if (!refusal) continue;
        stopped.push(name);
        // Un champ sans nom est déjà dit, avec le nom attendu.
        if (refusal.rule === 'label' && unnamed) continue;
        const key = EACH.has(refusal.gesture)
            ? `${refusal.gesture} ${refusal.name}`
            : refusal.gesture;
        const known = refusals.get(key) ?? {
            text: refusalText(subject, refusal),
            causes: [],
        };
        known.causes.push(`${name} ${cause}`);
        refusals.set(key, known);
    }
    const lines = [
        `check:frame ${subject.app} : ${FORMS[subject.form]}, ${subject.languages[0].name}`,
    ];
    for (const { text, causes } of refusals.values()) {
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
            ? `REFUSÉ ${refusals.size} point(s) ; essais arrêtés avant la fin : ${stopped.join(', ')}`
            : `ACCEPTÉ ${played.length} essais sur ${played.length}`
    );
    return { accepted: refusals.size === 0, text: lines.join('\n') + '\n' };
}
