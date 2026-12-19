import { replaceSequence } from './replace-exactly.mjs';
import { SOCLE_MESSAGES } from '../core/socle-messages.mjs';
import { socleCoqueAlias } from '../core/socle-names.mjs';

function message(id, attribute = '') {
    const { description, source } = SOCLE_MESSAGES[id];
    return attribute
        ? `${attribute}="${source}" i18n-${attribute}="${description}@@${id}"`
        : `i18n="${description}@@${id}">${source}`;
}

export function wireAngularHeader(files, app, catalog, session) {
    const controls = `
        <label for="socle-scheme" ${message('socle.color-scheme.label')}</label>
        <select id="socle-scheme" [value]="preference()" (change)="changeScheme($event)">
            ${['system', 'light', 'dark'].map((name) => `<option value="${name}" ${message('socle.color-scheme.' + name)}</option>`).join('\n            ')}
        </select>`;
    const languages = `
        @if (!session.connected() || session.stage() !== null) {
            <nav class="language-links" ${message('socle.language.label', 'aria-label')}>
                @for (language of languages; track language.code) {
                    <a [href]="'/' + language.code + router.url" [attr.hreflang]="language.code" [attr.lang]="language.code" [attr.aria-current]="locale.toLowerCase() === language.code.toLowerCase() ? 'page' : null">{{ language.label }}</a>
                }
            </nav>
        }`;
    const path = 'src/app/app.ts';
    const header = session
        ? controls + languages
        : '<header>' + controls + '</header>';
    files[path] =
        `import { LOCALE_ID as HEADER_LOCALE, inject as injectHeader } from '@angular/core';
import { getPreference, setPreference } from '${socleCoqueAlias(app)}';
` +
        replaceSequence(files[path], [
            [
                session ? '</header>' : '<router-outlet />',
                session ? header + '</header>' : header + '<router-outlet />',
            ],
            [
                'export class App {',
                `export class App {
    readonly preference = getPreference;
    ${
        session
            ? `readonly locale = injectHeader(HEADER_LOCALE);
    readonly languages = ${JSON.stringify([catalog.source_locale, ...catalog.target_locales])}.map((code) => {
        const label = new Intl.DisplayNames(code, { type: 'language' }).of(code) ?? code;
        return { code, label: label.charAt(0).toLocaleUpperCase(code) + label.slice(1) };
    });`
            : ''
    }
    changeScheme(event: Event): void {
        const { value } = event.target as HTMLSelectElement;
        if (value === 'system' || value === 'light' || value === 'dark') setPreference(value);
    }
`,
            ],
        ]);
    if (session)
        files[path] = replaceSequence(files[path], [
            ['private readonly router', 'readonly router'],
            [
                'nav.is-open {',
                'nav.language-links { display: flex; gap: .75rem; }\n        nav.is-open {',
            ],
        ]);
    else
        files[path] = replaceSequence(files[path], [
            ['LOCALE_ID as HEADER_LOCALE, inject as injectHeader', ''],
            ["import {  } from '@angular/core';\n", ''],
            ["template: '", 'template: `'],
            ["<router-outlet />',", '<router-outlet />`,'],
        ]);
}
