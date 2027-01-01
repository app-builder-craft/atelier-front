import { SIGNATURE_FILES } from '../core/atelier-signature.mjs';
import {
    APPS_ROOT,
    LIBS_ROOT,
    interfaceLibraryName,
    socleLibraryName,
    SOCLE_THEME_DIR,
    INTERFACE_FREE_DIR,
    INTERFACE_PAGES_DIR,
} from '../core/socle-names.mjs';
import { COMPILED_CONFIG, STYLELINT_BIN } from './library-project-targets.mjs';

import { shadowVariables } from './source-stylelint.mjs';

export function interfaceStylesCheck() {
    return `import {spawnSync} from 'node:child_process';
import {lstat,mkdir,mkdtemp,readFile,readdir,realpath,rm,writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {join,resolve,sep,basename} from 'node:path';
import {fileURLToPath} from 'node:url';

const root=resolve(import.meta.dirname,'../..');
const modules=join(root,'node_modules');
const json=async path=>JSON.parse(await readFile(path,'utf8'));

async function compiler(app,profile){
    const manifest=await json(join(root,'${APPS_ROOT}',app,'${SIGNATURE_FILES.libraries}'));
    if(manifest.schema_version!=='1.0.0'||manifest.kind!=='app-library-manifest'||manifest.platform!==profile.split('-')[0]||!Array.isArray(manifest.libraries)||manifest.libraries.some(item=>typeof item!=='string'))
        throw new Error('INTERFACE_STYLE_MANIFEST');
    const config=await json(join(root,'.postcssrc.json')).catch(error=>{
        if(error.code!=='ENOENT') throw error;
        return {};
    });
    if(!manifest.libraries.includes('tailwind') && !Object.hasOwn(config.plugins??{},'@tailwindcss/postcss'))return;
    const pkg=await json(join(root,'package.json'));
    const declared={...pkg.dependencies,...pkg.devDependencies};
    const plugin='@tailwindcss/postcss';
    const vite='@tailwindcss/vite';
    const tw='tailwindcss';

    const names=[tw,plugin,'postcss','stylelint'];
    if(profile==='react-spa' && manifest.libraries.includes('tailwind')) names.push(vite);
    const inside=async file=>{
        const actual=await realpath(file);
        if(!actual.startsWith(modules+sep)) throw new Error('INTERFACE_STYLE_EXTERNAL '+file);
        return actual;
    };
    for(const name of names){
        if(!Object.hasOwn(declared,name)) throw new Error('INTERFACE_STYLE_MISSING '+name);
        const meta=await json(await inside(join(modules,name,'package.json')));
        if(meta.name!==name || meta.version!==declared[name]) throw new Error('INTERFACE_STYLE_VERSION '+name);
    }
    if(declared[tw]!==declared[plugin])throw new Error('INTERFACE_STYLE_VERSION '+plugin);
    const entry=async name=>{
        const url=import.meta.resolve(name);
        const path=await inside(fileURLToPath(url));
        if(!path.startsWith(await inside(join(modules,name))+sep)) throw new Error('INTERFACE_STYLE_PACKAGE '+name);
        return url;
    };
    const adapter=await entry(plugin);
    if(profile==='react-spa' && manifest.libraries.includes('tailwind'))await entry(vite);
    const postcss=await entry('postcss');
    const fromPlugin=createRequire(adapter);
    for(const name of [tw,'postcss']){
        if(!((await inside(fromPlugin.resolve(name))).startsWith(await inside(join(modules,name))+sep)))
            throw new Error('INTERFACE_STYLE_EDGE '+name);
    }
    for(const file of ['theme.css','utilities.css']){
        const resolved=createRequire(join(process.cwd(),'input.css')).resolve('tailwindcss/'+file);
        if(await inside(resolved)!==await inside(join(modules,tw,file)))throw new Error('INTERFACE_STYLE_IMPORT '+file);
    }
    await inside(join(root,'${STYLELINT_BIN}'));
    return { postcss:(await import(postcss)).default,tailwind:(await import(adapter)).default };
}

// Initialisations internes de Tailwind 4.3.5. Une déclaration de page
// qui écrit la même variable dans un utilitaire reste contrôlée.
const defaults=new Map([
    ...${JSON.stringify(shadowVariables)}.map(name=>[name,'0 0 #0000']),
    ['--tw-ring-offset-color','#fff']
]);
// Tailwind 4.3.5, ast.ts (Polyfills.AtProperty), sans optimisation.
// Une autre forme reste visible, même pour le même nom et la même valeur.
function fallback(rule){
    const supports=rule.parent;
    const layer=supports?.parent;
    return rule.type==='rule' && rule.selector==='*, ::before, ::after, ::backdrop'
        && supports?.type==='atrule' && supports.name==='supports'
        && supports.params==='((-webkit-hyphens: none) and (not (margin-trim: block))) or ((-moz-orient: inline) and (not (color:rgb(from red r g b))))'
        && layer?.type==='atrule' && layer.name==='layer' && layer.params==='properties'
        && layer.parent?.type==='root';
}
function controlSheet(sheet){
    sheet.walkDecls(decl=>{
        const parent=decl.parent;
        if(decl.important)return;
        if(parent.type==='atrule' && parent.name==='property' && parent.parent?.type==='root'
            && decl.prop==='initial-value' && defaults.get(parent.params)===decl.value) decl.remove();
        else if(defaults.get(decl.prop)===decl.value && fallback(parent)) decl.remove();
    });
    return sheet.toString();
}

async function check(){
    const [app,profile,...rest]=process.argv.slice(2);
    if(!/^[a-z][a-z0-9-]*$/.test(app??'') || !['angular-pwa','react-spa'].includes(profile) || rest.length)
        throw new Error('INTERFACE_STYLE_ARGUMENT');
    const cwd=join(root,'${LIBS_ROOT}',app+'${interfaceLibraryName('')}');
    if(process.cwd()!==cwd) throw new Error('INTERFACE_STYLE_CWD');
    const tools=await compiler(app,profile);
    if(!tools){
        console.log(profile,app,'CSS source uniquement (sans Tailwind)');
        return;
    }
    const theme=await readFile(join(root,'${LIBS_ROOT}',app+'${socleLibraryName('')}','${SOCLE_THEME_DIR}/theme.tailwind.css'),'utf8');
    const tmp=join(root,'tmp');
    await mkdir(tmp,{recursive:true});
    if(!(await lstat(tmp)).isDirectory()) throw new Error('INTERFACE_STYLE_TMP');
    const scratch=await mkdtemp(join(tmp,'styles-'));
    try{
        const pages='${INTERFACE_PAGES_DIR}';
        const entries=await readdir(pages,{withFileTypes:true}).catch(error=>{
            if(error.code==='ENOENT') return [];
            throw error;
        });
        const inputs=[['${INTERFACE_FREE_DIR}','@source "./${INTERFACE_FREE_DIR}";\\n@source not "./'+pages+'";']];
        for(const item of entries){
            if(item.isSymbolicLink() || !/^[a-zA-Z0-9_.-]+$/.test(item.name)) throw new Error('INTERFACE_STYLE_PAGE '+item.name);
            const page=pages+'/'+item.name;
            inputs.push([page,'@source "./'+page+'";']);
        }
        for(const [index,[page,scan]] of inputs.entries()){
            const file=join(scratch,index+'.css');
            const input=['@import "tailwindcss/theme.css" layer(theme);',
                '@import "tailwindcss/utilities.css" layer(utilities) source(none);',scan,theme].join('\\n');
            const {root:sheet}=await tools.postcss([tools.tailwind({optimize:false})]).process(input,{
                from:join(cwd,basename(scratch)+'-'+index+'.css')
            });
            const css=controlSheet(sheet);
            if(!css.trim()) throw new Error('INTERFACE_STYLE_EMPTY '+page);
            await writeFile(file,css,{flag:'wx'});
            console.log(profile,app,page,'CSS compilé',file);
            // Stylelint écrit le rapport ET stderr. Conserver les diagnostics
            // du CLI, y compris en cas d'erreur avant création du rapport.
            const report=join(scratch,index+'.json');
            const result=spawnSync(process.execPath,[join(root,'${STYLELINT_BIN}'),'--config=${COMPILED_CONFIG}','--formatter=json','--max-warnings=0','--output-file',report,file],{cwd,stdio:['ignore','inherit','inherit']});
            if(result.error)throw result.error;
            if(result.status!==0){
                process.exitCode=result.status??1;
                return;
            }
            if(await readFile(file,'utf8')!==css) throw new Error('INTERFACE_STYLE_STALE '+page);
            const reports=JSON.parse(await readFile(report,'utf8'));
            if(reports.length!==1 || reports[0].source!==file || reports[0].ignored || reports[0].errored || reports[0].warnings.length)
                throw new Error('INTERFACE_STYLE_RESULT '+page);
        }
    }finally{
        await rm(scratch,{recursive:true,force:true});
    }
}
await check();
`;
}
