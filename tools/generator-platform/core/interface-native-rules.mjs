// Une règle nommée par la table doit exister dans le greffon verrouillé et ne
// pas être dépréciée. Seuls les tests chargent ces greffons : l'import de
// `@nx/eslint-plugin` crée un dossier `.nx` dans le domicile, et une commande
// du générateur ne doit rien écrire avant son plan.
import { builtinRules } from 'eslint/use-at-your-own-risk';
import angular from 'angular-eslint';
import ts from 'typescript-eslint';
import nx from '@nx/eslint-plugin';
import jsx from 'eslint-plugin-jsx-a11y-x';

const plugins = {
    '@nx': nx,
    '@typescript-eslint': ts.plugin,
    '@angular-eslint': angular.tsPlugin,
    '@angular-eslint/template': angular.templatePlugin,
    'jsx-a11y-x': jsx,
};

export function checkNativeRule(name) {
    const index = name.lastIndexOf('/');
    const rule =
        index === -1
            ? builtinRules.get(name)
            : plugins[name.slice(0, index)]?.rules?.[name.slice(index + 1)];
    if (!rule?.meta) throw new Error('INTERFACE_RULE_UNKNOWN ' + name);
    if ('deprecated' in rule.meta)
        throw new Error('INTERFACE_RULE_DEPRECATED ' + name);
}
