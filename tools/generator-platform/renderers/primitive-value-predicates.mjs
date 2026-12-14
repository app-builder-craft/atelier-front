// Lot 2, étape C, commit 8 : règles de VALEUR des dates, écrites UNE fois et
// rendues par les décodeurs des commandes (commit 7) et des lectures
// étendues (commit 8). Une date du calendrier (AAAA-MM-JJ) et une date et
// heure RFC 3339 se jugent sur leurs composantes, jamais sur `Date.parse`
// (qui admet le 30 février et l'heure 24) ; seconde intercalaire refusée.
// L'année se pose par `setUTCFullYear` : `Date.UTC` lirait 0000 à 0099 comme
// 1900 à 1999 (le 29 février 0000, année bissextile du calendrier grégorien
// proleptique, serait refusé).
export const VALUE_PREDICATE_SOURCES = Object.freeze({
    calendar: `function calendarDay(year: number, month: number, day: number): boolean { const last = new Date(0); last.setUTCFullYear(year, month, 0); return month >= 1 && month <= 12 && day >= 1 && day <= last.getUTCDate(); }`,
    date: `function isCalendarDate(text: string): boolean { const parts = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/.exec(text); return parts !== null && calendarDay(Number(parts[1]), Number(parts[2]), Number(parts[3])); }`,
    datetime: `function isDateTime(text: string): boolean { const parts = /^([0-9]{4})-([0-9]{2})-([0-9]{2})T([0-9]{2}):([0-9]{2}):([0-9]{2})(?:\\.[0-9]{1,9})?(?:Z|[+-]([0-9]{2}):([0-9]{2}))$/.exec(text); return parts !== null && calendarDay(Number(parts[1]), Number(parts[2]), Number(parts[3])) && Number(parts[4]) <= 23 && Number(parts[5]) <= 59 && Number(parts[6]) <= 59 && Number(parts[7] ?? 0) <= 23 && Number(parts[8] ?? 0) <= 59; }`,
});
