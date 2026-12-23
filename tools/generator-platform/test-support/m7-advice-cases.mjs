import assert from 'node:assert/strict';
import { posix } from 'node:path';
import { INTERFACE_PAGES_DIR, interfaceRoot } from '../core/socle-names.mjs';
import { nativeProduct } from './native-product.mjs';

export const profiles = ['angular-pwa', 'react-spa'];

function replaceOne(text, before, after) {
    const parts = text.split(before);
    assert.equal(parts.length, 2, `une seule occurrence attendue : ${before}`);
    return parts.join(after);
}

function escapeMarkup(text) {
    return text
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;');
}

function location(text, token, lead = '') {
    const start = text.indexOf(lead + token);
    assert.ok(start >= 0, token);
    const before = text.slice(0, start + lead.length).split('\n');
    return { line: before.length, column: before.at(-1).length + 1 };
}

export async function adviceCases(t, profile) {
    assert.ok(profiles.includes(profile), profile);
    const { root, files } = await nativeProduct(t, profile, { session: true });
    const design = JSON.parse(files['descriptions/app.json']);
    const [page, target, retained] = ['/dashboard', '/catalogue', '/enter'].map(
        (path) => design.pages.find((item) => item.path === path)
    );
    assert.ok(
        page && target && retained,
        'les trois routes doivent être déclarées'
    );
    const angular = profile === 'angular-pwa';
    const directory = posix.join(
        interfaceRoot('app'),
        INTERFACE_PAGES_DIR,
        page.id
    );
    const scriptPath = posix.join(
        directory,
        angular ? 'page.component.ts' : 'page.tsx'
    );
    const path = angular
        ? posix.join(directory, 'page.component.html')
        : scriptPath;
    const original = files[path];
    const originalScript = files[scriptPath];
    assert.equal(typeof original, 'string', path);
    assert.equal(typeof originalScript, 'string', scriptPath);
    const labels = [target, retained].map((item) =>
        angular
            ? `<span i18n="Titre de page@@${item.id}.title">${escapeMarkup(item.title)}</span>`
            : `{m[${JSON.stringify(item.id + '.title')}]()}`
    );
    const routerLink = (item, label) =>
        angular
            ? `<a routerLink="${item.path}">${label}</a>`
            : `<Link to="${item.path}">${label}</Link>`;
    const routing = routerLink(target, labels[0]);
    const control = routerLink(retained, labels[1]);
    const plain = `<a href="${target.path}">${labels[0]}</a>`;
    const closing = /^([ \t]*)<\/(?:section|main)>$/m.exec(original);
    assert.ok(closing, 'élément principal de la page absent');
    const [end, indent] = closing;
    const links = `${indent}    ${routing}\n${indent}    ${control}\n${end}`;
    let healthy = replaceOne(original, end, links);
    let component = originalScript;
    if (angular) {
        component =
            "import { RouterLink } from '@angular/router';\n" +
            replaceOne(
                component,
                '    templateUrl:',
                '    imports: [RouterLink],\n    templateUrl:'
            );
    } else {
        assert.ok(
            healthy.includes('import { m }'),
            'catalogue React absent du témoin'
        );
        healthy = "import { Link } from 'react-router';\n" + healthy;
    }

    const draft = angular
        ? '<label for="c8-note">' +
          labels[0] +
          '<textarea id="c8-note"></textarea></label>'
        : '<label htmlFor="c8-note">' +
          labels[0] +
          '<textarea id="c8-note" /></label>';
    function scenario(form) {
        const good = form
            ? replaceOne(
                  healthy,
                  routing,
                  '<form>' + draft + '</form>\n' + indent + '    ' + routing
              )
            : healthy;
        const advice = replaceOne(good, routing, plain);
        const restored = replaceOne(advice, plain, routing);
        assert.equal(restored, good);
        assert.equal(good.includes('<textarea'), form);
        assert.ok(advice.includes(control));
        const initial = angular ? component : advice;
        const mixed =
            initial +
            '\nexport function c8WindowContext() { return parent; }\n';
        const local = replaceOne(
            mixed,
            'c8WindowContext()',
            'c8WindowContext(parent: string)'
        );
        const stages = [
            ['sain', good, angular ? component : good, false, false],
            ['conseil', advice, initial, true, false],
            ['conseil-et-faute', advice, mixed, true, true],
            ['parametre-local', advice, local, true, false],
            ['retour-conseil', advice, initial, true, false],
            [
                'routeur-restaure',
                restored,
                angular ? component : restored,
                false,
                false,
            ],
        ];
        for (const [, body, script, hasAdvice] of stages) {
            const markup = angular ? body : script;
            assert.ok(markup.includes(control));
            assert.ok(labels.every((label) => markup.includes(label)));
            assert.equal(markup.includes(draft), form);
            assert.equal(markup.includes(plain), hasAdvice);
            assert.equal(markup.includes(routing), !hasAdvice);
        }
        return {
            name: form ? 'brouillon' : 'lecture',
            stages,
            plain,
            link: location(advice, plain.slice(3), '<a '),
            parent: location(mixed, 'parent', 'return '),
        };
    }
    const scenarios = [scenario(false), scenario(true)];
    assert.equal(scenarios[0].plain, scenarios[1].plain);
    assert.equal(scenarios[0].link.line + 1, scenarios[1].link.line);
    return { root, path, scriptPath, original, originalScript, scenarios };
}
