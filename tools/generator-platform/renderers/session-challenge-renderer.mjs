import {
    responseLimitSource,
    responseStreamSource,
} from './response-limits-renderer.mjs';
import {
    challengeContract,
    challengeProtocol,
} from './session-challenge-reading-renderer.mjs';
import { signInForm } from './session-sign-in-renderer.mjs';

// Le point d'entrée ordinaire ne voit ni statut ni réponse intacte. Pour un
// protocole à deux issues, seule la validation ci-dessous atteint l'ouverture.
export const challengeStore = `establish(producer:SessionProducer,result:unknown,epoch:number): never {
        void producer;
        void result;
        void epoch;
        throw new SessionFailure('SESSION_RESULT'); }
    signIn() {
        return createSignIn(this.endpoints,()=>this.epoch(),()=>this.connected(),
            (result,epoch)=>this.#establish(SESSION_CONFIGURATION.producer,result,epoch),()=>{this.clear();});
    }
    #`;

export function challengeFiles(config, descriptor, layout, angular, content) {
    if (!config.challenge) return {};
    if (!descriptor || !layout) throw new Error('SESSION_PROTOCOL_OPERATION');
    return {
        'src/app/session/session.challenge.ts': challengeSource,
        'src/app/session/session.challenge.protocol.ts': challengeProtocol(
            descriptor,
            angular
        ),
        'src/app/session/session.challenge.contract.ts':
            challengeContract(descriptor),
        ['src/app/sign-in-' +
        config.reconnect_page_id +
        (angular ? '.ts' : '.tsx')]: signInForm(
            layout,
            angular,
            descriptor,
            content()
        ),
    };
}

