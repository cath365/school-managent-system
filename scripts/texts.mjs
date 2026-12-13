/* Lists every piece of text the app shows, and what each language still lacks: npm run texts */
import ts from "typescript"; import { readdirSync, readFileSync } from "node:fs"; import { join } from "node:path";
const files = (d) => readdirSync(d, { withFileTypes: true }).flatMap((f) => f.isDirectory() ? files(join(d, f.name)) : /\.tsx?$/.test(f.name) && !/[\\/](db|lang)[\\/]/.test(join(d, f.name)) ? [join(d, f.name)] : []);
const texts = new Map(); const LABELS = new Set(["label", "hint", "one", "many", "intro", "removeHint", "familyLabel", "ok", "error"]);
const add = (n, f) => { if (ts.isStringLiteralLike(n)) { if (/[A-Za-z]{2}/.test(n.text)) texts.set(n.text, f); } else if (ts.isConditionalExpression(n)) { add(n.whenTrue, f); add(n.whenFalse, f); } else if (ts.isParenthesizedExpression(n)) add(n.expression, f); else if (ts.isBinaryExpression(n) && /^(\?\?|\|\|)$/.test(n.operatorToken.getText())) { add(n.left, f); add(n.right, f); } else if (ts.isAsExpression(n)) add(n.expression, f); else if (ts.isElementAccessExpression(n) && ts.isObjectLiteralExpression(n.expression)) n.expression.properties.forEach((p) => p.initializer && add(p.initializer, f)); };
for (const f of files("src")) {
  const walk = (n) => {
    if ((ts.isCallExpression(n) || ts.isNewExpression(n)) && /(^|\.)(t|UserError|fail)$/.test(n.expression.getText())) (n.arguments ?? []).forEach((a) => add(a, f));
    if (ts.isVariableDeclaration(n) && n.name.getText() === "WORDS") return; // already translated in client.tsx
    if (ts.isPropertyAssignment(n) && LABELS.has(n.name.getText())) add(n.initializer, f);
    // Maps of choices, for example { paid: "Paid" }, and the names of menu groups.
    if (ts.isPropertyAssignment(n) && ts.isStringLiteral(n.initializer) && /^[A-Z][a-z]/.test(n.initializer.text)) add(n.initializer, f);
    // Form fields in resources.ts: f("name", "Label", …)
    if (/resources\.ts$/.test(f) && ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.arguments.length > 1) add(n.arguments[1], f);
    if (/nav\.ts$/.test(f) && ts.isArrayLiteralExpression(n) && n.elements.length === 3) add(n.elements[0], f);
    ts.forEachChild(n, walk);
  };
  walk(ts.createSourceFile(f, readFileSync(f, "utf8"), ts.ScriptTarget.Latest, true, f.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS));
}
const CODES = new Set(["admin", "attendance", "books", "hostels", "routes"]); // names used in the code, never shown
const all = [...texts.keys()].filter((x) => !CODES.has(x)).sort();
if (process.argv[2] === "list") console.log(all.map((x) => JSON.stringify(x).slice(1, -1).replaceAll("\\\"", "\"")).join("\n"));
else for (const lang of ["fr", "sw"]) {
  const have = new Set([...readFileSync(`src/lib/lang/${lang}.ts`, "utf8").matchAll(/^\s*("(?:[^"\\]|\\.)*"):/gm)].map((m) => JSON.parse(m[1]))); const missing = all.filter((x) => !have.has(x));
  console.log(`${lang}: ${all.length - missing.length} of ${all.length} translated`); if (missing.length) console.log(missing.map((x) => `  ${JSON.stringify(x)}`).join("\n"));
}
