import assert from 'node:assert/strict';
import { unlink, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { interfaceRoot } from '../core/socle-names.mjs';
import { hash } from '../test-support/external-application-fixture.mjs';
import { pageMarkup } from './external-application-checks.mjs';
import {
    confinedNode,
    record,
    verifyPlanTrees,
} from './external-application-runtime.mjs';

const cssName = 'c9-faq.css';
const css = `.c9-faq {
    display: grid;
    grid-template-columns: minmax(0, 7fr) minmax(0, 5fr);
    gap: var(--socle-spacing-base);
    max-inline-size: 37rem;
    margin-inline: auto;
}

.c9-faq details {
    grid-column: 1 / -1;
}
`;

function replaceOne(source, mark, replacement) {
    const parts = source.split(mark);
    assert.equal(parts.length, 2, `repère unique attendu : ${mark}`);
    return parts.join(replacement);
}

function appendFaq(body, summary, answer, classAttribute) {
    const close = /^([ \t]*)<\/(?:section|main)>$/m.exec(body);
    assert.ok(close, 'conteneur de page rendu absent');
    const [, indent] = close;
    const block = [
        `    <div ${classAttribute}="c9-faq">`,
        '        <details>',
        `            ${summary}`,
        `            ${answer}`,
        '        </details>',
        '    </div>',
    ]
        .map((line) => indent + line)
        .join('\n');
    return replaceOne(body, close[0], `${block}\n${close[0]}`);
}

function atypicalFaq(profile, module, template) {
    if (profile === 'angular-pwa') {
        const title = /<h1(\s+i18n="[^"]+")>([^<]*)<\/h1>/.exec(template);
        const answer =
            /<p\s+i18n="[^"]+@@socle\.page\.pending">[^<]*<\/p>/.exec(template);
        assert.ok(
            title && answer,
            'textes localisés attendus dans la page Angular'
        );
        const templateReference = "templateUrl: './page.component.html',";
        return {
            module: replaceOne(
                module,
                templateReference,
                `${templateReference}\n    styleUrl: './${cssName}',`
            ),
            template: appendFaq(
                template,
                `<summary${title[1]}>${title[2]}</summary>`,
                answer[0],
                'class'
            ),
            css,
        };
    }

    assert.equal(profile, 'react-spa');
    const title = /<h1>(\{m\[[^\]]+\]\(\)\})<\/h1>/.exec(module);
    const answer = /<p>\{m\[['"]socle\.page\.pending['"]\]\(\)\}<\/p>/.exec(
        module
    );
    assert.ok(title && answer, 'catalogue de la page React attendu');
    return {
        module:
            `import './${cssName}';\n` +
            appendFaq(
                module,
                `<summary>${title[1]}</summary>`,
                answer[0],
                'className'
            ),
        css,
    };
}

// Les moteurs et leurs configurations sont ceux de l’interface installée.
// Ne pas relancer le graphe Nx : check-messages reconstruirait Angular
// pour extraire les traductions. Le parcours normal reste intégral.
const inspectFaq = `
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { ESLint } from 'eslint';
import stylelint from 'stylelint';

const [project, css, ...files] = process.argv.slice(1);
const cwd = resolve(project);
const eslint = new ESLint({ cwd, overrideConfigFile: resolve(cwd, 'eslint.config.mjs') });
const sources = files.map(file => resolve(file));
const results = await eslint.lintFiles(sources);
assert.deepEqual(results.map(({filePath}) => filePath).sort(), sources.sort());
for (const result of results) {
    assert.deepEqual(result.messages, [], result.filePath);
    assert.deepEqual(result.suppressedMessages, [], result.filePath);
}

const style = resolve(css);
const report = await stylelint.lint({
    cwd,
    configFile: resolve(cwd, 'stylelint.config.mjs'),
    files: [style],
});
assert.equal(report.errored, false);
assert.equal(report.results.length, 1);
const [sheet] = report.results;
assert.equal(sheet.source, style);
assert.ok(!sheet.ignored);
assert.deepEqual(sheet.warnings, []);
assert.deepEqual(sheet.parseErrors, []);
assert.deepEqual(sheet.invalidOptionWarnings, []);
process.stdout.write('FAQ_OK');
`;

export async function qualifyFaq(session, plan, cell) {
    const { root, profile, seeds, files, app_name: app } = plan;
    const page = pageMarkup(plan);
    const angular = profile === 'angular-pwa';
    const module = angular ? page.replace(/\.html$/, '.ts') : page;
    const style = join(dirname(page), cssName);
    const sources = angular ? [module, page] : [module];
    for (const path of sources) assert.ok(Object.hasOwn(seeds, path), path);
    for (const path of [...sources, style])
        assert.ok(!Object.hasOwn(files, path), path);
    const faq = atypicalFaq(profile, seeds[module], seeds[page]);
    const project = interfaceRoot(app);
    const { eslint, stylelint } = plan.installation.installed;
    assert.ok(
        eslint?.version && stylelint?.version,
        'C9 FAQ : moteurs non qualifiés'
    );
    for (const config of ['eslint.config.mjs', 'stylelint.config.mjs']) {
        const path = join(project, config);
        assert.ok(Object.hasOwn(files, path), path);
    }
    const argv = [
        '--input-type=module',
        '--eval',
        inspectFaq,
        project,
        style,
        ...sources,
    ];
    const failures = [];
    const start = performance.now();
    await verifyPlanTrees(plan);
    await writeFile(resolve(root, style), faq.css, { flag: 'wx' });
    try {
        await writeFile(resolve(root, module), faq.module);
        if (angular) await writeFile(resolve(root, page), faq.template);
        const result = confinedNode(session, root, argv);
        record(session, `C9/FAQ/${cell}/${app}`, result, {
            detail: `page=${page} sha256=${hash(JSON.stringify(faq))} eslint=${eslint.version} stylelint=${stylelint.version} elapsed_ms=${Math.round(performance.now() - start)}`,
        });
        assert.ok(result.stdout.endsWith('FAQ_OK'), 'C9 FAQ : reçu absent');
    } catch (error) {
        failures.push(error);
    } finally {
        const restored = await Promise.allSettled([
            ...sources.map((path) =>
                writeFile(resolve(root, path), seeds[path])
            ),
            unlink(resolve(root, style)),
        ]);
        for (const result of restored)
            if (result.status === 'rejected') failures.push(result.reason);
        try {
            await verifyPlanTrees(plan);
        } catch (error) {
            failures.push(error);
        }
    }
    if (failures.length === 1) throw failures[0];
    if (failures.length > 1)
        throw new AggregateError(
            failures,
            'C9 FAQ : plusieurs échecs pendant la preuve et sa restauration',
            { cause: failures[0] }
        );
    await session.save();
}
