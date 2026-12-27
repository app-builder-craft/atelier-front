import { developmentMode } from './socle-journal-renderer.mjs';

const operation = ({ method, path, input, responses }, inputs) => ({
    method,
    path,
    fields: inputs[input],
    responses: responses.map(({ status, outcome }) => ({ status, outcome })),
});

// Le protocole de la page de connexion : ce qu'elle envoie, ce qu'elle lit.
export function challengeProtocol(descriptor, angular) {
    const { login, check, repeat, inputs, reads, challenge } = descriptor;
    const actions = reads.items.actions_pointer !== undefined;
    const binding = {
        contract_id: descriptor.contract_id,
        service_id: descriptor.service_id,
        login: operation(login, inputs),
        check: operation(check, inputs),
        ...(repeat ? { repeat: operation(repeat, inputs) } : {}),
        reads,
        challenge,
    };
    const { prelude, mode } = developmentMode(angular);
    return `${prelude}import { warn } from '../journal';
import { own, pointer, SessionFailure } from './session.projection';

interface Shape {
 type:string;list?:boolean;nullable?:boolean;format?:string;
 allowed_values?:readonly unknown[];
 constraints?:{minimum?:number;maximum?:number;min_items?:number;max_items?:number;min_length?:number;max_length?:number};
}
type Read=Shape&{pointer:string};
export interface Operation {
 method:string;path:string;fields:readonly (Shape&{name:string})[];
 responses:readonly {status:number;outcome:string}[];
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
interface Binding {
 contract_id:string;service_id:string;login:Operation;check:Operation;repeat?:Operation;challenge:Protocol;
 reads:{session:readonly Read[];challenge:readonly Read[];delay:readonly Read[];menu:string;
  items:{label_pointer:string;path_pointer:string;children_pointer?:string${actions ? ';actions_pointer:string' : ''}}};
}
export const binding:Binding=${JSON.stringify(binding)};
const c=binding.challenge;
export function reject():never {throw new SessionFailure('SESSION_RESULT');}
function typed(value:unknown,type:string):boolean {
 if(type==='any')return true;
 if(type==='null')return value===null;
 if(type==='integer')return Number.isSafeInteger(value);
 if(type==='object')return typeof value==='object'&&value!==null&&!Array.isArray(value);
 return typeof value===type;
}
// Une valeur lue a la forme annoncée au contrat.
export function fits(value:unknown,shape:Shape):boolean {
 if(value===null&&shape.nullable)return true;
 if(shape.list?!Array.isArray(value)||!value.every((item:unknown)=>typed(item,shape.type)):!typed(value,shape.type))return false;
 if(shape.allowed_values&&!shape.allowed_values.includes(value))return false;
 if(shape.format==='email'&&(typeof value!=='string'||!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(value)))return false;
 const limits=shape.constraints??{};
 const within=(size:number,min=-Infinity,max=Infinity)=>size>=min&&size<=max;
 if(typeof value==='number')return within(value,limits.minimum,limits.maximum);
 if(typeof value==='string')return within([...value].length,limits.min_length,limits.max_length);
 return !Array.isArray(value)||within(value.length,limits.min_items,limits.max_items);
}
// Les corps envoyés sont fermés : les champs déclarés, tous, et eux seuls.
export function sendable({fields}:Operation,data:Readonly<Record<string,string>>):boolean {
 return Object.keys(data).length===fields.length&&fields.every(field=>fits(own(data,field.name),field));
}
function place(target:Record<string,unknown>,path:string,value:unknown):void {
 const keys=path.slice(1).split('/').map(key=>key.replaceAll('~1','/').replaceAll('~0','~'));
 const last=keys.pop();
 if(last===undefined)return;
 let node=target;
 for(const key of keys){
    if(!Object.hasOwn(node,key))Object.defineProperty(node,key,{value:Object.create(null),enumerable:true});
    node=node[key] as Record<string,unknown>;
 }
 if(!Object.hasOwn(node,last))Object.defineProperty(node,last,{value,enumerable:true});
}
// Le menu garde le libellé, le chemin et les enfants ; la règle commune aux deux
// connexions les juge ensuite (\`sessionMenu\`).
function menu(items:unknown):unknown {
 if(!Array.isArray(items))return items;
 const {label_pointer,path_pointer,children_pointer}=binding.reads.items;
 return items.map((item:unknown)=>{
    const kept:Record<string,unknown>=Object.create(null);
    for(const path of [label_pointer,path_pointer,children_pointer${actions ? ',binding.reads.items.actions_pointer' : ''}]){
        const value=path===undefined?undefined:pointer(item,path);
        if(path!==undefined&&value!==undefined)place(kept,path,path===children_pointer?menu(value):value);
    }
    return kept;
 });
}
// Seul ce qui est lu est vérifié, et seul ce qui est vérifié est rendu.
export type Issue='session'|'challenge';
export function read(from:Issue|'delay',value:unknown):unknown {
 const result:Record<string,unknown>=Object.create(null);
 for(const entry of binding.reads[from]){
    const found=pointer(value,entry.pointer);
    if(!fits(found,entry))reject();
    const kept=entry.pointer===binding.reads.menu?menu(found):entry.type==='object'&&found!==null&&!entry.list?Object.create(null):found;
    place(result,entry.pointer,kept);
 }
 return result;
}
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
// En développement seulement : ce que la réponse a de différent du contrat, par
// son chemin, jamais par sa valeur. La construction de production n'en garde rien.
export function compare(op:Operation,status:number,value:unknown,issue?:Issue):void {
 if(${mode})void import('./session.challenge.contract').then(({gaps})=>{
    const found=gaps(op.path,status,value,issue);
    if(found.length)warn('Connexion, '+op.path+' ('+status+') : la réponse s’écarte du contrat. '+found.join(' ; ')+'.');
 });
}
`;
}

