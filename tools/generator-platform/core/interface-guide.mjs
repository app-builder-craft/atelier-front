import code from './interface-guide-code.mjs';
import views from './interface-guide-presentation.mjs';
import usage from './interface-guide-usage.mjs';

export const INTERFACE_GUIDE = [...code, ...views, ...usage].map(
    ([
        family,
        id,
        group,
        level,
        decision,
        mechanism,
        risk,
        message,
        example,
        solution,
    ]) => ({
        family,
        id,
        group,
        level,
        decision,
        mechanism,
        risk,
        message,
        example,
        solution,
    })
);
for (const entry of INTERFACE_GUIDE) Object.freeze(entry);
Object.freeze(INTERFACE_GUIDE);
