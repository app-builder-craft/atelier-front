// X4-config, NGINX-FRAICHEUR (C2) : entrée Dependabot docker du relais nginx,
// groupée, tous les jours à heure fixe UTC, et fraîcheur quotidienne (b)
// planifiée après elle. Importé par check-dependabot-policy.test.mjs.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { parse as parseYaml } from 'yaml';

import {
    NGINX_COOLDOWN_DAYS,
    NGINX_FRESHNESS_DELAY_MINUTES,
    NGINX_RELAY_DIRECTORY,
    nginxCooldownDays,
    nginxRelayPolicyErrors,
} from './check-dependabot-policy.mjs';
import { NGINX_FRESHNESS_WORKFLOW } from './check-workflow-privileges.mjs';

const read = (path) =>
    parseYaml(readFileSync(new URL(path, import.meta.url), 'utf8'));
const real = read('../.github/dependabot.yml');
const daily = read(`../.github/workflows/${NGINX_FRESHNESS_WORKFLOW}`);
const relay = (config) =>
    config.updates.find((u) => u.directory === NGINX_RELAY_DIRECTORY);
const withRelay = (change) => {
    const config = structuredClone(real);
    change(relay(config));
    return config;
};
const withCron = (cron) => {
    const workflow = structuredClone(daily);
    workflow.on.schedule = [{ cron }];
    return workflow;
};
const at = (cron) => {
    const [minute, hour] = cron.split(' ').map(Number);
    return hour * 60 + minute;
};

test('exige l’entrée docker du relais nginx, groupée, et refuse son absence', () => {
    assert.deepEqual(nginxRelayPolicyErrors(real, daily), []);
    const without = structuredClone(real);
    without.updates = without.updates.filter((u) => u !== relay(without));
    assert.match(
        nginxRelayPolicyErrors(without, daily).join('\n'),
        /attendu exactement un update Dependabot docker pour '\/tools\/generator-platform\/nginx-harness', trouvé 0/
    );
    assert.match(
        nginxRelayPolicyErrors(
            withRelay((u) => delete u.groups),
            daily
        ).join('\n'),
        /le groupe 'nginx-relay' doit couvrir l'image 'nginx'/
    );
});

test('C2 : cron quotidien à heure fixe UTC, et refus de weekly, daily ou monthly', () => {
    assert.equal(relay(real).schedule.interval, 'cron');
    for (const schedule of [
        { interval: 'weekly', day: 'monday' },
        { interval: 'weekly' },
        { interval: 'daily', time: '05:00' },
        { interval: 'monthly' },
        { interval: 'cron' },
        { interval: 'cron', cronjob: '0 5 * * 1', timezone: 'UTC' },
        { interval: 'cron', cronjob: '0 5 * * 1-5', timezone: 'UTC' },
        { interval: 'cron', cronjob: '0 */6 * * *', timezone: 'UTC' },
        { interval: 'cron', cronjob: 'every day at 5am', timezone: 'UTC' },
        { interval: 'cron', cronjob: '0 5 * * *' },
        { interval: 'cron', cronjob: '0 5 * * *', timezone: 'Europe/Paris' },
        // `cronjob` ne vaut que pour `interval: 'cron'` (« Dependabot options
        // reference ») : un cron quotidien ne rachète pas un autre intervalle.
        { interval: 'weekly', cronjob: '0 5 * * *', timezone: 'UTC' },
    ])
        assert.match(
            nginxRelayPolicyErrors(
                withRelay((u) => (u.schedule = schedule)),
                daily
            ).join('\n'),
            /schedule attendu \{ interval: 'cron', cronjob: 'M H \* \* \*', timezone: 'UTC' \}/,
            JSON.stringify(schedule)
        );
});

