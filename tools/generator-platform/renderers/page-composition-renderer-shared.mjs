export const PAGE_COMPOSITION_CAPABILITIES = Object.freeze([
    'action.authorization.permissions-all@1',
    'action.concurrency.reject-while-pending@1',
    'action.idempotency.none@1',
    'action.invalidation.caller-declared@1',
    'action.invalidation.none@1',
    'action.post-success.none@1',
    'action.retry.none@1',
    'composition.independent-node-state@1',
    'composition.producer-node-binding@1',
    'host.authentication.bearer@1',
    'host.authentication.omit@1',
    'query.cache.host.principal@1',
    'query.cache.host.public@1',
    'query.cancellation.on-destroy@1',
    'query.cancellation.on-superseded@1',
    'query.concurrency.latest-wins@1',
    'query.retry.none@1',
    'query.stale-data.reload-preserve.error-preserve@1',
]);

export const ANGULAR_SESSION_PAGE_CAPABILITIES = Object.freeze([
    ...PAGE_COMPOSITION_CAPABILITIES,
    'action.typed-result@1',
    'action.declared-errors@1',
    'action.body.none@1',
    // Lot 2, commit 7 : commandes sur une entité existante (paramètres de
    // chemin et de requête, entrée typée, succès sans corps).
    'action.parameters@1',
    'action.result.none@1',
    'action.typed-input@1',
    'session.tab@1',
    'session.decoded-producer@1',
    'session.epoch@1',
    // X5 C2 : profil extérieur d'une lecture, Angular de session seulement.
    'query.cache.bypass@1',
    'query.stale-data.reload-preserve.error-clear@1',
]);

// Lot 2, étape D, commit 12 : composition React extérieure, à session. Même
// liste que la session Angular, écrite à part : chaque capacité y est tenue
// par le rendu React frère (façades des primitives React, session de
// l'onglet et son époque, transport du socle qui pose le Bearer et contourne
// le cache). Une capacité que le rendu React ne tiendrait plus sort de cette
// liste seule ; le test de la composition React compare les deux listes.
export const REACT_SESSION_PAGE_CAPABILITIES = Object.freeze([
    ...PAGE_COMPOSITION_CAPABILITIES,
    'action.typed-result@1',
    'action.declared-errors@1',
    'action.body.none@1',
    'action.parameters@1',
    'action.result.none@1',
    'action.typed-input@1',
    'session.tab@1',
    'session.decoded-producer@1',
    'session.epoch@1',
    'query.cache.bypass@1',
    'query.stale-data.reload-preserve.error-clear@1',
]);
