import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
    createGithubIssuesClient,
    describeFollowupAction,
    syncIssueFollowup,
} from './issue-followup.mjs';

export function freshnessIssue(report, { packages, owner }) {
    assert.deepEqual(
        report.map(({ name }) => name),
        packages,
        'rapport incomplet'
    );
    const late = report.filter(({ overdue }) => overdue !== null);
    return {
        label: 'suivi:versions-npm',
        labelDescription: 'Versions npm à rattraper sur la branche main',
        title: 'Versions npm en retard sur main',
        intent: late.length ? 'open' : 'close',
        assignees: [owner],
        body: [
            'Versions stables manquantes depuis plus de sept jours sur le verrou de main.',
            '',
            '| Paquet | Verrou | Version à intégrer | Écart depuis (UTC) | Responsable |',
            '| --- | --- | --- | --- | --- |',
            ...late.map(
                ({ name, locked, overdue }) =>
                    `| \`${name}\` | \`${locked}\` | \`${overdue.version}\` | ${overdue.since} | @${owner} |`
            ),
        ].join('\n'),
        closingComment:
            'Le verrou de main est à jour pour les versions échues ou une exception datée les couvre.',
    };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const settings = JSON.parse(
        readFileSync('conventions/dependency-freshness.json', 'utf8')
    );
    const intent = freshnessIssue(
        JSON.parse(process.env.FRESHNESS_REPORT),
        settings
    );
    const actions = await syncIssueFollowup(createGithubIssuesClient(), intent);
    for (const action of actions)
        process.stdout.write(describeFollowupAction(action) + '\n');
}
