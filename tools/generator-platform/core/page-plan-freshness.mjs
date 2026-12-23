import { compileOwnedPagePlan } from './external-page-plan.mjs';
import { sessionApplication } from './external-action-request.mjs';
import {
    ownedAppFile,
    PAGE_PLAN_TOOL,
    publishingTool,
    sessionIndexPath,
} from './external-publication-paths.mjs';
import { parseInputJson } from './input-limits.mjs';
import { stableStringify } from './generation-manifest.mjs';

export const PAGE_PLANS_PREFIX = 'PLANS_DE_PAGE:';
const PLAN = /\/pages\/(page_[a-f0-9]{16})\/plan\/page-execution-plan\.json$/;

// Un plan cite l'empreinte du contrat de sa page et celle de la session : elles
// changent à chaque évolution de la conception, sans rien changer à la page. La
// composition n'emploie ni l'une ni l'autre.
function behaviour(document) {
    const { source, session, ...plan } = parseInputJson(document, 'page plan');
    const { sha256: _page, ...page } = source.page_contract;
    const { configuration_sha256: _session, ...effects } = session ?? {};
    void _page;
    void _session;
    return stableStringify({ ...plan, page_contract: page, session: effects });
}

// Après une mise à jour, chaque plan publié est recompilé depuis l'état
// courant : même travail, rien à republier ; autre travail, ou un plan qui ne
// se compile plus, à republier avec sa composition.
async function appPagePlans(productRoot, appName) {
    const app = await sessionApplication(productRoot, appName, 'page plans');
    const pages = [];
    for (const { path } of app.manifest.generated_files) {
        const pageId = PLAN.exec(path)?.[1];
        if (!pageId || publishingTool(app.manifest, path) !== PAGE_PLAN_TOOL)
            continue;
        const published = await ownedAppFile(app, path);
        let reason = 'the page changed';
        try {
            const { files } = await compileOwnedPagePlan(app, appName, pageId);
            if (behaviour(Buffer.from(files[path])) === behaviour(published))
                reason = null;
        } catch (error) {
            reason = error.message.replace(/^external application: /, '');
        }
        pages.push({
            page_id: pageId,
            republish: reason !== null,
            ...(reason === null ? {} : { reason }),
        });
    }
    return pages;
}

// La mise à jour est déjà faite : une lecture impossible se dit, sans l'annuler.
export async function pagePlanReport(productRoot, apps) {
    const report = {};
    try {
        for (const { app_name, product } of apps)
            if (Object.hasOwn(product, sessionIndexPath(app_name)))
                report[app_name] = await appPagePlans(productRoot, app_name);
        return report;
    } catch {
        return null;
    }
}

// Une ligne pour la personne : quoi republier, ou que ce n'est pas nécessaire.
export function pagePlanLines(report) {
    if (report === null) return [`${PAGE_PLANS_PREFIX} NON VÉRIFIÉS`];
    const entries = Object.entries(report).flatMap(([app, pages]) =>
        pages.map((page) => ({ app, ...page }))
    );
    if (!entries.length) return [];
    const stale = entries.filter(({ republish }) => republish);
    if (!stale.length)
        return [
            `${PAGE_PLANS_PREFIX} RIEN À REPUBLIER (${entries.length} plan(s) publié(s), même travail)`,
        ];
    return stale.map(
        ({ app, page_id, reason }) =>
            `${PAGE_PLANS_PREFIX} À REPUBLIER ${app} ${page_id} (${reason}) ; compile:page-execution-plan puis generate:page-composition`
    );
}
