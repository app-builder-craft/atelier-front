const categories = new Set(['zero', 'one', 'two', 'few', 'many', 'other']);
const name = /[A-Za-z_][A-Za-z0-9_]*/y;
const word = /[A-Za-z_][A-Za-z0-9_-]*/y;
const exact = /=-?[0-9]+/y;
const space = /[ \t\r\n]*/y;
const markup = /<[A-Za-z/!?]/;

function refuse(code, position) {
    throw new Error(`${code} ${position}`);
}

export function parseIcuMessage(text) {
    if (typeof text !== 'string') refuse('ICU_SYNTAX', 0);
    if (text.includes('#')) refuse('ICU_POUND', text.indexOf('#'));
    const control = /(?!\n)[\p{Cc}\p{Bidi_Control}]/u.exec(text);
    if (control) refuse('ICU_CONTROL', control.index);
    const tag = markup.exec(text);
    if (tag) refuse('ICU_MARKUP', tag.index);
    const escape = /'(?=[{}])/.exec(text);
    if (escape) refuse('ICU_ESCAPE', escape.index);

    let position = 0;
    function read(pattern) {
        pattern.lastIndex = position;
        const match = pattern.exec(text);
        if (match) position = pattern.lastIndex;
        return match?.[0];
    }
    function expect(character) {
        if (text[position] !== character) refuse('ICU_SYNTAX', position);
        ++position;
    }
    function cases(kind, depth) {
        const options = [];
        const seen = new Set();
        read(space);
        while (position < text.length && text[position] !== '}') {
            if (kind === 'plural' && /^offset\s*:/.test(text.slice(position)))
                refuse('ICU_OFFSET', position);
            const selector = (kind === 'plural' && read(exact)) || read(word);
            if (!selector) refuse('ICU_SYNTAX', position);
            if (
                kind === 'plural' &&
                !selector.startsWith('=') &&
                !categories.has(selector)
            )
                refuse('ICU_PLURAL_CATEGORY', position);
            const key = selector.startsWith('=')
                ? '=' + BigInt(selector.slice(1)).toString()
                : selector;
            if (seen.has(key)) refuse('ICU_DUPLICATE_CASE', position);
            seen.add(key);
            read(space);
            expect('{');
            options.push({ selector: key, body: message(depth + 1) });
            expect('}');
            read(space);
        }
        if (!seen.has('other')) refuse('ICU_MISSING_OTHER', position);
        return options;
    }
    function argument(depth) {
        expect('{');
        read(space);
        const variable = read(name);
        if (!variable) refuse('ICU_SYNTAX', position);
        read(space);
        if (text[position] === '}') {
            ++position;
            return { type: 'argument', name: variable };
        }
        expect(',');
        read(space);
        const kind = read(word);
        if (!kind) refuse('ICU_SYNTAX', position);
        if (kind === 'selectordinal') refuse('ICU_SELECTORDINAL', position);
        if (kind !== 'plural' && kind !== 'select')
            refuse('ICU_FORMAT', position);
        read(space);
        expect(',');
        const options = cases(kind, depth);
        expect('}');
        return { type: kind, name: variable, cases: options };
    }
    function message(depth) {
        if (depth > 128) refuse('ICU_DEPTH', position);
        const nodes = [];
        while (position < text.length && text[position] !== '}') {
            if (text[position] === '{') {
                nodes.push(argument(depth));
                continue;
            }
            const start = position;
            while (
                position < text.length &&
                text[position] !== '{' &&
                text[position] !== '}'
            )
                ++position;
            nodes.push({ type: 'text', value: text.slice(start, position) });
        }
        return nodes;
    }

    const tree = message(0);
    if (position !== text.length) refuse('ICU_SYNTAX', position);
    return tree;
}

function visit(tree, callback) {
    for (const node of tree) {
        callback(node);
        for (const { body } of node.cases ?? []) visit(body, callback);
    }
}

export function icuArguments(tree) {
    const argumentsFound = new Set();
    visit(tree, (node) => {
        if (node.type !== 'text') argumentsFound.add(node.name);
    });
    return argumentsFound;
}

export function icuPluralCases(tree) {
    const byVariable = new Map();
    visit(tree, (node) => {
        if (node.type !== 'plural') return;
        let casesFound = byVariable.get(node.name);
        if (!casesFound) byVariable.set(node.name, (casesFound = new Set()));
        for (const { selector } of node.cases) casesFound.add(selector);
    });
    return byVariable;
}
