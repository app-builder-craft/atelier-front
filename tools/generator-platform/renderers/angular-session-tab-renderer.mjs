import {
    challengeMenuReading,
    MENU_READING_SOURCE,
} from './session-menu-renderer.mjs';

export const TAB_SESSION_MAX_CHARS = 2621440;
// Lot 2, commit 4 : session gardée dans l'onglet (cadrage § 22 ; conception
// v3 V3.7, v4 V4.7). Fonctions PURES de la projection, rendues à la suite du
// module `session.projection.ts` du socle (même portée : `own`, `pointer`,
// `snapshot`, `stringList`, `sessionMenu`, `SessionFailure`) ; le magasin de
// session les emploie, et l'atelier les éprouve sans Angular.
export function renderTabSessionProjection(
    direct = false,
    actions = false,
    refresh
) {
    return `${actions ? ACTIONS : ''}${refresh ? challengeMenuReading(actions, true) : direct ? MENU_READING_SOURCE : ''}// Jeton de session : la règle de l'ouverture, une seule source, relue à la
// reprise de l'onglet.
export function sessionToken(value: unknown): string {
    if (typeof value !== 'string' || !value || /\\s|[\\u0000-\\u001f\\u007f]/.test(value)) throw new SessionFailure('SESSION_RESULT');
    return value;
}
// Session gardée dans l'onglet (cadrage § 22) : la PROJECTION exacte de la
// session, jamais la réponse du producteur. Bornée AVANT toute analyse :
// 2 621 440 unités UTF-16, soit les 5 Mio que le navigateur accorde au
// stockage de session d'une origine ; au-delà, rien n'est écrit (mémoire
// seule) et une valeur lue est effacée sans être analysée.
export const TAB_SESSION_VERSION = 1;
export const TAB_SESSION_MAX_CHARS = ${TAB_SESSION_MAX_CHARS};
export const TAB_SESSION_KEY_FAMILY = '-session-v1:';
const TAB_SESSION_FIELDS: readonly string[] = Object.freeze(['acknowledged', 'app', 'config', 'menu', 'paths', 'permissions', 'stages', 'token', 'v']);
export interface TabSession {
    readonly token: string;
    readonly locale?: string;
    readonly menu: unknown;
    readonly paths: readonly string[];
    readonly permissions: readonly string[];
    readonly stages: Readonly<Record<string, boolean>>;
    readonly acknowledged: ReadonlySet<string>;
}
// Ouverture de session : la projection exacte d'un résultat du producteur déjà
// copié par snapshot (jeton, sujet présent, chemins, permissions, RÉSULTAT de
// chaque prédicat d'étape, menu accepté), jamais la réponse elle-même.
export function projectSession(candidate: unknown, config: SessionConfiguration${refresh ? ', existingToken?: string, locale?: string' : ''}): TabSession {
    const projection = config.projection;
    const token = ${refresh ? 'existingToken ?? ' : ''}sessionToken(pointer(candidate, projection.token_pointer));
    const subject = pointer(candidate, projection.subject_pointer);
    if (!subject || typeof subject !== 'object' || Array.isArray(subject)) throw new SessionFailure('SESSION_RESULT');
    const paths = stringList(pointer(candidate, projection.allowed_paths_pointer));
    const ${actions ? 'flat' : 'permissions'}: readonly string[] = projection.permissions_pointer === undefined ? Object.freeze([]) : stringList(pointer(candidate, projection.permissions_pointer));
${actions ? '    const permissions = menuPermissions(pointer(candidate, projection.menu_pointer), paths, flat, config);\n' : ''}    const stages: Record<string, boolean> = Object.create(null);
    for (const stage of config.stages) {
        const value = pointer(candidate, stage.predicate.pointer);
        if (value === undefined || (stage.predicate.operator === 'is-true' && typeof value !== 'boolean')) throw new SessionFailure('SESSION_RESULT');
        stages[stage.id] = stage.predicate.operator === 'is-null' ? value === null : value === true;
    }
    const menu = ${refresh ? 'keptMenu(pointer(candidate, projection.menu_pointer), config) ?? null' : direct ? 'keptMenu(pointer(candidate, projection.menu_pointer), config)' : 'pointer(candidate, projection.menu_pointer) ?? null'};
    sessionMenu(menu, paths, permissions, config);
    return Object.freeze({ token, menu, paths, permissions, stages: Object.freeze(stages), acknowledged: new Set<string>()${refresh ? ', locale' : ''} });
}
// Étape en cours, recalculée depuis la projection (attente S2 du lot 4).
export function pendingStage(session: TabSession, config: SessionConfiguration): SessionStage | null {
    return config.stages.find((stage) => !session.acknowledged.has(stage.id) && own(session.stages, stage.id) === true) ?? null;
}
export function serializeTabSession(session: TabSession, app: string, digest: string): string {
    return JSON.stringify({
        v: TAB_SESSION_VERSION, app, token: session.token, menu: session.menu ?? null, paths: session.paths,
        permissions: session.permissions, stages: session.stages, acknowledged: [...session.acknowledged].sort(), config: digest, locale: session.locale,
    });
}
// Reprise : chaque contrôle échoue fermé (SessionFailure) ; l'appelant efface
// alors la clé. Les étapes sont exactement celles de la configuration
// COURANTE, et l'empreinte de cette configuration doit être la même.
export function restoreTabSession(raw: unknown, app: string, digest: string, config: SessionConfiguration): TabSession {
    if (typeof raw !== 'string' || raw.length > TAB_SESSION_MAX_CHARS) throw new SessionFailure('SESSION_RESULT');
    let parsed: unknown;
    try { parsed = JSON.parse(raw); } catch { throw new SessionFailure('SESSION_RESULT'); }
    const value = snapshot(parsed);
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new SessionFailure('SESSION_RESULT');
    const locale = own(value, 'locale');
    if (locale !== undefined && typeof locale !== 'string') throw new SessionFailure('SESSION_RESULT');
    const keys = Object.keys(value).filter((key) => key !== 'locale').sort();
    if (keys.length !== TAB_SESSION_FIELDS.length || keys.some((key, index) => key !== TAB_SESSION_FIELDS[index])) throw new SessionFailure('SESSION_RESULT');
    if (own(value, 'v') !== TAB_SESSION_VERSION || own(value, 'app') !== app || own(value, 'config') !== digest) throw new SessionFailure('SESSION_RESULT');
    const token = sessionToken(own(value, 'token'));
    const paths = stringList(own(value, 'paths'));
    const permissions = stringList(own(value, 'permissions'));
    const menu = ${refresh ? "keptMenu(own(value, 'menu'), config) ?? null" : "own(value, 'menu')"};
    sessionMenu(menu, paths, permissions, config);
    const ids = config.stages.map((stage) => stage.id);
    const stages = own(value, 'stages');
    if (!stages || typeof stages !== 'object' || Array.isArray(stages) || Object.keys(stages).length !== ids.length ||
        ids.some((id) => typeof own(stages, id) !== 'boolean')) throw new SessionFailure('SESSION_RESULT');
    const acknowledged = stringList(own(value, 'acknowledged'));
    if (acknowledged.some((id, index) => !ids.includes(id) || (index > 0 && acknowledged[index - 1] >= id))) throw new SessionFailure('SESSION_RESULT');
    return Object.freeze({ token, menu, paths, permissions, stages: stages as Readonly<Record<string, boolean>>, acknowledged: new Set<string>(acknowledged), locale });
}
// Clés de la même famille pour cette appli, sous un autre préfixe (restes d'un
// renommage du produit) : effacées au démarrage.
export function staleTabSessionKeys(keys: readonly (string | null)[], key: string, app: string): readonly string[] {
    const suffix = TAB_SESSION_KEY_FAMILY + app;
    return Object.freeze(keys.filter((entry): entry is string => typeof entry === 'string' && entry !== key &&
        entry.endsWith(suffix) && /^[a-z][a-z0-9]{1,5}$/.test(entry.slice(0, -suffix.length))));
}
`;
}

const ACTIONS = `// Un droit de menu ne vaut que pour son chemin autorisé.
function menuPermissions(menu: unknown, paths: readonly string[], flat: readonly string[], config: SessionConfiguration): readonly string[] {
    const names = new Set(flat.filter(name => !name.startsWith('/') || !name.includes('#')));
    const allowed = new Set(paths);
    const { path_pointer, children_pointer, actions_pointer } = config.menu;
    function visit(items: unknown): void {
        if (!Array.isArray(items)) return;
        for (const item of items) {
            if (children_pointer !== undefined) visit(pointer(item, children_pointer));
            const path = canonicalPath(pointer(item, path_pointer));
            const verbs = pointer(item, actions_pointer);
            if (!path || !allowed.has(path) || !Array.isArray(verbs) ||
                !verbs.every((verb: unknown) => typeof verb === 'string' && /^[^#\\s\\u0000-\\u001f\\u007f]+$/.test(verb))) continue;
            for (const verb of verbs) names.add(path + '#' + verb);
        }
    }
    visit(menu);
    return Object.freeze([...names]);
}
`;
