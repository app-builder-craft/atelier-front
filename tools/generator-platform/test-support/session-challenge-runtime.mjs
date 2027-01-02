import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';
import { tabSessionKey } from '../renderers/angular-application-session-renderer.mjs';
import { FIXTURE_PREFIX } from './application-design-fixture.mjs';

class Storage {
    values = new Map();
    get length() {
        return this.values.size;
    }
    key(i) {
        return [...this.values.keys()][i] ?? null;
    }
    getItem(k) {
        return this.values.get(k) ?? null;
    }
    setItem(k, v) {
        this.values.set(k, v);
    }
    removeItem(k) {
        this.values.delete(k);
    }
}

// Le même scénario passe dans chaque magasin rendu, y compris la vraie
// injection Angular et la capacité de transport propre à chaque pile.
export async function openRuntime(t, files, stack, operation) {
    const angular = stack === 'angular';
    const root = await mkdtemp(join(tmpdir(), 'session-challenge-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    // Le journal du socle est remplacé par un relevé, le mode est celui du
    // développement : la comparaison au contrat est jouée comme sur un poste.
    await mkdir(join(root, 'session'));
    await writeFile(
        join(root, 'journal.mjs'),
        'export const logged=[];export const warn=(message)=>{logged.push(message);};'
    );
    for (const name of [
        'session.types',
        'session.projection',
        'session.store',
        'session.challenge',
        'session.challenge.protocol',
        'session.challenge.contract',
        'operation-access',
    ]) {
        const source = files['src/app/session/' + name + '.ts'].replaceAll(
            'import.meta.env.DEV',
            'true'
        );
        const js = ts.transpileModule(source, {
            compilerOptions: {
                module: ts.ModuleKind.ESNext,
                target: ts.ScriptTarget.ES2022,
                experimentalDecorators: true,
            },
        }).outputText;
        const linked = js.replace(
            /(from |import\()(['"])([^'"]+)\2/g,
            (_, before, quote, path) =>
                before +
                quote +
                (path.startsWith('.')
                    ? path + '.mjs'
                    : import.meta.resolve(path)) +
                quote
        );
        await writeFile(join(root, 'session', name + '.mjs'), linked);
    }
    if (angular) await import('@angular/compiler');
    const load = (name) =>
        import(pathToFileURL(join(root, 'session', name + '.mjs')).href);
    const { ApplicationSession } = await load('session.store');
    const { declareOperation, OPERATION_ACCESS } =
        await load('operation-access');
    const { pending } = await load('session.challenge.protocol');
    const { logged } = await load('../journal');
    const access = declareOperation(operation);
    const storage = new Storage();
    const storageKey = tabSessionKey(FIXTURE_PREFIX, 'tab-session');
    const base_url = 'https://fixture.example/api';
    const endpoints = [
        {
            contract_id: operation.contract_id,
            service_id: operation.service_id,
            base_url,
        },
    ];
    const url = base_url + operation.path;
    const view = { sessionStorage: storage, opener: null };
    if (!angular)
        return {
            storage,
            base_url,
            pending,
            logged,
            create: () =>
                new ApplicationSession({ view, endpoints, storageKey }),
            authorize: (s) => s.authorize(url, operation.method, access),
        };
    const { Injector, LOCALE_ID, runInInjectionContext } =
        await import('@angular/core');
    const { DOCUMENT } = await import('@angular/common');
    const { HttpContext, HttpRequest } = await import('@angular/common/http');
    const { SESSION_STORAGE_KEY, SESSION_ENDPOINTS } =
        await load('session.types');
    const injector = Injector.create({
        providers: [
            { provide: DOCUMENT, useValue: { defaultView: view } },
            { provide: LOCALE_ID, useValue: 'fr' },
            { provide: SESSION_STORAGE_KEY, useValue: storageKey },
            { provide: SESSION_ENDPOINTS, useValue: endpoints },
        ],
    });
    t.after(() => injector.destroy());
    const context = new HttpContext().set(OPERATION_ACCESS, access);
    return {
        storage,
        base_url,
        pending,
        logged,
        create: () =>
            runInInjectionContext(injector, () => new ApplicationSession()),
        authorize: (s) =>
            s.authorize(
                new HttpRequest(operation.method, url, null, { context })
            ),
    };
}
