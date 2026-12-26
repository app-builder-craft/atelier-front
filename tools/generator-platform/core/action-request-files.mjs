// Lot 2, étape C, commit 9 (conception v1 § 4.4 point 5 ; remise de l'étape
// C, L-9-2) : ENVOI de fichiers par une commande étendue. Le corps
// `multipart/form-data` est un objet plat : chaque champ est un primitif (ou
// un tableau de primitifs) qu'un `FormData` sait porter ; un `binary` est un
// `Blob` (un `File` en est un). Au moins un champ porte un fichier. La valeur
// nulle n'a pas de forme multipart : elle ne s'envoie jamais. Les
// bornes `min_length` et `max_length` d'un `binary` sont sa taille en
// octets (`Blob.size`), comme `minLength` et `maxLength` d'OpenAPI sur un
// texte binaire.
import { MULTIPART } from './backend-contract-files.mjs';

export { MULTIPART };
const MULTIPART_PRIMITIVES = new Set([
    'string',
    'uuid',
    'integer',
    'number',
    'boolean',
    'date',
    'datetime',
    'binary',
]);

const isBinary = (type) => type?.kind === 'primitive' && type.name === 'binary';
export const holdsFile = (field) =>
    isBinary(field?.type) ||
    (field?.type?.kind === 'array' && isBinary(field.type.items));

// Raison du refus d'un champ du corps multipart, ou `undefined` : un
// primitif admis, ou un tableau de primitifs admis (un modèle ou un tableau
// de tableaux n'a pas de nom de primitif).
export function multipartFieldError(field) {
    const type = field?.type;
    const item = type?.kind === 'array' ? type.items : type;
    if (!MULTIPART_PRIMITIVES.has(item?.name)) return 'type';
    if (field.nullable) return 'nullable';
    return undefined;
}

// Les champs tels que l'application les envoie : remplis ou absents.
export const multipartFields = (fields) =>
    fields.map((field) =>
        field.nullable ? { ...field, nullable: false } : field
    );

// Les champs qu'un formulaire envoie. Un champ facultatif peut être laissé de
// côté, fichier compris : c'est le contrat qui en déclare un.
export function multipartFieldsError(fields = []) {
    const refused = fields.find((field) => multipartFieldError(field));
    return refused && `${refused.name}: ${multipartFieldError(refused)}`;
}

// Le corps multipart entier du contrat : champs admis, au moins un fichier.
export function multipartBodyError(fields = []) {
    return (
        multipartFieldsError(fields) ??
        (fields.some(holdsFile) ? undefined : 'no-file')
    );
}

export const isMultipart = (action) =>
    action?.transport?.request_media_type === MULTIPART;
