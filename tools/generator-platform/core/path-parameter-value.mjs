// Lot 2, étape C, commit 7c (décision T-C2 du pilote, ADR 0108) : la frontière
// du jeton Bearer pour les chemins à paramètres, écrite UNE fois ici et RENDUE
// telle quelle par chaque pile (`Function.prototype.toString`) : le texte de
// chaque fonction est aussi du TypeScript strict (paramètres à valeur par
// défaut, types inférés). La fonction éprouvée par valeur est donc celle que
// le produit exécute, sans copie écrite à la main.
//
// - R0 : la règle de VALEUR d'un paramètre de chemin, employée par la
//   validation d'entrée de tout client (une valeur refusée est
//   `invalid-input`, sans requête) et par l'intercepteur.
// - C3 : un segment reçu n'est reconnu que s'il est l'image EXACTE, par
//   `encodeURIComponent`, d'une valeur admise par R0.
// - b′ : la décision de l'intercepteur pour UNE opération protégée : URL
//   absolue (analysée sans base), chemin brut égal à sa propre sérialisation
//   (`origin + pathname`), même origine que la base de l'API, puis
//   correspondance segment par segment.

// R0. Refusée : la valeur vide ; une valeur qui contient un caractère de
// contrôle (C0 : U+0000 à U+001F, dont la tabulation et le retour à la
// ligne ; U+007F ; C1 : U+0080 à U+009F, correction après le relecteur B,
// B-6) ; une valeur qui n'est pas de l'UTF-16 bien formé
// (`encodeURIComponent` lève) ; une valeur dont la forme brute OU la forme
// NFKC contient `/`, `\`, `%` ou `;`, ou dont la forme NFKC vaut `.` ou `..`.
// NFKC garde chaque `/`, `\`, `%`, `;` et `.` d'une valeur (aucune
// composition ne les absorbe, mesuré sur tous les points de code) : juger la
// forme NFKC juge donc aussi la forme brute, et refuse les ressemblances
// (`／`, `＼`, `％`, `；`, `．．`, `‥`). Toute autre valeur est admise, puis
// ENCODÉE par `encodeURIComponent` ; une ressemblance que NFKC ne replie pas
// (`∕`, `⁄`, `¥`, `₩`) est donc admise (limite écrite, ADR 0108).
export function pathParameterValueAdmitted(value = '') {
    if (value === '') return false;
    if (
        [...value].some(
            (char) => char < ' ' || (char >= '\u007f' && char <= '\u009f')
        )
    )
        return false;
    try {
        encodeURIComponent(value);
    } catch {
        return false;
    }
    const folded = value.normalize('NFKC');
    return folded !== '.' && folded !== '..' && !/[/\\%;]/.test(folded);
}

function decodedPathSegment(segment = '') {
    try {
        return decodeURIComponent(segment);
    } catch {
        return null;
    }
}

// C3. Les segments forgés `..;`, `42;jsessionid=x`, `%41`, `%2b225` ne sont
// l'image d'aucune valeur admise : refusés.
export function pathSegmentRecognized(segment = '') {
    const value = decodedPathSegment(segment);
    return (
        value !== null &&
        encodeURIComponent(value) === segment &&
        pathParameterValueAdmitted(value)
    );
}

function absoluteUrl(value = '') {
    try {
        return new URL(value);
    } catch {
        return null;
    }
}

// b′. `template` est le gabarit du contrat (`/a/{nom}/b`), `baseUrl` la base
// du service. Une URL relative, ou qui ne se résout pas, ne correspond
// jamais. Toute normalisation par l'analyseur (`..`, `.`, encodage d'un point,
// tabulation, casse de l'hôte, port par défaut, pleine chasse) rend le chemin
// brut différent de sa sérialisation : pas de correspondance. Les contrôles
// de la base sont ceux de la session (protocole, ni identifiants, ni
// requête, ni fragment, ni `%` ni `\` dans son chemin).
export function templateRequestMatches(
    url = '',
    method = '',
    operationMethod = '',
    template = '',
    baseUrl = ''
) {
    const target = absoluteUrl(url);
    const base = absoluteUrl(baseUrl);
    if (!target || !base || method !== operationMethod) return false;
    if (target.origin + target.pathname !== url.split(/[?#]/)[0]) return false;
    if (target.hash) return false;
    if (
        !['http:', 'https:'].includes(base.protocol) ||
        base.username ||
        base.password ||
        base.search ||
        base.hash ||
        /[%\\]/.test(base.pathname) ||
        target.origin !== base.origin
    )
        return false;
    const expected = (base.pathname.replace(/\/$/, '') + template).split('/');
    const actual = target.pathname.split('/');
    return (
        expected.length === actual.length &&
        expected.every((segment, index) =>
            /^\{[A-Za-z_][A-Za-z0-9_]*\}$/.test(segment)
                ? pathSegmentRecognized(actual[index])
                : segment === actual[index]
        )
    );
}

// Sources rendues. R0 seul pour la validation d'entrée d'un client ; R0, C3
// et b′ (avec leurs aides) pour l'intercepteur.
export const PATH_PARAMETER_VALUE_SOURCE = String(pathParameterValueAdmitted);

export const PATH_TEMPLATE_MATCH_SOURCE = [
    `export ${String(pathParameterValueAdmitted)}`,
    String(decodedPathSegment),
    `export ${String(pathSegmentRecognized)}`,
    String(absoluteUrl),
    `export ${String(templateRequestMatches)}`,
].join('\n');
