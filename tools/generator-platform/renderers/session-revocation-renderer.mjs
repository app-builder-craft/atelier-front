import { pascalCase } from './shared.mjs';

// La référence sert au câblage de la coque et au calcul de l’empreinte du
// protocole complet. Le magasin ne consomme que la configuration de session.
export function sessionStoreConfiguration(config) {
    const runtime = { ...config };
    delete runtime.logout_operation_ref;
    return runtime;
}

function symbolicSource(operation) {
    const name = operation.operation_id.replace(/[._]/g, '-');
    const type = pascalCase(name) + 'Source';
    const namespace = pascalCase(name);
    return (
        'client.' + namespace[0].toLowerCase() + namespace.slice(1) + '.' + type
    );
}

export function wireAngularRevocation(text, operation, layout) {
    if (!operation) return text;
    if (!layout) throw new Error('SESSION_PROTOCOL_LOGOUT_CLIENT');
    const source = symbolicSource(operation);
    return (
        `import { client } from '${layout.socle}';\n` +
        text
            .replace('import { filter }', 'import { filter, firstValueFrom }')
            .replace(
                'imports: [RouterOutlet',
                `providers: [${source}],\n    imports: [RouterOutlet`
            )
            .replace(
                '    logout(): void { this.session.clear(); void this.router.navigateByUrl(this.session.nextPath(), { replaceUrl: true }); }',
                `    private readonly revocation = inject(${source});
    async logout(): Promise<void> {
        const identity = this.session.identity();
        if (identity === null) return;
        try {
            await firstValueFrom(this.revocation.execute());
        } catch {
            // La déconnexion locale reste possible si le serveur ne répond pas.
        } finally {
            if (this.session.identity() === identity && this.session.clear())
                await this.router.navigateByUrl(this.session.nextPath(), { replaceUrl: true });
        }
    }`
            )
    );
}

export function wireReactRevocation(text, operation, layout) {
    if (!operation) return text;
    if (!layout) throw new Error('SESSION_PROTOCOL_LOGOUT_CLIENT');
    const source = symbolicSource(operation);
    return (
        `import { client } from '${layout.socle}';\nimport { useSocle } from '${layout.coque}';\n` +
        text
            .replace(
                '    const session = useApplicationSession();',
                `    const session = useApplicationSession();
    const socle = useSocle();
    const logout = async (): Promise<void> => {
        const identity = session.identity();
        if (identity === null) return;
        try {
            await new ${source}(socle).submit();
        } catch {
            // La déconnexion locale reste possible si le serveur ne répond pas.
        } finally {
            if (session.identity() === identity) session.clear();
        }
    };`
            )
            .replace(
                'onClick={() => session.clear()}',
                'onClick={() => void logout()}'
            )
    );
}
