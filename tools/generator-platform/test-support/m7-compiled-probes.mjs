// D5 : banc de l’atelier uniquement. Observer les octets avant et après
// le vrai CLI dans une copie jetable du support, jamais dans le produit.
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import postcss from 'postcss';

import { SIGNATURE_FILES } from '../core/atelier-signature.mjs';
import {
    interfaceRoot,
    socleRoot,
    SOCLE_THEME_DIR,
} from '../core/socle-names.mjs';
import { interfaceStylesCheck } from '../renderers/product-interface-styles.mjs';
import { renderCompiledStylelint } from '../renderers/source-stylelint.mjs';
import { renderThemeTailwind } from '../renderers/theme-tailwind-renderer.mjs';
import { fixtureParent } from './external-application-fixture.mjs';
import { linkDependencies, nativeEnv } from './native-product.mjs';
import { checkStyle } from './m7-style-cases.mjs';

function replaceOnce(text, marker, replacement) {
    assert.equal(text.split(marker).length, 2, marker);
    return text.replace(marker, () => replacement);
}

const compile = 'const {root:sheet}=';
const filter = 'const css=controlSheet(sheet);';
const emit = "await writeFile(file,css,{flag:'wx'});";

function instrument(source) {
    // Les liens externes du banc ne sont pas une admission. Remplacer
    // uniquement la sélection des outils pour la compilation de l’atelier.
    let text = replaceOnce(
        source,
        'const tools=await compiler(app,profile);',
        "const tools={postcss:(await import('postcss')).default,tailwind:(await import('@tailwindcss/postcss')).default};"
    );
    text = replaceOnce(text, filter, 'const raw=sheet.toString();' + filter);
    // #2043 stderr et #2062 rapport sur disque. Ne pas confondre une
    // observation absente avec un rapport vide. Ne changer aucun argument.
    return (
        replaceOnce(
            text,
            'const result=spawnSync(',
            `
        const watch=(binary,args,options)=>{
            const before=readFileSync(file,'utf8');
            const result=spawnSync(binary,args,options);
            if(result.error) throw result.error;
            const report=args.includes('--output-file') ? args.at(-2) : null;
            const stderr=report ? readFileSync(report,'utf8') : result.stderr;
            const after=readFileSync(file,'utf8');
            writeFileSync(process.env.OBSERVATION,JSON.stringify({
                page,file,raw,before,after,report,args,code:result.status,stderr
            })+'\\n',{flag:'a'});
            return result;
        };
        const result=watch(`
        ) + "\nimport {readFileSync,writeFileSync} from 'node:fs';\n"
    );
}

