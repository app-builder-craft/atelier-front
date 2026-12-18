import { boundCatalog, catalogPath } from '../core/application-catalog.mjs';
import { SIGNATURE_FILES } from '../core/atelier-signature.mjs';

function messageDrifts(arb, catalog) {
    const seen = new Set();
    const issues = [];
    for (const [id, raw] of Object.entries(arb)) {
        if (id.startsWith('@')) continue;
        seen.add(id);
        const expected = catalog.messages[id];
        if (!expected) issues.push('MESSAGE_CODE_MISSING ' + id);
        else if (
            typeof raw !== 'string' ||
            raw.trim().replace(/\{\$([A-Z0-9_]+)\}/g, '{$1}') !==
                expected.source
        )
            issues.push('MESSAGE_CODE_STALE ' + id);
    }
    for (const [id, message] of Object.entries(catalog.messages))
        if (message.origin === 'code' && !seen.has(id))
            issues.push('MESSAGE_CODE_REMOVED ' + id);
    return issues.sort();
}

export function messagesCheck() {
    return `import { execFile } from 'node:child_process';
import { lstat, mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

${messageDrifts.toString()}
${catalogPath.toString()}
${boundCatalog.toString()}
export { messageDrifts, catalogPath, boundCatalog };

async function check(app) {
    const root = fileURLToPath(new URL('../../', import.meta.url));
    const readJson = async (path) => JSON.parse(await readFile(join(root, path), 'utf8'));
    if (!/^[a-z][a-z0-9-]*$/.test(app ?? '')) throw new Error('MESSAGE_CHECK_APP');
    const manifest = await readJson('apps/' + app + '/${SIGNATURE_FILES.appManifest}');
    const design = await readJson(manifest.design_ref.path);
    const bound = await boundCatalog(manifest.sources, readJson);
    const catalog = await readJson(catalogPath(design.texts.catalog_uri, app, bound));
    const tmp = join(root, 'tmp');
    await mkdir(tmp, { recursive: true });
    if (!(await lstat(tmp)).isDirectory()) throw new Error('MESSAGE_CHECK_TMP');
    const scratch = await mkdtemp(join(tmp, 'messages-'));
    try {
        await promisify(execFile)(process.execPath, [
            join(root, 'node_modules/nx/dist/bin/nx.js'), 'run', app + ':extract-i18n',
            '--skip-nx-cache', '--outputPath=' + relative(root, scratch),
        ], { cwd: root, env: { ...process.env, NX_DAEMON: 'false' }, maxBuffer: 8 * 1024 * 1024 });
        const arb = await readJson(relative(root, join(scratch, 'messages.arb')));
        const issues = messageDrifts(arb, catalog);
        if (issues.length) throw new Error(issues.join('\\n'));
    } finally {
        await rm(scratch, { recursive: true, force: true });
    }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
    const [flag, app, ...other] = process.argv.slice(2);
    if (flag !== '--app' || other.length) {
        console.error('MESSAGE_CHECK_USAGE --app <application>');
        process.exitCode = 64;
    } else {
        try {
            await check(app);
        } catch (error) {
            console.error(error.stderr || error.message);
            process.exitCode = 1;
        }
    }
}
`;
}
