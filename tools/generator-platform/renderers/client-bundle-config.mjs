import { importRestrictions } from './product-import-policy.mjs';
import { posix } from 'node:path';
import {
    ROOT_PATH_ALIASES,
    socleCoqueAlias,
    socleClientPattern,
    socleRoot,
    interfaceRoot,
    coqueRoot,
    SOCLE_COQUE_ENTRY,
    SOCLE_CLIENT_DIR,
} from '../core/socle-names.mjs';

export function localPaths(appName, ui) {
    const up = posix.relative(
        ui ? interfaceRoot(appName) : coqueRoot(appName),
        '.'
    );
    const paths = {};
    for (const [alias, targets] of Object.entries(ROOT_PATH_ALIASES))
        paths[alias] = targets.map((target) => posix.join(up, target));
    paths[ui ? socleClientPattern(appName) : socleCoqueAlias(appName)] = [
        posix.join(
            up,
            socleRoot(appName),
            ui ? SOCLE_CLIENT_DIR + '/*' : SOCLE_COQUE_ENTRY
        ),
    ];
    return paths;
}
export function bindInterface(files, appName) {
    const config = JSON.parse(files['tsconfig.json']);
    config.compilerOptions.paths = localPaths(appName, true);
    files['tsconfig.json'] = JSON.stringify(config, null, 2) + '\n';
}

const shellPatterns = (appName) =>
    `patterns:['@socle-client/**','@socle/${appName}']`;
export function shellRestrictions(layer, appName) {
    return layer === 'coque'
        ? [
              `            'no-restricted-imports': ['error', {${shellPatterns(appName)}}],`,
          ]
        : [];
}
// Interface libre (ADR 0118) : Angular charge un composant différé (`@defer`)
// depuis un import statique, qu'il rend dynamique. Un seul fichier de la coque
// l'écrit, pour le seul composant du cadre.
export const deferredFrameRestriction = (appName, pages) =>
    `'no-restricted-imports': ['error', {${shellPatterns(appName)}, paths: [{ name: '${pages}', allowImportNames: ['CadreComponent'], message: 'La coque ne diffère que le cadre.' }] }]`;
// Un build de preuve seulement. Le manifeste ordinaire ne connaît pas les
// modules regroupés dans un chunk. Aucun chemin local ne sort de la collecte.
export const viteEvidencePlugin = `{
 name:'client-bundle-proof',
 apply:'build',
 generateBundle(_options,bundle){
  const chunks:Record<string,string[]>={};
  for(const chunk of Object.values(bundle)){
   if(chunk.type!=='chunk')continue;
   chunks[chunk.fileName]=Object.keys(chunk.modules).map(id=>id.replaceAll('\\\\','/')).filter(id=>id.includes('/src/client/')).map(id=>id.split('/src/client/').at(-1)!).sort();
  }
  this.emitFile({type:'asset',fileName:'.vite/modules.json',source:JSON.stringify(chunks)});
 }
}`;

// no-restricted-imports ne voit pas import(), ni typeof import().
// Le contrôle reste attaché au projet auteur, même dans le programme commun.
export function importSyntaxRules(layer, appName) {
    if (layer === 'socle') return [];
    const ui = layer === 'interface';
    const client = String.raw`^@socle-client\x2f`;
    const allowed = String.raw`${appName}\x2f[a-zA-Z0-9_-][a-zA-Z0-9_.-]*(?:\x2f[a-zA-Z0-9_-][a-zA-Z0-9_.-]*)*$`;
    const blocked = ui ? client + '(?!' + allowed + ')' : client;
    const dynamic =
        blocked +
        (ui ? String.raw`|^@socle-coque\x2f` : String.raw`|^@socle\x2f`) +
        String.raw`|-socle[\x2f\x5c]src`;
    const rules = [
        ':matches(ImportDeclaration,ExportNamedDeclaration,ExportAllDeclaration)[source.value=/' +
            blocked +
            '/]',
        ':matches(ImportExpression,TSImportType,TSExternalModuleReference,CallExpression[callee.name="require"]) Literal[value=/' +
            dynamic +
            '/]',
        'ImportExpression > TemplateLiteral > TemplateElement[value.cooked=/' +
            dynamic +
            '/]',
    ].map((selector) => ({
        selector,
        message: 'Importer le module public autorisé pour ce projet.',
    }));
    return [...rules, ...importRestrictions(layer, 'dynamic')];
}

export function importSyntax(layer, appName) {
    const rules = importSyntaxRules(layer, appName);
    return rules.length ? '...' + JSON.stringify(rules) + ', ' : '';
}
