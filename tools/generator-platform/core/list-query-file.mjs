// Lot 2, étape C, commit 9 (conception v1 § 4.4 point 5, § 12.7 ; remise de
// l'étape C, L-9-3) : TÉLÉCHARGEMENT d'un fichier par une lecture list-query
// v2 au profil EXTÉRIEUR. La définition déclare `result: { kind: 'file' }` et
// aucun `read_model` ; le succès du contrat est un modèle `scalar` de type
// `binary`, sans enveloppe, à un type de média binaire (`type/sous-type` des
// noms restreints du RFC 6838 § 4.2, jamais JSON). Le modèle compilé garde
// la forme fermée d'une lecture : `wire_model` nomme le modèle binaire, sans
// champ, `read_model` vaut `null`, la sortie est `{ kind: 'file' }`.
// Refus NOMMÉS `LIST_QUERY_FILE_*`.
import { isJsonMediaType } from './backend-contract-files.mjs';
import { queryBindingModelId } from './list-query-collection.mjs';

const MEDIA_TYPE =
    /^[A-Za-z0-9][A-Za-z0-9!#$&^_.+-]{0,126}\/[A-Za-z0-9][A-Za-z0-9!#$&^_.+-]{0,126}$/;

export const isFileResult = (result) => result?.kind === 'file';

// Type de média d'un fichier : une essence sans paramètre, jamais JSON.
export const fileMediaTypeValid = (value) =>
    typeof value === 'string' &&
    MEDIA_TYPE.test(value) &&
    !isJsonMediaType(value);

// Seul un modèle `scalar` porte un `type` ; celui d'un fichier est `binary`.
const binaryScalar = (model) => model?.type?.name === 'binary';

// Résultat `file` : rend la raison du refus, ou `undefined`.
export function fileResultError(responseBody, responseModel) {
    if (!binaryScalar(responseModel))
        return 'LIST_QUERY_FILE_RESULT: a file result requires a scalar binary response model';
    if (!fileMediaTypeValid(responseBody?.media_type))
        return 'LIST_QUERY_FILE_RESULT: a file result requires a binary media type essence (type/subtype, not JSON)';
    if (responseBody.envelope?.kind !== 'none')
        return 'LIST_QUERY_FILE_RESULT: a file result has no envelope';
    return undefined;
}

// Toute autre lecture d'une réponse binaire : refus nommé (le fichier se lit
// par `result: { kind: 'file' }`).
export function binaryResponseError(responseBody, responseModel) {
    return binaryScalar(responseModel) ||
        !isJsonMediaType(responseBody?.media_type)
        ? 'LIST_QUERY_FILE_RESULT: a binary or non-JSON response is read with result file'
        : undefined;
}

// Modèle compilé d'une lecture de fichier : invariants de la forme fermée.
// Le décodeur qui ignore les champs inconnus et le fil sans champ (aucun
// champ lu) sont ceux du profil extérieur, jugés par
// `externalQueryErrors` au validateur comme au rendu.
export function externalFileOutputValid(query) {
    const { result, media_type: mediaType } = query.transport ?? {};
    const wire = query.wire_model;
    return (
        isFileResult(result) &&
        Object.keys(result).length === 1 &&
        query.port?.output?.kind === 'file' &&
        Object.keys(query.port.output).length === 1 &&
        query.read_model === null &&
        Object.keys(wire ?? {})
            .sort()
            .join(',') === 'fields,id,unknown_fields' &&
        queryBindingModelId(query) === wire.id &&
        fileMediaTypeValid(mediaType) &&
        JSON.stringify(query.transport.envelope) ===
            JSON.stringify({ kind: 'none' })
    );
}
