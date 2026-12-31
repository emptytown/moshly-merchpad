// Every text of the interface has its Portuguese in client/src/lib/pt.ts, with the same {values}. Run with `pnpm check:lang`.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const src = join(dirname(fileURLToPath(import.meta.url)), '../client/src');
const parse = (file) => ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
const each = (node, visit) => { visit(node); ts.forEachChild(node, (child) => each(child, visit)); };
const isText = (node) => ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node);

const portuguese = new Map();
each(parse(join(src, 'lib/pt.ts')), (node) => {
    if (ts.isPropertyAssignment(node) && ts.isStringLiteral(node.initializer)) portuguese.set(node.name.text, node.initializer.text);
});

const used = new Map();
/** A text, or the two of a condition. */
const take = (node, where) => {
  if (isText(node)) used.set(node.text, used.get(node.text) ?? where);
  else if (ts.isConditionalExpression(node)) { take(node.whenTrue, where); take(node.whenFalse, where); }
  else if (ts.isParenthesizedExpression(node)) take(node.expression, where);
};
for (const entry of readdirSync(src, { recursive: true, withFileTypes: true })) {
  // The files shared with every tool bring their own texts.
  if (!/\.tsx?$/.test(entry.name) || /^moshly.*\.ts$/.test(entry.name)) continue;
  const file = join(entry.parentPath, entry.name);
  const source = parse(file);
  each(source, (node) => {
    const where = `${relative(src, file)}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}`;
    if (ts.isCallExpression(node) && node.expression.getText() === 't' && node.arguments.length) take(node.arguments[0], where);
    // What is saved in English and translated when shown (lib/lang.ts).
    if (ts.isVariableDeclaration(node) && ['REASONS', 'OWN_NOTES'].includes(node.name.getText())) {
      each(node, (part) => { if (isText(part)) take(part, where); });
    }
    if (ts.isVariableDeclaration(node) && node.name.getText() === 'SAVED') {
      const templates = node.initializer.expression.expression.elements;
      for (const template of templates) {
        used.set(template.text, where);
        if (template.text.includes('{n} items')) used.set(template.text.replace('{n} items', '1 item'), where);
      }
    }
  });
}

const values = (text) => (text.match(/\{\w+\}/g) ?? []).sort().join();
const wrong = [...used].flatMap(([text, where]) => (!portuguese.has(text) ? [`${where}  no Portuguese for: ${text}`] : values(text) !== values(portuguese.get(text)) ? [`${where}  other {values} in: ${portuguese.get(text)}`] : []));
if (wrong.length) { console.error(wrong.join('\n')); process.exit(1); }
console.log(`${used.size} texts, all in Portuguese.`);
if (process.argv.includes('--unused')) console.log([...portuguese.keys()].filter((text) => !used.has(text)).join('\n'));