const challengeSource = `import { pointer, snapshot } from './session.projection';
import { binding, compare, pending, read, reject, sendable, type Issue, type Operation } from './session.challenge.protocol';
import type { SessionEndpoint } from './session.types';
${responseLimitSource()}
${responseStreamSource()}

const c=binding.challenge;
function duration(seconds:unknown):number{
 if(typeof seconds!=='number'||!Number.isSafeInteger(seconds)||seconds<0)reject();
 if(!Number.isSafeInteger(Date.now()+seconds*1000))reject();
 return seconds;
}
// Un corps absent, coupé ou qui n'est pas du JSON : rien à lire.
async function content(response:Response,current:AbortController):Promise<unknown>{
 if(!/^application\\/json(?:\\s*;|$)/i.test(response.headers.get('content-type')??''))return undefined;
 try{return snapshot(await readResponseJson(response,RESPONSE_BYTES_LIMIT,current));}
 catch{return undefined;}
}
type Notice='refused'|'unavailable'|'expired'|'limited'|'sent'|'wait'|'';
// Les durées sont celles du contrat, en secondes, pour être dites en texte.
export interface View {challenge:boolean;busy:boolean;waiting:boolean;notice:Notice;lifetime:number|undefined;delay:number|undefined}
export function createSignIn(endpoints:readonly SessionEndpoint[],epoch:()=>number,connected:()=>boolean,install:(value:unknown,generation:number)=>string,begin:()=>void){
 const listeners=new Set<()=>void>();
 let reference:string|undefined;
 let expires=Infinity, retry=0;
 let lifetime:number|undefined, delay:number|undefined;
 let generation=epoch();
 let request:AbortController|undefined;
 let timer:ReturnType<typeof setTimeout>|undefined;
 let view:View={challenge:false,busy:false,waiting:false,notice:'',lifetime,delay};
 function publish(notice:Notice=''){
    clearTimeout(timer);
    const now=Date.now();
    const waiting=retry>now;
    view={challenge:reference!==undefined,busy:Boolean(request),waiting,notice,lifetime,delay:notice==='wait'?delay:undefined};
    const next=Math.min(expires,waiting?retry:Infinity);
    if(Number.isFinite(next))timer=setTimeout(refresh,Math.min(2147483647,Math.max(0,next-now)));
    for(const listener of listeners)listener();
 }
 function forget(){
    const previous=request;
    request=undefined;
    reference=undefined;
    lifetime=undefined;
    delay=undefined;
    expires=Infinity;
    retry=0;
    clearTimeout(timer);
    previous?.abort();
 }
 function cancel(notice:Notice=''){
    forget();
    publish(notice);
 }
 function refresh(){
    if(generation!==epoch()||connected())cancel();
    else if(Date.now()>=expires)cancel('expired');
    else publish(view.notice==='wait'&&retry<=Date.now()?'':view.notice);
 }
 async function send(op:Operation,data:Record<string,string>):Promise<string|undefined>{
    if(request||connected())return;
    if(op===binding.login){cancel();begin();generation=epoch();}
    else if(!reference||generation!==epoch()||Date.now()>=expires){cancel('expired');return;}
    if(op===binding.repeat&&Date.now()<retry)return;
    const current=new AbortController();
    request=current;
    publish();
    // Sans réponse lisible, la saisie n'est pas en cause.
    let notice:Notice='unavailable';
    try{
        if(!sendable(op,data)){notice='refused';return;}
        const targets=endpoints.filter(e=>e.contract_id===binding.contract_id&&e.service_id===binding.service_id);
        if(targets.length!==1)reject();
        const url=new URL(targets[0].base_url);
        if(!['http:','https:'].includes(url.protocol)||url.username||url.password||url.search||url.hash)reject();
        const response=await fetch(url.href.replace(/\\/$/,'')+op.path,{
            method:op.method,body:JSON.stringify(data),headers:{'Content-Type':'application/json'},
            signal:current.signal,credentials:'omit',redirect:'error',cache:'no-store'
        });
        // Le corps d'un refus ou d'un renvoi n'est pas lu : seul le statut compte.
        const received=await content(response,current);
        if(request!==current)return;
        if(generation!==epoch()||connected()){cancel();return;}
        if(Date.now()>=expires){cancel('expired');return;}
        const rule=op.responses.find(r=>r.status===response.status);
        let issue:Issue|undefined;
        try{if(op===binding.login&&rule?.outcome==='success')issue=pending(response.status,received)?'challenge':'session';}
        finally{compare(op,response.status,received,issue);}
        const step=op===binding.check?c.verification:op===binding.repeat?c.resend:undefined;
        if(response.status===step?.expired_status){cancel('expired');return;}
        if(response.status===429){
            notice='limited';
            const path=op===binding.repeat?c.resend?.delay_seconds_pointer:undefined;
            if(path&&pointer(received,path)!==undefined){
                delay=duration(pointer(read('delay',received),path));
                retry=Date.now()+delay*1000;
                if(retry>Date.now())notice='wait';
            }
            return;
        }
        if(!rule||response.status>=500)return;
        if(rule.outcome==='error'){notice='refused';return;}
        if(op===binding.repeat){
            notice='sent';
            return;
        }
        const result=read(issue??'session',received);
        if(issue==='challenge'){
            // L'identifiant est celui de cette connexion, jamais une nouvelle saisie.
            const value=c.reference.source==='username'?data[c.username_field]:pointer(result,c.reference.pointer);
            if(typeof value!=='string'||!value.trim())reject();
            if(c.lifetime_seconds_pointer){
                lifetime=duration(pointer(result,c.lifetime_seconds_pointer));
                if(!lifetime){cancel('expired');return;}
                expires=Date.now()+lifetime*1000;
            }
            reference=value;
            notice='';
            return;
        }
        const route=install(result,generation);
        // Rien n'est publié : la page suivante prend le focus et l'annonce.
        forget();
        return route;
    }catch{
        // Aucune donnée du corps, du transport ou de l'exception dans la vue.
        return;
    }finally{
        if(request===current){request=undefined;publish(notice);}
    }
 }
 const v=c.verification;
 return {
    snapshot:()=>view,
    subscribe(listener:()=>void){listeners.add(listener);return ()=>{listeners.delete(listener);};},
    cancel:()=>cancel(),
    login:(username:string,password:string)=>send(binding.login,{[c.username_field]:username,[c.password_field]:password}),
    async verify(typed:string){
        if(request)return;
        const code=typed.replace(/\\s/g,'');
        if(code.length!==v.length||(v.numeric&&!/^[0-9]+$/.test(code))){publish('refused');return;}
        if(reference)return send(binding.check,{[v.reference_field]:reference,[v.code_field]:code});
        return;
    },
    async resend(){
        if(reference&&binding.repeat&&c.resend)await send(binding.repeat,{[c.resend.reference_field]:reference});
    }
 };
}
`;
