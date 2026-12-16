import {
    SOCLE_TEXTS_DIR,
    DOCUMENT_TITLE_MODULE,
} from '../core/socle-names.mjs';
import { SIGNATURE_FILES } from '../core/atelier-signature.mjs';

export function angularExternalI18n(project, app, catalog) {
    const source = catalog.source_locale;
    project.i18n = {
        sourceLocale: source,
        locales: Object.fromEntries(
            catalog.target_locales.map((locale) => [
                locale,
                {
                    translation: `libs/${app}-socle/${SOCLE_TEXTS_DIR}/messages.${locale}.json`,
                },
            ])
        ),
    };
    const { build, serve, test, ['extract-i18n']: extract } = project.targets;
    project.targets.bundle = build;
    Object.assign(build.options, {
        localize: true,
        i18nMissingTranslation: 'error',
        i18nDuplicateTranslation: 'error',
    });
    build.configurations.development.localize = [source];
    const command = `node ${SIGNATURE_FILES.support}/${DOCUMENT_TITLE_MODULE} --app ${app} --dist dist/apps/${app}/browser`;
    project.targets.build = {
        executor: 'nx:run-commands',
        cache: false,
        dependsOn: ['bundle', '^typecheck'],
        defaultConfiguration: 'production',
        configurations: {
            production: {},
            development: { command: command + ' --locale ' + source },
        },
        options: { command, forwardAllArgs: false },
    };
    if (test?.executor === '@angular/build:unit-test') {
        test.options ??= {};
        test.options.buildTarget ??= `${app}:bundle:development`;
    }
    for (const target of [serve, test, extract]) {
        if (!target) continue;
        for (const options of [
            target.options,
            ...Object.values(target.configurations ?? {}),
        ])
            if (options?.buildTarget)
                options.buildTarget = options.buildTarget.replace(
                    ':build',
                    ':bundle'
                );
    }
}