async function execute(script, profile, cwd, env) {
    const child = spawn(process.execPath, [script, 'app', profile], {
        cwd,
        env,
        timeout: 90000,
        stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '',
        stderr = '';
    child.stdout.setEncoding('utf8').on('data', (chunk) => {
        stdout += chunk;
    });
    child.stderr.setEncoding('utf8').on('data', (chunk) => {
        stderr += chunk;
    });
    const code = await new Promise((resolve, reject) => {
        child.once('error', reject);
        child.once('close', resolve);
    });
    if (code !== 0 && code !== 2)
        throw Object.assign(new Error(stderr), { code, stderr });
    return { code, stdout, stderr };
}

const edits = {
    original: (text) => text,
    omission: (text) =>
        replaceOnce(text, compile, 'if(index===1)return;' + compile),
    ancienne: (text) =>
        replaceOnce(
            text,
            filter,
            "const css=index===1?await readFile(process.env.PREVIOUS,'utf8'):controlSheet(sheet);"
        ),
    large: (text) =>
        replaceOnce(
            text,
            filter,
            "sheet.walkDecls(d=>{if(d.prop.startsWith('--tw-'))d.remove();});" +
                filter
        ),
    concrete: (text) =>
        replaceOnce(
            text,
            filter,
            "sheet.walkDecls('background-color',d=>{d.remove();});" + filter
        ),
    externe: (text) =>
        replaceOnce(
            text,
            ',scan,theme]',
            `,scan,index===1?'@source "../externe";':'',theme]`
        ),
    après: (text) =>
        replaceOnce(
            text,
            emit,
            emit +
                'if(index===1)await writeFile(file,await readFile(process.env.PREVIOUS));'
        ),
};

export async function workshop(t, profile) {
    const root = await fixtureParent(t);
    await linkDependencies(root);
    const cwd = join(root, interfaceRoot('app'));
    const support = join(root, SIGNATURE_FILES.support);
    const source = interfaceStylesCheck();
    const original = instrument(source);
    const page = 'src/pages/auteur';
    const angular = profile === 'angular-pwa';
    const view = angular ? 'vue.html' : 'vue.tsx';
    const body = (classes) =>
        angular
            ? '<div class="' + classes + '"></div>'
            : 'export function Vue(){return <div className="' +
              classes +
              '"/>}';
    const put = async (path, data) => {
        await mkdir(dirname(path), { recursive: true });
        await writeFile(path, data, { flag: 'wx' });
    };
    await put(
        join(root, socleRoot('app'), SOCLE_THEME_DIR, 'theme.tailwind.css'),
        renderThemeTailwind()
    );
    await put(
        join(cwd, 'stylelint.compiled.config.mjs'),
        renderCompiledStylelint()
    );
    await put(join(cwd, 'src', view), body('flex'));
    await put(join(cwd, '..', 'externe', view), body('italic'));
    const input = join(cwd, page, view);
    await put(input, body('block'));
    const previous = join(root, 'ancienne.css');
    let count = 0;
    const seen = new Set();
    async function observe(classes, edit = 'original') {
        const id = String(++count);
        const script = join(support, 'sonde-' + id + '.mjs');
        const observation = join(root, 'observations-' + id + '.jsonl');
        await put(script, edits[edit](original));
        await writeFile(input, body(classes));
        const result = await execute(script, profile, cwd, {
            ...nativeEnv(root),
            OBSERVATION: observation,
            PREVIOUS: previous,
        });
        const rows = (await readFile(observation, 'utf8'))
            .trim()
            .split('\n')
            .map((line) => JSON.parse(line));
        assert.equal(rows[0].page, 'src');
        checkStyle(rows[0].code, JSON.parse(rows[0].stderr), rows[0].file);
        for (const row of rows) {
            assert.equal(row.before, row.after);
            assert.equal(row.args.at(-1), row.file);
            assert.equal(
                row.args[0],
                join(root, 'node_modules/stylelint/bin/stylelint.mjs')
            );
            for (const option of [
                '--formatter=json',
                '--config=stylelint.compiled.config.mjs',
                '--max-warnings=0',
            ])
                assert.ok(row.args.includes(option), option);
            if (row.report !== null) {
                assert.equal(row.args.at(-3), '--output-file');
                assert.equal(dirname(row.report), dirname(row.file));
                await assert.rejects(readFile(row.report), { code: 'ENOENT' });
            }

            assert.ok(!seen.has(row.file), row.file);
            seen.add(row.file);
            assert.ok(
                result.stdout
                    .split('\n')
                    .includes(
                        [
                            profile,
                            'app',
                            row.page,
                            'CSS compilé',
                            row.file,
                        ].join(' ')
                    )
            );
            await assert.rejects(readFile(row.file), { code: 'ENOENT' });
        }
        assert.equal(result.code, rows.at(-1).code);
        let rest = result.stderr.trim();
        for (const row of rows) {
            const report = row.stderr.trim();
            assert.ok(
                report && rest.startsWith(report),
                'rapport du CLI divergent'
            );
            rest = rest.slice(report.length).trimStart();
        }
        assert.equal(rest, '');
        return rows;
    }
    return { observe, save: (css) => put(previous, css), page };
}

export function current(rows, page) {
    assert.ok(
        rows.some((row) => row.page === page),
        'compilation de la page omise'
    );
    assert.deepEqual(
        rows.map((r) => r.page),
        ['src', page]
    );
    const row = rows[1];
    assert.ok(row.before.trim(), 'CSS vide');
    const sheet = postcss.parse(row.before);
    sheet.walkRules((rule) =>
        assert.ok(!rule.selectors.includes('.italic'), 'source extérieure')
    );
    return { row, sheet, raw: postcss.parse(row.raw) };
}

export function verdict(row, expected) {
    checkStyle(row.code, JSON.parse(row.stderr), row.file, expected);
}

export function declaration(sheet, selector, prop) {
    const matches = [];
    sheet.walkDecls(prop, (decl) => {
        if (
            decl.parent.type === 'rule' &&
            decl.parent.selectors.includes(selector)
        )
            matches.push(decl);
    });
    assert.ok(matches.length, 'déclaration auteur absente ' + prop);
    assert.equal(matches.length, 1);
    return matches[0];
}

export function warning(decl, token, rule, message) {
    const index = decl.toString().indexOf(token, decl.prop.length);
    assert.ok(index >= 0, token);
    const { line, column } = decl.positionBy({ index });
    return { line, column, rule, text: message + ' (' + rule + ')' };
}

// Cas de frontière synthétique, distinct de la production réelle du bloc
// de repli. Le seul changement entre les deux règles est le sélecteur.
export async function scopedFilter(t) {
    const root = await fixtureParent(t);
    const file = join(root, 'filtre.mjs');
    const copy = replaceOnce(
        interfaceStylesCheck(),
        'await check();',
        'export {controlSheet};'
    );
    await writeFile(file, copy, { flag: 'wx' });
    const { controlSheet } = await import(pathToFileURL(file).href);
    const sel = '*, ::before, ::after, ::backdrop';
    const condition =
        '((-webkit-hyphens: none) and (not (margin-trim: block))) or ((-moz-orient: inline) and (not (color:rgb(from red r g b))))';
    const prop = '--tw-ring-offset-color';
    const input = postcss.parse(
        '@layer properties { @supports ' +
            condition +
            ' { ' +
            sel +
            ' { ' +
            prop +
            ': #fff; } .a { ' +
            prop +
            ': #fff; } } }'
    );
    const original = input.toString();
    function inspect(root) {
        const result = postcss.parse(controlSheet(root));
        const retained = [];
        result.walkDecls(prop, (d) => {
            retained.push([d.parent.selector, d.value]);
        });
        assert.deepEqual(
            retained,
            [['.a', '#fff']],
            'valeur auteur .a perdue ou défaut interne conservé'
        );
    }
    inspect(input.clone());
    const important = postcss.parse(
        '@layer properties { @supports ' +
            condition +
            ' { ' +
            sel +
            ' { ' +
            prop +
            ': #fff !important; } } }'
    );
    assert.match(
        controlSheet(important),
        /--tw-ring-offset-color: #fff !important/
    );
    const mutant = input.clone();
    mutant.walkDecls(prop, (d) => {
        if (d.parent.selector === '.a') d.remove();
    });
    assert.throws(() => inspect(mutant), /valeur auteur/);
    inspect(postcss.parse(original));
}
