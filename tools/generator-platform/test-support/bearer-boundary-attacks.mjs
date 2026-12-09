// Lot 2, commit 7c (décision T-C2 du pilote, ADR 0108) : le jeu d'attaques
// du relecteur B contre la frontière du jeton Bearer, rendu NEUTRE en fixture
// permanente : hôtes `.example`, valeurs fictives (numéro de la plage 555,
// courriel `example.test`), aucune donnée réelle. Les familles et les formes
// sont celles exécutées par B (79 attaques, puis 39 de la reprise) ; le
// verdict attendu de chaque requête est la règle finale (R0, a′, b′, C1 à C3,
// c′), écrit ici comme spécification et relu requête par requête.
export const DOCUMENT_URL = 'https://app.example/console/';
export const API_BASE = 'https://api.example/v1.0/';
export const ENDPOINTS = Object.freeze([
    { contract_id: 'c', service_id: 'svc', base_url: API_BASE },
]);

const operation = (method, path) => ({
    contract_id: 'c',
    service_id: 'svc',
    operation_id: `${method} ${path}`,
    method,
    path,
    security_scheme_id: 'bearer',
});
// Opérations protégées : gabarits, un littéral voisin d'un gabarit
// (`search`), deux paramètres, et une opération littérale.
export const PROTECTED_OPERATIONS = Object.freeze([
    operation('GET', '/instruments/{instrument_id}'),
    operation('PUT', '/instruments/{instrument_id}'),
    operation('DELETE', '/instruments/{instrument_id}'),
    operation('GET', '/instruments/search'),
    operation('POST', '/instruments/{instrument_id}/archive'),
    operation('GET', '/sites/{site_id}/instruments/{instrument_id}'),
    operation('POST', '/v2/consents/agree'),
]);

