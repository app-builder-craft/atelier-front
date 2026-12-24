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

// Le moteur du cadre ne voit que cette fonction. Le module et sa source ne sont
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
        sourceText('../client/' + entry.module) +
        ');';
    const react = profile === 'react-spa';
    const call = react
        ? `new ${source}(socle).submit()`
        : `firstValueFrom(runInInjectionContext(injector,()=>new ${source}().execute()))`;
    return `${
        react
            ? "import type {Socle} from './session.context';"
            : "import {Injector,runInInjectionContext} from '@angular/core';\nimport {firstValueFrom} from 'rxjs';"
    }
import {warn} from '../journal';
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
