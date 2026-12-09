// Lot 2, étape D, commit 12 : pièces de la composition React extérieure liées
// à sa table `api` (`externalCompositionApi`, source unique des membres
// publiés, G-A1) : assertion de type générée (G-A5), racine `absentText` et
// contrat des permissions. Sœur de `angular-page-composition-api.mjs`, dont
// elle reprend les DONNÉES (table, genres, liaisons d'absence) telles quelles.
import {
    ABSENT_TEXT_ROOT,
    absentTextBindings,
    nodeMembers,
} from './angular-page-composition-api.mjs';
import { camelCase } from './shared.mjs';

function fail(message) {
    throw new Error(`react page composition api: ${message}`);
}

export const PERMISSION_CONTRACT = `
export interface PageActionPermissionPort {
    has(permission: string): boolean;
}

// Port des permissions, fourni par la coque autour des pages qui en exigent ;
// absent, la composition refuse de se construire.
export const PageActionPermissionContext = createContext<PageActionPermissionPort | null>(null);

export class PageActionPermissionDeniedError extends Error {
    readonly code = 'permission_denied';
    readonly missingPermissions: readonly string[];

    constructor(missingPermissions: readonly string[]) {
        super(\`Missing required permissions: \${missingPermissions.join(', ')}\`);
        this.name = 'PageActionPermissionDeniedError';
        this.missingPermissions = Object.freeze([...missingPermissions]);
    }
}

function usePageActionPermissions(): PageActionPermissionPort {
    const port = useContext(PageActionPermissionContext);
    if (!port) throw new Error('PAGE_ACTION_PERMISSION_PORT');
    return port;
}
`;

// Racine `absentText` (X5 C5, B+) : un littéral inerte par liaison du plan.
export function reactAbsentTextRoot(api, plan) {
    const values = new Map(
        absentTextBindings(plan).map((binding) => [
            camelCase(binding.id),
            binding.absent_text,
        ])
    );
    const members = nodeMembers(api, ABSENT_TEXT_ROOT).map(
        ({ member, kind }) => {
            if (kind !== 'constant' || !values.has(member))
                fail(`absent text ${member} has no plan binding`);
            return `            ${member}: ${JSON.stringify(values.get(member))},`;
        }
    );
    return `        ${ABSENT_TEXT_ROOT}: Object.freeze({
${members.join('\n')}
        }),`;
}

// G-A5 : la composition satisfait exactement la table, genre par genre. Une
// valeur (genre `signal` ou `constant`) est une Donnée, jamais une fonction ;
// une commande prend une Donnée et rend une `Promise` de Donnée.
export function renderReactCompositionApiAssertion(api, json = false) {
    const roots = [...new Set(api.map((entry) => entry.path.split('.')[0]))];
    const union = (values) =>
        values.length === 0
            ? 'never'
            : values.map((value) => JSON.stringify(value)).join(' | ');
    const access = (path) =>
        `PageComposition${path
            .split('.')
            .map((part) => `[${JSON.stringify(part)}]`)
            .join('')}`;
    const check = {
        signal: 'IsData',
        constant: 'IsData',
        command: 'IsCommand',
    };
    const assertions = [
        `PageCompositionExact<keyof PageComposition, ${union(roots)}>`,
        ...roots
            .filter((root) =>
                api.some((entry) => entry.path.startsWith(`${root}.`))
            )
            .map(
                (root) =>
                    `PageCompositionExact<keyof ${access(root)}, ${union(
                        nodeMembers(api, root).map(({ member }) => member)
                    )}>`
            ),
        ...api.map((entry) => `${check[entry.kind]}<${access(entry.path)}>`),
    ];
    return `import type { PageComposition } from './page-composition';

export const PAGE_COMPOSITION_API = ${JSON.stringify(api)} as const;

type PageDataPrimitive = null | undefined | void | boolean | number | string;${
        json
            ? `
type PageJsonData = null | boolean | number | string | readonly PageJsonData[] | { readonly [key: string]: PageJsonData };`
            : ''
    }
type IsData<T, Seen = never> = [T] extends [PageDataPrimitive]
    ? true
    : ${json ? '[T] extends [PageJsonData | undefined]\n      ? true\n      : ' : ''}[T] extends [Seen]
      ? true
      : T extends PageDataPrimitive
        ? true
        : T extends (...args: never[]) => unknown
          ? false
          : T extends readonly (infer Item)[]
            ? IsData<Item, Seen | T>
            : T extends object
              ? false extends { [Key in keyof T]-?: Key extends string ? IsData<T[Key], Seen | T> : false }[keyof T]
                  ? false
                  : true
              : false;
type IsCommand<T> = T extends (input: infer Input) => Promise<infer Output>
    ? [IsData<Input>, IsData<Output>] extends [true, true]
        ? true
        : false
    : false;
type PageCompositionExact<Left, Right> = [Left] extends [Right]
    ? [Right] extends [Left]
        ? true
        : false
    : false;
type PageCompositionAssert<T extends true> = T;

export type PageCompositionApiProof = [
${assertions.map((assertion) => `    PageCompositionAssert<${assertion}>,`).join('\n')}
];
`;
}
