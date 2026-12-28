import assert from 'node:assert/strict';
import { expect } from '@playwright/test';

import { appearance, controlPage, stable } from './browser-checks.mjs';
import { openFixture } from './fixture.mjs';
import { concretePath, MODES } from './matrix.mjs';
import { idOf } from './read-plan.mjs';

export function parametersFor(page, examples) {
    if (!page.parameters?.length) return {};
    const reads = new Set(
        page.loads.map(({ operation_ref }) => idOf(operation_ref))
    );
    const related = examples.filter(
        ({ id, screen }) => screen === page.id || (!screen && reads.has(id))
    );
    return Object.assign(
        {},
        ...related.filter(({ reject }) => !reject).map(({ params }) => params)
    );
}

export async function playMatrix(test, browser, subject, item, examples) {
    const fixture = await openFixture(browser, subject, examples, {
        width: item.width,
        automatic: true,
    });
    const { journey, page, simulator } = fixture;
    const { page: target, state } = item;
    const denied = state !== 'arrivee';
    const path = concretePath(target, parametersFor(target, examples));
    const due = subject.stages?.find(({ page_id }) => page_id === target.id);
    const warnings = [];
    try {
        await page.emulateMedia({ colorScheme: 'light' });
        const restricted = target.access.mode !== 'public';
        if (restricted && state !== 'hors-session')
            await fixture.connect({
                paths: subject.pages
                    .filter(
                        ({ access }) =>
                            access.mode !== 'public' &&
                            !access.path_from_page_id
                    )
                    .map((entry) => entry.path),
                due: due?.id,
                without: item.without,
                withoutPath: item.withoutPath,
            });
        const before = simulator.calls.length;
        if (page.url() !== journey.at(path) || denied)
            await page.goto(journey.at(path));
        const screen = denied
            ? state === 'hors-session'
                ? subject.signIn
                : (due?.page ?? subject.landing)
            : target;
        const current = journey.at(denied ? screen.path : path);
        let index = 0;
        for (const mode of MODES)
            await test.step(item.steps[index++], async () => {
                await appearance(page, mode);
                await stable(page);
                await controlPage(page, {
                    locale: item.locale,
                    current,
                    title: subject.titleOf(screen),
                    warnings,
                });
                await expect.poll(() => simulator.pending).toBe(0);
                await fixture.finish();
                if (denied) {
                    const calls = simulator.calls.slice(before);
                    assert.ok(
                        calls.every(
                            ({ origin }) =>
                                origin &&
                                new URL(origin).pathname ===
                                    new URL(current).pathname
                        ),
                        'APPEL_INTERDIT ' + target.id
                    );
                }
            });
        return warnings;
    } finally {
        await journey.dispose();
    }
}
