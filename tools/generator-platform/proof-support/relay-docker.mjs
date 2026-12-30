import { spawnSync } from 'node:child_process';
import { setTimeout as pause } from 'node:timers/promises';
import { stripVTControlCharacters } from 'node:util';

export function docker([command, ...args], { timeout = 60_000 } = {}) {
    const flags = command === 'run' ? ['--pull=never'] : [];
    const result = spawnSync('docker', [command, ...flags, ...args], {
        encoding: 'utf8',
        timeout,
        killSignal: 'SIGKILL',
    });
    return {
        status: result.status,
        reason: result.error?.code ?? result.signal,
        timedOut: Boolean(result.error) || result.signal !== null,
        stderr: result.stderr ?? '',
        output: `${result.stdout ?? ''}${result.stderr ?? ''}`,
    };
}

function dockerMessage(args, stderr) {
    let message = stripVTControlCharacters(stderr);
    const values = Object.entries(process.env)
        .filter(([key]) => /token|secret|password|credential|key/i.test(key))
        .map(([, value]) => value);
    for (const [index, key] of args.entries()) {
        if (key !== '--env' && key !== '-e') continue;
        const entry = args[index + 1] ?? '';
        const equals = entry.indexOf('=');
        values.push(equals < 0 ? process.env[entry] : entry.slice(equals + 1));
    }
    for (const value of values
        .filter(Boolean)
        .sort((a, b) => b.length - a.length))
        message = message.replaceAll(value, '***');
    return message
        .replace(/\b[a-z][a-z0-9+.-]*:\/\/[^\s"'<>]+/gi, '[URL]')
        .replace(
            /\b(?:authorization|token|password|secret|credential|api[_-]?key)\s*[:=]\s*(?:(?:basic|bearer)\s+)?(?:"[^"]*"|'[^']*'|[^\s,;]+)/gi,
            '[masqué]'
        )
        .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 600);
}

export function dockerOk(args, options) {
    const result = docker(args, options);
    if (result.status !== 0) {
        const detail = dockerMessage(args, result.stderr);
        throw new Error(
            `docker ${args[0]} (${result.status ?? result.reason ?? 'échec'})${detail ? ': ' + detail : ''}`
        );
    }
    return result.output.trim();
}

// L'image est épinglée. Une copie déjà présente suffit ; seul le transfert
// depuis le registre peut être retenté, avant toute création de conteneur.
export async function ensureImage(image) {
    if (docker(['image', 'inspect', image]).status === 0) return;
    const delays = [1000, 2000];
    for (let attempt = 0; ; attempt += 1) {
        try {
            dockerOk(['pull', image], { timeout: 60_000 });
            return;
        } catch (error) {
            if (attempt === delays.length) throw error;
            await pause(delays[attempt]);
        }
    }
}
