import { SOCLE_COLOR_SCHEME_KEY } from '../core/socle-names.mjs';
import { savePreference, spacingSource } from './spacing.mjs';

export function renderReactColorScheme() {
    return `import { useSyncExternalStore } from 'react';
import { applyColorScheme, themeColor, type ResolvedColorScheme } from './theme';

${spacingSource}

export type Preference = 'system' | ResolvedColorScheme;
const preferenceKey = '${SOCLE_COLOR_SCHEME_KEY}';
const listeners = new Set<() => void>();
let spacing: Spacing = 'comfortable';
let preference: Preference = 'system';
let scheme: ResolvedColorScheme = 'light';
let media: MediaQueryList | undefined;

function sync(): void {
    scheme = preference === 'system' ? (media?.matches ? 'dark' : 'light') : preference;
    applyColorScheme(scheme);
    document.documentElement.style.colorScheme = preference === 'system' ? 'light dark' : preference;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', themeColor('surface'));
    for (const listener of listeners) listener();
}

export function initializeColorScheme(): void {
    if (media) return;
    spacing = readSpacing();
    applySpacing(spacing);
    try {
        const value = localStorage.getItem(preferenceKey);
        if (value === 'system' || value === 'light' || value === 'dark') preference = value;
        else if (value !== null) localStorage.removeItem(preferenceKey);
    } catch {
        // Un navigateur peut désactiver la mémoire locale.
    }
    media = window.matchMedia('(prefers-color-scheme: dark)');
    media.addEventListener('change', sync);
    sync();
}

${savePreference}

export const getSpacing = () => spacing;

export function setSpacing(value: Spacing): void {
    spacing = value;
    applySpacing(value);
    save(spacingKey, value);
    for (const listener of listeners) listener();
}

export const getPreference = () => preference;

export function setPreference(value: Preference): void {
    preference = value;
    save(preferenceKey, value);
    sync();
}

export function subscribePreference(listener: () => void): () => void {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
}

export function useColorScheme(): ResolvedColorScheme {
    return useSyncExternalStore(subscribePreference, () => scheme, () => 'light');
}
`;
}
