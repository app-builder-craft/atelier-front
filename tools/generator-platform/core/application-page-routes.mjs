// Lot 2, étape C, commit 10 (conception v1 § 4.5 et § 12.9 ; index v4 P-1 ;
// lot 6 v2 V2-P3 ; remise de l'étape C, L-10-1 à L-10-3) : chemins de page.
// SOURCE UNIQUE de leur forme canonique, de leurs segments, de leur forme
// (chaque `:<nom>` lu `:`) et de leur RANG ; la conception, les coques et le
// plan en dérivent.
//
// - Forme canonique : sans `/` final, sauf la racine (P-1).
// - Rang : total et stable (voir `compareRoutes`) ; deux pages de même
//   FORME sont refusées par la conception (V2-P3).
// - Paramètres (conception 1.3.0) : chaque `:<nom>` est déclaré une fois
//   dans `page.parameters` (nom et type), chaque déclaration employée une
//   fois, jamais en premier segment. Une valeur reçue n'est jugée que par la
//   lecture qui la consomme (type, contraintes du contrat, règle R0).

export const canonicalPagePath = (path) =>
    path === '/' ? path : path.replace(/\/$/, '');

// Segments du chemin canonique ; la racine n'en a aucun.
export const pageRouteSegments = (path) =>
    canonicalPagePath(path).split('/').slice(1).filter(Boolean);

const isParameter = (segment) => segment.startsWith(':');

export const routeShape = (path) =>
    `/${pageRouteSegments(path)
        .map((segment) => (isParameter(segment) ? ':' : segment))
        .join('/')}`;

export const routeParameters = (path) =>
    pageRouteSegments(path)
        .filter(isParameter)
        .map((segment) => segment.slice(1));

export const pageHasParameters = (page) =>
    routeParameters(page.path).length > 0;

// Ordre des routes, total et stable : les routes sans paramètre d'abord,
// dans l'ordre déclaré (une appli sans page paramétrée garde ses routes) ;
// puis les routes paramétrées, par nombre de segments, puis segment par
// segment, un littéral avant un paramètre. Deux routes de même longueur ne
// rivalisent que si chaque segment est égal ou paramètre : le littéral
// l'emporte alors au premier segment où les genres diffèrent (V2-P3).
const segmentKinds = (path) =>
    pageRouteSegments(path).map((segment) => (isParameter(segment) ? 1 : 0));

export function compareRoutes(left, right) {
    const a = segmentKinds(left);
    const b = segmentKinds(right);
    const parameterizedA = a.includes(1);
    const parameterizedB = b.includes(1);
    if (parameterizedA !== parameterizedB) return parameterizedA ? 1 : -1;
    if (!parameterizedA) return 0;
    if (a.length !== b.length) return a.length - b.length;
    const index = a.findIndex((kind, position) => kind !== b[position]);
    return index < 0 ? 0 : a[index] - b[index];
}

export const rankedPages = (pages) =>
    [...pages].sort((left, right) => compareRoutes(left.path, right.path));

// Refus nommés des chemins et des paramètres de page, dans l'ordre des pages.
export function pageRouteErrors(design) {
    const errors = [];
    const pages = design.pages ?? [];
    const byPath = new Map();
    const byShape = new Map();
    for (const [index, page] of pages.entries()) {
        if (typeof page?.path !== 'string') continue;
        const path = `$.pages[${index}].path`;
        const canonical = canonicalPagePath(page.path);
        const shape = routeShape(page.path);
        if (byPath.has(canonical))
            errors.push(
                `${path}: APP_PAGE_PATH_DUPLICATE: pages ${byPath.get(canonical)} and ${page.id} share the canonical path ${canonical}`
            );
        else if (byShape.has(shape))
            errors.push(
                `${path}: APP_PAGE_ROUTE_AMBIGUOUS: pages ${byShape.get(shape)} and ${page.id} have the same route shape ${shape}`
            );
        // La première page d'un chemin ou d'une forme est celle que l'on cite.
        if (!byPath.has(canonical)) byPath.set(canonical, page.id);
        if (!byShape.has(shape)) byShape.set(shape, page.id);
        errors.push(...pageParameterErrors(page, `$.pages[${index}]`));
    }
    return errors;
}

