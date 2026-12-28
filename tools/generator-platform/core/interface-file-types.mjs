// Motifs positifs de la table et de la cible Stylelint. Les motifs généraux
// d’analyse (JS, déclarations, etc.) ne donnent aucun droit d’écriture.
export const interfaceGroups = Object.freeze({
    AT: Object.freeze(['**/*.ts']),
    AH: Object.freeze(['**/*.html']),
    RT: Object.freeze(['**/*.ts', '**/*.tsx']),
    S: 'src/**/*.css',
});

// Partagé avec check-workspace par sérialisation. Examiner tout l’inventaire
// libre, sans glob de découverte qui pourrait masquer une entrée interdite.
export function checkInterfaceFiles(profile, prefix, paths, reject) {
    const { AT, AH, RT, S } = interfaceGroups;
    const patterns =
        profile === 'angular-pwa'
            ? [...AT, ...AH, S]
            : profile === 'react-spa'
              ? [...RT, S]
              : [];
    const extensions = patterns.map((pattern) => {
        const match = /^(?:src\/)?\*\*\/\*(\.[a-z]+)$/.exec(pattern);
        if (!match) throw new Error('INTERFACE_FILE_PATTERN ' + pattern);
        return match[1];
    });
    const invalid = [];
    for (const path of paths) {
        const parts = path.slice(prefix.length).split('/');
        const name = parts.at(-1);
        const example =
            parts.length === 2 &&
            parts[0] === 'essais' &&
            name.endsWith('.exemple.json');
        if (
            !path.startsWith(prefix) ||
            parts.some(
                (part) =>
                    !/^[a-zA-Z0-9_-][a-zA-Z0-9_.-]*$/.test(part) ||
                    /^(?:node_modules|dist)$/i.test(part)
            ) ||
            /\.(?:d|test)\.tsx?$/i.test(name) ||
            /(?:^|\.)config\.tsx?$/i.test(name) ||
            (!example &&
                !extensions.some((extension) => name.endsWith(extension)))
        )
            invalid.push('INTERFACE_FILE_TYPE ' + path);
    }
    if (invalid.length) reject(invalid.sort().join('\n'));
}

export const interfaceFileSupport = `const interfaceGroups = ${JSON.stringify(interfaceGroups)};
${checkInterfaceFiles.toString()}`;
