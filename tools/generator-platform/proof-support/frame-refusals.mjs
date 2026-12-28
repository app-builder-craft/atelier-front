// Un refus tient en deux phrases : ce qu'une personne ne peut pas faire, puis
// quoi écrire et où. Un geste par entrée ; les cas du navigateur nomment le
// geste en cours (`j.about`), et l'échec prend ses deux phrases ici.
const code = (text) => `\`${text}\``;

// `s` : l'application (`frame-subject.mjs`) ; `name` : le nom ou le texte en
// cause, quand le geste en porte un.
const gestures = {
    // Cadre.
    skip: (s) => [
        `Au clavier, une personne ne peut pas aller droit au contenu : aucun lien ne s’appelle « ${s.text('socle.navigation.skip')} ».`,
        `écrire en premier un lien avec ce texte et l’adresse ${code(s.react ? 'frame.anchor(frame.content.id)' : 'frame.anchor(frame.contentId)')}`,
        'frame',
        'socle.navigation.skip',
    ],
    'skip-effect': (s) => [
        `Au clavier, le lien « ${s.text('socle.navigation.skip')} » reste caché, quitte la page ou n’atteint pas le contenu.`,
        `le montrer au focus et lui donner l’adresse ${code(s.react ? 'frame.anchor(frame.content.id)' : 'frame.anchor(frame.contentId)')}`,
        'frame',
    ],
    content: (s) => [
        'Au clavier ou au lecteur d’écran, une personne ne sait pas que la page a changé.',
        s.react
            ? `étaler ${code('{...frame.content}')} sur ${code('<main>')}`
            : `poser ${code('appFrameContent')} sur ${code('<main>')}`,
        'frame',
    ],
    logout: (s) => [
        `Une personne ne peut pas se déconnecter : aucun bouton ne s’appelle « ${s.text('app.logout')} ».`,
        `poser un bouton avec ce texte (${code('app.logout')}) qui appelle ${code('frame.signOut()')} ; s’il est rangé, le bouton qui le montre porte ${code('aria-expanded')}`,
        'frame',
        'app.logout',
    ],
    'logout-effect': (s) => [
        `Une personne clique sur « ${s.text('app.logout')} » et reste connectée.`,
        `appeler ${code('frame.signOut()')} au clic de ce bouton`,
        'frame',
    ],
    'logout-wait': () => [
        'Quand le service tarde, une personne ne voit pas que sa déconnexion est en cours.',
        `rendre le bouton inactif tant que ${code('frame.signingOut')} est vrai, par ${code('aria-disabled')}`,
        'frame',
    ],
    menu: (s) => [
        `Une personne ne trouve pas le menu : aucune navigation ne s’appelle « ${s.text('socle.navigation.label')} ».`,
        `mettre les entrées de ${code('frame.menu')} dans un ${code('<nav>')} qui porte ce nom`,
        'frame',
        'socle.navigation.label',
    ],
    'menu-button': (s) => [
        `Sur un téléphone, une personne ne peut pas ouvrir le menu : aucun bouton ne s’appelle « ${s.text('socle.navigation.open')} ».`,
        s.react
            ? `poser un bouton avec ce texte et y étaler ${code('{...frame.menuButton}')}`
            : `poser un bouton avec ce texte et ${code('appFrameMenuButton')}`,
        'frame',
        'socle.navigation.open',
    ],
    'menu-state': () => [
        'Une personne ne sait pas si le menu est ouvert, ou le clavier perd sa place quand il se ferme.',
        `montrer le menu selon ${code('frame.menuOpen')}, sans autre état dans la page`,
        'frame',
    ],
    'menu-entries': () => [
        'Le menu ne montre pas exactement ce que le service envoie à cette personne.',
        `n’y afficher que ${code('frame.menu')}, en entier ; un autre lien se met dans une page`,
        'frame',
    ],
    group: () => [
        'Au clavier, une personne ne peut pas ouvrir ou fermer un groupe du menu.',
        `faire du nom du groupe un ${code('<button>')} qui appelle ${code('frame.toggleGroup(item.id)')}`,
        'frame',
    ],
    'group-state': () => [
        'Au lecteur d’écran, une personne ne sait pas si un groupe du menu est ouvert.',
        `poser ${code('aria-expanded')} sur le bouton du groupe, avec la valeur ${code('item.open')}`,
        'frame',
    ],
    current: () => [
        'Dans le menu, une personne ne sait pas quelle page est ouverte.',
        `poser ${code('aria-current')} sur chaque lien, avec la valeur ${code('item.current')}`,
        'frame',
    ],
    notice: (s, name) => [
        `Une personne n’apprend pas ce qui est arrivé à sa session : « ${name} » n’est pas annoncé.`,
        `afficher ${code(s.react ? 'frame.notice' : 'frame.notice()')} dans un élément ${code('role="status"')} toujours présent`,
        'frame',
    ],
    language: (s, name) => [
        `Une personne ne peut pas choisir sa langue avant de se connecter : aucun lien ne s’appelle « ${name} ».`,
        `écrire un lien par langue de ${code(s.react ? 'frame.languages' : 'frame.languages()')}, avec son ${code('label')} et son ${code('href')} ; s’ils sont rangés, le bouton qui les montre porte ${code('aria-expanded')}`,
        'frame',
    ],
    scheme: (s) => [
        `Une personne choisit « ${s.text('socle.color-scheme.dark')} » et l’écran ne change pas.`,
        `appeler ${code('frame.setScheme(…)')} au choix, ou retirer ce réglage, qui est facultatif`,
        'frame',
    ],
    title: (s) => [
        `Sur un téléphone, le nom « ${s.text('app.title')} » est coupé au milieu d’un mot.`,
        `lui laisser une largeur minimale et retirer ${code('overflow-wrap: anywhere')}`,
        'frame',
    ],
    narrow: () => [
        'Sur un téléphone, une personne doit faire défiler l’écran de côté.',
        'laisser passer les éléments à la ligne et ne fixer aucune largeur',
        'frame',
    ],
    // Page de connexion.
    'sign-in': (s) => [
        'Une personne ne peut pas se connecter : le formulaire n’a pas ses champs.',
        s.form === 'direct'
            ? 'écrire un champ par contrôle que la description lie à la connexion'
            : s.react
              ? `étaler ${code('signIn.form')}, ${code('signIn.fields.username')} et ${code('signIn.fields.password')}`
              : `poser ${code('appSignInForm')} sur le formulaire et ${code('appSignInField')} sur chaque champ`,
        'signIn',
    ],
    field: (s, name) => [
        `Une personne ne sait pas quoi écrire : aucun champ ne s’appelle « ${name} ».`,
        `donner au champ un ${code('<label>')} avec ce texte`,
        'signIn',
        'label',
    ],
    submit: (s, name) => [
        `Une personne ne peut pas valider sa saisie : aucun bouton ne s’appelle « ${name} ».`,
        `poser un ${code('<button type="submit">')} avec ce texte dans le formulaire`,
        'signIn',
        'label',
    ],
    'sign-in-notice': (s, name) => [
        `Une personne ne sait pas pourquoi elle n’entre pas : « ${name} » n’est pas affiché, ou pas annoncé.`,
        `afficher ${code(s.react ? 'signIn.notice' : 'signIn.notice()')} dans un élément ${code('role="status"')} d’identifiant ${code('signIn.noticeId')}`,
        'signIn',
    ],
    step: (s) => [
        'Une personne ne sait pas quelle étape de la connexion est ouverte.',
        s.react
            ? `étaler ${code('{...signIn.title}')} sur le titre et l’écrire selon ${code('signIn.step')}`
            : `poser ${code('appSignInTitle')} sur le titre et l’écrire selon ${code('signIn.step()')}`,
        'signIn',
    ],
    lifetime: (s) => [
        'Une personne ne sait pas combien de temps son code reste valable.',
        `afficher ${code(s.react ? 'signIn.lifetime' : 'signIn.lifetime()')} dans un élément d’identifiant ${code('signIn.lifetimeId')}`,
        'signIn',
    ],
    resend: (s) => [
        `Une personne qui n’a pas reçu son code ne peut pas en demander un autre : aucun bouton ne s’appelle « ${s.text('app.signin.resend')} ».`,
        `poser un bouton avec ce texte, actif selon ${code('signIn.canResend')}, qui appelle ${code('signIn.resend()')}`,
        'signIn',
        'app.signin.resend',
    ],
    cancel: (s) => [
        `Une personne ne peut pas abandonner le code pour changer de compte : aucun bouton ne s’appelle « ${s.text('app.signin.cancel')} ».`,
        `poser un bouton avec ce texte, montré selon ${code('signIn.canCancel')}, qui appelle ${code('signIn.cancel()')}`,
        'signIn',
        'app.signin.cancel',
    ],
    link: (s, name) => [
        `Depuis la connexion, une personne ne peut pas ouvrir une page publique décrite : aucun lien ne s’appelle « ${name} ».`,
        'écrire ce lien vers la page que la description désigne',
        'signIn',
        'label',
    ],
    // Partout.
    focus: (s, name) => [
        `Au clavier, une personne ne voit pas où elle est : « ${name} » ne change pas d’aspect.`,
        `retirer ${code('outline: none')} des styles, ou dessiner un autre contour`,
        'both',
    ],
    accessible: (s, name, target) => [
        `Des personnes ne peuvent pas lire ou employer cet écran : ${name}.`,
        `corriger l’élément ${code(target)}`,
        'both',
    ],
    'sign-in-wait': () => [
        'Quand le service tarde, une personne ne voit pas que sa connexion est en cours.',
        `rendre le bouton et les champs inactifs tant que ${code('signIn.busy')} est vrai`,
        'signIn',
    ],
    'sign-in-request': () => [
        'Une personne valide sa connexion, et rien ne part, ou autre chose que ce qu’elle a écrit.',
        'envoyer la saisie telle quelle, une seule fois, par la commande que la description lie à cette page',
        'signIn',
    ],
    'logout-early': (s) => [
        `Une personne sans session voit « ${s.text('app.logout')} ».`,
        `ne montrer ce bouton que si ${code(s.react ? 'frame.connected' : 'frame.connected()')} est vrai`,
        'frame',
    ],
    'notice-stale': (s, name) => [
        `Une personne lit un avis périmé : « ${name} » reste affiché.`,
        `afficher ${code(s.react ? 'frame.notice' : 'frame.notice()')} tel quel, sans en garder de copie`,
        'frame',
    ],
    // Fautes du code de l'application, où qu'elles se produisent.
    'page-error': (s, name) => [
        `Écran ${name} : une erreur du code interrompt ce que la personne fait.`,
        'corriger l’erreur que la console du navigateur montre sur cet écran',
        'interface',
    ],
    'page-broken': (s, name) => [
        `Une personne ne voit pas l’écran « ${name} » : une erreur du code l’arrête en s’ouvrant.`,
        'corriger dans cette page l’erreur que la console du navigateur montre',
        'pages',
    ],
    'frame-broken': (s, name) => [
        `Une personne ne voit ni menu ni page sur l’écran « ${name} » : une erreur du code arrête le cadre.`,
        'corriger l’erreur que la console du navigateur montre',
        'frame',
    ],
    foreign: (s, name) => [
        `Écran ${name} : une personne ne voit pas une ressource, demandée à un autre site et bloquée par la coque.`,
        'remplacer cette adresse par une ressource de l’application',
        'interface',
    ],
    undeclared: (s, name) => [
        `Écran ${name} : une demande au service échoue, faute de contrat qui la décrive.`,
        'passer par une lecture ou une commande du socle, sans composer d’adresse',
        'interface',
    ],
    secret: (s, name) => [
        `Écran ${name} : un secret de la personne est écrit dans la console du navigateur.`,
        'retirer cette écriture',
        'interface',
    ],
    leftover: () => [
        'Une donnée de la personne reste dans le navigateur quand sa session est fermée.',
        'ne rien écrire dans le stockage du navigateur ; le socle garde seul la session',
        'interface',
    ],
    // Une page peut en être la cause, ou le socle : les deux sont dits.
    arrival: (s, name) => [
        `Une personne n’arrive pas sur l’écran « ${name} », que son lien ou sa session ouvre.`,
        `retirer toute navigation que cette page fait d’elle-même en s’ouvrant ; s’il n’y en a pas, lancer ${code('update-app')} et signaler le cas`,
        'pages',
    ],
    turn: () => [
        'Quand une recherche change l’adresse, le clavier quitte l’endroit où la personne était.',
        `ne pas déplacer le focus quand seul un paramètre change ; si rien ne le fait, lancer ${code('update-app')} et signaler le cas`,
        'interface',
    ],
    // Moteur et coque, scellés : l'auteur n'a rien à y écrire.
    shell: () => [
        'Une personne reste bloquée quand une page ne se charge pas.',
        `la coque scellée ne tient pas sa promesse ; lancer ${code('update-app')}, puis signaler le cas`,
    ],
    session: () => [
        'La session d’une personne ne s’ouvre pas, ou ne se ferme pas entièrement.',
        `le socle scellé ne tient pas sa promesse ; lancer ${code('update-app')}, puis signaler le cas`,
    ],
    resource: () => [
        'Une ressource demandée manque dans la construction ou sort de sa racine.',
        'vérifier l’adresse et construire de nouveau',
    ],
    popup: () => [
        'Une fenêtre imprévue s’ouvre.',
        'laisser le parcours dans son onglet',
    ],
    websocket: () => [
        'Une connexion WebSocket imprévue est demandée.',
        'vérifier le trafic de la page et les opérations déclarées',
    ],
    'session-request': () => [
        'Le service reçoit une demande de session que personne n’a faite.',
        `le socle scellé ne tient pas sa promesse ; lancer ${code('update-app')}, puis signaler le cas`,
    ],
};

