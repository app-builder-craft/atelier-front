// Ce qui se passe de travers sans qu'aucun geste ne soit en cause : une erreur
// du code, une ressource étrangère, une requête inattendue, un secret au
// journal. Chaque sorte porte son propre geste, donc ses deux phrases et son
// endroit ; elle n'est jamais mise sur le compte du geste qui passait par là.

// Une requête refusée ou un écran arrêté change toute la suite : ce qui échoue
// après n'est qu'une conséquence.
const CAUSES = new Set([
    ...['session-request', 'sign-in-request', 'undeclared'],
    ...['page-broken', 'frame-broken'],
]);
// Gestes qu'une erreur du code suffit à faire échouer.
const CONSEQUENCES = new Set([
    ...['sign-in', 'arrival', 'session', 'shell', 'turn'],
]);

// Type d'une erreur, et lui seul : son texte peut porter une donnée.
const typeOf = (name) => (/^[A-Z][A-Za-z]*Error$/.test(name) ? name : 'Error');

export async function watchFaults(page, { subject: s, secrets, screens }) {
    const faults = [];
    const pending = [];
    const state = { calm: false };
    // L'écran affiché, d'après l'adresse : il n'a pas toujours fini d'arriver.
    const screen = () => {
        const path = screens(page.url());
        const target = s.pages.find(({ path: pattern }) =>
            new RegExp(`^${pattern.replace(/:[^/]+/g, '[^/]+')}$`).test(path)
        );
        return target && s.titleOf(target);
    };
    const blame = (gesture, detail) => {
        const name = screen();
        if (!faults.some((f) => f.gesture === gesture && f.name === name))
            faults.push({ gesture, name, cause: detail });
    };
    page.on('pageerror', (error) => blame('page-error', typeOf(error.name)));
    page.on('console', (message) => {
        if (secrets.some((secret) => message.text().includes(secret)))
            blame('secret', `console.${message.type()}`);
        // Une erreur que le framework ou la coque a retenue finit au journal.
        if (message.type() !== 'error' || state.calm) return;
        for (const argument of message.args())
            pending.push(
                argument
                    .evaluate((value) =>
                        value instanceof Error ? value.name : ''
                    )
                    .then((name) => name && blame('page-error', typeOf(name)))
                    .catch(() => undefined)
            );
    });
    // La politique de sécurité du document coupe une adresse étrangère avant le
    // réseau : seul le navigateur le dit.
    await page.exposeFunction('fixtureBlocked', (directive, address) => {
        if (URL.canParse(address) && /^(?:https?|wss?):/.test(address))
            blame('foreign', `${directive} ${new URL(address).host}`);
    });
    await page.addInitScript(() =>
        document.addEventListener(
            'securitypolicyviolation',
            ({ effectiveDirective, blockedURI }) =>
                globalThis.fixtureBlocked(effectiveDirective, blockedURI)
        )
    );
    return {
        ...{ blame, screen, state },
        async seen() {
            await Promise.all(pending);
            return faults;
        },
    };
}

// Les refus d'un cas : ses fautes, puis le geste échoué s'il n'en découle pas.
export function conclude(faults, failure, broken) {
    // Même écran, même erreur : l'arrêt la dit déjà. Un écran arrêté n'a pas
    // toujours gardé son adresse.
    const same = ({ gesture, name }) =>
        gesture === 'page-error' && (!name || name === broken?.name);
    const kept = broken
        ? [
              { ...broken, cause: faults.find(same)?.cause ?? 'écran arrêté' },
              ...faults.filter((fault) => !same(fault)),
          ]
        : [...faults];
    const explained =
        kept.some(({ gesture }) => CAUSES.has(gesture)) ||
        (kept.length > 0 && CONSEQUENCES.has(failure?.gesture));
    return failure && !explained ? [...kept, failure] : kept;
}
