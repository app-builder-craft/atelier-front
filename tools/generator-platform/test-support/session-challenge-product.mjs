// Produit fictif d'un témoin du défi, rendu par le moteur de l'atelier, ses
// dépendances liées. Sert à la preuve en navigateur : aucun service réel.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { renderProductShell } from '../core/application-workspace.mjs';
import { bindSessionProtocols } from '../core/session-protocol.mjs';
import { renderApplicationWorkspace } from '../renderers/application-workspace-renderer.mjs';
import {
    TOOLS_ROOT,
    writeExternalDesign,
    writeExternalTheme,
} from './external-application-fixture.mjs';
import {
    prepareAppCatalogs,
    writeExternalTexts,
} from './message-catalog-fixture.mjs';
import { linkDependencies } from './native-product.mjs';
import { addOwnPages, childPages, NESTED_PAGES, REPORT } from './own-pages.mjs';
import { challengeFixture } from './session-challenge-fixture.mjs';
import { importedWitness } from './session-challenge-openapi.mjs';
import { bytesOf } from './session-fixture-contract.mjs';

export const CHALLENGE_APP = 'app';

// Ce que l'application écrit peut lever une erreur : ici une page au rendu
// (`#faute` dans l'adresse) et le cadre à sa création (`#cadre`).
const REACT_HASH = [/^/, "import { useLocation } from 'react-router';\n"];
const FAULTS = {
    'react-spa': {
        [`pages/${REPORT}/page.tsx`]: [
            REACT_HASH,
            [
                'export function Page() {',
                `export function Page() {
    if (useLocation().hash === '#faute') throw new Error('faute');`,
            ],
        ],
        'cadre/cadre.tsx': [
            REACT_HASH,
            [
                'const frame = useFrame();',
                `const frame = useFrame();
    if (useLocation().hash === '#cadre') throw new Error('faute');`,
            ],
        ],
    },
    'angular-pwa': {
        [`pages/${REPORT}/page.component.ts`]: [
            [', Component }', ', Component, inject }'],
            [/(?=\n@Component)/, "import { Router } from '@angular/router';\n"],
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
        [`pages/${REPORT}/page.component.html`]: [
            ['</section>', '{{ fault() }}</section>'],
        ],
        'cadre/cadre.component.ts': [
            ['{ NgTemplateOutlet }', '{ Location, NgTemplateOutlet }'],
            [
                'export class CadreComponent {',
                `export class CadreComponent {
    constructor() {
        if (inject(Location).path(true).endsWith('#cadre'))
            throw new Error('faute');
    }`,
            ],
        ],
    },
};
async function writeFaults(root, profile) {
    for (const [name, changes] of Object.entries(FAULTS[profile])) {
        const path = join(root, `libs/${CHALLENGE_APP}-interface/src`, name);
        let text = await readFile(path, 'utf8');
        for (const [from, to] of changes) {
            const next = text.replace(from, to);
            if (next === text) throw new Error('CHALLENGE_FAULT ' + name);
            text = next;
        }
        await writeFile(path, text);
    }
}

const writer = (root) => async (path, content) => {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), content, { flag: 'wx' });
};
async function writeWorkspace(write, profile) {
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
}

// Une application sans session : le cadre n'y porte que l'apparence et la
// langue.
export async function createPlainProduct(root, profile) {
    const write = writer(root);
    await writeWorkspace(write, profile);
    const { design, designPath, experienceId } =
        await writeExternalDesign(root);
    await prepareAppCatalogs(root, design, [CHALLENGE_APP]);
    const { files, seeds } = await renderProductShell({
        ...{ productRoot: root, toolsRoot: TOOLS_ROOT, prefix: 'ns' },
        ...{ appName: CHALLENGE_APP, profile, designPath, experienceId },
    });
    for (const [path, content] of Object.entries({ ...files, ...seeds }))
        await write(path, content);
    await linkDependencies(root);
    return { productRoot: root, app: CHALLENGE_APP };
}

// `imported` : le contrat vient de l'export OpenAPI du témoin.
export async function createChallengeProduct(root, profile, options) {
    const fixture = options.imported
        ? importedWitness(challengeFixture(options))
        : challengeFixture(options);
    const { design, contract, source, protocol } = fixture;
    // Un témoin porte aussi des pages que l'application possède seule.
    const own = options.shape === 'account';
    if (own) {
        const { landing_page_id } = design.experiences[0].session;
        addOwnPages(design, [...NESTED_PAGES, ...childPages(landing_page_id)]);
    }
    const domain = design.backend_contracts[0].id.replace(/-api$/, '');
    const write = writer(root);
    await writeWorkspace(write, profile);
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
    if (own) await writeFaults(root, profile);
    await linkDependencies(root);
    return { fixture, productRoot: root, app: CHALLENGE_APP };
}