export const GESTURES = Object.freeze(Object.keys(gestures));

// Où changer un nom : la description si son auteur l'a écrit, nulle part
// sinon. Un autre mot écrit dans la page seule reste refusé.
function rename(subject, id) {
    if (!id) return '';
    return id === 'label' || subject.described(id)
        ? ` ; pour un autre mot, le changer dans ${subject.designPath}, puis lancer ${code('extract:messages')} et ${code('update-app')}`
        : ' ; ce mot est celui de l’atelier, la page le garde';
}

export function refusalText(subject, { gesture, name, target }) {
    const [cannot, write, place, id] = gestures[gesture](
        subject,
        ...[name, target]
    );
    const page = subject.pages.find((entry) => subject.titleOf(entry) === name);
    const folders = {
        frame: [subject.frameFolder],
        signIn: [subject.signInFolder],
        both: [subject.frameFolder, subject.signInFolder].filter(Boolean),
        pages: [subject.pagesFolder + (page ? page.id + '/' : '')],
        interface: [subject.interfaceFolder],
    }[place];
    const sentence = folders
        ? `Dans ${folders.join(' ou ')}, ${write}`
        : write.charAt(0).toUpperCase() + write.slice(1);
    return `${cannot}\n${sentence}${rename(subject, id)}.`;
}
