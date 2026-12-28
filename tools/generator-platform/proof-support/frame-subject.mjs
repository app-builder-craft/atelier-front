// Ce que l'application décrit de son cadre et de sa connexion, lu dans le
// produit : ses pages, ses langues, sa forme de session et le NOM de chaque
// élément essentiel, celui de son catalogue. Aucun nom n'est connu d'avance,
// aucun ne vient de la page : une page qui dit un autre mot est refusée.
import {
    assertApplicationSources,
    staleMessage,
    staleSources,
} from '../core/application-sources.mjs';
import { boundCatalog } from '../core/application-catalog.mjs';
import { canonicalOperationPath } from '../core/application-design-session.mjs';
import {
    externalFailure,
    pathExists,
    readProductFile,
} from '../core/external-application-paths.mjs';
import { sha256 } from '../core/generation-manifest.mjs';
import { parseInputJson } from '../core/input-limits.mjs';
import { compileChallenge } from '../core/session-challenge.mjs';
import {
    bindSessionProtocols,
    composedSession,
} from '../core/session-protocol.mjs';
import { signInContent } from '../core/sign-in-content.mjs';
import {
    INTERFACE_FRAME_DIR,
    INTERFACE_PAGES_DIR,
    interfaceRoot,
} from '../core/socle-names.mjs';
import { appManifestPath } from '../renderers/external-product-layout.mjs';
import { resolve } from 'node:path';

import { frameData } from './frame-data.mjs';

// Une fiche : son adresse porte une valeur. `pattern` : le chemin que le service
// autorise.
const VALUES = { uuid: '00000000-0000-4000-8000-000000000000', integer: '1' };
const sheet = (page) => ({
    ...page,
    pattern: page.path,
    path: page.path.replace(
        /:([^/]+)/g,
        (_, name) =>
            VALUES[page.parameters.find((p) => p.name === name).type] ?? 'essai'
    ),
});

function workshopPages(subject) {
    if (!subject.session) return subject;
    const { pages, signIn, landing, stages } = subject;
    const own = [signIn, landing, ...stages.map(({ page }) => page)];
    const kept = pages.filter((page) => !own.includes(page));
    const isChild = ({ access }) => access.path_from_page_id !== undefined;
    const regular = kept.filter(
        ({ path, access }) =>
            !isChild({ access }) &&
            !path.split('/').some((part) => part.startsWith(':'))
    );
    return {
        ...subject,
        open: regular.filter(({ access }) => access.mode === 'public'),
        signedIn: regular.filter(({ access }) => access.any_signed_in_user),
        children: kept.filter(isChild).map(sheet),
        sheets: kept
            .filter(
                (page) =>
                    page.path.split('/').some((part) => part.startsWith(':')) &&
                    page.access.mode !== 'public'
            )
            .map(sheet),
    };
}

// Les sources de la description, telles que l'application les a scellées. Une
// source retouchée depuis se dit ici, avec la commande qui la reprend.
async function sealedSources(productRoot, app) {
    const path = appManifestPath(app);
    if (!(await pathExists(resolve(productRoot, path))))
        externalFailure(`application inconnue : ${app}`);
    const manifest = parseInputJson(
        await readProductFile(productRoot, path),
        'manifest'
    );
    const sources = assertApplicationSources(manifest);
    const [stale] = await staleSources(sources, async (source) => {
        if (!(await pathExists(resolve(productRoot, source)))) return null;
        const bytes = await readProductFile(productRoot, source);
        return { sha256: sha256(bytes), bytes: bytes.length };
    });
    if (stale) externalFailure(staleMessage({ app, ...stale }));
    return manifest;
}

export async function frameSubject({ productRoot, app }) {
    const manifest = await sealedSources(productRoot, app);
    const read = (path) => readProductFile(productRoot, path);
    const json = async (path, label) => parseInputJson(await read(path), label);
    const designPath = manifest.design_ref.path;
    const design = await json(designPath, 'design');
    await bindSessionProtocols(design, read);
    const experience = design.experiences.find(
        ({ id }) => id === manifest.experience_id
    );
    const catalog = await json(
        await boundCatalog(manifest.sources, (path) => json(path, 'texts')),
        'texts'
    );
    const contracts = new Map();
    for (const reference of design.backend_contracts ?? [])
        contracts.set(reference.id, {
            ...reference,
            contract: await json(reference.snapshot_uri, 'contract'),
        });
    const session = composedSession(experience.session);
    const root = interfaceRoot(app);
    const folder = (id) => `${root}/${INTERFACE_PAGES_DIR}/${id}/`;
    return workshopPages(
        frameData({
            app,
            react: manifest.profile === 'react-spa',
            design,
            designPath,
            experience,
            catalog,
            contracts,
            session,
            challenge:
                session &&
                compileChallenge(
                    session,
                    design,
                    contracts,
                    canonicalOperationPath
                ),
            links: session?.challenge
                ? signInContent(design, experience.session).links
                : [],
            interfaceFolder: `${root}/src/`,
            frameFolder: `${root}/${INTERFACE_FRAME_DIR}/`,
            pagesFolder: `${root}/${INTERFACE_PAGES_DIR}/`,
            signInFolder: session && folder(session.reconnect_page_id),
            build: resolve(
                productRoot,
                'dist/apps',
                app,
                ...(manifest.profile === 'react-spa' ? [] : ['browser'])
            ),
        })
    );
}
