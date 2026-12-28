import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { parse } from 'yaml';

const now = Date.parse('2026-12-28T12:00:00Z');
const owner = 'fixture-reviewer';
const locked = (name, version) => ({
    packages: { [name]: [name + '@' + version] },
});
const config = (name, exceptions = {}) => ({
    packages: [name],
    owner,
    exceptions,
});
const metadata = (name, time, latest) => ({
    name,
    'dist-tags': { latest },
    time,
    versions: Object.fromEntries(
        Object.keys(time).map((version) => [version, {}])
    ),
});

function registry(name, time, latest = Object.keys(time).at(-1)) {
    return async (url, options) => {
        assert.equal(
            url,
            'https://registry.npmjs.org/' + encodeURIComponent(name)
        );
        assert.equal(options.method, 'GET');
        assert.equal(options.redirect, 'error');
        assert.equal(options.headers.Authorization, undefined);
        return Response.json(metadata(name, time, latest));
    };
}

test('une publication récente ne remet pas le délai à zéro et les préversions sont ignorées', async () => {
    const { compareDependencies } = await import('./dependency-freshness.mjs');
    const name = '@scope/lib';
    const time = {
        '1.1.0': '2026-12-20T12:00:00Z',
        '1.2.0': '2026-12-28T08:00:00Z',
        '2.0.0-beta.1': '2026-12-28T08:00:00Z',
    };
    const fetch = registry(name, time);
    const [row] = await compareDependencies(
        locked(name, '1.0.0'),
        config(name),
        { now, fetch }
    );
    assert.deepEqual(row, {
        name,
        locked: '1.0.0',
        latest: '1.2.0',
        overdue: { version: '1.2.0', since: '2026-12-20' },
    });
    const [afterMerge] = await compareDependencies(
        locked(name, '1.1.0'),
        config(name),
        { now, fetch }
    );
    assert.equal(afterMerge.overdue, null);
    const [stableChannel] = await compareDependencies(
        locked(name, '1.0.0-beta.1'),
        config(name),
        {
            now,
            fetch: registry(name, { ...time, '3.0.0': time['1.2.0'] }, '1.2.0'),
        }
    );
    assert.equal(stableChannel.latest, '1.2.0');
});

test('l’échéance est stricte et une exception couvre seulement sa majeure jusqu’au réexamen', async () => {
    const { compareDependencies } = await import('./dependency-freshness.mjs');
    const name = 'sass';
    const fetch = registry(name, {
        '1.2.0': '2026-12-21T12:00:00Z',
        '2.0.1': '2026-12-18T12:00:00Z',
    });
    const options = { now, fetch };
    const exceptions = {
        sass: {
            major: 2,
            reason: 'Compatibilité à qualifier',
            reviewOn: '2026-12-29',
        },
    };
    const [today] = await compareDependencies(
        locked(name, '1.0.0'),
        config(name, exceptions),
        options
    );
    assert.equal(today.latest, '2.0.1');
    assert.equal(today.overdue, null);
    const [later] = await compareDependencies(
        locked(name, '1.0.0'),
        config(name, exceptions),
        { ...options, now: now + 1 }
    );
    assert.equal(later.overdue.version, '1.2.0');
    exceptions.sass.reviewOn = '2026-12-28';
    const [expired] = await compareDependencies(
        locked(name, '1.0.0'),
        config(name, exceptions),
        options
    );
    assert.equal(expired.overdue.version, '2.0.1');
    await assert.rejects(
        compareDependencies(locked(name, '1.0.0'), config(name), {
            ...options,
            fetch: async () => new Response(null, { status: 503 }),
        }),
        /registre.*503/
    );
});

test('une fiche réutilisable donne l’écart et le responsable, même contenu sans actualisation', async () => {
    const { freshnessIssue } =
        await import('./dependency-freshness-followup.mjs');
    const { FOLLOWUP_AUTHOR, planIssueFollowup } =
        await import('./issue-followup.mjs');
    const report = [
        {
            name: 'sass',
            locked: '1.0.0',
            latest: '2.0.1',
            overdue: { version: '1.2.0', since: '2026-12-20' },
        },
    ];
    const settings = config('sass');
    const planned = freshnessIssue(report, settings);
    assert.equal(planned.intent, 'open');
    assert.match(planned.body, /sass.*1\.0\.0.*1\.2\.0.*@fixture-reviewer/);
    const existing = {
        number: 1,
        state: 'open',
        title: planned.title,
        body: planned.body,
        user: { login: FOLLOWUP_AUTHOR },
        labels: [{ name: planned.label }],
    };
    assert.deepEqual(planIssueFollowup({ ...planned, issues: [existing] }), []);
    const resolved = freshnessIssue(
        [{ ...report[0], overdue: null }],
        settings
    );
    assert.deepEqual(
        planIssueFollowup({ ...resolved, issues: [existing] }).map(
            ({ action }) => action
        ),
        ['close']
    );
    assert.throws(() => freshnessIssue([], settings), /rapport incomplet/);
});

test('le passage quotidien cantonne l’écriture des fiches au suivi de main', () => {
    const workflow = parse(
        readFileSync(
            new URL(
                '../.github/workflows/dependency-freshness.yml',
                import.meta.url
            ),
            'utf8'
        )
    );
    assert.deepEqual(Object.keys(workflow.on), ['schedule']);
    assert.match(workflow.on.schedule[0].cron, /^\d+ \d+ \* \* \*$/);
    assert.equal(workflow.concurrency['cancel-in-progress'], false);
    assert.deepEqual(workflow.jobs.compare.permissions, { contents: 'read' });
    assert.deepEqual(workflow.jobs.followup.permissions, {
        contents: 'read',
        issues: 'write',
    });
    for (const job of Object.values(workflow.jobs)) {
        assert.match(job.if, /^github.ref == 'refs\/heads\/main'/);
        assert.equal(job.steps[0].with['persist-credentials'], false);
    }
    assert.deepEqual(workflow.jobs.followup.needs, ['compare']);
});
