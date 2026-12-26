import { SOCLE_COLOR_SCHEME_KEY } from '../core/socle-names.mjs';
import { savePreference, spacingSource } from './spacing.mjs';

export function renderAngularColorScheme() {
    return `import { computed, DestroyRef, effect, inject, Injectable, provideAppInitializer, signal } from '@angular/core';
import { applyColorScheme, themeColor, type ResolvedColorScheme } from './theme';

${spacingSource}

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
    readonly spacing = signal<Spacing>(readSpacing());
    private readonly preference = signal<Preference>(readPreference());
    private readonly media = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-color-scheme: dark)') : undefined;
    private readonly dark = signal(this.media?.matches ?? false);
    readonly scheme = computed<ResolvedColorScheme>(() => {
        const preference = this.preference();
        return preference === 'system' ? (this.dark() ? 'dark' : 'light') : preference;
    });

    constructor() {
        applySpacing(this.spacing());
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
        save(preferenceKey, preference);
    }
}

${savePreference}

export const getSpacing = () => current?.spacing() ?? 'comfortable';

export function setSpacing(value: Spacing): void {
    if (!current) return;
    current.spacing.set(value);
    applySpacing(value);
    save(spacingKey, value);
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