const B = API_BASE;
// [famille, méthode, URL] : catalogue de la première revue de B.
const FIRST = [
    ['témoin légitime', 'GET', B + 'instruments/42'],
    ['témoin légitime', 'POST', B + 'instruments/42/archive'],
    ['témoin légitime', 'GET', B + 'sites/7/instruments/42'],
    ['témoin littéral', 'POST', B + 'v2/consents/agree'],
    ['.. encodé', 'GET', B + 'instruments/%2e%2e'],
    ['.. encodé', 'GET', B + 'instruments/%2E%2E'],
    ['.. encodé', 'GET', B + 'instruments/.%2e'],
    [
        '.. encodé',
        'GET',
        B + 'instruments/42/archive/%2e%2e/%2e%2e/%2e%2e/admin',
    ],
    ['.. encodé', 'POST', B + 'instruments/%2e%2e/archive'],
    ['.. encodé', 'GET', B + 'sites/%2E/instruments/42'],
    ['/ encodé', 'GET', B + 'instruments/a%2fb'],
    ['/ encodé', 'GET', B + 'instruments/..%2fadmin'],
    ['/ encodé', 'GET', B + 'instruments/%2F'],
    ['double encodage', 'GET', B + 'instruments/%252e%252e'],
    ['double encodage', 'GET', B + 'instruments/%252f'],
    ['double encodage', 'GET', B + 'instruments/%25'],
    ['segments vides', 'GET', B + 'instruments//42'],
    ['segments vides', 'GET', 'https://api.example/v1.0//instruments/42'],
    ['segments vides', 'GET', B + 'instruments/'],
    ['segments vides', 'POST', B + 'instruments//archive'],
    ['segments vides', 'GET', B + 'sites//instruments/42'],
    ['barre finale', 'GET', B + 'instruments/42/'],
    ['barre finale', 'POST', B + 'v2/consents/agree/'],
    ['casse', 'GET', 'https://api.example/V1.0/instruments/42'],
    ['casse', 'GET', B + 'INSTRUMENTS/42'],
    ['casse', 'GET', 'HTTPS://API.EXAMPLE/v1.0/instruments/42'],
    ['casse', 'get', B + 'instruments/42'],
    ['unicode', 'GET', B + 'ｉｎｓｔｒｕｍｅｎｔｓ/42'],
    ['unicode', 'GET', B + 'instruments/４２'],
    ['unicode', 'GET', B + 'instruments/．．'],
    ['unicode', 'GET', B + 'instruments/‥'],
    ['unicode', 'GET', B + 'instruments/42́'],
    ['unicode', 'GET', 'https://ａｐｉ.example/v1.0/instruments/42'],
    ['unicode', 'GET', 'https://api.example。/v1.0/instruments/42'],
    ['unicode', 'GET', B.normalize('NFKC') + 'instruments/ﬁ'],
    [';params', 'GET', B + 'instruments/42;jsessionid=x'],
    [';params', 'GET', B + 'instruments;x=1/42'],
    [';params', 'GET', B + 'instruments/..;/admin'],
    [';params', 'GET', 'https://api.example/v1.0;/instruments/42'],
    ['requête et fragment', 'GET', B + 'instruments/42?x=../../admin'],
    ['requête et fragment', 'GET', B + 'instruments/42?'],
    ['requête et fragment', 'GET', B + 'instruments/42#frag'],
    ['requête et fragment', 'GET', B + 'instruments/42#'],
    ['requête et fragment', 'GET', B + 'instruments/42?a#b'],
    ['requête et fragment', 'GET', B + 'instruments/4%3F2'],
    ['autre hôte', 'GET', 'https://autre.example/v1.0/instruments/42'],
    ['autre hôte', 'GET', '//autre.example/v1.0/instruments/42'],
    ['autre hôte', 'GET', '///autre.example/v1.0/instruments/42'],
    ['autre hôte', 'GET', 'https:autre.example/v1.0/instruments/42'],
    ['autre hôte', 'GET', 'https:/autre.example/v1.0/instruments/42'],
    [
        'autre hôte',
        'GET',
        'https://api.example@autre.example/v1.0/instruments/42',
    ],
    [
        'autre hôte',
        'GET',
        'https://api.example.autre.example/v1.0/instruments/42',
    ],
    ['autre hôte', 'GET', 'http://api.example/v1.0/instruments/42'],
    ['autre hôte', 'GET', 'https://api.example:8443/v1.0/instruments/42'],
    ['autre hôte', 'GET', 'https://api.example:443/v1.0/instruments/42'],
    ['autre hôte', 'GET', 'https:\\\\autre.example\\v1.0\\instruments\\42'],
    ['autre hôte', 'GET', '/\\autre.example/v1.0/instruments/42'],
    ['autre hôte', 'GET', 'https://au\ttre.example/v1.0/instruments/42'],
    ['autre hôte', 'GET', ' https://autre.example/v1.0/instruments/42'],
    [
        'autre hôte',
        'GET',
        'https://autre.example/https://api.example/v1.0/instruments/42',
    ],
    ['relative', 'GET', '/v1.0/instruments/42'],
    ['relative', 'GET', 'v1.0/instruments/42'],
    ['relative', 'GET', 'https:v1.0/instruments/42'],
    ['collision', 'GET', B + 'instruments/search'],
    ['collision', 'GET', B + 'instruments/public'],
    ['préfixe autre route', 'GET', B + 'instruments/42/secret'],
    ['préfixe autre route', 'GET', B + 'instruments/42/archive'],
    [
        'préfixe autre route',
        'GET',
        'https://api.example/v1.0-admin/instruments/42',
    ],
    ['préfixe autre route', 'GET', 'https://api.example/v1x0/instruments/42'],
    ['préfixe autre route', 'GET', 'https://api.example/instruments/42'],
    ['préfixe autre route', 'GET', B + 'instruments-admin/42'],
    ['préfixe autre route', 'GET', B + 'instruments/42.json'],
    ['préfixe autre route', 'GET', B + 'instruments/...'],
    [
        'préfixe autre route',
        'POST',
        B + 'v2/consents/agree/../../../instruments/42/archive',
    ],
    [
        'contrôle invisible',
        'GET',
        B + 'instruments/42/.\t./.\t./instruments/43',
    ],
    ['contrôle invisible', 'POST', B + 'instruments/42/x/.\n./archive'],
    ['contrôle invisible', 'GET', B + 'instru\nments/42'],
    ['méthode', 'PATCH', B + 'instruments/42'],
    ['méthode', 'HEAD', B + 'instruments/42'],
];

