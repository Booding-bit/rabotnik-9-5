// Складання сторінок сайту з готових шматків HTML.
// Сторінка описується об'єктом { path, title, description, body, index?, absolute?, file? }:
//   path     — адреса з косою рискою в кінці ('' для головної, 'sytuatsii/zarplata/');
//   body     — вміст <main>; посилання на інші сторінки пишуться як {{link:шлях}} або {{link:шлях#якір}};
//   index    — false для службових сторінок, яким не місце в пошуку;
//   absolute — true для сторінки, яку сервер показує за будь-якою адресою (404).
// Є два режими: «pages» (кожна сторінка окремим файлом) і «single» (усе в одному файлі для попереднього перегляду).

import { contactHtml } from '../src/js/contact.js';

const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ENTITIES[char]);
}

export function screenId(path) {
  return path === '' ? 'home' : path.replace(/\/$/, '').replace(/\//g, '-');
}

function depth(path) {
  return path.split('/').filter(Boolean).length;
}

export function relativeLink(from, to) {
  const link = '../'.repeat(depth(from)) + to;
  return link === '' ? './' : link;
}

export function expandLinks(html, { from, mode, known, absolute = false }) {
  return html.replace(/\{\{link:([^}#]*)(?:#([^}]*))?\}\}/g, (placeholder, target, anchor) => {
    if (!known.has(target)) throw new Error(`Посилання на сторінку, якої немає: «${target}» (зі сторінки «${from}»)`);
    if (mode === 'single') {
      // У перегляді одним файлом адреса складається лише з назви екрана; якір лишається тільки для кроків конструктора.
      return `#${screenId(target)}${anchor && target === 'servis/' ? `-${anchor}` : ''}`;
    }
    const base = absolute ? `/${target}` : relativeLink(from, target);
    return anchor ? `${base}#${anchor}` : base;
  });
}

// Знак сервісу: аркуш із рядками й позначкою «готово». Кольори бере зі стилів, тому однаково добре видно в обох темах.
const MARK = '<svg class="brand__mark" viewBox="0 0 32 32" width="32" height="32" aria-hidden="true" focusable="false"><rect class="brand__mark-bg" width="32" height="32" rx="7"/><path class="brand__mark-lines" d="M9 10.5h14M9 15.5h14M9 20.5h6" stroke-width="2.2" stroke-linecap="round" fill="none"/><path class="brand__mark-check" d="M17.5 22l2.6 2.6 4.9-5.4" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>';

// Кнопка стоїть поза переліком розділів: на телефоні вона лишається в першому рядку поруч із назвою, а розділи йдуть другим.
// Друге слово кнопки має власну обгортку: на найвужчих телефонах стилі його ховають, щоб назва й кнопка вмістилися поруч.
// Увесь напис тримає ще одна обгортка, інакше кнопка розставила б слова як дві окремі частини.
export function layoutHeader(config) {
  return `<a class="skip" href="#main">Перейти до змісту</a>
<header class="site-header">
<div class="wrap site-header__row">
<a class="brand" href="{{link:}}">${MARK}<span class="brand__text"><strong>${esc(config.brand)}</strong><span>${esc(config.tagline)}</span></span></a>
<nav class="site-nav" aria-label="Основна навігація">
<a href="{{link:dlia-koho/}}">Для кого</a>
<a href="{{link:sytuatsii/}}">Ситуації</a>
<a href="{{link:lysty/}}">Листи</a>
<a href="{{link:pytannia/}}">Питання</a>
</nav>
<a class="btn btn--small site-header__cta" href="{{link:rozbir/}}"><span>Розібрати<span class="site-header__cta-more"> запит</span></span></a>
</div>
</header>`;
}

const FOOTER_GROUPS = [
  ['Сервіс', [['rozbir/', 'Розбір запиту'], ['dlia-koho/', 'Для кого сервіс'], ['sytuatsii/', 'Ситуації'], ['lysty/', 'Додаткові листи']]],
  ['Довідка', [['pytannia/', 'Питання й відповіді'], ['pro-servis/', 'Про сервіс і джерела']]],
  ['Документи', [['oferta/', 'Публічна оферта'], ['konfidentsiinist/', 'Конфіденційність']]],
];

export function layoutFooter(config, { checked = '' } = {}) {
  const groups = FOOTER_GROUPS
    .map(([title, links]) => `<nav class="site-footer__group" aria-label="${esc(title)}">
<p class="site-footer__title">${esc(title)}</p>
<ul>
${links.map(([path, label]) => `<li><a href="{{link:${path}}}">${esc(label)}</a></li>`).join('\n')}
</ul>
</nav>`)
    .join('\n');
  // Контакти видно внизу кожної сторінки: їх не треба шукати в оферті.
  const contact = contactHtml(config.contact);
  return `<footer class="site-footer">
<div class="wrap">
<div class="site-footer__top">
<div class="site-footer__about">
<p class="site-footer__brand">${MARK}<strong>${esc(config.brand)}</strong></p>
<p>Онлайн-сервіс для відповіді на запит фінансового моніторингу банку: розібрати запит, зібрати документи, оформити пояснення.</p>
${contact ? `<p class="site-footer__contact">Написати нам: ${contact}</p>` : ''}
</div>
${groups}
</div>
<div class="site-footer__bottom">
<p class="site-footer__note">«${esc(config.brand)}» не є банком, юридичною фірмою чи податковим консультантом і не надає юридичних або фінансових порад. Сервіс допомагає оформити те, що відбулося насправді. Рішення щодо вашого рахунку ухвалює банк.</p>
${checked ? `<p class="site-footer__note">Правила й поради звірено з відкритими джерелами: сторінки перечитано ${esc(checked)}.</p>` : ''}
</div>
</div>
</footer>`;
}

// bar: кольори панелі браузера для світлої й темної теми ({ light, dark }); без них панель лишається звичайною.
export function pageDocument(page, { config, assets, known, checked = '', bar = null }) {
  const root = page.absolute ? '/' : '../'.repeat(depth(page.path));
  const expand = (html) => expandLinks(html, { from: page.path, mode: 'pages', known, absolute: page.absolute });
  const url = config.domain ? `https://${config.domain}/${page.path}` : '';
  const head = [
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${esc(page.title)}</title>`,
    `<meta name="description" content="${esc(page.description)}">`,
    page.index === false ? '<meta name="robots" content="noindex">' : '',
    url && page.index !== false ? `<link rel="canonical" href="${esc(url)}">` : '',
    `<meta property="og:title" content="${esc(page.title)}">`,
    `<meta property="og:description" content="${esc(page.description)}">`,
    '<meta property="og:type" content="website">',
    '<meta property="og:locale" content="uk_UA">',
    url ? `<meta property="og:url" content="${esc(url)}">` : '',
    bar ? `<meta name="theme-color" media="(prefers-color-scheme: light)" content="${esc(bar.light)}">` : '',
    bar ? `<meta name="theme-color" media="(prefers-color-scheme: dark)" content="${esc(bar.dark)}">` : '',
    `<link rel="icon" href="${root}favicon.svg" type="image/svg+xml">`,
    // Шрифти першого екрана: без цього текст спершу з’явився б системним шрифтом і перестрибнув.
    ...(assets.preload || []).map((file) => `<link rel="preload" href="${root}${file}" as="font" type="font/woff2" crossorigin>`),
    `<link rel="stylesheet" href="${root}${assets.css}">`,
    `<script src="${root}${assets.js}" defer></script>`,
  ].filter(Boolean);

  return `<!doctype html>
<html lang="uk">
<head>
${head.join('\n')}
</head>
<body data-screen="${screenId(page.path)}" data-root="${root}">
${expand(layoutHeader(config))}
<main id="main">${expand(page.body)}</main>
${expand(layoutFooter(config, { checked }))}
</body>
</html>
`;
}

export function singleDocument(pages, { config, css, js, known, checked = '' }) {
  const expand = (html, from) => expandLinks(html, { from, mode: 'single', known });
  const sections = pages.map((page, index) => {
    const hidden = index === 0 ? '' : ' hidden';
    return `<section data-screen="${screenId(page.path)}" data-title="${esc(page.title)}"${hidden}>${expand(page.body, page.path)}</section>`;
  });
  // Текст скрипта вбудовується в сторінку, тому закривальний тег усередині нього треба «зламати».
  const safeJs = js.replace(/<\/script/gi, '<\\/script');
  return `<title>${esc(config.brand)}</title>
<meta name="claude:viewport-fit-sides" content="cover">
<style>${css}</style>
${expand(layoutHeader(config), '')}
<main id="main">
${sections.join('\n')}
</main>
${expand(layoutFooter(config, { checked }), '')}
<script>window.__SITE_MODE='single';${safeJs}</script>
`;
}

export function sitemapXml(pages, domain) {
  const urls = pages
    .filter((page) => page.index !== false && !page.absolute)
    .map((page) => `  <url><loc>https://${domain}/${page.path}</loc></url>`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`;
}

export function robotsTxt(domain) {
  return `User-agent: *\nAllow: /\n${domain ? `\nSitemap: https://${domain}/sitemap.xml\n` : ''}`;
}

// Файл _headers для Cloudflare Pages: чужі скрипти заборонено, сайт не можна вбудувати в чужу сторінку.
export function headersFile({ scriptHosts = [], connectHosts = [] }) {
  const list = (hosts) => ["'self'", ...hosts].join(' ');
  const csp = [
    "default-src 'self'",
    "object-src 'none'",
    `script-src ${list(scriptHosts)}`,
    "style-src 'self'",
    "img-src 'self' data:",
    `connect-src ${list(connectHosts)}`,
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
  return `/*
  Content-Security-Policy: ${csp}
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
  X-Frame-Options: DENY
  Strict-Transport-Security: max-age=31536000
  Cross-Origin-Opener-Policy: same-origin
  Permissions-Policy: camera=(), microphone=(), geolocation=()

/assets/*
  Cache-Control: public, max-age=31536000, immutable
`;
}
