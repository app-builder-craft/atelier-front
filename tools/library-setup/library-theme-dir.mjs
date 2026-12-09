import { REFERENCE_THEME_DIR } from './qualified-adapters.mjs';

export function libraryThemeDir(mode = 'internal') {
    if (mode !== 'internal') throw new Error('EXTERNAL_LIBRARY_THEME_PENDING');
    return REFERENCE_THEME_DIR;
}