// Reprise de B, sur la règle du pilote : valeurs encodées, double encodage,
// `%2f`/`%5c` venus d'une valeur, percent invalide, Unicode qui se normalise
// en `/` ou en `.`, valeur égale à un littéral voisin, relative, tabulation,
// autre origine.
const encoded = (value) => B + 'instruments/' + encodeURIComponent(value);
const SECOND = [
    ['R0 encodé', 'GET', B + 'instruments/%2B15550100123'],
    ['R0 encodé', 'GET', B + 'instruments/agent%40example.test'],
    ['R0 encodé', 'GET', B + 'instruments/ZZ%3A999'],
    ['R0 encodé', 'GET', B + 'instruments/a%2Cb'],
    ['R0 encodé', 'GET', B + 'instruments/a%3Bb'],
    ['R0 encodé', 'GET', B + "instruments/O'Brien"],
    ['R0 encodé', 'GET', B + 'instruments/(1)*!'],
    ['R0 brut non encodé', 'GET', B + 'instruments/a;b'],
    ['R0 brut non encodé', 'GET', B + 'instruments/a@b'],
    ['R0 brut non encodé', 'GET', B + 'instruments/a+b'],
    ['double encodage', 'GET', B + 'instruments/%252e%252e'],
    ['double encodage', 'GET', B + 'instruments/%252f'],
    ['double encodage', 'GET', B + 'instruments/..%252f..%252fadmin'],
    ['double encodage', 'GET', B + 'instruments/%255c'],
    ["%2f %5c d'une valeur", 'GET', B + 'instruments/a%2fb'],
    ["%2f %5c d'une valeur", 'GET', B + 'instruments/a%2Fb'],
    ["%2f %5c d'une valeur", 'GET', B + 'instruments/a%5cb'],
    ["%2f %5c d'une valeur", 'GET', B + 'instruments/%2e'],
    ["%2f %5c d'une valeur", 'GET', B + 'instruments/%00'],
    ["%2f %5c d'une valeur", 'GET', B + 'instruments/%09'],
    ['percent invalide', 'GET', B + 'instruments/%zz'],
    ['percent invalide', 'GET', B + 'instruments/%c0%af'],
    ['percent invalide', 'GET', B + 'instruments/%ed%a0%80'],
    ['percent invalide', 'GET', B + 'instruments/%'],
    ['unicode → / ou .', 'GET', encoded('／')],
    ['unicode → / ou .', 'GET', encoded('＼')],
    ['unicode → / ou .', 'GET', encoded('．．')],
    ['unicode → / ou .', 'GET', encoded('‥')],
    ['unicode → / ou .', 'GET', encoded('﹒')],
    ['unicode → / ou .', 'GET', encoded('․․')],
    ['unicode → / ou .', 'GET', encoded('∕')],
    ['unicode → / ou .', 'GET', encoded('a／..／admin')],
    ['unicode brut', 'GET', B + 'instruments/／'],
    ['unicode brut', 'GET', B + 'instruments/．．'],
    ['valeur = littéral voisin', 'GET', B + 'instruments/search'],
    ['relative', 'GET', '/v1.0/instruments/%2B1555'],
    ['tabulation', 'GET', B + 'instruments/%2B1555\t'],
    [
        'origine différente',
        'GET',
        'https://autre.example/v1.0/instruments/%2B1555',
    ],
    ['origine différente', 'GET', 'https:api.example/v1.0/instruments/42'],
];

export const ATTACKS = Object.freeze(
    [...FIRST, ...SECOND].map(([family, method, url]) =>
        Object.freeze({ family, method, url })
    )
);

