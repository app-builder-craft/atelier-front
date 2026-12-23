import { composedSession } from './session-protocol.mjs';
import { signInMessages } from './socle-messages.mjs';

// Textes de la page de connexion par code, tous rendus par la coque.
export const SIGN_IN_TEXTS = 'app.signin.';

const declared = ({ description, label }) => ({
    description,
    source: label,
    origin: 'conception',
});

// Page de connexion par code : la coque la rend, la conception la décrit. Le
// libellé et la description de chaque champ viennent du contrôle que l'action
// lie au champ du contrat. Un lien déclaré vers une page publique est rendu.
export function signInContent(design, session) {
    const { challenge, producer, reconnect_page_id } = composedSession(session);
    const { verification } = challenge;
    const page = design.pages.find(({ id }) => id === reconnect_page_id);
    const field = (action, name) => {
        const { control_id } = page.actions
            .find(({ id }) => id === action)
            .input_bindings.find(({ target_name }) => target_name === name);
        return declared(page.controls.find(({ id }) => id === control_id));
    };
    const links = page.actions.flatMap((action) => {
        const target = design.pages.find(
            ({ id }) => id === action.destination_page_id
        );
        return action.kind === 'navigate' && target?.access.mode === 'public'
            ? [
                  {
                      id: SIGN_IN_TEXTS + 'link.' + action.id,
                      action,
                      path: target.path,
                  },
              ]
            : [];
    });
    return {
        messages: {
            ...signInMessages,
            'app.signin.username': field(
                producer.action_id,
                challenge.username_field
            ),
            'app.signin.password': field(
                producer.action_id,
                challenge.password_field
            ),
            'app.signin.code': field(
                verification.producer.action_id,
                verification.code_field
            ),
            ...Object.fromEntries(
                links.map(({ id, action }) => [id, declared(action)])
            ),
        },
        links: links.map(({ id, path }) => ({ id, path })),
    };
}
