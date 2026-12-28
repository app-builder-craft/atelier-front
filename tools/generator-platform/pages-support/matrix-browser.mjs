import assert from 'node:assert/strict';
import { appearance, controlPage } from './browser-checks.mjs';
import { openFixture } from './fixture.mjs';
import { concretePath, MODES } from './matrix.mjs';
import { idOf, readOperations } from './read-plan.mjs';

function routeBindings(load) {
    return (load.parameter_bindings ?? []).filter(
        ({ source_kind, parameter_in }) =>
            source_kind === 'route' && parameter_in === 'path'
    );
}

export function parametersFor(page, examples) {
    if (!page.parameters?.length) return {};
    const selected = {};
    for (const { id, screen, params, pathParams, reject, status } of examples) {
        if (reject || status >= 400 || (screen && screen !== page.id)) continue;
        const load = page.loads.find(
            ({ operation_ref }) => idOf(operation_ref) === id
        );
        if (!screen && !load) continue;
        for (const { source_ref, parameter_name } of load
            ? routeBindings(load)
            : [])
            if (Object.hasOwn(pathParams ?? {}, parameter_name))
                selected[source_ref] = pathParams[parameter_name];
        Object.assign(selected, params);
    }
    return selected;
}

export function pageAddress(page, examples, operations, supplied) {
    const constraints = new Map();
    for (const load of page.loads ?? []) {
        const operation = operations.find(
            ({ id }) => id === idOf(load.operation_ref)
        );
        for (const { source_ref, parameter_name } of routeBindings(load)) {
            const parameter = operation?.request?.parameters?.find(
                ({ name, in: where }) =>
                    where === 'path' && name === parameter_name
            );
            if (parameter?.constraints) {
                const entries = constraints.get(source_ref) ?? [];
                constraints.set(source_ref, [
                    ...entries,
                    parameter.constraints,
                ]);
            }
        }
    }
    return concretePath(
        page,
        { ...parametersFor(page, examples), ...supplied },
        constraints
    );
}

export async function playMatrix(test, browser, subject, item, examples) {
    const { page: target, state } = item;
    const path = pageAddress(target, examples, await readOperations(subject));
    const fixture = await openFixture(browser, subject, examples, {
        width: item.width,
        automatic: true,
    });
    const { journey, page, simulator } = fixture;
    const denied = state !== 'arrivee';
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
                await fixture.settle();
                await controlPage(page, {
                    locale: item.locale,
                    current,
                    title: subject.titleOf(screen),
                    warnings,
                });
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
