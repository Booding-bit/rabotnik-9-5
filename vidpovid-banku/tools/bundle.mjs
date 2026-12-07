// Маленький збирач: склеює ES-модулі в один звичайний скрипт без сторонніх залежностей.
// Розуміє лише те, чим написано цей проєкт:
//   import { a, b as c } from './x.js';
//   export const | function | async function | class Name
// Усе інше (export default, import * тощо) відхиляє з помилкою, щоб нічого не зламати мовчки.
// Кожен модуль виконується один раз у власній області видимості; імпортовані імена перевіряються під час збирання.

import path from 'node:path/posix';

const IMPORT = /^import\s+([^'";]*?)\s+from\s+(['"])([^'"]+)\2;?[ \t]*$/gm;
const EXPORT = /^export\s+(async\s+function|function|const|class)\s+([A-Za-z_$][\w$]*)/gm;

function fail(file, message) {
  throw new Error(`${file}: ${message}`);
}

function parseNames(clause, file) {
  const inner = clause.trim().match(/^\{([\s\S]*)\}$/);
  if (!inner) fail(file, `непідтримуваний імпорт «${clause.trim()}». Дозволено лише import { a, b } from './x.js'`);
  return inner[1]
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const renamed = part.match(/^([A-Za-z_$][\w$]*)\s+as\s+([A-Za-z_$][\w$]*)$/);
      if (renamed) return { name: renamed[1], alias: renamed[2] };
      if (!/^[A-Za-z_$][\w$]*$/.test(part)) fail(file, `незрозуміле ім'я в імпорті: «${part}»`);
      return { name: part, alias: part };
    });
}

function parseModule(file, source) {
  const imports = [];
  let code = source.replace(IMPORT, (statement, clause, quote, specifier) => {
    if (!specifier.startsWith('.')) fail(file, `імпорт «${specifier}» не є відносним шляхом`);
    imports.push({ from: path.normalize(path.join(path.dirname(file), specifier)), names: parseNames(clause, file) });
    return '';
  });

  const exports = [];
  code = code.replace(EXPORT, (statement, kind, name) => {
    exports.push(name);
    return `${kind} ${name}`;
  });

  // Усе, що лишилося від import/export, збирач не розуміє.
  const leftover = code.match(/^(import|export)\b.*$/m);
  if (leftover) fail(file, `непідтримуваний запис «${leftover[0].trim()}»`);
  if (/\bimport\s*\(/.test(code)) fail(file, 'динамічний import() не підтримується');

  return { file, imports, exports, code };
}

// expose: ім'я змінної, у яку покласти те, що експортує вхідний модуль (для серверного файла, якому треба
// дістатися до своїх функцій). Без нього виходить звичайний скрипт, який нічого назовні не віддає.
export function bundle(entry, read, { expose = '' } = {}) {
  if (expose && !/^[A-Za-z_$][\w$]*$/.test(expose)) throw new Error(`expose: «${expose}» не є іменем змінної`);
  const modules = new Map();
  const order = [];
  const loading = [];

  function load(file, askedBy) {
    if (modules.has(file)) return;
    if (loading.includes(file)) {
      throw new Error(`Циклічний імпорт: ${[...loading.slice(loading.indexOf(file)), file].join(' → ')}`);
    }
    let source;
    try {
      source = read(file);
    } catch (error) {
      throw new Error(`Не вдалося прочитати ${file}${askedBy ? ` (імпорт із ${askedBy})` : ''}: ${error.message}`);
    }
    loading.push(file);
    const parsed = parseModule(file, source);
    for (const item of parsed.imports) load(item.from, file);
    loading.pop();
    modules.set(file, parsed);
    order.push(file);
  }

  load(path.normalize(entry), '');

  const ids = new Map(order.map((file, index) => [file, `__m${index}`]));
  const parts = order.map((file) => {
    const module = modules.get(file);
    const header = module.imports.map((item) => {
      const source = modules.get(item.from);
      for (const { name } of item.names) {
        if (!source.exports.includes(name)) fail(file, `імпортує «${name}», але ${item.from} такого не експортує`);
      }
      const names = item.names.map(({ name, alias }) => (name === alias ? name : `${name}: ${alias}`)).join(', ');
      return `const { ${names} } = ${ids.get(item.from)};`;
    });
    return [
      `// ---- ${file}`,
      `const ${ids.get(file)} = (function () {`,
      ...header,
      module.code.trim(),
      `return { ${module.exports.join(', ')} };`,
      '})();',
    ].join('\n');
  });

  const body = `'use strict';\n${parts.join('\n\n')}`;
  return expose
    ? `const ${expose} = (function () {\n${body}\nreturn ${ids.get(order[order.length - 1])};\n})();\n`
    : `(function () {\n${body}\n})();\n`;
}
