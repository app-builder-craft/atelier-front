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

export function shellRestrictions(layer) {
    return layer === 'coque'
        ? [
              "            'no-restricted-imports': ['error', {patterns:['@socle-client/**','@socle/**','**/*-socle/src/**']}],",
          ]
        : [];
}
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
