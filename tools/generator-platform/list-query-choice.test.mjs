// Deux pages fictives de rattachement d'un instrument à un site.
// Les trois façades et la session sont les vraies sorties des générateurs.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { validateBackendContract } from './core/backend-contract.mjs';
import { loadJson } from './validate-ir.mjs';
import { compileActionRequestV2ExecutionModel } from './core/action-request-v2-compiler.mjs';
import { compileListQueryV2ExecutionModel } from './core/list-query-v2-compiler.mjs';
import { EXTERNAL_COMPOSITION_COMMAND_OPTIONS } from './page-composition-targets.mjs';
import { sessionEndpointToken } from './renderers/angular-application-session-renderer.mjs';
import { renderSessionFiles } from './test-support/session-legacy-digest.mjs';
import { renderAngularActionRequestV2 } from './renderers/angular-action-request-v2-renderer.mjs';
import { renderReactActionRequestV2 } from './renderers/react-action-request-renderer.mjs';
import { renderAngularExternalListQuery } from './renderers/angular-external-list-query.mjs';
import { renderReactExternalListQuery } from './renderers/react-external-list-query.mjs';
import { fixtureDesign } from './test-support/application-session-fixture.mjs';
import { declareEntityGroup } from './test-support/session-client-fixture.mjs';
import {
    entityCommandContract,
    entityCommandDefinitions,
} from './test-support/session-command-fixture.mjs';
import { entityReadDefinitions } from './test-support/session-entity-read-fixture.mjs';
import { declaration } from './test-support/session-fixture-contract.mjs';

const domain = 'observatory';
function instrument(contract) {
    const operation = (role) =>
        contract.operations.find((op) => op.id === domain + '-' + role);
    const model = (id) => contract.models.find((entry) => entry.id === id);
    const browse = operation('browse');
    const [parameter] = browse.request.parameters;
    browse.path = '/sites';
    browse.request.parameters = [
        { ...parameter, in: 'query', name: 'search', required: false },
    ];
    delete browse.request.parameters[0].constraints;
    const text = (name) => ({
        ...model('observatory-instrument-sheet').fields[1],
        name,
    });
    model('observatory-reading').fields = [text('code'), text('name')];
    model('observatory-instrument-sheet').fields.push(text('site_code'));
    const modify = operation('modify').request;
    modify.parameters = modify.parameters.filter((p) => p.in === 'path');
    model(modify.body.model_id).fields = [text('site_code')];
}

const choices = `import type { ObservatoryBrowseProjection } from './browse/src';
export function choices(rows: readonly ObservatoryBrowseProjection[], code: string) {
    const options = rows.map(row=>({ label: row.nameRead, value: row.codeRead }));
    if (!options.some(item=>item.value===code)) options.unshift({label:code,value:code});
    return options;
}`;

const angularPage = `import { Component, computed, inject, signal } from '@angular/core';
import { ObservatoryBrowseFacade, ObservatoryBrowseSource } from './browse/src';
import { ObservatoryInspectFacade, ObservatoryInspectSource } from './inspect/src';
import { ObservatoryModifyFacade, ObservatoryModifySource } from './modify/src';
import { choices } from './choices';
@Component({
    providers:[ObservatoryBrowseFacade, ObservatoryBrowseSource, ObservatoryInspectFacade,
        ObservatoryInspectSource, ObservatoryModifyFacade, ObservatoryModifySource],
    template:\`
    @if (sheet.record(); as item) {
        <label>Recherche <input #term (input)="sites.load({search:term.value})"></label>
        <label>Site <select #site (change)="picked.set(site.value)">
            @for (option of options(); track option.value) {
                <option [value]="option.value" [selected]="option.value===code()">{{option.label}}</option>
            }
        </select></label>
        <button (click)="save.submit({instrumentId:item.idRead,siteCodeValue:code()}).subscribe()">Enregistrer</button>
    }\`
})
export class EditInstrument {
    readonly sheet=inject(ObservatoryInspectFacade);
    readonly sites=inject(ObservatoryBrowseFacade);
    readonly save=inject(ObservatoryModifyFacade);
    readonly picked=signal<string | undefined>(undefined);
    readonly code=computed(()=>this.picked() ?? this.sheet.record()?.siteCodeRead ?? '');
    readonly options=computed(()=>choices(this.sites.items(), this.code()));
    constructor(){
        this.sheet.load({instrumentId:'00000000-0000-4000-8000-000000000000'});
        this.sites.load({});
    }
}`;

