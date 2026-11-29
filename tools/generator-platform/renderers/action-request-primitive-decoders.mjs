// Sources TypeScript des décodeurs primitifs bornés du graphe d'une commande
// (sorties du module `action-request-typed-result-renderer.mjs`, plafond de
// 800 lignes ; lot 2, commit 7). Chaque source n'est rendue que si un type
// du graphe l'emploie : le rendu d'une commande de forme ancienne est
// inchangé à l'octet.
export const PRIMITIVE_DECODER_SOURCES = Object.freeze({
    // Lot 2, commit 7 : date du calendrier (AAAA-MM-JJ) et date et heure
    // RFC 3339, jugées sur leurs composantes (jamais sur `Date.parse`,
    // qui admet le 30 février et l'heure 24) ; seconde intercalaire
    // refusée.
    calendar: `function calendarDay(year: number, month: number, day: number): boolean { return month >= 1 && month <= 12 && day >= 1 && day <= new Date(Date.UTC(year, month, 0)).getUTCDate(); }`,
    date: `function decodeDate(value: unknown, budget: Budget): string { const text = decodeString(value, budget); const parts = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/.exec(text); if (!parts || !calendarDay(Number(parts[1]), Number(parts[2]), Number(parts[3]))) invalid(); return text; }`,
    datetime: `function decodeDatetime(value: unknown, budget: Budget): string { const text = decodeString(value, budget); const parts = /^([0-9]{4})-([0-9]{2})-([0-9]{2})T([0-9]{2}):([0-9]{2}):([0-9]{2})(?:\\.[0-9]{1,9})?(?:Z|[+-]([0-9]{2}):([0-9]{2}))$/.exec(text); if (!parts || !calendarDay(Number(parts[1]), Number(parts[2]), Number(parts[3])) || Number(parts[4]) > 23 || Number(parts[5]) > 59 || Number(parts[6]) > 59 || Number(parts[7] ?? 0) > 23 || Number(parts[8] ?? 0) > 59) invalid(); return text; }`,
    json: `function decodeJson(value: unknown, budget: Budget): JsonValue {
    take(budget);
    if (value === null || typeof value === 'boolean') return value;
    if (typeof value === 'number') { if (!Number.isFinite(value)) invalid(); return value; }
    if (typeof value === 'string') { if (value.length > 8192) invalid(); return value; }
    if (Array.isArray(value)) {
        if (Object.getPrototypeOf(value) !== Array.prototype || value.length > 2048 || Reflect.ownKeys(value).length !== value.length + 1) invalid();
        return container(budget, () => Object.freeze(value.map((_item, index) => decodeJson(readOwn(value, String(index)), budget))));
    }
    return container(budget, () => {
        const record = asRecord(value);
        const decoded: Record<string, JsonValue> = Object.create(null);
        for (const key of ownKeys(record)) Object.defineProperty(decoded, key, { value: decodeJson(readOwn(record, key), budget), enumerable: true });
        return Object.freeze(decoded);
    });
}`,
    string: `function decodeString(value: unknown, budget: Budget): string { take(budget); if (typeof value !== 'string' || value.length > 8192) invalid(); return value; }`,
    uuid: `function decodeUuid(value: unknown, budget: Budget): string { const text = decodeString(value, budget); if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(text)) invalid(); return text; }`,
    boolean: `function decodeBoolean(value: unknown, budget: Budget): boolean { take(budget); if (typeof value !== 'boolean') invalid(); return value; }`,
    number: `function decodeNumber(value: unknown, budget: Budget): number { take(budget); if (typeof value !== 'number' || !Number.isFinite(value)) invalid(); return value; }`,
    integer: `function decodeInteger(value: unknown, budget: Budget): number { const number = decodeNumber(value, budget); if (!Number.isInteger(number)) invalid(); return number; }`,
    null: `function decodeNull(value: unknown, budget: Budget): null { take(budget); if (value !== null) invalid(); return null; }`,
    array: `function decodeArray<T>(value: unknown, budget: Budget, decode: (value: unknown, budget: Budget) => T): readonly T[] {
    if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype || value.length > 2048 || Reflect.ownKeys(value).length !== value.length + 1) invalid();
    return container(budget, () => {
        const items: T[] = [];
        for (let index = 0; index < value.length; index++) {
            const entry = Object.getOwnPropertyDescriptor(value, String(index));
            if (!entry || !Object.hasOwn(entry, 'value') || !entry.enumerable) invalid();
            items.push(decode(entry.value, budget));
        }
        return Object.freeze(items);
    });
}`,
});
