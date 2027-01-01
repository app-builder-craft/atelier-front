import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { fixtureGit } from '../../test-support/fixture-git.mjs';

// Le garde voit le même objet de fusion qu’Actions. Le sommet de la branche
// de travail et son contenu restent ceux du scénario avant et après l’appel.
export function withMergeHead(root, base, verify) {
    const git = (...args) => fixtureGit(root, args);
    const branch = git('symbolic-ref', '--short', 'HEAD');
    const head = git('rev-parse', 'HEAD');
    const merge = git(
        'commit-tree',
        'HEAD^{tree}',
        '-p',
        base,
        '-p',
        head,
        '-m',
        'test: fusion de PR'
    );
    git('switch', '--quiet', '--detach', merge);
    try {
        return verify();
    } finally {
        git('switch', '--quiet', branch);
    }
}

// Comme Actions : le bloc devient un fichier, lancé par bash avec ses options.
export function runWorkflowStep(root, script, event, cwd = root) {
    const file = join(root, '.git', 'workflow-step.sh');
    writeFileSync(file, script);
    return spawnSync(
        'bash',
        ['--noprofile', '--norc', '-e', '-o', 'pipefail', file],
        {
            cwd,
            encoding: 'utf8',
            env: { ...process.env, GITHUB_EVENT_NAME: event },
        }
    );
}
