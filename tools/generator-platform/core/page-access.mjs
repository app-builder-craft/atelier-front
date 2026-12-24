// Accès d'une page : ce qu'elle exige de la personne, et ce que ses opérations
// peuvent alors demander.
const ACCESS_RANK = { public: 0, authenticated: 1, authorized: 2 };

// Page ouverte à toute personne connectée : l'application la possède seule, le
// service n'en liste pas le chemin. Sans cette déclaration, il doit l'envoyer.
export const anySignedIn = (page) => page?.access?.any_signed_in_user === true;

export function assertPageAccess(page, operation, path, errors) {
    if (!operation) return;
    const permissions = operation.access?.permissions ?? [];
    if (anySignedIn(page) && permissions.length) {
        errors.push(
            `${path}: a page open to any signed-in user cannot use an operation that requires ${permissions.join(', ')}; remove access.any_signed_in_user or the operation`
        );
        return;
    }
    if (ACCESS_RANK[page.access?.mode] < ACCESS_RANK[operation.access?.mode]) {
        errors.push(`${path}: page access is weaker than operation access`);
    }
    const pagePermissions = new Set(page.access?.permissions ?? []);
    for (const permission of permissions) {
        if (!pagePermissions.has(permission))
            errors.push(
                `${path}: page is missing operation permission ${permission}`
            );
    }
}

export function pageAccessErrors(page, path, experiences) {
    const errors = [];
    if (page.access?.mode === 'authorized' && !page.access.permissions?.length)
        errors.push(`${path}.access: authorized page requires permissions`);
    if (page.access?.mode !== 'authorized' && page.access?.permissions?.length)
        errors.push(
            `${path}.access: only authorized pages may declare permissions`
        );
    if (!anySignedIn(page)) return errors;
    const refuse = (reason) =>
        errors.push(`${path}.access.any_signed_in_user: ${reason}`);
    if (page.access.mode !== 'authenticated')
        refuse('only an authenticated page can declare it');
    for (const experience of experiences) {
        if (!experience.page_ids?.includes(page.id)) continue;
        if (!experience.session)
            refuse(`experience ${experience.id} has no session`);
        else if (
            experience.session.stages?.some(
                ({ page_id }) => page_id === page.id
            )
        )
            refuse('a stage page is opened by its stage only');
    }
    return errors;
}

// Pages publiques autres que la connexion : ouvertes avec ou sans session.
export const ownPublicPages = ({ routes, reconnect_page_id }) =>
    routes.filter(
        ({ page_id, access }) =>
            access.mode === 'public' && page_id !== reconnect_page_id
    );
