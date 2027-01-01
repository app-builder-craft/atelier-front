import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

/**
 * Fichier de racine, hors documentation : version, verrou ou configuration.
 * Quand rien ne le classe, le doute vaut impact.
 */
export const isRootConfiguration = (path) =>
    !path.includes('/') && !path.endsWith('.md');

/**
 * Chemins changés depuis `base`, au sens de `git diff base...HEAD` : depuis la
 * base de fusion de `base` et de HEAD. Quand `base` est un ARBRE (commit sans
 * parent : la CI passe l'arbre vide), il n'y a pas de base de fusion ; le diff
 * part alors de cet arbre, comme `nx affected` (base de fusion, sinon la base
 * elle-même). Une révision invalide fait échouer, sans repli.
 */
export function changedPathsSince(base, { cwd = ROOT } = {}) {
    if (typeof base !== 'string' || base === '' || base.startsWith('-'))
        throw new Error(
            `Impact Git : base Git invalide ${JSON.stringify(base)}`
        );
    const git = (args) => execFileSync('git', args, { cwd, encoding: 'utf8' });
    const from =
        git(['cat-file', '-t', base]).trim() === 'tree'
            ? base
            : git(['merge-base', base, 'HEAD']).trim();
    return git(['diff', '--name-only', '--no-renames', '-z', from, 'HEAD'])
        .split('\0')
        .filter(Boolean);
}
