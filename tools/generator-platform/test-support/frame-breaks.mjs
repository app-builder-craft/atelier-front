// Les casses que `check:frame` refuse, écrites sur le modèle de l'atelier comme
// un auteur les ferait. `gesture` : le geste que le refus doit nommer ; sans
// lui, l'application reste acceptée.
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const FRAME = 'cadre';
const SIGN_IN = 'connexion';
const button = (after) =>
    new RegExp(
        `<button\\s(?:(?!<button)[\\s\\S])*?${after}[\\s\\S]*?</button>`
    );

export const BREAKS = Object.freeze({
    'déconnexion oubliée': {
        gesture: 'logout',
        react: [[FRAME, button('frame\\.signOut'), '']],
        angular: [[FRAME, button('frame\\.signOut'), '']],
    },
    'déconnexion sans effet': {
        gesture: 'logout-effect',
        react: [[FRAME, /onClick=\{\(\) => void frame\.signOut\(\)\}/, '']],
        angular: [[FRAME, '(click)="frame.signOut()"', '']],
    },
    'erreur muette': {
        gesture: 'sign-in-notice',
        react: [[SIGN_IN, '{signIn.notice}', '']],
        angular: [[SIGN_IN, '{{ signIn.notice() }}', '']],
    },
    'erreur non annoncée': {
        gesture: 'sign-in-notice',
        react: [[SIGN_IN, ' role="status"', '']],
        angular: [[SIGN_IN, ' role="status"', '']],
    },
    'menu à la souris': {
        gesture: 'group',
        react: [
            [
                'menu',
                /<button\s+type="button"([\s\S]*?)<\/button>/,
                '<span$1</span>',
            ],
        ],
        angular: [
            [
                FRAME,
                /<button\s+type="button"(\s+\[attr\.aria-expanded\][\s\S]*?)<\/button>/,
                '<span$1</span>',
            ],
        ],
    },
    'expiration non dite': {
        gesture: 'notice',
        react: [[FRAME, /\{frame\.notice\}/, '']],
        angular: [[FRAME, '{{ frame.notice() }}', '']],
    },
    'page courante muette': {
        gesture: 'current',
        react: [['menu', ' aria-current={item.current}', '']],
        angular: [[FRAME, ' [attr.aria-current]="item.current"', '']],
    },
    'contenu sans cible': {
        gesture: 'content',
        react: [[FRAME, '<main {...frame.content}', '<main']],
        angular: [[FRAME, '<main appFrameContent>', '<main>']],
    },
    'menu absent sur téléphone': {
        gesture: 'menu-button',
        react: [[FRAME, button('frame\\.menuButton'), '']],
        angular: [[FRAME, button('appFrameMenuButton'), '']],
    },
    'annuler oublié': {
        gesture: 'cancel',
        react: [[SIGN_IN, button('signIn\\.cancel'), 'null']],
        angular: [[SIGN_IN, button('signIn\\.cancel'), '']],
    },
    'renvoi oublié': {
        gesture: 'resend',
        react: [[SIGN_IN, button('signIn\\.resend'), '']],
        angular: [[SIGN_IN, button('signIn\\.resend'), '']],
    },
    'champ sans nom': {
        gesture: 'field',
        react: [[SIGN_IN, "{m['app.signin.username']()}", '']],
        angular: [
            [
                SIGN_IN,
                /<ng-container i18n="[^"]*@@app\.signin\.username"[\s\S]*?<\/ng-container\s*>/,
                '',
            ],
        ],
    },
    'contour retiré': {
        gesture: 'focus',
        react: [
            ['cadre.css', /$/, '\nbutton:focus-visible { outline: none; }\n'],
        ],
        angular: [
            [
                'cadre.component.css',
                /$/,
                '\nbutton:focus-visible { outline: none; }\n',
            ],
        ],
    },
    'entrée ajoutée': {
        gesture: 'menu-entries',
        react: [
            [
                FRAME,
                '<Menu items={frame.menu} />',
                '<Menu items={frame.menu} /><a href="/fr/aide">Aide</a>',
            ],
        ],
        angular: [
            [
                FRAME,
                /(<ng-container [^>]*frame\.menu\(\)[^>]*>)/,
                '$1<a href="/fr/aide">Aide</a>',
            ],
        ],
    },
    'durée du code tue': {
        gesture: 'lifetime',
        react: [[SIGN_IN, '{signIn.lifetime}', '']],
        angular: [[SIGN_IN, '{{ signIn.lifetime() }}', '']],
    },
    'groupe sans état': {
        gesture: 'group-state',
        react: [['menu', 'aria-expanded={item.open}', '']],
        angular: [[FRAME, '[attr.aria-expanded]="item.open"', '']],
    },
    'contraste nul': {
        gesture: 'accessible',
        react: [
            [
                'cadre.css',
                /$/,
                '\n.cadre-entete button { color: var(--socle-color-surface); background: var(--socle-color-surface); }\n',
            ],
        ],
        angular: [
            [
                'cadre.component.css',
                /$/,
                '\nheader button { color: var(--socle-color-surface); background: var(--socle-color-surface); }\n',
            ],
        ],
    },
    'déconnexion toujours montrée': {
        gesture: 'logout-early',
        react: [[FRAME, /\{frame\.connected && \((\s*<>)/, '{($1']],
        angular: [
            [
                FRAME,
                /@if \(frame\.connected\(\)\)( \{\s*<button)/,
                '@if (true)$1',
            ],
        ],
    },
    // Des fautes du code, que nul geste ne doit porter à leur place.
    'erreur au clic': {
        gesture: 'page-error',
        react: [
            [
                FRAME,
                'onClick={() => void frame.signOut()}',
                "onClick={() => { void frame.signOut(); throw new TypeError('donnée'); }}",
            ],
        ],
        angular: [
            [
                FRAME,
                '(click)="frame.signOut()"',
                '(click)="frame.signOut(); fault()"',
            ],
            [
                'cadre.component.ts',
                'export class CadreComponent {',
                "export class CadreComponent {\n    protected fault(): void {\n        throw new TypeError('donnée');\n    }",
            ],
        ],
    },
    'erreur à l’ouverture de la connexion': {
        gesture: 'page-broken',
        react: [
            [
                SIGN_IN,
                'const signIn = useSignIn();',
                "const signIn = useSignIn();\n    if (signIn.step === 'credentials') throw new TypeError('saisie');",
            ],
        ],
        angular: [
            [
                'page.component.ts',
                'export class PageComponent {',
                "export class PageComponent {\n    constructor() {\n        if (this.signIn.step() === 'credentials') throw new TypeError('saisie');\n    }",
            ],
        ],
    },
    // Écrite ainsi, la règle `adresse-vue` la refuse avant la construction ;
    // une adresse calculée, elle, n'est vue qu'ici.
    'ressource étrangère': {
        gesture: 'foreign',
        react: [
            [
                FRAME,
                '<header className="cadre-entete">',
                '<header className="cadre-entete"><img src="https://exemple.invalid/logo.svg" alt="" />',
            ],
        ],
        angular: [
            [
                FRAME,
                '<header>',
                '<header><img src="https://exemple.invalid/logo.svg" alt="" />',
            ],
        ],
    },
    'donnée gardée dans l’onglet': {
        gesture: 'leftover',
        react: [
            [
                SIGN_IN,
                'const signIn = useSignIn();',
                "const signIn = useSignIn();\n    sessionStorage.setItem('page', 'vue');",
            ],
        ],
        angular: [
            [
                'page.component.ts',
                'export class PageComponent {',
                "export class PageComponent {\n    constructor() {\n        sessionStorage.setItem('page', 'vue');\n    }",
            ],
        ],
    },
    // Un autre mot, écrit dans la page seule.
    'bouton renommé': {
        gesture: 'logout',
        react: [[FRAME, "{m['app.logout']()}", 'Quitter']],
        angular: [
            [
                FRAME,
                /i18n="[^"]*@@app\.logout"\s*>[\s\S]*?<\/button>/,
                '>Quitter</button>',
            ],
        ],
    },
    'langues retirées': {
        gesture: 'language',
        react: [
            [
                FRAME,
                /\{frame\.languages\.length > 1 && \([\s\S]*?<\/nav>\s*\)\}/,
                '',
            ],
        ],
        angular: [
            [
                FRAME,
                /@if \(frame\.languages\(\)\.length > 1\) \{[\s\S]*?<\/nav>\s*\}/,
                '',
            ],
        ],
    },
    // Permis : le rapport le dit.
    'apparence retirée': {
        react: [
            [FRAME, /<div className="cadre-apparence">[\s\S]*?<\/div>/, ''],
        ],
        angular: [[FRAME, /<div class="cadre-apparence">[\s\S]*?<\/div>/, '']],
    },
});

const FILES = {
    react: {
        [FRAME]: 'cadre/cadre.tsx',
        menu: 'cadre/menu.tsx',
        'cadre.css': 'cadre/cadre.css',
        [SIGN_IN]: 'page.tsx',
    },
    angular: {
        [FRAME]: 'cadre/cadre.component.html',
        'cadre.component.css': 'cadre/cadre.component.css',
        'cadre.component.ts': 'cadre/cadre.component.ts',
        'page.component.ts': 'page.component.ts',
        [SIGN_IN]: 'page.component.html',
    },
};

// Écrit une casse dans l'interface d'un produit ; rend de quoi la retirer.
export async function breakFrame(subject, productRoot, name) {
    const stack = subject.react ? 'react' : 'angular';
    const before = new Map();
    for (const [file, from, to] of BREAKS[name][stack]) {
        const relative = FILES[stack][file];
        const path = join(
            productRoot,
            relative.startsWith('page.')
                ? subject.signInFolder
                : subject.frameFolder.replace(/cadre\/$/, ''),
            relative
        );
        const text = await readFile(path, 'utf8');
        const next = text.replace(from, to);
        if (next === text) throw new Error('FRAME_BREAK ' + name);
        if (!before.has(path)) before.set(path, text);
        await writeFile(path, next);
    }
    return async () => {
        for (const [path, text] of before) await writeFile(path, text);
    };
}
