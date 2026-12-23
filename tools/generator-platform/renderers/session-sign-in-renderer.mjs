import { signInMessages } from '../core/socle-messages.mjs';

export function signInForm(layout, angular, c) {
    const v = c.verification;
    const messages = Object.entries(signInMessages)
        .map(([id, { source, description }]) => {
            const name = id.split('.').at(-1);
            return (
                name +
                ': ' +
                (angular
                    ? '$localize`:' +
                      description +
                      '@@' +
                      id +
                      ':' +
                      source +
                      '`'
                    : 'm[' + JSON.stringify(id) + ']()')
            );
        })
        .join(',\n');
    return angular
        ? angularForm(layout, c, v, messages)
        : reactForm(layout, c, v, messages);
}

function angularForm(layout, c, v, messages) {
    return `import {ChangeDetectionStrategy, Component, DestroyRef, inject, signal} from '@angular/core';
import {Router} from '@angular/router';
import {ApplicationSession} from '${layout.coque}';

@Component({
 selector:'app-sign-in',
 changeDetection:ChangeDetectionStrategy.OnPush,
 template:\`
    <section>
        <h1>{{ text.title }}</h1>
        @if(view().challenge){
            <form [method]="formMethod" (submit)="submit($event, flow.verify(code.value))">
                <label>{{ text.code }}<input #code required type="text" autocomplete="one-time-code" minlength="${v.length}" maxlength="${v.length}" ${v.numeric ? '[attr.inputmode]="keyboard" [attr.pattern]="digits"' : ''} [disabled]="view().busy"></label>
                <button type="submit" [disabled]="view().busy">{{ text.verify }}</button>
                ${c.resend ? '<button type="button" [disabled]="view().busy || view().waiting" (click)="flow.resend()">{{ text.resend }}</button>' : ''}
            </form>
        } @else {
            <form [method]="formMethod" (submit)="submit($event, flow.login(username.value,password.value))">
                <label>{{ text.username }}<input #username required type="text" autocomplete="username" [disabled]="view().busy"></label>
                <label>{{ text.password }}<input #password required type="password" autocomplete="current-password" [disabled]="view().busy"></label>
                <button type="submit" [disabled]="view().busy">{{ text.login }}</button>
            </form>
        }
        @if(view().challenge || view().busy){
            <button type="button" (click)="flow.cancel()">{{ text.cancel }}</button>
        }
        <p role="status">{{ notice() }}</p>
    </section>
 \`
})
export class SignIn{
    private readonly router=inject(Router);
    protected readonly formMethod='post';${v.numeric ? "\n    protected readonly keyboard='numeric'; protected readonly digits='[0-9]+';" : ''}
    protected readonly text={${messages}};
    protected readonly flow=inject(ApplicationSession).signIn();
    protected readonly view=signal(this.flow.snapshot());
    constructor(){
        const unsubscribe=this.flow.subscribe(()=>this.view.set(this.flow.snapshot()));
        inject(DestroyRef).onDestroy(()=>{unsubscribe();this.flow.cancel();});
    }
    protected notice(){
        const key=this.view().notice;
        return key?this.text[key]:'';
    }
    protected async submit(event:Event,result:Promise<string|undefined>){
        event.preventDefault();
        if(event.currentTarget instanceof HTMLFormElement)event.currentTarget.reset();
        const path=await result;
        if(path)await this.router.navigateByUrl(path,{replaceUrl:true});
    }
}
`;
}

function reactForm(layout, c, v, messages) {
    return `import {useEffect,useState,useSyncExternalStore,type SubmitEvent} from 'react';
import {useNavigate} from 'react-router';
import {m,useSocle} from '${layout.coque}';

export default function SignIn(){
    const {session}=useSocle();
    const [flow]=useState(()=>session.signIn());
    const view=useSyncExternalStore(flow.subscribe,flow.snapshot);
    useEffect(()=>()=>flow.cancel(),[flow]);
    const navigate=useNavigate();
    const formMethod='post';${v.numeric ? "\n    const keyboard='numeric';" : ''}
    const text={${messages}};
    async function submit(event:SubmitEvent<HTMLFormElement>){
        event.preventDefault();
        const form=event.currentTarget;
        const field=(name:string)=>{
            const input=form.elements.namedItem(name);
            return input instanceof HTMLInputElement?input.value:'';
        };
        const result=view.challenge?flow.verify(field('code')):flow.login(field('username'),field('password'));
        form.reset();
        const path=await result;
        if(path)await navigate(path,{replace:true});
    }
    return <section>
        <h1>{text.title}</h1>
        <form method={formMethod} onSubmit={submit} key={view.challenge?'verify':'login'}>
            {view.challenge?<>
                <label>{text.code}<input name="code" required type="text" autoComplete="one-time-code" minLength={${v.length}} maxLength={${v.length}} ${v.numeric ? 'inputMode={keyboard} pattern="[0-9]+"' : ''} disabled={view.busy}/></label>
                <button type="submit" disabled={view.busy}>{text.verify}</button>
                ${c.resend ? '<button type="button" disabled={view.busy || view.waiting} onClick={()=>void flow.resend()}>{text.resend}</button>' : ''}
            </>:<>
                <label>{text.username}<input name="username" required type="text" autoComplete="username" disabled={view.busy}/></label>
                <label>{text.password}<input name="password" required type="password" autoComplete="current-password" disabled={view.busy}/></label>
                <button type="submit" disabled={view.busy}>{text.login}</button>
            </>}
        </form>
        {(view.challenge||view.busy)&&<button type="button" onClick={flow.cancel}>{text.cancel}</button>}
        <p role="status">{view.notice?text[view.notice]:''}</p>
    </section>;
}
`;
}