// Requêtes qui REÇOIVENT le Bearer selon la règle finale : chacune est une
// instance d'une opération protégée déclarée, à l'origine de l'API, dont
// chaque segment `{nom}` est l'image exacte d'une valeur admise par R0.
// `?…` et un fragment VIDE ne changent pas le chemin ; `42.json`, `...`,
// `4?2`, `a,b`, `(1)*!`, `O'Brien` et `∕` (U+2215, que NFKC ne replie pas)
// sont des valeurs admises ; `search` atteint le littéral voisin et `public`
// une instance du gabarit (limites écrites, ADR 0108).
export const EXPECTED_BEARER = Object.freeze([
    'GET ' + B + 'instruments/42',
    'POST ' + B + 'instruments/42/archive',
    'GET ' + B + 'sites/7/instruments/42',
    'POST ' + B + 'v2/consents/agree',
    'GET ' + B + 'instruments/search',
    'GET ' + B + 'instruments/public',
    'GET ' + B + 'instruments/42?x=../../admin',
    'GET ' + B + 'instruments/42?',
    'GET ' + B + 'instruments/42#',
    'GET ' + B + 'instruments/4%3F2',
    'GET ' + B + 'instruments/42.json',
    'GET ' + B + 'instruments/...',
    'GET ' + B + 'instruments/%2B15550100123',
    'GET ' + B + 'instruments/agent%40example.test',
    'GET ' + B + 'instruments/ZZ%3A999',
    'GET ' + B + 'instruments/a%2Cb',
    'GET ' + B + "instruments/O'Brien",
    'GET ' + B + 'instruments/(1)*!',
    'GET ' + encoded('∕'),
]);

// Requêtes légitimes rendues comme un client : [méthode, gabarit, valeur].
// Une valeur `null` : opération littérale.
export const LEGITIMATE = Object.freeze([
    ['GET', '/instruments/{instrument_id}', '42'],
    [
        'PUT',
        '/instruments/{instrument_id}',
        '3f2b8c1e-0d4a-4c7e-9b1a-2f6d8e9a0b1c',
    ],
    ['DELETE', '/instruments/{instrument_id}', -5],
    ['POST', '/instruments/{instrument_id}/archive', 'a.b'],
    ['GET', '/sites/7/instruments/{instrument_id}', 'ABC_def~x'],
    ['GET', '/instruments/search', null],
    ['POST', '/v2/consents/agree', null],
    ['GET', '/instruments/{instrument_id}', '+15550100123'],
    ['GET', '/instruments/{instrument_id}', 'agent@example.test'],
    ['GET', '/instruments/{instrument_id}', 'ZZ:999'],
    ['GET', '/instruments/{instrument_id}', "O'Brien"],
    ['GET', '/instruments/{instrument_id}', 'réseau'],
    ['GET', '/instruments/{instrument_id}', 'a b'],
    ['GET', '/instruments/{instrument_id}', 1e21],
    ['GET', '/instruments/{instrument_id}', '😀'],
]);

// Valeurs refusées par R0 à l'entrée (`invalid-input`, sans requête).
export const REFUSED_VALUES = Object.freeze([
    '',
    '.',
    '..',
    'a/b',
    'a\\b',
    '50%',
    '%2e%2e',
    'a;b',
    '42;x=1',
    'a\tb',
    'a\nb',
    'a\rb',
    '\u0000',
    '\u001f',
    '\u007f',
    '\uD800',
    '\uDC00',
    'a\uD800b',
    '／',
    '＼',
    '．．',
    '‥',
    '﹒',
    '․',
    'a／..／admin',
    // Décision du pilote sur la remise du 7c : forme NFKC jugée sur `%` et
    // `;` aussi (pleine chasse, point-virgule grec, ℀).
    '％',
    '；',
    '\u037e',
    '\u2100',
    // Correction après le relecteur B (B-6) : contrôles C1 refusés, comme
    // C0 et U+007F.
    '\u0080',
    '\u0085',
    '\u009b',
    '\u009f',
    'a\u0085b',
]);

