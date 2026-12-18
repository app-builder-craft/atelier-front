import { createRequire } from 'node:module';
import ts from 'typescript';

const require = createRequire(import.meta.url);

let attributes;

export function routerTextAttributes() {
    if (attributes) return attributes;
    const source = require.resolve('react-router').replace(/\.js$/, '.d.ts');
    const program = ts.createProgram([source], {
        skipLibCheck: true,
        module: ts.ModuleKind.NodeNext,
        moduleResolution: ts.ModuleResolutionKind.NodeNext,
    });
    const checker = program.getTypeChecker();
    const router = checker.getSymbolAtLocation(program.getSourceFile(source));
    const paths = new Set();
    const slots = new Set();
    const tokens = new Map();
    for (const item of checker.getExportsOfModule(router)) {
        if (!/^[A-Z]/.test(item.name)) continue;
        const component =
            item.flags & ts.SymbolFlags.Alias
                ? checker.getAliasedSymbol(item)
                : item;
        if (!(component.flags & ts.SymbolFlags.Value)) continue;
        for (const signature of checker
            .getTypeOfSymbol(component)
            .getCallSignatures()) {
            const [props] = signature.getParameters();
            if (!props) continue;
            for (const property of checker
                .getTypeOfSymbol(props)
                .getProperties()) {
                const declaration =
                    property.valueDeclaration ?? property.declarations?.[0];
                if (
                    !declaration?.type ||
                    !declaration
                        .getSourceFile()
                        .fileName.includes('/react-router/')
                )
                    continue;
                const annotation = declaration.type.getText();
                if (
                    annotation === 'To' ||
                    /RouteObject\[['"]path['"]\]/.test(annotation)
                ) {
                    paths.add(property.name);
                } else if (/\bReact(?:Node|Element)\b/.test(annotation)) {
                    slots.add(property.name);
                } else {
                    const type = checker
                        .getTypeAtLocation(declaration.type)
                        .getNonNullableType();
                    if (
                        type.isUnion() &&
                        type.types.every((branch) => branch.isStringLiteral())
                    ) {
                        const values = tokens.get(property.name) ?? new Set();
                        for (const branch of type.types)
                            values.add(branch.value);
                        tokens.set(property.name, values);
                    }
                }
            }
        }
    }
    attributes = { paths, slots, tokens };
    return attributes;
}
