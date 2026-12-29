import {
    prepareAppCatalogs,
    writeExternalTexts,
} from './message-catalog-fixture.mjs';
import { bindSessionProtocols } from '../core/session-protocol.mjs';
import { externalizeSession } from './session-protocol-fixture.mjs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { escapeRegExp, INTERNAL } from '../core/atelier-signature.mjs';
import {
    createApplicationSessionFixture,
    SESSION_FIXTURE_DOMAINS,
} from './application-session-fixture.mjs';
import {
    externalDesign,
    writeExternalTheme,
    hash,
    TOOLS_ROOT,
} from './external-application-fixture.mjs';
import { sessionCatalogueDefinition } from './session-catalogue-query.mjs';

export { SESSION_FIXTURE_DOMAINS };

const json = (value) => `${JSON.stringify(value, null, 2)}\n`;

// Toute mention d'un module de la portée interne de l'atelier comme
// spécificateur : `from`, import nu, `import()` dynamique ou `require`. Le
// produit ne dépend d'aucun paquet de l'atelier.
export const INTERNAL_MODULE_SPECIFIER = new RegExp(
    `['"\`]${escapeRegExp(INTERNAL.scope)}/`
);

// Copies only the declared input closure of a fictitious session design into
// an owned product, under descriptions/. Generated models, page contracts and
// execution plans of the in-memory fixture are deliberately left out: the shell
// must produce its own outputs from the product inputs alone.
// `edit` (facultatif) modifie le contrat et la conception AVANT leur empreinte ;
// absent, les octets sont ceux d'avant (X5 C5).
export async function writeExternalSessionDesign(
    root,
    domain,
    edit,
    { logos = false, challenge } = {}
) {
    const data = await createApplicationSessionFixture({ domain });
    try {
        const base = `descriptions/session-${domain}`;
        const paths = {
            source: `${base}/declared.json`,
            contract: `${base}/backend.json`,
            brief: `${base}/brief.md`,
            design: `${base}/application-design.json`,
        };
        const sourceUri = `fixtures/${domain}.declared.json`;
        const briefUri = `fixtures/${domain}.brief.md`;
        const sourceBytes = challenge
            ? json(challenge.source)
            : await readFile(join(data.root, sourceUri));
        const briefBytes = await readFile(join(data.root, briefUri));
        const contract = structuredClone(challenge?.contract ?? data.contract);
        for (const source of contract.sources)
            if (source.snapshot_uri === sourceUri || challenge)
                Object.assign(source, {
                    snapshot_uri: paths.source,
                    sha256: hash(sourceBytes),
                });
        const design = structuredClone(challenge?.design ?? data.design);
        const session = design.experiences[0].session;
        const extraOperations = [];
        if (challenge) session.protected_operations = extraOperations;
        edit?.({ contract, design });
        if (challenge) delete session.protected_operations;
        const contractBytes = json(contract);
        Object.assign(design.sources[0], {
            snapshot_uri: paths.brief,
            sha256: hash(briefBytes),
        });
        design.backend_contracts[0] = {
            ...design.backend_contracts[0],
            snapshot_uri: paths.contract,
            sha256: hash(contractBytes),
        };
        externalDesign(design, domain);
        if (challenge) {
            const configuration = design.experiences[0].session;
            configuration.protocol_ref.snapshot_uri = `${base}/session.protocol.json`;
            await bindSessionProtocols(design, async () =>
                Buffer.from(json(challenge.protocol))
            );
        }
        await writeExternalTexts(root, design, domain);
        const textPaths = [
            design.texts.catalog_uri,
            design.texts.glossary_uri,
        ].filter(Boolean);
        const themePaths = await writeExternalTheme(root, design, domain);
        if (logos) {
            design.theme.logo = {};
            for (const mode of ['light', 'dark']) {
                const path = join(
                    dirname(design.theme.resolver_uri),
                    mode + '.svg'
                );
                design.theme.logo[mode + '_uri'] = path;
                const svg = await readFile(
                    new URL('./themes/logo/logo.svg', import.meta.url),
                    'utf8'
                );
                await writeFile(
                    join(root, path),
                    svg.replace('<circle', '<circle id="' + mode + '"'),
                    { flag: 'wx' }
                );
                themePaths.push(path);
            }
        }
        const protocolPath = `${base}/session.protocol.json`;
        const protocol = challenge
            ? {
                  path: protocolPath,
                  document: structuredClone(challenge.protocol),
              }
            : externalizeSession(design, protocolPath);
        if (challenge) {
            const configuration = design.experiences[0].session;
            configuration.protocol_ref.snapshot_uri = protocolPath;
            protocol.document.protected_operations.push(...extraOperations);
        }
        const files = [
            [protocol.path, json(protocol.document)],
            [paths.source, sourceBytes],
            [paths.brief, briefBytes],
            [paths.contract, contractBytes],
            [paths.design, json(design)],
        ];
        for (const [path, bytes] of files) {
            await mkdir(dirname(join(root, path)), { recursive: true });
            await writeFile(join(root, path), bytes, { flag: 'wx' });
        }
        const experience = design.experiences[0];
        const page = (id) => design.pages.find((entry) => entry.id === id);
        return {
            domain,
            root,
            design,
            designPath: paths.design,
            inputPaths: [
                ...files.map(([path]) => path),
                ...textPaths,
                ...themePaths,
            ].sort(),
            experienceId: experience.id,
            entryPage: page(experience.entry_page_id),
            landingPage: page(experience.session.landing_page_id),
            reconnectPage: page(experience.session.reconnect_page_id),
            serviceUrls: contract.services.flatMap((service) =>
                service.base_urls.map((entry) => entry.url)
            ),
        };
    } finally {
        await rm(data.root, { recursive: true, force: true });
    }
}

