// Modèle du cadre et de la page de connexion, pile React : posé une fois dans
// l'interface, il appartient ensuite à l'application, qui le redessine. Aucun
// texte n'est écrit ici : tous viennent du catalogue.
import { colors, spacing, dismissDisplay } from './frame-display.mjs';
import {
    frameStyles,
    plainFrameStyles,
    signInStyles,
} from './frame-model-styles.mjs';

const text = (id) => `{m['${id}']()}`;
const radios = (items, name, setter) =>
    items
        .map(
            ([value, id]) =>
                `<label><input type="radio" name="cadre-${name}" value="${value}" checked={frame.${name} === '${value}'} onChange={() => frame.${setter}('${value}')} /><span>${text(id)}</span></label>`
        )
        .join('\n                            ');
const DISPLAY = `<div className="cadre-apparence">
                    <button type="button" ref={displayButton} aria-label=${text('socle.display.label')} aria-expanded={displayOpen} aria-controls="cadre-affichage" onClick={() => setDisplayOpen(!displayOpen)}>
                        <span aria-hidden="true" className="cadre-icone" />
                    </button>
                    <div id="cadre-affichage" className="cadre-panneau" hidden={!displayOpen}>
                        <fieldset>
                            <legend>${text('socle.color-scheme.label')}</legend>
                            ${radios(colors, 'scheme', 'setScheme')}
                        </fieldset>
                        <fieldset className="cadre-espacement">
                            <legend>${text('socle.spacing.label')}</legend>
                            ${radios(spacing, 'spacing', 'setSpacing')}
                        </fieldset>
                    </div>
                </div>`;
const controls = `const [displayOpen, setDisplayOpen] = useState(false);
    const displayButton = useRef<HTMLButtonElement>(null);
    useEffect(() => {
        if (displayOpen && displayButton.current) return dismissDisplay(displayButton.current, () => setDisplayOpen(false));
        return undefined;
    }, [displayOpen]);`;

// Avant la connexion ; toujours, dans une application sans session.
const LANGUAGES = `{frame.languages.length > 1 && (
                    <nav className="cadre-langues" aria-label=${text('socle.language.label')}>
                        {frame.languages.map(({ code, label, href, current }) => (
                            <a key={code} href={href} hrefLang={code} lang={code} aria-current={current ? 'page' : undefined}>{label}</a>
                        ))}
                    </nav>
                )}`;

const plainFrame = (
    socle
) => `import { useEffect, useRef, useState, type ReactNode } from 'react';
import { m, useFrame } from '${socle}';
import './cadre.css';

${dismissDisplay}

export function Cadre({ children }: { readonly children: ReactNode }) {
    const frame = useFrame();
    ${controls}
    return (
        <>
            <header className="cadre-entete">
                ${LANGUAGES}
                ${DISPLAY}
            </header>
            {children}
        </>
    );
}
`;

const sessionFrame = (
    socle
) => `import { useEffect, useRef, useState, type ReactNode } from 'react';
import { m, useFrame } from '${socle}';
import { Menu } from './menu';
import './cadre.css';

${dismissDisplay}

export function Cadre({ children }: { readonly children: ReactNode }) {
    const frame = useFrame();
    ${controls}
    return (
        <>
            <a className="cadre-evitement" href={frame.anchor(frame.content.id)}>${text('socle.navigation.skip')}</a>
            <header className="cadre-entete">
                <span className="cadre-titre">{frame.title}</span>
                {frame.connected && (
                    <>
                        <button {...frame.menuButton} className="cadre-bouton-menu">${text('socle.navigation.open')}</button>
                        <button type="button" aria-disabled={frame.signingOut} onClick={() => void frame.signOut()}>${text('app.logout')}</button>
                    </>
                )}
                ${LANGUAGES}
                ${DISPLAY}
            </header>
            <div className="cadre-corps" data-connecte={frame.connected}>
                {frame.connected && (
                    <nav id={frame.menuId} aria-label=${text('socle.navigation.label')} className="cadre-menu" data-ouvert={frame.menuOpen}>
                        <Menu items={frame.menu} />
                    </nav>
                )}
                <main {...frame.content} className="cadre-contenu">
                    <p className="cadre-avis" data-dit={frame.notice !== ''} role="status">{frame.notice}</p>
                    {children}
                </main>
            </div>
        </>
    );
}
`;

