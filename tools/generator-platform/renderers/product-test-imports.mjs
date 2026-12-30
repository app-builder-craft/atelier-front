export function workspaceImportPolicy() {
    return `function localImport(path,name) {
    const origin=sourceProject(path);
    if (!origin) return;
    const {app,project,ui,shell}=origin;
    if (name.startsWith('.')) {
        if (!resolve(dirname(path),name).startsWith(resolve(root,project)+'/')) drift('Import relatif inter-projets');
    } else if (ALIAS_SCOPES.some(scope=>name.startsWith(scope))) {
        const prefix='@socle-client/'+app+'/';
        const client=ui && name.startsWith(prefix) && name.slice(prefix.length).split('/').every(part=>/^[a-zA-Z0-9_-][a-zA-Z0-9_.-]*$/.test(part));
        if (!(client || (ui && name==='@socle/'+app) || (shell && (name==='@interface/'+app || name==='@socle-coque/'+app)))) drift('Alias hors projet');
    }
}

function testingImport(path,name,origin) {
    const essais = resolve(root, origin?.project ?? '.', 'src/essais') + '/';
    const test = path.endsWith('.e2e.ts') || (origin?.ui && path.startsWith(essais));
    if (name.startsWith('@socle-testing/')) {
        if (!(origin?.ui && test && name === '@socle-testing/' + origin.app)) drift('Alias de parcours hors de son essai');
        return true;
    }
    if (origin && (name === '@playwright/test' || name === 'playwright' || name === 'playwright-core'))
        drift('Importer Playwright depuis le socle de parcours');
    if (origin && !test && (name.includes('/essais/') || (name.startsWith('.') && resolve(dirname(path),name).startsWith(essais)) || name.endsWith('.e2e') || name.endsWith('.e2e.ts')))
        drift('Import d’un essai dans la production');
    return false;
}
`;
}
