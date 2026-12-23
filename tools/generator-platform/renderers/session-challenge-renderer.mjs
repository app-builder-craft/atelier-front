import {
    responseLimitSource,
    responseStreamSource,
} from './response-limits-renderer.mjs';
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
            (result,epoch)=>this.#establish(SESSION_CONFIGURATION.producer,result,epoch));
    }
    #`;

export function challengeFiles(config, descriptor, layout, angular) {
    if (!config.challenge) return {};
    if (!descriptor || !layout) throw new Error('SESSION_PROTOCOL_OPERATION');
    return {
        'src/app/session/session.challenge.ts': challengeSource(descriptor),
        ['src/app/sign-in-' +
        config.reconnect_page_id +
        (angular ? '.ts' : '.tsx')]: signInForm(layout, angular, descriptor),
    };
}

function challengeSource(descriptor) {
    return `import { own, pointer, snapshot, SessionFailure } from './session.projection';
import type { SessionEndpoint } from './session.types';
${responseLimitSource()}
${responseStreamSource()}

type TypeRef = { kind:'primitive';name:string } | {kind:'array';items:TypeRef} | {kind:'model';model_id:string};
interface Field {
 name:string;type:TypeRef;required:boolean;nullable:boolean;format?:string;
 allowed_values?:readonly unknown[];
 constraints?:{minimum?:number;maximum?:number;min_items?:number;max_items?:number;min_length?:number;max_length?:number};
}
interface Model {id:string;kind:'object';fields:readonly Field[];additional_properties?:TypeRef}
interface Operation {
 method:string;path:string;input:string;
 responses:readonly {status:number;outcome:string;model:string}[];
}
interface Step {reference_field:string;expired_status?:number;producer:unknown}
interface Protocol {
 envelope_pointer:string;username_field:string;password_field:string;
 challenge_status:number;session_model_id:string;challenge_model_id:string;
 reference:{source:'response';pointer:string}|{source:'username'};lifetime_seconds_pointer?:string;
 verification:Step&{code_field:string;length:number;numeric:boolean};
 resend?:Step&{delay_seconds_pointer?:string};
 selection:{mode:'status'}|{mode:'members';challenge_pointer:string;session_pointer:string;challenge_value?:unknown}|
 {mode:'literal';pointer:string;challenge_value:unknown;session_value:unknown};
}
interface Descriptor {
 contract_id:string;service_id:string;login:Operation;check:Operation;repeat?:Operation;graph:readonly Model[];challenge:Protocol;
}
const binding:Descriptor=${JSON.stringify(descriptor)};
const c=binding.challenge;
const models=new Map(binding.graph.map(model=>[model.id,model]));
function reject():never {throw new SessionFailure('SESSION_RESULT');}
// Vérifie tout ce qui est déclaré et n'en rend que cela. Un champ inconnu est
// ignoré. Une table est vérifiée valeur par valeur, puis laissée : ses clés
// n'atteignent ni la session, ni son stockage, ni l'écran.
function read(type:TypeRef,value:unknown):unknown {
 if(type.kind==='primitive'){
    if(type.name==='integer'? !Number.isSafeInteger(value):type.name==='null'?value!==null:typeof value!==type.name)reject();
    return value;
 }
 if(type.kind==='array'){
    if(!Array.isArray(value))reject();
    return value.map((item:unknown)=>read(type.items,item));
 }
 const model=models.get(type.model_id);
 if(!model||value===null||typeof value!=='object'||Array.isArray(value))reject();
 const table=model.additional_properties;
 if(table)for(const key of Object.keys(value))
    if(!model.fields.some(field=>field.name===key))read(table,own(value,key));
 const result:Record<string,unknown>=Object.create(null);
 for(const field of model.fields){
    const entry=own(value,field.name);
    if(entry===undefined&&!field.required)continue;
    const kept=entry===null&&field.nullable?null:read(field.type,entry);
    Object.defineProperty(result,field.name,{value:kept,enumerable:true});
    if(kept===null&&field.nullable)continue;
    if(field.allowed_values&&!field.allowed_values.includes(entry))reject();
    if(field.format==='email'&&(typeof entry!=='string'||!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(entry)))reject();
    const limits=field.constraints;
    if(!limits)continue;
    if(typeof entry==='number'&&(entry<(limits.minimum??-Infinity)||entry>(limits.maximum??Infinity)))reject();
    if(typeof entry==='string'&&([...entry].length<(limits.min_length??0)||[...entry].length>(limits.max_length??Infinity)))reject();
    if(Array.isArray(entry)&&(entry.length<(limits.min_items??0)||entry.length>(limits.max_items??Infinity)))reject();
 }
 return result;
}
function body(model_id:string,value:unknown):unknown{return read({kind:'model',model_id},value);}
export function pending(status:number,value:unknown):boolean{
 const s=c.selection;
 if(s.mode==='status')return status===c.challenge_status;
 if(s.mode==='literal'){
    const key=pointer(value,s.pointer);
    if(key===s.challenge_value)return true;
    if(key===s.session_value)return false;
    return reject();
 }
 const challenge=pointer(value,s.challenge_pointer)!==undefined;
 const session=pointer(value,s.session_pointer)!==undefined;
 if(challenge===session)reject();
 if(challenge&&s.challenge_value!==undefined&&pointer(value,s.challenge_pointer)!==s.challenge_value)reject();
 return challenge;
}
function duration(seconds:unknown):number{
 if(typeof seconds!=='number'||!Number.isSafeInteger(seconds)||seconds<0)reject();
 if(!Number.isSafeInteger(Date.now()+seconds*1000))reject();
 return seconds;
}
type Notice='refused'|'expired'|'limited'|'sent'|'wait'|'';
// Les durées sont celles du contrat, en secondes, pour être dites en texte.
export interface View {challenge:boolean;busy:boolean;waiting:boolean;notice:Notice;lifetime:number|undefined;delay:number|undefined}
export function createSignIn(endpoints:readonly SessionEndpoint[],epoch:()=>number,connected:()=>boolean,install:(value:unknown,generation:number)=>string){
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
    if(op===binding.login){cancel();generation=epoch();}
    else if(!reference||generation!==epoch()||Date.now()>=expires){cancel('expired');return;}
    if(op===binding.repeat&&Date.now()<retry)return;
    const current=new AbortController();
    request=current;
    publish();
    let notice:Notice='refused';
    try{
        body(op.input,data);
        const targets=endpoints.filter(e=>e.contract_id===binding.contract_id&&e.service_id===binding.service_id);
        if(targets.length!==1)reject();
        const url=new URL(targets[0].base_url);
        if(!['http:','https:'].includes(url.protocol)||url.username||url.password||url.search||url.hash)reject();
        const response=await fetch(url.href.replace(/\\/$/,'')+op.path,{
            method:op.method,body:JSON.stringify(data),headers:{'Content-Type':'application/json'},
            signal:current.signal,credentials:'omit',redirect:'error',cache:'no-store'
        });
        const rule=op.responses.find(r=>r.status===response.status);
        if(!rule||!/^application\\/json(?:\\s*;|$)/i.test(response.headers.get('content-type')??''))reject();
        const received=snapshot(await readResponseJson(response,RESPONSE_BYTES_LIMIT,current));
        if(request!==current)return;
        if(generation!==epoch()||connected()){cancel();return;}
        if(Date.now()>=expires){cancel('expired');return;}
        if(rule.outcome==='error'){
            const step=op===binding.check?c.verification:op===binding.repeat?c.resend:undefined;
            if(response.status===step?.expired_status){cancel('expired');return;}
            if(op===binding.repeat&&response.status===429){
                notice='limited';
                const limit=body(rule.model,received);
                const path=c.resend?.delay_seconds_pointer;
                if(path&&pointer(limit,path)!==undefined){
                    delay=duration(pointer(limit,path));
                    retry=Date.now()+delay*1000;
                    if(retry>Date.now())notice='wait';
                }
            }else body(rule.model,received);
            return;
        }
        if(op===binding.repeat){
            body(rule.model,received);
            notice='sent';
            return;
        }
        const challenge=op===binding.login&&pending(response.status,received);
        const announced=body(rule.model,received);
        const result=op===binding.login?body(challenge?c.challenge_model_id:c.session_model_id,received):announced;
        if(challenge){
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
}