const menu = (
    socle
) => `import { useFrame, type FrameMenuItem } from '${socle}';
import { Link } from 'react-router';

export function Menu({ items }: { readonly items: readonly FrameMenuItem[] }) {
    const { toggleGroup } = useFrame();
    return (
        <ul>
            {items.map((item) => (
                <li key={item.id}>
                    {item.children.length > 0 ? (
                        <>
                            <button type="button" aria-expanded={item.open} aria-controls={'cadre-menu-' + item.id} onClick={() => toggleGroup(item.id)}>{item.label}</button>
                            <div id={'cadre-menu-' + item.id} hidden={!item.open}>
                                <Entry item={item} />
                                <Menu items={item.children} />
                            </div>
                        </>
                    ) : (
                        <Entry item={item} />
                    )}
                </li>
            ))}
        </ul>
    );
}

function Entry({ item }: { readonly item: FrameMenuItem }) {
    return item.path === null ? null : <Link to={item.path} aria-current={item.current}>{item.label}</Link>;
}
`;

const signInPage = (
    socle,
    { resend, lifetime, links }
) => `import { m, useSignIn } from '${socle}';
${links.length ? "import { Link } from 'react-router';\n" : ''}import './page.css';

export function Page() {
    const signIn = useSignIn();
    const { username, password, code } = signIn.fields;
    return (
        <section className="connexion">
            <h1 {...signIn.title}>{signIn.step === 'code' ? m['app.signin.step']() : m['app.signin.title']()}</h1>
            <form {...signIn.form}>
                {signIn.step === 'code' ? (
                    <>
                        <label>${text('app.signin.code')}<input {...code} /></label>
                        ${lifetime ? '<p id={signIn.lifetimeId}>{signIn.lifetime}</p>' : ''}
                        <button type="submit" disabled={signIn.busy}>${text('app.signin.verify')}</button>
                        ${resend ? `<button type="button" disabled={!signIn.canResend} onClick={signIn.resend}>${text('app.signin.resend')}</button>` : ''}
                    </>
                ) : (
                    <>
                        <label>${text('app.signin.username')}<input {...username} /></label>
                        <label>${text('app.signin.password')}<input {...password} /></label>
                        <button type="submit" disabled={signIn.busy}>${text('app.signin.login')}</button>
                    </>
                )}
            </form>
            {signIn.canCancel && <button type="button" onClick={signIn.cancel}>${text('app.signin.cancel')}</button>}
            <p id={signIn.noticeId} role="status">{signIn.notice}</p>
            ${links.length ? `<ul>${links.map(({ id, path }) => `<li><Link to="${path}">${text(id)}</Link></li>`).join('')}</ul>` : ''}
        </section>
    );
}
`;

// Amorces : `frame`, sous le dossier du cadre ; `signIn`, sous celui de la page.
export function reactFrameModel(content, { socle }) {
    const at = { header: '.cadre-entete', main: '.cadre-contenu' };
    return {
        frame: content.session
            ? {
                  'cadre.tsx': sessionFrame(socle),
                  'menu.tsx': menu(socle),
                  'cadre.css': frameStyles(at),
              }
            : {
                  'cadre.tsx': plainFrame(socle),
                  'cadre.css': plainFrameStyles(at),
              },
        signIn: content.signIn
            ? {
                  'page.tsx': signInPage(socle, content.signIn),
                  'page.css': signInStyles('.connexion '),
              }
            : {},
    };
}