export function sessionShellOptions(input, profile = 'angular-pwa') {
    return {
        workspaceRoot: TOOLS_ROOT,
        targetRoot: input.root,
        designPath: input.designPath,
        experienceId: input.experienceId,
        appName: `session-${input.domain}`,
        profile,
    };
}

// X0 publie les deux coques dans le même produit, chacune avec son catalogue.
export async function prepareSessionShells(input) {
    const angular = sessionShellOptions(input);
    const react = {
        ...sessionShellOptions(input, 'react-spa'),
        appName: `${angular.appName}-react`,
    };
    await prepareAppCatalogs(input.root, input.design, [
        angular.appName,
        react.appName,
    ]);
    return { angular, react };
}

export function createAppArguments(options) {
    return [
        '--target-root',
        options.targetRoot,
        '--design',
        options.designPath,
        '--experience',
        options.experienceId,
        '--app',
        options.appName,
        '--profile',
        options.profile,
    ];
}

// X2 : définitions action-request 2.1 du domaine fictif, écrites dans le produit
// sous descriptions/ et liées au contrat backend du produit lui-même (chemin et
// empreinte). Aucune donnée réelle : mêmes définitions que la fixture atelier.
export async function writeExternalActionDefinitions(root, domain) {
    const data = await createApplicationSessionFixture({ domain });
    try {
        const base = `descriptions/session-${domain}`;
        const contractPath = `${base}/backend.json`;
        const contractBytes = await readFile(join(root, contractPath));
        const definitions = {};
        for (const [id, { definition }] of data.actions) {
            const local = structuredClone(definition);
            local.backend_contract = {
                ...local.backend_contract,
                uri: contractPath,
                sha256: hash(contractBytes),
            };
            const path = `${base}/actions/${id}.json`;
            await mkdir(dirname(join(root, path)), { recursive: true });
            await writeFile(join(root, path), json(local), { flag: 'wx' });
            definitions[id] = path;
        }
        return { definitions, enter: definitions[`${domain}-enter`] };
    } finally {
        await rm(data.root, { recursive: true, force: true });
    }
}

// X5 C3a : définition de la lecture « catalogue » (profil extérieur), écrite
// dans le produit avec la référence du contrat que porte le produit.
export async function writeExternalQueryDefinition(root, domain, edit) {
    const base = `descriptions/session-${domain}`;
    const contractPath = `${base}/backend.json`;
    const contractBytes = await readFile(join(root, contractPath));
    const contract = JSON.parse(contractBytes.toString('utf8'));
    const definition = await sessionCatalogueDefinition({
        domain,
        backendReference: {
            uri: contractPath,
            id: contract.contract.id,
            version: contract.contract.version,
            sha256: hash(contractBytes),
        },
    });
    edit?.(definition);
    const path = `${base}/queries/${domain}-catalogue.json`;
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), json(definition));
    return path;
}
