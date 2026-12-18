export function replaceExactly(source, pattern, replacement, expected = 1) {
    if (pattern instanceof RegExp && !pattern.global)
        pattern = new RegExp(pattern.source, pattern.flags + 'g');
    const count =
        typeof source !== 'string'
            ? 0
            : typeof pattern === 'string'
              ? source.split(pattern).length - 1
              : (source.match(pattern)?.length ?? 0);
    if (count !== expected)
        throw new Error(
            `ANGULAR_DELIVERY_REPLACEMENT ${pattern} attendu=${expected} reçu=${count}`
        );
    return source.replaceAll(
        pattern,
        typeof replacement === 'function' ? replacement : () => replacement
    );
}

export function replaceSequence(source, steps) {
    return steps.reduce((text, step) => replaceExactly(text, ...step), source);
}