function pageParameterErrors(page, path) {
    const errors = [];
    const refuse = (reason) =>
        errors.push(`${path}: APP_PAGE_PARAMETER: page ${page.id} ${reason}`);
    const segments = pageRouteSegments(page.path);
    const used = routeParameters(page.path);
    const declared = (page.parameters ?? []).map((entry) => entry?.name);
    if (segments.length && isParameter(segments[0]))
        refuse('starts with a parameter segment');
    if (new Set(used).size !== used.length)
        refuse('repeats a parameter segment');
    if (new Set(declared).size !== declared.length)
        refuse('declares a parameter twice');
    for (const name of used)
        if (!declared.includes(name))
            refuse(`uses undeclared parameter ${name}`);
    for (const name of declared)
        if (!used.includes(name)) refuse(`declares unused parameter ${name}`);
    return errors;
}

// Une page paramétrée n'est jamais une cible SANS valeur : page d'entrée
// d'une expérience, page de connexion (et de reconnexion), d'accueil ou
// d'étape d'une session.
export function parameterizedTargetErrors(design) {
    const parameterized = new Set(
        (design.pages ?? [])
            .filter(
                (page) =>
                    typeof page?.path === 'string' && pageHasParameters(page)
            )
            .map((page) => page.id)
    );
    const errors = [];
    for (const [index, experience] of (design.experiences ?? []).entries()) {
        const session = experience?.session;
        const targets = [
            ['entry page', experience?.entry_page_id],
            ['session connection page', session?.producer?.page_id],
            ['session landing page', session?.landing_page_id],
            ...(session?.stages ?? []).map((stage) => [
                'session stage page',
                stage?.page_id,
            ]),
        ];
        for (const [role, pageId] of targets)
            if (parameterized.has(pageId))
                errors.push(
                    `$.experiences[${index}]: APP_PAGE_PARAMETER: page ${pageId} has parameters and cannot be the ${role}`
                );
    }
    return errors;
}

// Liaison d'une lecture de page à un paramètre de ROUTE (conception
// 1.3.0) : paramètre déclaré par la page, de même type que celui de
// l'opération.
export function routeBindingErrors(page, load, operation, path) {
    const errors = [];
    const declared = new Map(
        (page.parameters ?? []).map((entry) => [entry.name, entry])
    );
    for (const [index, binding] of (load.parameter_bindings ?? []).entries()) {
        if (binding.source_kind !== 'route') continue;
        const parameter = declared.get(binding.source_ref);
        const target = (operation?.request?.parameters ?? []).find(
            (entry) =>
                entry.in === binding.parameter_in &&
                entry.name === binding.parameter_name
        );
        if (!parameter)
            errors.push(
                `${path}.parameter_bindings[${index}]: APP_PAGE_PARAMETER: route parameter ${binding.source_ref} is not declared by page ${page.id}`
            );
        else if (binding.parameter_in !== 'path')
            errors.push(
                `${path}.parameter_bindings[${index}]: APP_PAGE_PARAMETER: route parameter ${binding.source_ref} binds a path parameter only`
            );
        else if (target && target.type?.name !== parameter.type)
            errors.push(
                `${path}.parameter_bindings[${index}]: APP_PAGE_PARAMETER: route parameter ${binding.source_ref} (${parameter.type}) does not match operation parameter ${binding.parameter_name}`
            );
    }
    return errors;
}

// Refus nommés des chemins de page et de leurs cibles, pour la conception.
export const designRouteErrors = (design) => [
    ...pageRouteErrors(design),
    ...parameterizedTargetErrors(design),
];

// Coque Angular : une page paramétrée reçoit ses paramètres de route en
// `input()` (`withComponentInputBinding`) ; sans page paramétrée, le
// fournisseur reste celui d'avant, à l'octet.
export const angularRouterProvider = (paths) =>
    paths.some((path) => routeParameters(path).length > 0)
        ? {
              parameters: true,
              names: 'provideRouter, withComponentInputBinding',
              call: 'provideRouter(appRoutes, withComponentInputBinding())',
          }
        : {
              parameters: false,
              names: 'provideRouter',
              call: 'provideRouter(appRoutes)',
          };
