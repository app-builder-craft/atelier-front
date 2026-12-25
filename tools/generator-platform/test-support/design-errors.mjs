import { rm } from 'node:fs/promises';

import { validateApplicationDesign } from '../core/application-design.mjs';
import { loadJson } from '../validate-ir.mjs';
import { createApplicationSessionFixture } from './application-session-fixture.mjs';

const schema = await loadJson(
    new URL('../schemas/application-design.schema.json', import.meta.url)
);

// Erreurs de liaison d'une conception retouchée, jugée sans produit ni
// lecture publiée.
export async function designErrors(t, domain, edit) {
    const data = await createApplicationSessionFixture({ domain });
    t.after(() => rm(data.root, { recursive: true, force: true }));
    const contract = structuredClone(data.contract);
    const design = structuredClone(data.design);
    const own = validateApplicationDesign(
        structuredClone(design),
        schema,
        new Map([[contract.contract.id, { role: 'target', contract }]])
    );
    edit({ contract, design });
    return validateApplicationDesign(
        design,
        schema,
        new Map([[contract.contract.id, { role: 'target', contract }]])
    ).filter((error) => !own.includes(error));
}
