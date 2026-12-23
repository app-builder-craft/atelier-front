import { SIGN_IN_TEXTS } from '../core/sign-in-content.mjs';
import { templateMessage } from './angular-external-texts.mjs';

// Une étape à la fois. Au changement d'étape, le titre prend le focus et
// l'annonce ; après une réponse, le champ de l'étape le reprend. L'erreur et
// les durées sont du texte, relié aux champs par `aria-describedby`.
export function signInForm(
    layout,
    angular,
    { challenge, graph, login },
    content
) {
    const v = challenge.verification;
    const name = (id) =>
        id
            .slice(SIGN_IN_TEXTS.length)
            .replace(/[.-]+(.)/g, (_, next) => next.toUpperCase());
    const messages = Object.entries(content.messages)
        .map(
            ([id, { source, description }]) =>
                name(id) +
                ': ' +
                (angular
                    ? templateMessage(id, description, source)
                    : 'm[' + JSON.stringify(id) + ']()')
        )
        .join(',\n');
    const identity = graph
        .find(({ id }) => id === login.input)
        .fields.find(({ name }) => name === challenge.username_field);
    return (angular ? angularForm : reactForm)({
        layout,
        messages,
        // La validation native du champ, avant celle du contrat.
        username: identity.format === 'email' ? 'email' : 'text',
        numeric: v.numeric,
        // Un code collé peut porter des espaces : `maxlength` le couperait.
        shape:
            '\\\\s*(?:' +
            (v.numeric ? '[0-9]' : '\\\\S') +
            '\\\\s*){' +
            v.length +
            '}',
        resend: challenge.resend,
        lifetime: challenge.lifetime_seconds_pointer,
        links: content.links.map(({ id, path }) => ({ text: name(id), path })),
    });
}

// Mêmes règles dans les deux piles : cible de 44 px, champs en colonne.
const styles = (root) => `
${root} form,
${root} label {
    display: grid;
    gap: 0.5rem;
    max-inline-size: 24rem;
}

${root} form {
    margin-block-end: 1rem;
}

${root} button,
${root} input {
    min-block-size: 44px;
    padding: 0.5rem 0.75rem;
}
`;
export const REACT_SIGN_IN_STYLES = styles('.sign-in');

// Liens déclarés vers les pages publiques de l'application.
const links = (entries, render) =>
    entries.length
        ? `
        <ul>${entries.map((entry) => `<li>${render(entry)}</li>`).join('')}</ul>`
        : '';
const angularLinks = (entries) =>
    links(
        entries,
        ({ text, path }) => `<a routerLink="${path}">{{ text.${text} }}</a>`
    );
const reactLinks = (entries) =>
    links(
        entries,
        ({ text, path }) => `<Link to="${path}">{text.${text}}</Link>`
    );

const described = (lifetime) =>
    (lifetime ? 'sign-in-lifetime ' : '') + 'sign-in-notice';

function angularForm(o) {
    const field = `[attr.aria-invalid]="view().notice === 'refused' ? 'true' : null" [disabled]="view().busy"`;
    return `import {afterNextRender, ChangeDetectionStrategy, Component, DestroyRef, ElementRef, inject, Injector, signal, viewChild} from '@angular/core';
import {Router${o.links.length ? ',RouterLink' : ''}} from '@angular/router';
import {ApplicationSession} from '${o.layout.coque}';

@Component({
 selector:'app-sign-in',
 changeDetection:ChangeDetectionStrategy.OnPush,${o.links.length ? '\n imports:[RouterLink],' : ''}
 template:\`
    <section>
        <h1 #title tabindex="-1">{{ view().challenge ? text.step : text.title }}</h1>
        @if(view().challenge){
            <form [method]="formMethod" (submit)="submit($event, flow.verify(field.value), field)">
                <label>{{ text.code }}<input #field required type="text" autocomplete="one-time-code" [attr.pattern]="shape" ${o.numeric ? '[attr.inputmode]="keyboard" ' : ''}aria-describedby="${described(o.lifetime)}" ${field}></label>
                ${o.lifetime ? '<p id="sign-in-lifetime">{{ text.lifetime }} {{ view().lifetime }}</p>' : ''}
                <button type="submit" [disabled]="view().busy">{{ text.verify }}</button>
                ${o.resend ? '<button type="button" [disabled]="view().busy || view().waiting" (click)="flow.resend()">{{ text.resend }}</button>' : ''}
            </form>
        } @else {
            <form [method]="formMethod" (submit)="submit($event, flow.login(field.value,password.value), password)">
                <label>{{ text.username }}<input #field required type="${o.username}" autocomplete="username" aria-describedby="sign-in-notice" ${field}></label>
                <label>{{ text.password }}<input #password required type="password" autocomplete="current-password" aria-describedby="sign-in-notice" ${field}></label>
                <button type="submit" [disabled]="view().busy">{{ text.login }}</button>
            </form>
        }
        @if(view().challenge || view().busy){
            <button type="button" (click)="flow.cancel()">{{ text.cancel }}</button>
        }
        <p id="sign-in-notice" role="status">{{ notice() }}</p>${angularLinks(o.links)}
    </section>
 \`,
 styles:\`${styles(':host')}\`
})
export class SignIn{
    private readonly router=inject(Router);
    private readonly injector=inject(Injector);
    private readonly title=viewChild.required<ElementRef<HTMLElement>>('title');
    private readonly field=viewChild<ElementRef<HTMLInputElement>>('field');
    protected readonly formMethod='post';
    protected readonly shape='${o.shape}';${o.numeric ? "\n    protected readonly keyboard='numeric';" : ''}
    protected readonly text={${o.messages}};
    protected readonly flow=inject(ApplicationSession).signIn();
    protected readonly view=signal(this.flow.snapshot());
    constructor(){
        const unsubscribe=this.flow.subscribe(()=>this.show());
        inject(DestroyRef).onDestroy(()=>{unsubscribe();this.flow.cancel();});
    }
    private show(){
        const before=this.view(), after=this.flow.snapshot();
        this.view.set(after);
        const step=before.challenge!==after.challenge;
        if(step||(before.busy&&!after.busy))
            afterNextRender(()=>(step?this.title():this.field())?.nativeElement.focus(),{injector:this.injector});
    }
    protected notice(){
        const {notice,delay}=this.view();
        return [notice&&this.text[notice],delay===undefined?'':this.text.delay+' '+delay].filter(Boolean).join(' ');
    }
    protected async submit(event:Event,result:Promise<string|undefined>,secret:HTMLInputElement){
        event.preventDefault();
        secret.value='';
        const path=await result;
        if(path)await this.router.navigateByUrl(path,{replaceUrl:true});
    }
}
`;
}

