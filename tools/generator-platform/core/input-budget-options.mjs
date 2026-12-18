import { AsyncLocalStorage } from 'node:async_hooks';
import { toolEnv } from './atelier-signature.mjs';

const current = new AsyncLocalStorage();
export const INPUT_BYTES_LIMIT = 64 * 1024 ** 2;
export const INPUT_DEPTH_LIMIT = 500;
const flags = new Map([
    ['--max-input-bytes', 'bytes'],
    ['--max-input-depth', 'depth'],
]);

function positive(value, flag) {
    if (!/^[1-9][0-9]*$/.test(value) || !Number.isSafeInteger(Number(value)))
        throw new Error(`${flag} requires a positive safe integer`);
    return Number(value);
}
export function resolveInputBudget(options = {}) {
    const env = process.env[toolEnv('MAX_INPUT_BYTES')];
    return Object.freeze({
        bytes: positive(
            options.bytes ?? env ?? INPUT_BYTES_LIMIT,
            '--max-input-bytes'
        ),
        depth: positive(
            options.depth ?? INPUT_DEPTH_LIMIT,
            '--max-input-depth'
        ),
    });
}
export function extractInputBudget(argv) {
    const args = [];
    const settings = {};
    for (let i = 0; i < argv.length; i++) {
        const flag = argv[i];
        const name = flags.get(flag);
        if (!name) {
            args.push(flag);
            continue;
        }
        if (Object.hasOwn(settings, name)) throw new Error(`${flag} repeated`);
        settings[name] = positive(argv[++i], flag);
    }
    return { args, budget: resolveInputBudget(settings) };
}
export const inputBudget = () => current.getStore() ?? resolveInputBudget();
export const withInputBudget = (budget, work) => current.run(budget, work);
