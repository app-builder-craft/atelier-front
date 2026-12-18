import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const lock = 'tools/public-contracts/capacities.json';
const plan = 'tools/public-contracts/plan.mjs';
export function baseCapacities(
    base,
    cwd = fileURLToPath(new URL('../../', import.meta.url))
) {
    if (!base || base.startsWith('-')) throw new Error('PUBLIC_BASE_REQUIRED');
    const git = (...args) =>
        execFileSync('git', args, {
            cwd,
            encoding: 'utf8',
            maxBuffer: 16 * 1024 * 1024,
        });
    const type = git('cat-file', '-t', base).trim();
    let from;
    if (type === 'commit') from = git('merge-base', base, 'HEAD').trim();
    else if (
        type === 'tree' &&
        base === git('hash-object', '-t', 'tree', '/dev/null').trim() &&
        !git('cat-file', '-p', 'HEAD')
            .split('\n\n', 1)[0]
            .split('\n')
            .some((line) => line.startsWith('parent '))
    )
        from = base;
    else throw new Error('PUBLIC_BASE_TYPE');
    const files = git('ls-tree', '--name-only', '-z', from, '--', lock, plan)
        .split('\0')
        .filter(Boolean);
    if (files.length === 0) return undefined;
    if (!files.includes(lock)) throw new Error('PUBLIC_BASE_LOCK_REQUIRED');
    const content = JSON.parse(git('show', from + ':' + lock));
    if (!content || Array.isArray(content) || typeof content !== 'object')
        throw new Error('PUBLIC_BASE_LOCK_INVALID');
    return content;
}
