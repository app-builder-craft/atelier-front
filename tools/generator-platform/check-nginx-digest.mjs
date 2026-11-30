#!/usr/bin/env node
// X4-config, NGINX-FRAICHEUR (b) : fraîcheur de l'empreinte de l'image nginx
// du relais. Dependabot (écosystème docker, tous les jours, délai de réserve
// `cooldown` de 0 jour pour nginx : décision du propriétaire du 2026-11-30)
// met lui-même à jour cette empreinte, même à tag inchangé : PR #13 du
// 2026-11-16, et dependabot-core docker/lib/dependabot/docker/update_checker.rb
// (@198c21e0). Il en est la source primaire ; ce script n'est que son chien
// de garde. Il tourne chaque jour, après Dependabot, dans
// .github/workflows/nginx-digest-freshness.yml, et jamais dans la CI des PR :
// une republication par Docker Hub ne rougit plus main ni les PR. Il voit ce
// que Dependabot laisse passer : index multi-arch changé à manifestes
// identiques, suppression expérimentale des PR d'empreinte, registre muet.
// Il compare l'empreinte épinglée, lue par le seul analyseur
// (check-nginx-image.mjs), à celle du tag dans le registre, avec trois issues
// fermées :
//   0 : concordance (ou écart encore dans le délai de réserve de Dependabot) ;
//   1 : empreinte périmée (écart) ;
//   2 : vérification impossible (registre injoignable, délai, réponse
//       illisible, configuration Dependabot illisible).
// Jamais de vert par défaut, et l'issue 2 ne masque jamais un écart.
//
// Tolérance : elle DÉRIVE de `cooldown.default-days` de l'entrée Dependabot du
// relais (`nginxCooldownDays`, source unique, aucune constante recopiée). À 0
// jour, tout écart est périmé. À N jours, un écart n'est périmé que si le tag
// a été republié il y a N jours ou plus (date `last_updated` de Docker Hub,
// celle que lit Dependabot). Sans clé valide : issue 2, jamais le défaut de 3
// jours supposé.
//
// Sortie d'étape : l'issue est écrite dans `$GITHUB_OUTPUT` (`code=<0|1|2>`)
// AVANT la fin du processus, pour que le suivi distingue 1 de 2 : un job qui
// échoue sort `failure` dans les deux cas. Une sortie absente (le script n'a
// pas pu s'exécuter) n'est jamais lue comme « à jour ».
import { spawnSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { parse as parseYaml } from 'yaml';

import { nginxCooldownDays } from '../dependabot-nginx-relay-policy.mjs';
import {
    pinnedNginxImage,
    readNginxHarnessDockerfile,
} from './check-nginx-image.mjs';
import { toolEnv } from './core/atelier-signature.mjs';

export const DIGEST_TIMEOUT_MS = 60_000;
const DAY_MS = 24 * 60 * 60 * 1000;
const DEPENDABOT_CONFIG = new URL(
    '../../.github/dependabot.yml',
    import.meta.url
);

function defaultRun(args) {
    return spawnSync('docker', args, {
        encoding: 'utf8',
        timeout: DIGEST_TIMEOUT_MS,
        env: { PATH: process.env.PATH, HOME: process.env.HOME },
    });
}

// Date de dernière publication du tag, lue à Docker Hub (comme Dependabot).
async function defaultLastUpdated(tag) {
    const response = await fetch(
        `https://hub.docker.com/v2/namespaces/library/repositories/nginx/tags/${encodeURIComponent(tag)}`,
        { signal: AbortSignal.timeout(DIGEST_TIMEOUT_MS) }
    );
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return Date.parse((await response.json()).last_updated);
}

// `cooldownDays` : jours de réserve dérivés de la configuration (`null` si
// illisible). `lastUpdated(tag)` : instant en ms, lu seulement si l'écart doit
// être comparé à un délai (jours > 0). `now` : instant de la comparaison.
export async function checkNginxDigest(
    dockerfile,
    run = defaultRun,
    { cooldownDays, lastUpdated = defaultLastUpdated, now = Date.now() } = {}
) {
    const pinned = pinnedNginxImage(dockerfile);
    if (!pinned)
        return {
            code: 2,
            message: `${toolEnv('NGINX_DIGEST_UNVERIFIABLE')} image non épinglée par tag et empreinte`,
        };
    const image = `nginx:${pinned.tag}`;
    const unverifiable = {
        code: 2,
        message: `${toolEnv('NGINX_DIGEST_UNVERIFIABLE')} ${image} : vérification impossible`,
    };
    if (!Number.isInteger(cooldownDays) || cooldownDays < 0)
        return {
            code: 2,
            message: `${toolEnv('NGINX_DIGEST_UNVERIFIABLE')} ${image} : cooldown.default-days illisible dans .github/dependabot.yml`,
        };
    let result;
    try {
        result = run(['buildx', 'imagetools', 'inspect', image]);
    } catch {
        return unverifiable;
    }
    if (!result || result.error || result.signal || result.status !== 0)
        return unverifiable;
    const digests = [
        ...String(result.stdout ?? '').matchAll(
            /^Digest:\s+(sha256:[a-f0-9]{64})\s*$/gm
        ),
    ].map((found) => found[1]);
    if (digests.length !== 1) return unverifiable;
    if (digests[0] === pinned.digest)
        return { code: 0, message: `${toolEnv('NGINX_DIGEST_OK')} ${image}` };
    const stale = {
        code: 1,
        message: `${toolEnv('NGINX_DIGEST_STALE')} ${image} : empreinte périmée`,
    };
    if (cooldownDays === 0) return stale;
    let published;
    try {
        published = await lastUpdated(pinned.tag);
    } catch {
        return unverifiable;
    }
    if (!Number.isFinite(published)) return unverifiable;
    return now - published < cooldownDays * DAY_MS
        ? {
              code: 0,
              message: `${toolEnv('NGINX_DIGEST_WITHIN_COOLDOWN')} ${image} : écart dans le délai de réserve de ${cooldownDays} jour(s)`,
          }
        : stale;
}

// Écrit `code=<n>` dans le fichier de sorties d'étape de GitHub Actions.
export function writeStepOutput(code, env = process.env) {
    if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, `code=${code}\n`);
}

export function configuredCooldownDays(path = DEPENDABOT_CONFIG) {
    try {
        return nginxCooldownDays(parseYaml(readFileSync(path, 'utf8')));
    } catch {
        return null;
    }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    let outcome;
    try {
        outcome = await checkNginxDigest(
            readNginxHarnessDockerfile(),
            defaultRun,
            { cooldownDays: configuredCooldownDays() }
        );
    } catch {
        outcome = {
            code: 2,
            message: `${toolEnv('NGINX_DIGEST_UNVERIFIABLE')} erreur inattendue`,
        };
    }
    (outcome.code === 0 ? console.log : console.error)(outcome.message);
    writeStepOutput(outcome.code);
    process.exitCode = outcome.code;
}
