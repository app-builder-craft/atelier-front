// Produit fictif d'un témoin du défi, rendu par le moteur de l'atelier, ses
// dépendances liées. Sert à la preuve en navigateur : aucun service réel.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { renderProductShell } from '../core/application-workspace.mjs';
import { bindSessionProtocols } from '../core/session-protocol.mjs';
import { renderApplicationWorkspace } from '../renderers/application-workspace-renderer.mjs';
import {
    TOOLS_ROOT,
    writeExternalTheme,
} from './external-application-fixture.mjs';
import {
    prepareAppCatalogs,
    writeExternalTexts,
} from './message-catalog-fixture.mjs';
import { linkDependencies } from './native-product.mjs';
import { addOwnPages, REPORT } from './own-pages.mjs';
import { challengeFixture } from './session-challenge-fixture.mjs';
import { importedWitness } from './session-challenge-openapi.mjs';
import { bytesOf } from './session-fixture-contract.mjs';

export const CHALLENGE_APP = 'app';

// Une page écrite par l'application lève une erreur au rendu, à la demande :
// `#faute` dans l'adresse.
function faultyPage(profile, id) {
    const folder = `libs/${CHALLENGE_APP}-interface/src/pages/${id}`;
    const edits =
        profile === 'react-spa'
            ? {
                  'page.tsx': [
                      [/^/, "import { useLocation } from 'react-router';\n"],
                      [
                          'export function Page() {',
                          `export function Page() {
    if (useLocation().hash === '#faute') throw new Error('faute');`,
                      ],
                  ],
              }
            : {
                  'page.component.ts': [
                      [', Component }', `, Component, inject }`],
                      [
                          /(?=\n@Component)/,
                          "import { Router } from '@angular/router';\n",
                      ],
                      [
                          'export class PageComponent {}',
                          `export class PageComponent {
    private readonly router = inject(Router);
    protected fault(): string {
        if (this.router.url.endsWith('#faute')) throw new Error('faute');
        return '';
    }
}`,
                      ],
                  ],
                  'page.component.html': [
                      ['</section>', '{{ fault() }}</section>'],
                  ],
              };
    return Object.entries(edits).map(([name, changes]) => [
        `${folder}/${name}`,
        (text) =>
            changes.reduce((value, [from, to]) => {
                const next = value.replace(from, to);
                if (next === value) throw new Error('CHALLENGE_FAULT ' + name);
                return next;
            }, text),
    ]);
}

// `imported` : le contrat vient de l'export OpenAPI du témoin.
export async function createChallengeProduct(root, profile, options) {
    const fixture = options.imported
        ? importedWitness(challengeFixture(options))
        : challengeFixture(options);
    const { design, contract, source, protocol } = fixture;
    // Un témoin porte aussi des pages que l'application possède seule.
    fixture.own = options.shape === 'account';
    if (fixture.own) addOwnPages(design);
    const domain = design.backend_contracts[0].id.replace(/-api$/, '');
    const write = async (path, content) => {
        await mkdir(dirname(join(root, path)), { recursive: true });
        await writeFile(join(root, path), content, { flag: 'wx' });
    };
    const manifest = JSON.parse(
        await readFile(join(TOOLS_ROOT, 'package.json'), 'utf8')
    );
    const packages = Object.fromEntries(
        ['dependencies', 'devDependencies'].flatMap((group) =>
            Object.entries(manifest[group] ?? {}).map(([name, version]) => [
                name,
                { group, version },
            ])
        )
    );
    const workspace = await renderApplicationWorkspace({
        profiles: [profile],
        packages,
        packageManager: manifest.packageManager,
        engines: manifest.engines,
        githubRepository: 'fixture-laboratory/native-boundaries',
        reviewOwner: 'fixture-reviewer',
    });
    for (const [path, content] of Object.entries(workspace))
        await write(path, content);
    await write('bun.lock', await readFile(join(TOOLS_ROOT, 'bun.lock')));
    const designPath = 'descriptions/design.json';
    design.sources[0].snapshot_uri = 'descriptions/brief.md';
    design.backend_contracts[0].snapshot_uri = 'descriptions/backend.json';
    contract.sources[0].snapshot_uri = 'descriptions/source.json';
    design.experiences[0].session.protocol_ref.snapshot_uri =
        'descriptions/session.json';
    await write('descriptions/brief.md', 'Synthetic');
    await write('descriptions/source.json', bytesOf(source));
    await write('descriptions/backend.json', bytesOf(contract));
    await write('descriptions/session.json', bytesOf(protocol));
    await write(designPath, bytesOf(design));
    // Les textes de la connexion par code se lisent avec le protocole.
    await bindSessionProtocols(design, async () => bytesOf(protocol));
    await writeExternalTexts(root, design, domain);
    await writeExternalTheme(root, design, domain);
    await prepareAppCatalogs(root, design, [CHALLENGE_APP]);
    const { files, seeds } = await renderProductShell({
        productRoot: root,
        toolsRoot: TOOLS_ROOT,
        appName: CHALLENGE_APP,
        profile,
        designPath,
        experienceId: design.experiences[0].id,
        prefix: 'ns',
    });
    for (const [path, content] of Object.entries({ ...files, ...seeds }))
        await write(path, content);
    if (fixture.own)
        for (const [path, edit] of faultyPage(profile, REPORT)) {
            const file = join(root, path);
            await writeFile(file, edit(await readFile(file, 'utf8')));
        }
    await linkDependencies(root);
    return {
        fixture,
        build: join(
            root,
            'dist/apps',
            CHALLENGE_APP,
            ...(profile === 'angular-pwa' ? ['browser'] : [])
        ),
    };
}
