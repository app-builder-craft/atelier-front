// CI #389 : gardes fermées de la composition de page, partagées par les profils
// interne et extérieur. Une donnée attendue absente arrête le rendu avec un
// refus nommé ; aucun repli silencieux sur une liste vide.

// Permissions d'un nœud en mode `required` : un tableau vide rendrait
// `every()` vrai, donc l'action autorisée sans permission.
export function requiredPermissions(node) {
    const permissions = node.authorization.permissions;
    if (
        !Array.isArray(permissions) ||
        permissions.length === 0 ||
        permissions.some(
            (permission) => typeof permission !== 'string' || !permission
        )
    )
        throw new Error(
            `page composition: ${node.id} authorization required without permissions`
        );
    return permissions;
}

// Effets de session du plan : aucun sans session ; une session les déclare
// toujours (schéma du plan d'exécution).
export function sessionEffects(plan) {
    if (plan.session === undefined) return [];
    if (!Array.isArray(plan.session?.effects))
        throw new Error('page composition: session without declared effects');
    return plan.session.effects;
}

// Liste FERMÉE des imports d'une composition extérieure (hors hôte et
// primitives) ; lot 2, commit 10 : `ActivatedRoute` et `takeUntilDestroyed`
// pour une lecture liée à la route.
export const EXTERNAL_IMPORTS = Object.freeze({
    '@angular/core': [
        'DestroyRef',
        'InjectionToken',
        'Service',
        'computed',
        'effect',
        'inject',
        'signal',
        'type Signal',
    ],
    '@angular/router': ['ActivatedRoute', 'Router'],
    '@angular/core/rxjs-interop': ['takeUntilDestroyed'],
    rxjs: [
        'catchError',
        'defer',
        'map',
        // X5 C4 : `of` termine une commande froide de lecture.
        'of',
        'tap',
        'throwError',
        'type Observable',
    ],
});
