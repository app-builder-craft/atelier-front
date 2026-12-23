// Règles de lecture communes à l'import tolérant et à la mesure des contrats
// publics : ce qu'est un texte absent, le libellé qui le remplace, le nom d'un
// schéma écrit en ligne et l'identifiant d'une opération qui n'en a pas.
// La mesure tourne avant l'installation des dépendances : ce module n'importe
// que Node.
import { createHash } from 'node:crypto';

const ABSENT = 'Sans description dans la source : ';

export const hasText = (value) =>
    typeof value === 'string' && value.trim().length > 0;

// Le libellé se reconnaît à son début : il dit ce qui manque, sans rien
// affirmer sur le service.
export const absentDescription = (name) => ABSENT + name;

// Rend vrai si la description manquait. `node` est une copie de travail.
export function describe(node, name) {
    if (hasText(node.description)) return false;
    node.description = absentDescription(name);
    return true;
}

export const slug = (words) =>
    words
        .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
        .replace(/[^A-Za-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .toLowerCase();

// Une place se nomme par ce qui ne change pas quand l'exporteur renumérote :
// la méthode, le chemin et le statut. Jamais l'`operationId`.
export const operationWords = (method, route) =>
    method.toLowerCase() + ' ' + route;
export const responseWords = (operation, status) => operation + ' ' + status;
export const requestWords = (operation) => operation + ' request';
export const fieldWords = (parent, field) => parent + ' ' + field;
export const itemWords = (parent) => parent + ' item';
export const valueWords = (parent) => parent + ' value';
// Un composant partagé ne donne qu'un modèle, nommé d'après lui.
export const componentWords = (kind, name) => kind + ' ' + name;

// Deux places peuvent s'écrire pareil une fois réduites (`/a/{b}` et `/a/b`).
// L'empreinte de la place les départage, sans dépendre de leur ordre.
export function inlineSchemaName(words, place, taken) {
    const name = slug(words);
    if (!taken(name)) return name;
    const digest = createHash('sha256').update(place).digest('hex');
    return name + '-' + digest.slice(0, 8);
}
