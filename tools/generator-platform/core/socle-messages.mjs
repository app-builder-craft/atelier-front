const definition = (description, source) =>
    Object.freeze({ description, source, origin: 'socle' });

const react = {
    'socle.access.denied.title': definition(
        'Titre du refus d’accès',
        'Accès refusé'
    ),
    'socle.access.denied.body': definition(
        'Corps du refus d’accès',
        'Vous ne disposez pas des droits nécessaires pour consulter cette page.'
    ),
};

const shared = {
    'socle.error.read': definition(
        'Erreur de lecture',
        'La lecture ne peut pas être effectuée.'
    ),
    'socle.error.session': definition(
        'Erreur de session',
        'La session ne peut pas être utilisée.'
    ),
    'socle.error.establish': definition(
        'Échec de l’établissement de la session',
        'La session ne peut pas être établie.'
    ),
    'socle.error.pending': definition(
        'Commande déjà en cours',
        'Une requête est déjà en cours.'
    ),
    'socle.error.request': definition(
        'Erreur de commande',
        'La requête ne peut pas être traitée.'
    ),
    'socle.noscript': definition(
        'Avertissement JavaScript indisponible',
        'JavaScript est nécessaire pour utiliser cette application.'
    ),
    'socle.page.pending': definition(
        'État de réalisation',
        'Cette page doit être réalisée depuis son contrat validé.'
    ),
    'socle.page.failed': definition(
        'Page non chargée',
        'La page n’a pas pu être chargée.'
    ),
    'socle.page.retry': definition('Bouton de rechargement', 'Réessayer'),
    'socle.language.label': definition('Choix de la langue', 'Langue'),
    'socle.color-scheme.label': definition('Choix du schéma', 'Apparence'),
    'socle.color-scheme.system': definition('Schéma du système', 'Système'),
    'socle.color-scheme.light': definition('Schéma clair', 'Clair'),
    'socle.color-scheme.dark': definition('Schéma sombre', 'Sombre'),
    'socle.navigation.skip': definition('Lien d’évitement', 'Aller au contenu'),
    'socle.navigation.open': definition(
        'Bouton du menu de navigation',
        'Navigation'
    ),
    'socle.navigation.label': definition(
        'Nom de la navigation',
        'Navigation principale'
    ),
};

const angular = {
    'socle.boot.failed': definition(
        'Erreur de démarrage',
        'L’application n’a pas pu démarrer.'
    ),
};

// Le catalogue livré reste commun. L’inventaire vérifie chaque pile
// selon les sites qu’elle rend (A2 Angular, A10 et A11 React).
export const SOCLE_MESSAGES = Object.freeze({
    ...react,
    ...shared,
    ...angular,
});

export const SOCLE_MESSAGES_BY_PROFILE = Object.freeze({
    'angular-pwa': Object.freeze({ ...shared, ...angular }),
    'react-spa': Object.freeze({ ...shared, ...react }),
});