test('C2 : la fraîcheur (b) passe après Dependabot, avec la marge, un seul cron quotidien', () => {
    const dependabot = relay(real).schedule.cronjob;
    const freshness = daily.on.schedule[0].cron;
    assert.ok(
        at(freshness) - at(dependabot) >= NGINX_FRESHNESS_DELAY_MINUTES,
        `${dependabot} → ${freshness}`
    );
    const late = (minutes) => {
        const total = at(dependabot) + minutes;
        return `${total % 60} ${Math.floor(total / 60)} * * *`;
    };
    assert.deepEqual(
        nginxRelayPolicyErrors(
            real,
            withCron(late(NGINX_FRESHNESS_DELAY_MINUTES))
        ),
        []
    );
    for (const cron of [
        late(NGINX_FRESHNESS_DELAY_MINUTES - 1),
        late(0),
        late(-60),
    ])
        assert.match(
            nginxRelayPolicyErrors(real, withCron(cron)).join('\n'),
            new RegExp(`au moins ${NGINX_FRESHNESS_DELAY_MINUTES} min après`),
            cron
        );
    const twice = structuredClone(daily);
    twice.on.schedule.push({ cron: freshness });
    for (const workflow of [
        twice,
        withCron('17 8 * * 1'),
        { on: { workflow_dispatch: null } },
        undefined,
    ])
        assert.match(
            nginxRelayPolicyErrors(real, workflow).join('\n'),
            /un seul cron quotidien/
        );
});

// Décision du propriétaire (2026-11-30) : 0 jour de délai de réserve pour
// nginx. Forme prouvée : dependabot-core @198c21e0, CooldownDefinition.from_hash
// (`default-days` entier) et within_cooldown_window? (faux pour 0 jour).
test('cooldown : exactement { default-days: 0 } dans l’entrée du relais, et rien d’autre', () => {
    assert.equal(NGINX_COOLDOWN_DAYS, 0);
    assert.deepEqual(relay(real).cooldown, { 'default-days': 0 });
    assert.equal(nginxCooldownDays(real), 0);
    const refused = /cooldown attendu \{ default-days: 0 \} dans cette entrée/;
    const other = (config) =>
        config.updates.find(
            (u) =>
                u['package-ecosystem'] === 'docker' &&
                u.directory !== NGINX_RELAY_DIRECTORY
        ) ?? config.updates.find((u) => u !== relay(config));
    for (const [label, change] of [
        ['absent (défaut de 3 jours de Dependabot)', (u) => delete u.cooldown],
        ['30 jours', (u) => (u.cooldown = { 'default-days': 30 })],
        ['3 jours', (u) => (u.cooldown = { 'default-days': 3 })],
        ['1 jour', (u) => (u.cooldown = { 'default-days': 1 })],
        ['jours en chaîne', (u) => (u.cooldown = { 'default-days': '0' })],
        ['jours négatifs', (u) => (u.cooldown = { 'default-days': -1 })],
        ['jours décimaux', (u) => (u.cooldown = { 'default-days': 0.5 })],
        ['clé mal nommée', (u) => (u.cooldown = { default_days: 0 })],
        ['cooldown vide', (u) => (u.cooldown = {})],
        ['cooldown nul', (u) => (u.cooldown = null)],
        ['cooldown en liste', (u) => (u.cooldown = [{ 'default-days': 0 }])],
        [
            'avec include qui vise un autre paquet',
            (u) => (u.cooldown = { 'default-days': 0, include: ['bun'] }),
        ],
        [
            'avec exclude',
            (u) => (u.cooldown = { 'default-days': 30, exclude: ['nginx'] }),
        ],
        [
            'avec semver-patch-days',
            (u) => (u.cooldown = { 'default-days': 0, 'semver-patch-days': 5 }),
        ],
    ])
        assert.match(
            nginxRelayPolicyErrors(withRelay(change), daily).join('\n'),
            refused,
            label
        );
    // Mal placé : au niveau racine, dans `groups`, ou dans une autre entrée,
    // l'entrée du relais n'a toujours pas la clé.
    for (const place of [
        (config) => {
            delete relay(config).cooldown;
            config.cooldown = { 'default-days': 0 };
        },
        (config) => {
            delete relay(config).cooldown;
            relay(config).groups['nginx-relay'].cooldown = {
                'default-days': 0,
            };
        },
        (config) => {
            delete relay(config).cooldown;
            other(config).cooldown = { 'default-days': 0 };
        },
        (config) => {
            delete relay(config).cooldown;
            relay(config).schedule.cooldown = { 'default-days': 0 };
        },
    ]) {
        const config = structuredClone(real);
        place(config);
        assert.match(
            nginxRelayPolicyErrors(config, daily).join('\n'),
            refused,
            place.toString()
        );
        assert.equal(nginxCooldownDays(config), null);
    }
});
