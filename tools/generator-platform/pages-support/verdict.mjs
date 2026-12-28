const count = (values) => {
    const counts = new Map();
    for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
    return counts;
};

export function verdict(due, discovered, finished) {
    const problems = [];
    if (!due.length) problems.push('AUCUN_ESSAI');
    const expected = count(due.map(({ title }) => title));
    const actual = count(discovered);
    for (const key of new Set([...expected.keys(), ...actual.keys()]))
        if (expected.get(key) !== 1 || actual.get(key) !== 1)
            problems.push('SELECTION ' + key);

    for (const { title, steps } of due) {
        const results = finished.get(title);
        const [result] = results ?? [];
        const got = count(result?.steps ?? []);
        if (
            results?.length !== 1 ||
            result.status !== 'passed' ||
            result.retry !== 0 ||
            got.size !== steps.length ||
            steps.some((step) => got.get(step) !== 1)
        )
            problems.push('INCOMPLET ' + title);
    }
    return problems;
}

export function completed(steps) {
    return steps.flatMap((step) => {
        if (step.error || step.annotations?.some(({ type }) => type === 'skip'))
            return [];
        return [
            ...(step.category === 'test.step' && step.title.startsWith('état ')
                ? [step.title]
                : []),
            ...completed(step.steps),
        ];
    });
}
