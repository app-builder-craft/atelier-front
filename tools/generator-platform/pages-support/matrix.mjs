import assert from 'node:assert/strict';

export const MODES = ['light', 'dark'];

const examples = {
    integer: 1,
    string: 'essai',
    uuid: '00000000-0000-4000-8000-000000000001',
};

export function routeValue(type, value) {
    if (type === 'integer')
        return (
            (typeof value === 'number' || typeof value === 'string') &&
            /^-?(?:0|[1-9][0-9]*)$/.test(String(value)) &&
            Number.isSafeInteger(Number(value))
        );
    if (type === 'uuid')
        return (
            typeof value === 'string' &&
            /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value)
        );
    if (
        type !== 'string' ||
        typeof value !== 'string' ||
        !value.length ||
        !value.isWellFormed()
    )
        return false;
    const folded = value.normalize('NFKC');
    return (
        !['.', '..'].includes(folded) &&
        !/[/\\%;]/.test(folded) &&
        [...value].every(
            (char) => char >= ' ' && (char < '\u007f' || char > '\u009f')
        )
    );
}

function candidate(type, constraints) {
    if (type === 'integer') {
        const min = Math.max(
            ...constraints.map(({ minimum }) => Math.ceil(minimum ?? -Infinity))
        );
        const max = Math.min(
            ...constraints.map(({ maximum }) => Math.floor(maximum ?? Infinity))
        );
        if (min > max) return undefined;
        return Math.min(max, Math.max(min, examples.integer));
    }
    if (type === 'string') {
        const min = Math.max(
            1,
            ...constraints.map(({ min_length }) => min_length ?? 1)
        );
        const max = Math.min(
            ...constraints.map(({ max_length }) => max_length ?? Infinity)
        );
        if (min > max) return undefined;
        return examples.string.padEnd(min, 'x').slice(0, max);
    }
    return examples[type];
}

export function concretePath(page, supplied = {}, constraints = new Map()) {
    return page.path.replace(/:([^/]+)/g, (_, name) => {
        const type = page.parameters?.find(
            (entry) => entry.name === name
        )?.type;
        const provided = Object.hasOwn(supplied, name);
        const value = provided
            ? supplied[name]
            : candidate(type, constraints.get(name) ?? []);
        assert.ok(
            routeValue(type, value),
            (provided ? 'PARAMETRE_INVALIDE ' : 'PARAMETRE_SANS_EXEMPLE ') +
                page.id +
                '/' +
                name +
                (provided ? ' type attendu=' + type : '')
        );
        return encodeURIComponent(value);
    });
}

export function accessChain(subject, page) {
    const chain = [page];
    while (chain.at(-1).access.path_from_page_id) {
        const parent = subject.pages.find(
            ({ id }) => id === chain.at(-1).access.path_from_page_id
        );
        assert.ok(
            parent && !chain.includes(parent),
            'CHEMIN_PARENT ' + page.id
        );
        chain.push(parent);
    }
    return chain;
}

function denials(subject, page) {
    if (page.access.mode === 'public') return [];
    const stage = subject.stages?.some(({ page_id }) => page_id === page.id);
    const chain = accessChain(subject, page);
    const source = chain.at(-1);
    const protectedPath =
        chain.length > 1 ||
        !(
            page.access.any_signed_in_user ||
            page.id === subject.landing?.id ||
            stage
        );
    return [
        { state: 'hors-session' },
        ...(protectedPath
            ? [{ state: 'sans-chemin', withoutPath: source.path }]
            : []),
        ...(protectedPath
            ? [
                  ...new Set(chain.flatMap(({ access }) => access.permissions)),
              ].map((without) => ({ state: 'sans-droit', without }))
            : []),
    ];
}

export function matrix(subject, generatedIds) {
    const ids = [...subject.experience.page_ids].sort();
    assert.deepEqual([...generatedIds].sort(), ids, 'CARTE_PAGES');
    assert.deepEqual(
        subject.pages.map(({ id }) => id).sort(),
        ids,
        'INVENTAIRE_PAGES'
    );
    assert.equal(new Set(ids).size, ids.length, 'PAGE_EN_DOUBLE');
    return subject.pages.flatMap((page) =>
        subject.languages.flatMap(({ code: locale }) =>
            [360, 768, 1280].flatMap((width) =>
                [{ state: 'arrivee' }, ...denials(subject, page)].map(
                    (entry) => {
                        const title = [
                            page.id,
                            locale,
                            width,
                            entry.state,
                            entry.without,
                        ]
                            .filter(Boolean)
                            .join(' ');
                        const steps = MODES.map(
                            (mode) => 'état ' + title + ' ' + mode
                        );
                        return { page, locale, width, ...entry, title, steps };
                    }
                )
            )
        )
    );
}
