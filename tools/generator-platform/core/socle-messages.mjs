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
    'socle.color-scheme.label': definition('Choix du schéma', 'Couleurs'),
    'socle.color-scheme.system': definition('Schéma du système', 'Automatique'),
    'socle.color-scheme.light': definition('Schéma clair', 'Clair'),
    'socle.color-scheme.dark': definition('Schéma sombre', 'Sombre'),
    'socle.display.label': definition('Bouton des réglages', 'Affichage'),
    'socle.spacing.label': definition('Choix de l’espacement', 'Espacement'),
    'socle.spacing.comfortable': definition(
        'Espacement courant',
        'Confortable'
    ),
    'socle.spacing.compact': definition('Espacement réduit', 'Compact'),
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

// Dits une fois par la coque, à la page de connexion, pour toute session.
export const sessionMessages = Object.freeze({
    'socle.session.expired': definition(
        'Retour à la connexion après une session expirée',
        'Votre session a expiré. Reconnectez-vous.'
    ),
    'socle.session.unconfirmed': definition(
        'Déconnexion que le service n’a pas confirmée',
        'Votre session est fermée ici, mais le service n’a pas confirmé la déconnexion.'
    ),
});

export const signInMessages = Object.freeze({
    'app.signin.title': definition('Titre du formulaire', 'Connexion'),
    'app.signin.username': definition('Compte', 'Identifiant'),
    'app.signin.password': definition('Secret du compte', 'Mot de passe'),
    'app.signin.login': definition('Envoyer les identifiants', 'Se connecter'),
    'app.signin.step': definition('Titre de l’étape du code', 'Saisie du code'),
    'app.signin.code': definition('Code temporaire', 'Code de vérification'),
    'app.signin.verify': definition('Vérifier le code', 'Valider le code'),
    'app.signin.resend': definition(
        'Demander un autre code',
        'Renvoyer le code'
    ),
    'app.signin.cancel': definition('Abandonner la connexion', 'Annuler'),
    'app.signin.refused': definition(
        'Refus',
        'Connexion refusée. Vérifiez votre saisie.'
    ),
    'app.signin.unavailable': definition(
        'Panne, coupure ou réponse illisible',
        'Le service est indisponible. Réessayez dans un instant.'
    ),
    'app.signin.expired': definition(
        'Expiration',
        'Le code a expiré. Reconnectez-vous.'
    ),
    'app.signin.limited': definition(
        'Limitation sans délai',
        'Trop de tentatives. Réessayez plus tard.'
    ),
    'app.signin.wait': definition(
        'Limitation avec délai',
        'Patientez avant de demander un autre code.'
    ),
    'app.signin.delay': definition(
        'Suivi du nombre de secondes à attendre',
        'Attente en secondes :'
    ),
    'app.signin.lifetime': definition(
        'Suivi du nombre de secondes de validité du code',
        'Validité du code en secondes :'
    ),
    'app.signin.sent': definition(
        'Confirmation du renvoi',
        'Un nouveau code a été envoyé.'
    ),
});
