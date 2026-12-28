import assert from 'node:assert/strict';

export const MODES = ['light', 'dark'];

export function concretePath(page, supplied = {}) {
    return page.path.replace(/:([^/]+)/g, (_, name) => {
        const value = supplied[name];
        assert.ok(
            ['string', 'number'].includes(typeof value) && String(value).length,
            'PARAMETRE_SANS_EXEMPLE ' + page.id + '/' + name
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