function reactForm(o) {
    const field =
        "aria-invalid={view.notice==='refused'||undefined} disabled={view.busy}";
    return `import {useEffect,useRef,useState,useSyncExternalStore,type SubmitEvent} from 'react';
import {${o.links.length ? 'Link,' : ''}useNavigate} from 'react-router';
import {m,useSocle} from '${o.layout.coque}';

export default function SignIn(){
    const {session}=useSocle();
    const [flow]=useState(()=>session.signIn());
    const view=useSyncExternalStore(flow.subscribe,flow.snapshot);
    useEffect(()=>()=>flow.cancel(),[flow]);
    const navigate=useNavigate();
    const title=useRef<HTMLHeadingElement>(null);
    const field=useRef<HTMLInputElement>(null);
    const secret=useRef<HTMLInputElement>(null);
    const shown=useRef(view);
    useEffect(()=>{
        const before=shown.current;
        shown.current=view;
        if(before.challenge!==view.challenge)title.current?.focus();
        else if(before.busy&&!view.busy)field.current?.focus();
    },[view]);
    const formMethod='post';
    const shape='${o.shape}';${o.numeric ? "\n    const keyboard='numeric';" : ''}
    const text={${o.messages}};
    async function submit(event:SubmitEvent<HTMLFormElement>){
        event.preventDefault();
        const input=field.current?.value??'';
        const result=view.challenge?flow.verify(input):flow.login(input,secret.current?.value??'');
        const typed=view.challenge?field.current:secret.current;
        if(typed)typed.value='';
        const path=await result;
        if(path)await navigate(path,{replace:true});
    }
    return <section className="sign-in">
        <h1 ref={title} tabIndex={-1}>{view.challenge?text.step:text.title}</h1>
        <form method={formMethod} onSubmit={submit} key={view.challenge?'verify':'login'}>
            {view.challenge?<>
                <label>{text.code}<input ref={field} name="code" required type="text" autoComplete="one-time-code" pattern={shape} ${o.numeric ? 'inputMode={keyboard} ' : ''}aria-describedby="${described(o.lifetime)}" ${field}/></label>
                ${o.lifetime ? '<p id="sign-in-lifetime">{text.lifetime} {view.lifetime}</p>' : ''}
                <button type="submit" disabled={view.busy}>{text.verify}</button>
                ${o.resend ? '<button type="button" disabled={view.busy || view.waiting} onClick={()=>void flow.resend()}>{text.resend}</button>' : ''}
            </>:<>
                <label>{text.username}<input ref={field} name="username" required type="${o.username}" autoComplete="username" aria-describedby="sign-in-notice" ${field}/></label>
                <label>{text.password}<input ref={secret} name="password" required type="password" autoComplete="current-password" aria-describedby="sign-in-notice" ${field}/></label>
                <button type="submit" disabled={view.busy}>{text.login}</button>
            </>}
        </form>
        {(view.challenge||view.busy)&&<button type="button" onClick={flow.cancel}>{text.cancel}</button>}
        <p id="sign-in-notice" role="status">{view.notice?text[view.notice]:''}{view.delay===undefined?'':' '+text.delay+' '+view.delay}</p>${reactLinks(o.links)}
    </section>;
}
`;
}
