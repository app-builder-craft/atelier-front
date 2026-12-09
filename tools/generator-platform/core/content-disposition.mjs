// Lot 2, étape C, commit 9 (conception v1 § 4.4 point 5 ; remise de l'étape
// C, L-9-3) : nom d'un fichier téléchargé, tiré de l'en-tête
// `Content-Disposition` (RFC 6266, paramètre étendu RFC 8187). Seule source
// de la règle : la fonction est du JavaScript dont le texte est aussi du
// TypeScript strict ; elle est rendue telle quelle dans le décodeur d'une
// lecture de fichier (`Function.prototype.toString`) et éprouvée ici sous
// Node.
//
// - L'en-tête est lu EN ENTIER, paramètre par paramètre : un paramètre mal
//   formé ou répété rend l'en-tête inexploitable (aucun nom).
// - `filename*` (UTF-8 seulement, RFC 8187 § 3.2.1) prime ; sinon
//   `filename`, admis s'il est en ASCII imprimable (RFC 6266 § 4.3 : seul
//   l'ASCII est interopérable).
// - Le nom garde son dernier segment (ni `/` ni `\`, RFC 6266 § 4.3), sans
//   caractère de contrôle (C0, U+007F, C1) ni contrôle bidirectionnel
//   (U+061C, U+200E, U+200F, U+202A à U+202E, U+2066 à U+2069 : un RLO
//   ferait lire `facture<RLO>gnp.exe` comme une image `.png`), ni vide, ni `.`
//   ou `..`, de 255 caractères au plus ; sinon aucun nom (`null`), et
//   l'appelant choisit le sien. Correction après le relecteur B de l'étape C
//   (B-7) : C1 et contrôles bidirectionnels ajoutés.
export function dispositionFileName(header = '') {
    const token = "[!#$%&'*+.^_`|~0-9A-Za-z-]+";
    const parameter = new RegExp(
        `\\s*;\\s*(${token})\\s*=\\s*("(?:[^"\\\\]|\\\\[\\s\\S])*"|${token})`,
        'y'
    );
    const type = new RegExp(`^\\s*${token}`).exec(header);
    if (type === null) return null;
    let plain = '';
    let extended = '';
    let seen = '';
    parameter.lastIndex = type[0].length;
    while (parameter.lastIndex < header.length) {
        const start = parameter.lastIndex;
        const match = parameter.exec(header);
        if (match === null) {
            if (/^\s*;?\s*$/.test(header.slice(start))) break;
            return null;
        }
        const key = match[1].toLowerCase();
        if (seen.includes(` ${key} `)) return null;
        seen += ` ${key} `;
        const raw = match[2];
        const value = raw.startsWith('"')
            ? raw.slice(1, -1).replace(/\\([\s\S])/g, '$1')
            : raw;
        if (key === 'filename') plain = value;
        if (key === 'filename*') extended = value;
    }
    let name = '';
    const parts =
        /^utf-8'[A-Za-z0-9-]*'((?:%[0-9A-Fa-f]{2}|[!#$&+.^_`|~0-9A-Za-z-])+)$/i.exec(
            extended
        );
    if (parts !== null) {
        try {
            name = decodeURIComponent(parts[1]);
        } catch {
            name = '';
        }
    }
    if (name === '' && /^[ -~]+$/.test(plain)) name = plain;
    const segment = (name.split(/[/\\]/).pop() ?? '').trim();
    if (
        segment === '' ||
        segment === '.' ||
        segment === '..' ||
        segment.length > 255 ||
        [...segment].some(
            (char) =>
                char < ' ' ||
                (char >= '\u007f' && char <= '\u009f') ||
                '\u061c\u200e\u200f\u202a\u202b\u202c\u202d\u202e\u2066\u2067\u2068\u2069'.includes(
                    char
                )
        )
    )
        return null;
    return segment;
}

export const CONTENT_DISPOSITION_SOURCE = String(dispositionFileName);
