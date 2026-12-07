// Цвета сайта читаются из файла стилей: значок сайта и цвет панели браузера не расходятся с палитрой.
// Светлая тема записана в первом блоке :root, тёмная повторяется в блоке :root[data-theme="dark"].

function coloursOf(css, selector) {
  const start = css.indexOf(`${selector} {`);
  if (start === -1) throw new Error(`В стилях нет блока ${selector.trim()}`);
  const text = css.slice(start + selector.length + 2, css.indexOf('}', start));
  return Object.fromEntries([...text.matchAll(/(--[\w-]+)\s*:\s*(#[0-9a-f]{6});/g)].map((match) => [match[1], match[2]]));
}

export function palette(css) {
  return { light: coloursOf(css, '\n:root'), dark: coloursOf(css, ':root[data-theme="dark"]') };
}

function colour(theme, name) {
  if (!theme[name]) throw new Error(`В стилях нет цвета ${name}`);
  return theme[name];
}

// Значок сайта: лист со строками и отметкой «готово», как знак в шапке.
export function faviconSvg(light) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="${colour(light, '--deep')}"/><path d="M9 10.5h14M9 15.5h14M9 20.5h6" stroke="${colour(light, '--deep-ink')}" stroke-width="2.2" stroke-linecap="round" fill="none"/><path d="M17.5 22l2.6 2.6 4.9-5.4" stroke="${colour(light, '--brass-deep')}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>\n`;
}

// Панель браузера на телефоне красится в цвет шапки сайта, в светлой и в тёмной теме.
export function browserBar(colours) {
  return { light: colour(colours.light, '--surface'), dark: colour(colours.dark, '--surface') };
}
