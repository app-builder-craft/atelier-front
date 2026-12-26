import { SOCLE_SPACING_KEY } from '../core/socle-names.mjs';

export const compactMedia = '(min-width: 48rem) and (pointer: fine)';
export const compactSelector = 'html[data-socle-spacing="compact"]';

export const savePreference = `function save(key: typeof preferenceKey | typeof spacingKey, value: Preference | Spacing): void {
    try {
        localStorage.setItem(key, value);
    } catch {
        // Le choix reste actif dans cet onglet.
    }
}`;

export const spacingSource = `export type Spacing = 'comfortable' | 'compact';
const spacingKey = '${SOCLE_SPACING_KEY}';

function readSpacing(): Spacing {
    try {
        const value = localStorage.getItem(spacingKey);
        if (value === 'compact' || value === 'comfortable') return value;
        if (value !== null) localStorage.removeItem(spacingKey);
    } catch {
        // Le navigateur peut désactiver la mémoire locale.
    }
    return 'comfortable';
}

function applySpacing(value: Spacing): void {
    document.documentElement.dataset['socleSpacing'] = value;
}`;
