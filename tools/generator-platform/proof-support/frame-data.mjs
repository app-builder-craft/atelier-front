const languageName = (code) => {
    const label = new Intl.DisplayNames(code, { type: 'language' }).of(code);
    return label.charAt(0).toLocaleUpperCase(code) + label.slice(1);
};

// Une fiche : son adresse porte une valeur. `pattern` : le chemin que le service
// autorise.
const VALUES = { uuid: '00000000-0000-4000-8000-000000000000', integer: '1' };
const sheet = (page) => ({
    ...page,
    pattern: page.path,
    path: page.path.replace(
        /:([^/]+)/g,
        (_, name) =>
            VALUES[page.parameters.find((p) => p.name === name).type] ?? 'essai'
    ),
});

// Pages, par ce qui les ouvre.
function pagesOf(design, experience, session) {
    const pages = design.pages.filter(({ id }) =>
        experience.page_ids.includes(id)
    );
    const find = (id) => pages.find((page) => page.id === id);
    if (!session) return { home: find(experience.entry_page_id), pages };
    const stages = session.stages.map((stage) => ({
        ...stage,
        page: find(stage.page_id),
    }));
    const signIn = find(session.reconnect_page_id);
    const landing = find(session.landing_page_id);
    const own = [signIn, landing, ...stages.map(({ page }) => page)];
    const kept = pages.filter((page) => !own.includes(page));
    // Une page fille n'est jamais envoyée par le service : elle suit sa source.
    const isChild = ({ access }) => access.path_from_page_id !== undefined;
    const others = kept.filter(
        (page) =>
            !page.path.split('/').some((part) => part.startsWith(':')) &&
            !isChild(page)
    );
    const open = others.filter(({ access }) => access.mode === 'public');
    const signedIn = others.filter(({ access }) => access.any_signed_in_user);
    return {
        ...{ home: signIn, pages, signIn, landing, stages, open, signedIn },
        served: others.filter(
            (page) => !open.includes(page) && !signedIn.includes(page)
        ),
        children: kept.filter(isChild).map(sheet),
        sheets: kept
            .filter(
                (page) =>
                    page.path.split('/').some((part) => part.startsWith(':')) &&
                    page.access.mode !== 'public'
            )
            .map(sheet),
    };
}

export function frameData({
    design,
    experience,
    session,
    catalog,
    links,
    locale = catalog.source_locale,
    ...data
}) {
    const pages = pagesOf(design, experience, session);
    const message = (id) => catalog.messages[id];
    const text = (id) =>
        locale === catalog.source_locale
            ? (message(id)?.source ?? id)
            : (message(id)?.translations?.[locale]?.message ??
              message(id)?.source ??
              id);
    return {
        ...data,
        design,
        experience,
        session,
        form: !session ? 'none' : session.challenge ? 'code' : 'direct',
        locale,
        languages: [catalog.source_locale, ...catalog.target_locales].map(
            (code) => ({ code, name: languageName(code) })
        ),
        // Texte de la langue jouée. Sans session, le catalogue n'a ni menu ni
        // déconnexion : l'identifiant seul ne nomme rien à l'écran.
        // `described` : écrit par l'auteur de la description, changeable là.
        text,
        label: (source) => {
            const values = new Set(
                Object.keys(catalog.messages)
                    .filter((id) => message(id).source === source)
                    .map(text)
            );
            if (values.size > 1) throw new Error('LIBELLE_AMBIGU ' + source);
            return [...values][0] ?? source;
        },
        described: (id) => message(id).origin === 'conception',
        titleOf: (page) => text(page.id + '.route-title'),
        links,
        ...pages,
    };
}