// Le contrat entier de ces réponses, pour le seul journal de développement.
export function challengeContract({
    graph,
    login,
    check,
    repeat,
    challenge: c,
}) {
    const responses = [login, check, ...(repeat ? [repeat] : [])].flatMap(
        ({ path, responses }) =>
            responses.map(({ status, model }) => ({ path, status, model }))
    );
    // À deux issues sous un même statut, l'écart se dit avec le modèle de l'issue.
    const issues =
        c.selection.mode === 'status'
            ? {}
            : { session: c.session_model_id, challenge: c.challenge_model_id };
    const used = new Set();
    const visit = (type) => {
        if (type?.kind === 'array') visit(type.items);
        if (type?.kind !== 'model' || used.has(type.model_id)) return;
        used.add(type.model_id);
        const model = graph.find(({ id }) => id === type.model_id);
        for (const field of model.fields) visit(field.type);
        visit(model.additional_properties);
    };
    for (const id of [
        ...responses.map(({ model }) => model),
        ...Object.values(issues),
    ])
        visit({ kind: 'model', model_id: id });
    return `import { fits } from './session.challenge.protocol';

type TypeRef={kind:'primitive';name:string}|{kind:'array';items:TypeRef}|{kind:'model';model_id:string};
interface Field {name:string;type:TypeRef;optional?:boolean;nullable?:boolean;rules?:object}
interface Model {id:string;fields:readonly Field[];additional_properties?:TypeRef}
const models:readonly Model[]=${JSON.stringify(
        graph
            .filter(({ id }) => used.has(id))
            .map(({ id, fields, additional_properties }) => ({
                id,
                fields: fields.map(
                    ({ name, type, required, nullable, ...rules }) => ({
                        name,
                        type,
                        ...(required ? {} : { optional: true }),
                        ...(nullable ? { nullable } : {}),
                        ...(Object.keys(rules).length ? { rules } : {}),
                    })
                ),
                ...(additional_properties ? { additional_properties } : {}),
            }))
    )};
const responses:readonly {path:string;status:number;model:string}[]=${JSON.stringify(responses)};
const issues:{session?:string;challenge?:string}=${JSON.stringify(issues)};
const kind=(value:unknown)=>value===null?'null':Array.isArray(value)?'liste':typeof value==='object'?'objet':typeof value;
function walk(type:TypeRef,value:unknown,at:string,found:Set<string>):void {
 const expected=type.kind==='array'?'liste':type.kind==='model'?'objet':type.name;
 const valid=expected==='integer'?Number.isSafeInteger(value):kind(value)===expected;
 if(!valid){found.add((at||'/')+' : '+expected+' attendu, '+kind(value)+' reçu');return;}
 if(type.kind==='array'&&Array.isArray(value))for(const item of value)walk(type.items,item,at+'/*',found);
 if(type.kind!=='model'||typeof value!=='object'||value===null)return;
 const model=models.find(({id})=>id===type.model_id);
 if(!model)return;
 const entries=new Map<string,unknown>(Object.entries(value));
 for(const field of model.fields){
    const path=at+'/'+field.name;
    const entry=entries.get(field.name);
    entries.delete(field.name);
    if(entry===undefined){if(!field.optional)found.add(path+' absent');}
    else if(entry===null&&field.nullable)continue;
    else {
        if(!fits(entry,{type:'any',...field.rules}))found.add(path+' : valeur hors de l’annonce');
        walk(field.type,entry,path,found);
    }
 }
 // Une clé non annoncée peut être une donnée : elle est comptée, jamais citée.
 if(model.additional_properties)for(const entry of entries.values())walk(model.additional_properties,entry,at+'/*',found);
 else if(entries.size)found.add((at||'/')+' : '+entries.size+' champ(s) non annoncé(s)');
}
export function gaps(path:string,status:number,value:unknown,issue?:'session'|'challenge'):readonly string[] {
 const response=responses.find(entry=>entry.path===path&&entry.status===status);
 if(!response)return ['statut non annoncé'];
 if(value===undefined)return ['corps JSON attendu'];
 const found=new Set<string>();
 walk({kind:'model',model_id:(issue&&issues[issue])??response.model},value,'',found);
 return [...found];
}
`;
}
