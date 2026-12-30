// Lot 2, étape C : modules PURS rendus d'une commande étendue (requête,
// validation, décodeur), transpilés en modules ES dans un dossier temporaire
// et chargés sans Angular. Les sources Angular (`*.source.ts`, `*.facade.ts`,
// `src/index.ts`) ne sont pas chargées : la spec de pile les éprouve.
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

import ts from 'typescript';

import { renderAngularActionRequestV2 } from '../renderers/angular-action-request-v2-renderer.mjs';
import { pascalCase } from '../renderers/shared.mjs';

const ANGULAR_FILES = /\.(source|facade)\.ts$|^src\/index\.ts$/;

// Rendu d'une commande, transpilé en modules ES dans un dossier temporaire ;
// rend ses modules sans Angular (requête, validation, décodeur).
export async function loadRenderedCommand(t, model, options = {}) {
    const [action] = model.actions;
    const rendered = renderAngularActionRequestV2(
        model,
        {
            services: {
                [action.transport.service_id]: {
                    module: '@fixture/session',
                    token: 'FIXTURE_SERVICE',
                },
            },
        },
        { deferServiceAddress: true, ...options }
    );
    const root = await mkdtemp(join(tmpdir(), 'command-render-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    for (const [path, content] of Object.entries(rendered.files)) {
        if (!path.endsWith('.ts') || ANGULAR_FILES.test(path)) continue;
        const { outputText } = ts.transpileModule(content, {
            compilerOptions: {
                module: ts.ModuleKind.ESNext,
                target: ts.ScriptTarget.ES2022,
            },
            reportDiagnostics: false,
        });
        const target = join(root, path.replace(/\.ts$/, '.mjs'));
        await mkdir(dirname(target), { recursive: true });
        await writeFile(
            target,
            outputText.replace(/from '(\.\/[^']+)'/g, "from '$1.mjs'")
        );
    }
    const load = (path) =>
        import(pathToFileURL(join(root, `${path}.mjs`)).href);
    return {
        base: pascalCase(action.id),
        model,
        action,
        request: await load(`src/${action.id}.request`),
        validation: await load('src/validation'),
        decoder: await load(`src/${action.id}.decoder`),
    };
}
