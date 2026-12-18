import { createHash } from 'node:crypto';

const reserved = /^(?:index|models|con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
const digest = (value) =>
    createHash('sha256').update(value).digest('hex').slice(0, 16);

// NAME_MAX porte sur le composant entier, extension comprise.
export function clientFileName(name, extension = '') {
    if (Buffer.byteLength(name + extension) <= 255) return name + extension;
    const suffix = '-' + digest(name) + extension;
    const available = 255 - Buffer.byteLength(suffix);
    let prefix = '';
    let length = 0;
    for (const character of name) {
        const size = Buffer.byteLength(character);
        if (length + size > available) break;
        prefix += character;
        length += size;
    }
    return prefix + suffix;
}

const segments = (path) => path.split('/').filter(Boolean);

function commonPrefix(paths) {
    if (!paths.length) return 0;
    const first = paths[0];
    let length = first.length;
    for (const path of paths) {
        let index = 0;
        while (index < length && first[index] === path[index]) index++;
        length = index;
    }
    return length;
}

export function operationDomains(operations) {
    const paths = operations.map((operation) => segments(operation.path));
    const prefix = commonPrefix(paths);
    const owners = new Map();
    const domains = new Map();
    for (const [i, operation] of operations.entries()) {
        const label = operation.tags?.[0] ?? paths[i][prefix] ?? 'default';
        const normalized = label
            .normalize('NFKD')
            .replace(/\p{M}/gu, '')
            .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
            .replace(/[^A-Za-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '')
            .toLowerCase();
        const name = clientFileName(
            /^[a-z]/.test(normalized) ? normalized : 't-' + digest(label)
        );
        if (!owners.has(name)) owners.set(name, new Set());
        owners.get(name).add(label);
        domains.set(operation.id, name);
    }
    return new Map(
        [...domains].map(([id, name]) => [
            id,
            reserved.test(name) ||
            /^(?:index|con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(id)
                ? { refusal: 'CLIENT_GROUP_RESERVED' }
                : owners.get(name).size !== 1
                  ? { refusal: 'CLIENT_GROUP_COLLISION' }
                  : { name },
        ])
    );
}
