// Pages saines qui portent les sondes. Chacune est jugée seule, comme
// témoin : tout message d'une sonde vient alors de la sonde.
const component = `import {
    Component,
    inject,
    InjectionToken,
    signal,
    type Injector,
    type Provider,
} from '@angular/core';

const TITRE = new InjectionToken<string>('titre');
const PAGE_COMPOSITION_PROVIDERS: Provider[] = [];
const ANNOUNCEMENTS = { attente: 'attente' };

@Component({
    selector: 'app-sonde',
    templateUrl: './sonde.html',
    providers: [...PAGE_COMPOSITION_PROVIDERS],
    host: {
        '(window:offline)': 'online.set(false)',
    },
})
export class Sonde {
    readonly online = signal(true);
    readonly annonce = ANNOUNCEMENTS.attente;
    readonly titre = inject(TITRE);
}
export type Contexte = Injector;
`;
const module = `const ANNOUNCEMENTS = { attente: 'attente' };
export const annonce = ANNOUNCEMENTS.attente;
`;
const template = `<main>
    <h1>{{ titre }}</h1>
</main>
`;
const view = `import { Link } from 'react-router';

interface Valeurs {
    t: string;
    source: string;
    target: string;
    view: string;
    valeur: { defaultView: string };
    values: Record<string, string>;
    items: { id: string; parent: { name: string } }[];
    agir: (valeur: unknown) => void;
}

export function Page(p: Valeurs) {
    return (
        <main aria-label={p.t}>
            <Link to="/">{p.t}</Link>
        </main>
    );
}
`;
const sheet = `.sonde {
    display: grid;
}
`;

export const PAGES = {
    'angular-pwa': [
        ['page.ts', component],
        ['page.html', template],
        ['page.css', sheet],
    ],
    'react-spa': [
        ['page.ts', module],
        ['vue.tsx', view],
        ['page.css', sheet],
    ],
};

const lines = (text) => text.split('\n').length - 1;

// Fichier à juger et lignes occupées par la sonde.
export function place({ file, mode, find, text }, angular, index) {
    const extension = /\.(\w+)$/.exec(file)[1].replace('scss', 'css');
    const path = `sonde-${index}.${extension}`;
    const whole = { path, source: text, range: [1, Infinity] };
    if (extension === 'tsx' && !/^(?:import|export|function)\b/m.test(text)) {
        const source =
            view +
            `\nexport function Sonde(p: Valeurs) {\n    return (\n        <section aria-label={p.t}>\n            ${text}\n        </section>\n    );\n}\n`;
        const line = lines(view) + 5;
        return { path, source, range: [line, line] };
    }
    if (!mode) return whole;
    const page = {
        html: template,
        css: sheet,
        ts: angular ? component : module,
    }[extension];
    if (mode === 'prepend')
        return { path, source: text + page, range: [1, lines(text)] };
    if (mode === 'append')
        return {
            path,
            source: page + text,
            range: [lines(page) + 1, Infinity],
        };
    const parts = page.split(find);
    if (mode !== 'replace' || parts.length !== 2)
        throw new Error('CORPUS_PAGE ' + find);
    const line = lines(parts[0]) + 1;
    return {
        path,
        source: parts.join(find + text),
        range: [line, line + lines(text)],
    };
}
