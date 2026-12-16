import { replaceExactly } from './replace-exactly.mjs';
import { socleAlias, socleCoqueAlias } from '../core/socle-names.mjs';

export function wireReactHeader(files, app, catalog, session) {
    const languages = [catalog.source_locale, ...catalog.target_locales];
    const path = 'src/app/app.tsx';
    const picker =
        '<ShellControls' +
        (session
            ? ' path={location.pathname + location.search + location.hash} showLanguages={!connected || session.stage() !== null}'
            : '') +
        ' />';
    files[path] =
        "import { ShellControls } from './shell-controls';\n" +
        (session
            ? replaceExactly(files[path], '</header>', picker + '</header>')
            : replaceExactly(
                  files[path],
                  'return <AppRoutes />;',
                  'return <><header>' + picker + '</header><AppRoutes /></>;'
              ));
    files['src/app/shell-controls.tsx'] =
        `import { m, LOCALE } from '${socleAlias(app)}';
import { getPreference, setPreference } from '${socleCoqueAlias(app)}';

const languages = ${JSON.stringify(languages)}.map((code) => {
    const label = new Intl.DisplayNames(code, { type: 'language' }).of(code) ?? code;
    return { code, label: label.charAt(0).toLocaleUpperCase(code) + label.slice(1) };
});

export function ShellControls({ path = '/', showLanguages = false }: { path?: string; showLanguages?: boolean }) {
    return <>
        <label htmlFor="socle-scheme">{m['socle.color-scheme.label']()}</label>
        <select id="socle-scheme" defaultValue={getPreference()} onChange={({ target }) => {
            const { value } = target;
            if (value === 'system' || value === 'light' || value === 'dark') setPreference(value);
        }}>
            ${['system', 'light', 'dark'].map((name) => `<option value="${name}">{m['socle.color-scheme.${name}']()}</option>`).join('\n            ')}
        </select>
        {showLanguages && <nav className="language-links" aria-label={m['socle.language.label']()}>
            {languages.map(({ code, label }) => <a key={code} href={'/' + code + path} hrefLang={code} lang={code} aria-current={code === LOCALE ? 'page' : undefined}>{label}</a>)}
        </nav>}
    </>;
}
`;
    files['src/styles.scss'] +=
        '\nheader nav.language-links { display: flex; gap: .75rem; }\n';
}