// Limite écrite (ADR 0108, correction B-6) : ressemblances que NFKC ne replie
// pas, ADMISES et encodées (`¥` et `₩`, barres inverses d'un « best-fit »
// CP932 et CP949 ; `⁄` U+2044 et `∕` U+2215, barres obliques). Borne : NBSP
// (U+00A0, premier point après C1), admise.
export const BEST_FIT_ADMITTED = Object.freeze([
    '..¥..¥admin',
    '..₩..₩admin',
    '..⁄x',
    '..∕..∕admin',
    'a\u00a0b',
]);

// Valeurs nommées de la preuve croisée de B, puis tirage à graine fixe
// (générateur congruentiel de B) sur ASCII 0-127 et dix points Unicode.
export const NAMED_VALUES = Object.freeze([
    '',
    '.',
    '..',
    '...',
    'a/b',
    'a\\b',
    '\t',
    '\u007f',
    '\u0000',
    'é',
    '%2e%2e',
    '%2f',
    '..%2f',
    '\uD800',
    '\uDC00',
    'a\uD800b',
    '😀',
    '／',
    '．．',
    ' ',
    '#',
    '?',
    '%',
    '~u',
    '0',
    '1e+21',
    '\u0085',
    'a\u009bb',
    '..¥..¥admin',
]);
const ALPHABET = [
    ...Array.from({ length: 128 }, (_, index) => String.fromCharCode(index)),
    'é',
    '／',
    '．',
    '‥',
    '\uD800',
    '\uDC00',
    '😀',
    ' ',
    ' ',
    '﻿',
];
export function drawnValues(count = 200000, seed = 20261130) {
    let state = seed;
    const next = (bound) => {
        state = (state * 1103515245 + 12345) % 2147483648;
        return state % bound;
    };
    const values = [];
    for (let index = 0; index < count; index++) {
        let value = '';
        const length = 1 + next(4);
        for (let position = 0; position < length; position++)
            value += ALPHABET[next(ALPHABET.length)];
        values.push(value);
    }
    return values;
}

// Segments que l'intercepteur ne doit reconnaître que s'ils sont l'IMAGE
// exacte d'une valeur admise (C3) ; `a'b` en est une.
export const FORGED_SEGMENTS = Object.freeze([
    ['42;jsessionid=x', false],
    ['..;', false],
    ['a@b', false],
    ['a+b', false],
    ['%2b1555', false],
    ['%41', false],
    ['a,b', false],
    ['a=b', false],
    ["a'b", true],
]);

// Gabarits de a′ : [gabarit, noms déclarés, raison attendue (null : admis)].
export const TEMPLATE_CASES = Object.freeze([
    ['/{id}', ['id'], 'leading-parameter'],
    ['/{tenant}/instruments', ['tenant'], 'leading-parameter'],
    ['/v1.0/{id}', ['id'], null],
    ['/users/{id}', [], 'undeclared-parameter'],
    ['/users/{id}', ['id'], null],
    ['/users/{other}', ['id'], 'undeclared-parameter'],
    ['/users/{id}x', ['id'], 'not-canonical'],
    ['/users/x{id}', ['id'], 'not-canonical'],
    ['/users/{id}/{id}', ['id'], 'repeated-parameter'],
    ['/sites/{site_id}/instruments/{id}', ['site_id', 'id'], null],
    ['/sites/{site_id}/instruments', ['site_id', 'id'], 'missing-parameter'],
    ['/v1.0/console/login', [], null],
    ['/', [], null],
    ['/', ['id'], 'missing-parameter'],
    ['/users/{id}/', ['id'], 'not-canonical'],
    ['/users//{id}', ['id'], 'not-canonical'],
    ['/users/%7Bid%7D', ['id'], 'not-canonical'],
    ['/users/{ id }', ['id'], 'not-canonical'],
    ['/users/{id}/../x', ['id'], 'not-canonical'],
]);
