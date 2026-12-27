// Pages que l'application possède seule, ajoutées à un témoin du défi : une
// aide publique, un compte ouvert à toute personne connectée, et un bilan
// ordinaire, sans déclaration. Aucune n'est connue du service.
export const HELP = 'page_aaaaaaaaaaaaaaaa';
export const ACCOUNT = 'page_bbbbbbbbbbbbbbbb';
export const REPORT = 'page_cccccccccccccccc';
export const DETAIL = 'page_dddddddddddddddd';
export const OWN_PAGES = [
    [HELP, '/aide', 'Aide', { mode: 'public', permissions: [] }],
    [
        ACCOUNT,
        '/compte',
        'Mon compte',
        {
            mode: 'authenticated',
            permissions: [],
            any_signed_in_user: true,
        },
    ],
    [REPORT, '/bilan', 'Bilan', { mode: 'authenticated', permissions: [] }],
];

// Une fiche sous sa liste : le menu garde l'entrée de la page qui la contient.
export const NESTED_PAGES = [
    ...OWN_PAGES,
    [
        DETAIL,
        '/bilan/:numero',
        'Fiche',
        { mode: 'authenticated', permissions: [] },
        [{ name: 'numero', type: 'integer' }],
    ],
];

// Deux saisies hors du menu : l'une suit l'accueil, que le service envoie
// toujours, l'autre le bilan.
export const childPages = (landing) =>
    [
        ['page_eeeeeeeeeeeeeeee', '/saisir', 'Saisir', landing],
        ['page_ffffffffffffffff', '/saisir-bilan', 'Saisir un bilan', REPORT],
    ].map(([id, path, title, source]) => [
        id,
        path,
        title,
        {
            mode: 'authenticated',
            permissions: [],
            path_from_page_id: source,
        },
    ]);

// Lien déclaré : une action de navigation, posée dans la première zone.
function link(page, id, title) {
    const [region] = page.regions;
    const action = 'ouvrir-' + title.toLowerCase().replaceAll(' ', '-');
    page.actions.push({
        id: action,
        kind: 'navigate',
        label: title,
        description: 'Lien vers la page ' + title + '.',
        authorization: { mode: 'none' },
        available_in_state_ids: [page.initial_state_id],
        input_bindings: [],
        destination_page_id: id,
    });
    region.elements.push({
        ...structuredClone(region.elements[0]),
        id: action,
        action_ids: [action],
        control_ids: [],
    });
}

export function addOwnPages(design, pages = OWN_PAGES) {
    const [experience] = design.experiences;
    const page = (id) => design.pages.find((entry) => entry.id === id);
    const signIn = page(experience.session.reconnect_page_id);
    const landing = page(experience.session.landing_page_id);
    for (const [id, path, title, access, parameters] of pages) {
        const region = structuredClone(signIn.regions[0]);
        design.pages.push({
            ...structuredClone(signIn),
            ...structuredClone({ id, path, title, access }),
            ...(parameters ? { parameters: structuredClone(parameters) } : {}),
            controls: [],
            actions: [],
            loads: [],
            data_bindings: [],
            regions: [
                {
                    ...region,
                    elements: [
                        {
                            ...region.elements[0],
                            action_ids: [],
                            control_ids: [],
                        },
                    ],
                },
            ],
        });
        experience.page_ids.push(id);
        link(landing, id, title);
        if (access.mode === 'public') link(signIn, id, title);
    }
    return design;
}

// Fiche fictive sans action de navigation ni préfixe commun avec sa liste.
export function addChildPage(design, sourcePath = '/restricted') {
    const source = design.pages.find(({ path }) => path === sourcePath);
    const child = structuredClone(
        design.pages.find(({ path }) => path === '/restricted')
    );
    child.id = DETAIL;
    child.path = '/fiche/:numero';
    child.title = 'Fiche';
    child.parameters = [{ name: 'numero', type: 'integer' }];
    child.access = {
        mode: 'authorized',
        permissions: ['fiche.lire'],
        path_from_page_id: source.id,
    };
    design.pages.push(child);
    design.experiences[0].page_ids.push(child.id);
    return child;
}
