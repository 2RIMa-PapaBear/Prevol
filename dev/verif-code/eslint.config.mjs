import fs from 'node:fs';
import path from 'node:path';
import globals from 'globals';

const nomsDeclares = (motif) => {
    if (!motif) return [];
    if (motif.type === 'Identifier') return [motif.name];
    if (motif.type === 'ObjectPattern') return motif.properties.flatMap(p => nomsDeclares(p.value ?? p.argument));
    if (motif.type === 'ArrayPattern') return motif.elements.flatMap(nomsDeclares);
    if (motif.type === 'AssignmentPattern') return nomsDeclares(motif.left);
    return [];
};

const exportsConnus = new Map();
function exportsDe(fichier, parser) {
    if (exportsConnus.has(fichier)) return exportsConnus.get(fichier);
    const noms = new Set();
    exportsConnus.set(fichier, noms);
    const { body } = parser.parse(fs.readFileSync(fichier, 'utf8'), { ecmaVersion: 'latest', sourceType: 'module' });
    for (const n of body) {
        if (n.type === 'ExportDefaultDeclaration') noms.add('default');
        if (n.type === 'ExportAllDeclaration') {
            if (n.exported) noms.add(n.exported.name);
            else exportsDe(path.resolve(path.dirname(fichier), n.source.value), parser).forEach(x => noms.add(x));
        }
        if (n.type !== 'ExportNamedDeclaration') continue;
        n.specifiers.forEach(s => noms.add(s.exported.name));
        if (n.declaration?.declarations) n.declaration.declarations.flatMap(d => nomsDeclares(d.id)).forEach(x => noms.add(x));
        else if (n.declaration) noms.add(n.declaration.id.name);
    }
    return noms;
}

const importExistant = {
    create(context) {
        const cibleDe = (chemin) => path.resolve(path.dirname(context.filename), chemin.split('?')[0]);
        const verifierNoms = (chemin, noms) => {
            const connus = exportsDe(cibleDe(chemin), context.languageOptions.parser);
            for (const { nom, node } of noms) {
                if (!connus.has(nom)) context.report({ node, message: `« ${nom} » n'est pas exporté par ${chemin}.` });
            }
        };
        const statique = (n) => {
            const chemin = n.source?.value;
            if (!chemin?.startsWith('.')) return;
            if (!fs.existsSync(cibleDe(chemin))) {
                context.report({ node: n, message: `Fichier importé introuvable : ${chemin}` });
                return;
            }
            if (!/\.m?js$/.test(cibleDe(chemin))) return;
            verifierNoms(chemin, (n.specifiers ?? []).flatMap(s => {
                const nom = s.type === 'ImportSpecifier' ? s.imported.name
                    : s.type === 'ExportSpecifier' ? s.local.name
                    : s.type === 'ImportDefaultSpecifier' ? 'default' : null;
                return nom ? [{ nom, node: s }] : [];
            }));
        };
        const dynamique = (motif, appel) => {
            const chemin = appel?.type === 'ImportExpression' ? appel.source.value : null;
            if (motif?.type !== 'ObjectPattern' || typeof chemin !== 'string' || !/^\..*\.m?js(\?|$)/.test(chemin)) return;
            if (!fs.existsSync(cibleDe(chemin))) return;
            verifierNoms(chemin, motif.properties.filter(p => p.key?.name).map(p => ({ nom: p.key.name, node: p })));
        };
        return {
            ImportDeclaration: statique,
            ExportNamedDeclaration: statique,
            ExportAllDeclaration: statique,
            VariableDeclarator({ id, init }) {
                if (init?.type !== 'AwaitExpression') return;
                const attendu = init.argument;
                dynamique(id, attendu);
                const groupe = attendu.type === 'CallExpression' && attendu.callee.property?.name === 'all' ? attendu.arguments[0] : null;
                if (id.type === 'ArrayPattern' && groupe?.type === 'ArrayExpression') id.elements.forEach((e, i) => dynamique(e, groupe.elements[i]));
            },
        };
    },
};

const AMBIGUS = ['name', 'event', 'status', 'parent', 'top', 'length', 'find', 'open', 'close', 'closed', 'stop', 'print', 'scroll', 'focus', 'blur', 'self', 'external', 'frames', 'screen', 'origin'];
const VENDOR = { L: 'readonly', SunCalc: 'readonly', qrcode: 'readonly' };

const rules = {
    'constructor-super': 'error',
    'getter-return': 'error',
    'no-class-assign': 'error',
    'no-compare-neg-zero': 'error',
    'no-const-assign': 'error',
    'no-dupe-args': 'error',
    'no-dupe-class-members': 'error',
    'no-dupe-else-if': 'error',
    'no-dupe-keys': 'error',
    'no-duplicate-case': 'error',
    'no-func-assign': 'error',
    'no-import-assign': 'error',
    'no-loss-of-precision': 'error',
    'no-obj-calls': 'error',
    'no-redeclare': 'error',
    'no-self-assign': 'error',
    'no-self-compare': 'error',
    'no-sparse-arrays': 'error',
    'no-this-before-super': 'error',
    'no-undef': 'error',
    'no-unreachable': 'error',
    'no-unsafe-negation': 'error',
    'no-unused-vars': ['error', { args: 'none', caughtErrors: 'none', ignoreRestSiblings: true }],
    'use-isnan': 'error',
    'valid-typeof': 'error',
    'prevol/import-existant': 'error',
};
const pour = (files, sourceType, ...listes) => ({
    files,
    plugins: { prevol: { rules: { 'import-existant': importExistant } } },
    languageOptions: { ecmaVersion: 'latest', sourceType, globals: Object.assign({}, ...listes) },
    linterOptions: { reportUnusedDisableDirectives: 'error' },
    rules,
});

export default [
    { ignores: ['**/node_modules/**', 'js/config.local.js'] },
    pour(['js/**/*.js', 'dev/*.js', 'passerelle/passerelle.js'], 'module', globals.browser, VENDOR),
    { files: ['js/**/*.js'], rules: { 'no-restricted-globals': ['error', ...AMBIGUS] } },
    pour(['sw.js', 'passerelle/sw.js'], 'script', globals.serviceworker),
    pour(['worker/**/*.{js,mjs}', 'functions/**/*.js'], 'module', globals.serviceworker),
    pour(['serveur/**/*.mjs'], 'module', globals.node, globals.serviceworker),
    pour(['scripts/**/*.mjs', 'dev/verif-code/*.mjs'], 'module', globals.node, globals.browser, VENDOR),
];
