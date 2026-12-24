import { pascalCase, sourceText } from './shared.mjs';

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
    if (!/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(source))
        throw new Error('SESSION_PROTOCOL_LOGOUT_CLIENT');
    const load =
        'const {' +
        source +
        '}=await import(' +
        sourceText('./client/' + entry.module) +
        ');';
    const react = profile === 'react-spa';
    const call = react
        ? `new ${source}(socle).submit()`
        : `firstValueFrom(runInInjectionContext(injector,()=>new ${source}().execute()))`;
    return `${
        react
            ? "import type {Socle} from './session/session.context';"
            : "import {Injector,runInInjectionContext} from '@angular/core';\nimport {firstValueFrom} from 'rxjs';"
    }
import {warn} from './journal';
// Sans réponse à temps, la personne n'attend pas : sa session se ferme ici.
const REVOCATION_DELAY=10_000;
export async function revoke(${react ? 'socle:Socle' : 'injector:Injector'},active:()=>boolean):Promise<boolean>{
 let timer:ReturnType<typeof setTimeout>|undefined;
 const late=new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(new Error('REVOCATION_DELAY')),REVOCATION_DELAY);});
 const close=async()=>{
  ${load}
  if(active())await ${call};
 };
 try{
  await Promise.race([close(),late]);
  return true;
 }catch{
  warn('Déconnexion : le service ne l’a pas confirmée. Le jeton peut y rester valable.');
  return false;
 }finally{
  clearTimeout(timer);
 }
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
        // La session se ferme ici dans tous les cas ; la page suivante dit si le
        // service ne l'a pas confirmé.
        let confirmed = false;
        try {
            confirmed = await revoke(this.revocationInjector,()=>this.session.identity()===identity);
        } finally {
            if (this.session.identity() === identity && this.session.clear(this.session.epoch(), confirmed ? '' : 'unconfirmed'))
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
        // La session se ferme ici dans tous les cas ; la page suivante dit si le
        // service ne l'a pas confirmé.
        let confirmed = false;
        try {
            confirmed = await revoke(socle,()=>session.identity()===identity);
        } finally {
            if (session.identity() === identity) session.clear(session.epoch(), confirmed ? '' : 'unconfirmed');
        }
    };`
            )
            .replace(
                'onClick={() => session.clear()}',
                'onClick={() => void logout()}'
            )
    );
}
