const definition = (description, source) =>
    Object.freeze({ description, source, origin: 'socle' });

export const SOCLE_MESSAGES = Object.freeze({
    'socle.navigation.skip': definition('Lien d’évitement', 'Aller au contenu'),
    'socle.navigation.open': definition(
        'Bouton du menu de navigation',
        'Navigation'
    ),
    'socle.navigation.label': definition(
        'Nom de la navigation',
        'Navigation principale'
    ),
});
