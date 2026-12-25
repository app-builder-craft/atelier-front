import { SOCLE_COLOR_SCHEME_KEY } from '../core/socle-names.mjs';

export function renderAngularColorScheme() {
    return `import { computed, DestroyRef, effect, inject, Injectable, provideAppInitializer, signal } from '@angular/core';
import { applyColorScheme, themeColor, type ResolvedColorScheme } from './theme';

export type Preference = 'system' | ResolvedColorScheme;
const preferenceKey = '${SOCLE_COLOR_SCHEME_KEY}';

function readPreference(): Preference {
    try {
        const value = localStorage.getItem(preferenceKey);
        if (value === 'system' || value === 'light' || value === 'dark') return value;
        if (value !== null) localStorage.removeItem(preferenceKey);
    } catch {
        // Un navigateur peut désactiver la mémoire locale.
    }
    return 'system';
}

@Injectable({ providedIn: 'root' })
class ThemePreferences {
    private readonly preference = signal<Preference>(readPreference());
    private readonly media = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-color-scheme: dark)') : undefined;
    private readonly dark = signal(this.media?.matches ?? false);
    readonly scheme = computed<ResolvedColorScheme>(() => {
        const preference = this.preference();
        return preference === 'system' ? (this.dark() ? 'dark' : 'light') : preference;
    });

    constructor() {
        const update = (event: MediaQueryListEvent) => this.dark.set(event.matches);
        this.media?.addEventListener('change', update);
        inject(DestroyRef).onDestroy(() => {
            this.media?.removeEventListener('change', update);
            if (current === this) current = undefined;
        });
        effect(() => {
            const preference = this.preference();
            const scheme = this.scheme();
            applyColorScheme(scheme);
            document.documentElement.style.colorScheme = preference === 'system' ? 'light dark' : preference;
            document.querySelector('meta[name="theme-color"]')?.setAttribute('content', themeColor('surface'));
        });
    }

    getPreference(): Preference { return this.preference(); }

    setPreference(preference: Preference): void {
        this.preference.set(preference);
        try {
            localStorage.setItem(preferenceKey, preference);
        } catch {
            // La préférence reste active dans cet onglet.
        }
    }
}

let current: ThemePreferences | undefined;

export const colorScheme = () => inject(ThemePreferences).scheme;
export const provideColorScheme = () => provideAppInitializer(() => {
    current = inject(ThemePreferences);
});

export const getPreference = () => current?.getPreference() ?? 'system';

export function setPreference(preference: Preference): void {
    current?.setPreference(preference);
}
`;
}
