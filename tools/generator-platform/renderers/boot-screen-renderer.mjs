import { replaceExactly } from './replace-exactly.mjs';
import {
    BOOT_SCREEN as names,
    BOOT_SCREEN_GRAYS as grays,
} from '../core/boot-screen.mjs';
import { THEME_LOGO_LIGHT, THEME_LOGO_DARK } from '../core/socle-names.mjs';

// Le même bloc dans le document et dans la coque, jusqu'à l'arrivée du cadre.
export function bootMarkup(files) {
    const graphic = files[THEME_LOGO_LIGHT]
        ? `<picture class="${names.logo}">${files[THEME_LOGO_DARK] ? `<source media="(prefers-color-scheme: dark)" srcset="${THEME_LOGO_DARK.slice(7)}" />` : ''}<img alt="" src="${THEME_LOGO_LIGHT.slice(7)}" /></picture>`
        : `<span class="${names.indicator}"></span>`;
    return `<div class="${names.root}" aria-hidden="true"><div>${graphic}${`<span class="${names.zone}"></span>`.repeat(3)}</div></div>`;
}

function stylesheet() {
    return `.${names.root} {
    position: fixed;
    inset: 0;
    display: grid;
    place-items: center;
    background: ${grays.light};
    --boot-zone: ${grays.dark};
}
.${names.root} > div { inline-size: min(18rem, 80vw); display: grid; gap: 1rem; }
.${names.logo}, .${names.indicator} { justify-self: center; }
.${names.logo} img { display: block; max-inline-size: 8rem; max-block-size: 4rem; animation: boot-logo 1.6s ease-in-out infinite alternate; }
.${names.zone} { min-block-size: 2.75rem; border-radius: .375rem; background: var(--boot-zone); animation: boot-zone 1.6s ease-in-out infinite alternate; opacity: .08; }
.${names.zone}:last-child { inline-size: 8rem; justify-self: center; }
.${names.indicator} { inline-size: 2rem; block-size: 2rem; border: .2rem solid var(--socle-color-primary); border-block-start-color: var(--socle-color-secondary); border-radius: 50%; animation: boot-rotate 1.2s linear infinite; }
@keyframes boot-zone { from { opacity: .06; } to { opacity: .12; } }
@keyframes boot-logo { from { opacity: .84; transform: scale(.98); } to { opacity: 1; transform: scale(1); } }
@keyframes boot-rotate { to { transform: rotate(1turn); } }
@media (scripting: none) {
    .${names.root} { display: none; }
}
@media (prefers-color-scheme: dark) {
    .${names.root} { background: ${grays.dark}; --boot-zone: ${grays.light}; }
}
@media (prefers-reduced-motion: reduce) {
    .${names.root} *, .${names.logo} img { animation: none; }
}
`;
}

export function wireBootScreen(files, profile, project, root) {
    const angular = profile === 'angular-pwa';
    const index = angular ? 'src/index.html' : 'index.html';
    const shell = angular ? '<app-root></app-root>' : '<div id="root"></div>';
    const css = `src/${names.stylesheet}`;
    const block = bootMarkup(files);
    if (!files[index].includes(shell))
        throw new Error('BOOT_SCREEN_ROOT ' + index);
    files[index] = replaceExactly(
        files[index],
        shell,
        shell.replace('></', '>' + block + '</')
    );
    files[css] = stylesheet();
    if (angular)
        project.targets.bundle.options.styles.splice(1, 0, root + '/' + css);
    else
        files['src/main.tsx'] = replaceExactly(
            files['src/main.tsx'],
            "import './styles.scss';",
            `import './${names.stylesheet}';\nimport './styles.scss';`
        );
    return { [root + '/' + css]: Object.values(grays) };
}