const reactPage = `import { useEffect, useState } from 'react';
import { useObservatoryBrowseFacade } from './browse/src';
import { useObservatoryInspectFacade } from './inspect/src';
import { useObservatoryModifyFacade } from './modify/src';
import { choices } from './choices';
export function EditInstrument(){
    const sheet=useObservatoryInspectFacade();
    const sites=useObservatoryBrowseFacade();
    const save=useObservatoryModifyFacade();
    const [picked,pick]=useState<string>();
    useEffect(()=>{
        sheet.load({instrumentId:'00000000-0000-4000-8000-000000000000'});
        sites.load({});
    },[sheet,sites]);
    const item=sheet.getSnapshot().record;
    if (!item) return null;
    const code=picked ?? item.siteCodeRead;
    return <>
        <label>Recherche <input onChange={event=>sites.load({search:event.target.value})}/></label>
        <label>Site <select value={code} onChange={event=>pick(event.target.value)}>
            {choices(sites.getSnapshot().items,code).map(({label,value})=>
                <option key={value} value={value}>{label}</option>)}
        </select></label>
        <button onClick={()=>save.submit({instrumentId:item.idRead,siteCodeValue:code})}>Enregistrer</button>
    </>;
}`;

for (const angular of [true, false])
    test(`Choix hors liste avec le moteur ${angular ? 'Angular' : 'React'}`, async (t) => {
        const backend = entityCommandContract(domain, undefined, instrument);
        const schema = await loadJson(
            new URL('./schemas/backend-contract.schema.json', import.meta.url)
        );
        assert.deepEqual(validateBackendContract(backend.contract, schema), []);
        const design = fixtureDesign(
            declaration(domain),
            backend,
            Buffer.from('fixture'),
            domain
        );
        declareEntityGroup({ contract: backend.contract, design }, domain, [
            'browse',
            'inspect',
            'modify',
        ]);
        const files = await renderSessionFiles(
            angular ? 'angular' : 'react',
            design
        );
        const root = await mkdtemp(join(tmpdir(), 'choice-'));
        t.after(() => rm(root, { recursive: true, force: true }));
        const modules = fileURLToPath(
            new URL('../../node_modules', import.meta.url)
        );
        await symlink(modules, join(root, 'node_modules'), 'dir');
        async function put(path, text) {
            const dest = join(root, path);
            await mkdir(dirname(dest), { recursive: true });
            await writeFile(dest, text);
        }
        for (const [path, text] of Object.entries(files))
            if (path.startsWith('src/app/session/'))
                await put(path.slice('src/app/'.length), text);
        const binding = {
            module: '../../session',
            token: sessionEndpointToken('observatory-service'),
        };
        const read = angular
            ? renderAngularExternalListQuery
            : renderReactExternalListQuery;
        const action = angular
            ? renderAngularActionRequestV2
            : renderReactActionRequestV2;
        const options = {
            backendContractDocument: backend.document,
            backendContractUri: backend.uri,
        };
        const { browse, inspect } = entityReadDefinitions(backend, domain);
        const { modify } = entityCommandDefinitions(backend, domain);
        for (const [role, definition] of Object.entries({
            browse,
            inspect,
            modify,
        })) {
            const rendered =
                role === 'modify'
                    ? action(
                          compileActionRequestV2ExecutionModel({
                              ...options,
                              definition,
                          }),
                          { services: { 'observatory-service': binding } },
                          EXTERNAL_COMPOSITION_COMMAND_OPTIONS
                      )
                    : read(
                          compileListQueryV2ExecutionModel({
                              ...options,
                              definition,
                              profile: 'external',
                          }),
                          binding
                      );
            for (const [path, text] of Object.entries(rendered.files))
                await put(role + '/' + path, text);
        }
        const page = angular ? 'page.ts' : 'page.tsx';
        await put(page, angular ? angularPage : reactPage);
        await put('choices.ts', choices);
        await put(
            'tsconfig.json',
            JSON.stringify({
                compilerOptions: {
                    strict: true,
                    noEmit: true,
                    skipLibCheck: true,
                    types: [],
                    target: 'ES2022',
                    module: 'ESNext',
                    moduleResolution: 'bundler',
                    experimentalDecorators: true,
                    jsx: 'react-jsx',
                },
                angularCompilerOptions: { strictTemplates: true },
                files: [page],
            })
        );
        execFileSync(
            join(modules, '.bin', angular ? 'ngc' : 'tsc'),
            ['-p', 'tsconfig.json'],
            { cwd: root, stdio: 'inherit', timeout: 40000 }
        );
        const { choices: select } = await import(join(root, 'choices.ts'));
        const rows = [{ nameRead: 'Jardin', codeRead: 'J' }];
        const option = { label: 'Jardin', value: 'J' };
        assert.deepEqual(select(rows, 'J'), [option]);
        assert.deepEqual(select(rows, 'K'), [
            { label: 'K', value: 'K' },
            option,
        ]);
    });
