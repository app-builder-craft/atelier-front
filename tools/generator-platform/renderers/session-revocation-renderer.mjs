import { pascalCase } from './shared.mjs';

// La référence sert au câblage de la coque et au calcul de l’empreinte du
// protocole complet. Le magasin ne consomme que la configuration de session.
export function sessionStoreConfiguration(config) {
    const runtime = { ...config };
    delete runtime.challenge;
    delete runtime.logout_operation_ref;
    delete runtime.protected_operations;
    return runtime;
}

// La coque ne voit que cette fonction. Le module et sa source ne sont
// chargés qu'à la demande, avec la session encore active à la résolution.
export function lazyRevocation(profile, operation, client) {
    if (!operation) return '';
    const report = JSON.parse(client['client-report.json']);
    const entry = report.operations.find(
        (e) =>
            e.contract_id === operation.contract_id &&
            e.operation_id === operation.operation_id &&
            e.status === 'rendered' &&
            e.verb === 'command'
    );
    if (!entry || !Object.hasOwn(client, entry.module + '.ts'))
        throw new Error('SESSION_PROTOCOL_LOGOUT_CLIENT');
    const source = pascalCase(entry.client_id) + 'Source';
    const load =
        'const {' + source + "}=await import('./client/" + entry.module + "');";
    if (profile === 'react-spa')
        return `import type {Socle} from './session/session.context';
export async function revoke(socle:Socle,active:()=>boolean):Promise<void>{
 ${load}
 if(active())await new ${source}(socle).submit();
}
`;
    return `import {Injector,runInInjectionContext} from '@angular/core';
import {firstValueFrom} from 'rxjs';
export async function revoke(injector:Injector,active:()=>boolean):Promise<void>{
 ${load}
 if(active())await firstValueFrom(runInInjectionContext(injector,()=>new ${source}().execute()));
}
`;
}

export function wireAngularRevocation(text, operation, layout) {
    if (!operation) return text;
    if (!layout) throw new Error('SESSION_PROTOCOL_LOGOUT_CLIENT');
    return (
        `import { revoke } from '${layout.coque}';\n` +
        text.replace(
            '    logout(): void { this.session.clear(); void this.router.navigateByUrl(this.session.nextPath(), { replaceUrl: true }); }',
            `    private readonly revocationInjector = inject(Injector);
    async logout(): Promise<void> {
        const identity = this.session.identity();
        if (identity === null) return;
        try {
            await revoke(this.revocationInjector,()=>this.session.identity()===identity);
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
    return (
        `import { revoke,useSocle } from '${layout.coque}';\n` +
        text
            .replace(
                '    const session = useApplicationSession();',
                `    const session = useApplicationSession();
    const socle = useSocle();
    const logout = async (): Promise<void> => {
        const identity = session.identity();
        if (identity === null) return;
        try {
            await revoke(socle,()=>session.identity()===identity);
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
