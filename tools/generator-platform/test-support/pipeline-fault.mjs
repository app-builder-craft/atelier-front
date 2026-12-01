// Correction après les relecteurs A et B de l'étape C (A-4, B-2 ; ADR 0111
// § 4) : panne injectée UNE fois dans la lecture du contrat par le pipeline
// d'une opération du client (`readBackendDocument`, publications extérieures
// des lectures et des commandes). Aucun fichier du dépôt n'est touché :
// `readFile` de `node:fs/promises` est remplacé, puis les liaisons ESM des
// modules natifs sont resynchronisées (`syncBuiltinESMExports`) ; tout est
// rendu à la fin du test. C'est la preuve exécutée du relecteur B, rejouée.
import fsp from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';

export const PIPELINE_READER = 'readBackendDocument';

// Erreur d'environnement passagère, de la forme d'une erreur système de Node.
export const emfile = (path) =>
    Object.assign(new Error(`EMFILE: too many open files, open '${path}'`), {
        code: 'EMFILE',
        errno: -24,
        syscall: 'open',
        path,
    });

export function injectPipelineFault(t) {
    const original = fsp.readFile;
    let pending = null;
    fsp.readFile = async function readFile(path, ...rest) {
        if (pending && new Error().stack.includes(PIPELINE_READER)) {
            const make = pending;
            pending = null;
            throw make(String(path));
        }
        return original.call(this, path, ...rest);
    };
    syncBuiltinESMExports();
    t.after(() => {
        fsp.readFile = original;
        syncBuiltinESMExports();
    });
    return {
        // La prochaine lecture du contrat par le pipeline lève `make(chemin)`.
        once(make) {
            pending = make;
        },
        get armed() {
            return pending !== null;
        },
    };
}
