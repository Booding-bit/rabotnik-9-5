import { test } from 'node:test';
import assert from 'node:assert/strict';
import { screenId, relativeLink, expandLinks, pageDocument, singleDocument, sitemapXml, robotsTxt, headersFile } from '../tools/site.mjs';

const KNOWN = new Set(['', 'rozbir/', 'servis/', 'lysty/', 'pytannia/', 'sytuatsii/', 'sytuatsii/zarplata/', 'dlia-koho/', 'pro-servis/', 'oferta/', 'konfidentsiinist/']);
const CONFIG = { brand: 'Відповідь банку', tagline: 'на запит фінансового моніторингу', domain: '' };
const ASSETS = { css: 'assets/app.11111111.css', js: 'assets/app.22222222.js' };

test('every page gets a screen name made of plain letters and hyphens', () => {
  assert.equal(screenId(''), 'home');
  assert.equal(screenId('rozbir/'), 'rozbir');
  assert.equal(screenId('sytuatsii/zarplata/'), 'sytuatsii-zarplata');
});

test('links between pages are relative, so the site works from any folder', () => {
  assert.equal(relativeLink('', 'servis/'), 'servis/');
  assert.equal(relativeLink('servis/', ''), '../');
  assert.equal(relativeLink('', ''), './');
  assert.equal(relativeLink('sytuatsii/zarplata/', 'pytannia/'), '../../pytannia/');
  assert.equal(relativeLink('sytuatsii/', 'sytuatsii/zarplata/'), '../sytuatsii/zarplata/');
  assert.equal(relativeLink('servis/', 'servis/'), '../servis/');
});

test('link placeholders become relative addresses on the site', () => {
  const html = '<a href="{{link:pytannia/}}">Питання</a> <a href="{{link:}}">Головна</a> <a href="{{link:servis/#operatsii}}">Операції</a>';
  assert.equal(
    expandLinks(html, { from: 'sytuatsii/zarplata/', mode: 'pages', known: KNOWN }),
    '<a href="../../pytannia/">Питання</a> <a href="../../">Головна</a> <a href="../../servis/#operatsii">Операції</a>',
  );
});

test('in the single-file preview the same placeholders become plain hashes', () => {
  const html = '<a href="{{link:pytannia/}}">Питання</a> <a href="{{link:}}">Головна</a> <a href="{{link:servis/#operatsii}}">Операції</a> <a href="{{link:sytuatsii/zarplata/}}">Зарплата</a>';
  assert.equal(
    expandLinks(html, { from: 'rozbir/', mode: 'single', known: KNOWN }),
    '<a href="#pytannia">Питання</a> <a href="#home">Головна</a> <a href="#servis-operatsii">Операції</a> <a href="#sytuatsii-zarplata">Зарплата</a>',
  );
});

test('a page that can be shown at any address uses links from the root', () => {
  assert.equal(expandLinks('<a href="{{link:pytannia/}}">x</a><a href="{{link:}}">y</a>', { from: '', mode: 'pages', known: KNOWN, absolute: true }), '<a href="/pytannia/">x</a><a href="/">y</a>');
});

test('a link to a page that does not exist stops the build', () => {
  assert.throws(() => expandLinks('<a href="{{link:nema/}}">x</a>', { from: 'rozbir/', mode: 'pages', known: KNOWN }), /nema\/.*rozbir\//);
});

function page(overrides = {}) {
  return { path: 'pytannia/', title: 'Питання & відповіді', description: 'Відповіді на "часті" питання', body: '<h1>Питання</h1><p><a href="{{link:rozbir/}}">Розбір</a></p>', ...overrides };
}

test('a page of the site is a complete document without inline scripts and styles', () => {
  const html = pageDocument(page(), { config: CONFIG, assets: ASSETS, known: KNOWN });
  assert.ok(html.startsWith('<!doctype html>\n<html lang="uk">'));
  assert.ok(html.includes('<title>Питання &amp; відповіді</title>'));
  assert.ok(html.includes('<meta name="description" content="Відповіді на &quot;часті&quot; питання">'));
  assert.ok(html.includes('<link rel="stylesheet" href="../assets/app.11111111.css">'));
  assert.ok(html.includes('<script src="../assets/app.22222222.js" defer></script>'));
  assert.ok(html.includes('<body data-screen="pytannia" data-root="../">'));
  assert.ok(html.includes('<main id="main"><h1>Питання</h1><p><a href="../rozbir/">Розбір</a></p></main>'));
  assert.equal(/<script(?![^>]*\ssrc=)[^>]*>/.test(html), false, 'inline script found');
  assert.equal(/\sstyle="/.test(html), false, 'inline style found');
  assert.equal(html.includes('{{'), false, 'a placeholder was left');
  assert.equal(html.includes('rel="canonical"'), false);
  assert.equal(html.includes('noindex'), false);
});

test('with a domain every page names its canonical address, and service pages stay out of search', () => {
  const config = { ...CONFIG, domain: 'example.com' };
  const html = pageDocument(page(), { config, assets: ASSETS, known: KNOWN });
  assert.ok(html.includes('<link rel="canonical" href="https://example.com/pytannia/">'));
  assert.ok(html.includes('<meta property="og:url" content="https://example.com/pytannia/">'));
  const hidden = pageDocument(page({ index: false }), { config, assets: ASSETS, known: KNOWN });
  assert.ok(hidden.includes('<meta name="robots" content="noindex">'));
});

test('the home page links to its assets without leaving the folder', () => {
  const html = pageDocument(page({ path: '' }), { config: CONFIG, assets: ASSETS, known: KNOWN });
  assert.ok(html.includes('<link rel="stylesheet" href="assets/app.11111111.css">'));
  assert.ok(html.includes('<body data-screen="home" data-root="">'));
  assert.ok(html.includes('href="rozbir/"'));
});

test('the single-file preview holds every page as a screen and only the home screen is visible', () => {
  const html = singleDocument(
    [page({ path: '', title: 'Головна', body: '<h1>Головна</h1><a href="{{link:pytannia/}}">Питання</a>' }), page()],
    { config: CONFIG, css: 'body{margin:0}', js: 'console.log("</script>")', known: KNOWN },
  );
  assert.ok(html.startsWith('<title>Відповідь банку</title>'));
  assert.ok(html.includes('<meta name="claude:viewport-fit-sides" content="cover">'));
  assert.ok(html.includes('<style>body{margin:0}</style>'));
  assert.ok(html.includes('<section data-screen="home" data-title="Головна"><h1>Головна</h1><a href="#pytannia">Питання</a></section>'));
  assert.ok(html.includes('<section data-screen="pytannia" data-title="Питання &amp; відповіді" hidden>'));
  assert.ok(html.includes("window.__SITE_MODE='single';"));
  assert.ok(html.includes('console.log("<\\/script>")'));
  assert.equal(/<!doctype|<html[\s>]|<head[\s>]|<body[\s>]/i.test(html), false);
  assert.equal(html.includes('{{'), false);
});

test('the sitemap lists only the pages meant for search', () => {
  const xml = sitemapXml([page({ path: '' }), page(), page({ path: 'servis/', index: false })], 'example.com');
  assert.ok(xml.includes('<loc>https://example.com/</loc>'));
  assert.ok(xml.includes('<loc>https://example.com/pytannia/</loc>'));
  assert.equal(xml.includes('servis'), false);
  assert.ok(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>'));
});

test('robots point to the sitemap only when the domain is known', () => {
  assert.equal(robotsTxt('example.com'), 'User-agent: *\nAllow: /\n\nSitemap: https://example.com/sitemap.xml\n');
  assert.equal(robotsTxt(''), 'User-agent: *\nAllow: /\n');
});

test('the security headers forbid foreign scripts and framing', () => {
  const headers = headersFile({ scriptHosts: [], connectHosts: [] });
  // Вбудовані об'єкти (плагіни) сайтові не потрібні, тому їх заборонено окремим рядком, а не лише загальним правилом.
  assert.ok(headers.includes("Content-Security-Policy: default-src 'self'; object-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'"));
  // Чуже вікно, яке відкрило сайт або яке відкрив сайт, не отримує доступу до його вікна.
  assert.ok(headers.includes('\n  Cross-Origin-Opener-Policy: same-origin\n'));
  assert.ok(headers.includes('X-Content-Type-Options: nosniff'));
  assert.ok(headers.includes('Referrer-Policy: no-referrer'));
  assert.ok(headers.includes('X-Frame-Options: DENY'));
  // Браузер, який раз побачив сайт, надалі відкриває його лише захищеним з'єднанням.
  assert.ok(headers.includes('\n  Strict-Transport-Security: max-age=31536000\n'));
  assert.ok(headers.includes('/assets/*\n  Cache-Control: public, max-age=31536000, immutable'));
  const withAnalytics = headersFile({ scriptHosts: ['https://static.example.net'], connectHosts: ['https://collect.example.net'] });
  assert.ok(withAnalytics.includes("script-src 'self' https://static.example.net;"));
  assert.ok(withAnalytics.includes("connect-src 'self' https://collect.example.net;"));
});

test('the header leads to the groups of clients first, then to situations, letters and questions, and keeps the main action apart', () => {
  const html = pageDocument(page(), { config: CONFIG, assets: ASSETS, known: KNOWN });
  const header = html.slice(html.indexOf('<header'), html.indexOf('</header>'));
  const nav = header.slice(header.indexOf('<nav class="site-nav"'), header.indexOf('</nav>'));
  const links = [...nav.matchAll(/<a[^>]*href="([^"]+)"[^>]*>([^<]+)<\/a>/g)].map((match) => [match[2], match[1]]);
  assert.deepEqual(links, [
    ['Для кого', '../dlia-koho/'],
    ['Ситуації', '../sytuatsii/'],
    ['Листи', '../lysty/'],
    ['Питання', '../pytannia/'],
  ]);
  // Кнопка стоїть після переліку розділів і поза ним: на телефоні вона лишається поруч із назвою, а розділи йдуть другим рядком.
  const after = header.slice(header.indexOf('</nav>'));
  // Друге слово кнопки стоїть в окремій обгортці: на найвужчих телефонах воно ховається, щоб назві сервісу вистачило місця.
  // Увесь напис тримає ще одна обгортка: без неї кнопка розставила б два слова як окремі частини, із ширшим проміжком.
  assert.ok(after.includes('<a class="btn btn--small site-header__cta" href="../rozbir/"><span>Розібрати<span class="site-header__cta-more"> запит</span></span></a>'));
  assert.equal(nav.includes('class="btn'), false);
});

test('the footer gathers the pages in three named groups and ends with what the service is not', () => {
  const html = pageDocument(page(), { config: CONFIG, assets: ASSETS, known: KNOWN, checked: 'з 28.11.2026 по 01.12.2026' });
  const footer = html.slice(html.indexOf('<footer'), html.indexOf('</footer>'));
  const groups = [...footer.matchAll(/<nav class="site-footer__group" aria-label="([^"]+)">([\s\S]*?)<\/nav>/g)].map((match) => [
    match[1],
    [...match[2].matchAll(/<a href="([^"]+)">([^<]+)<\/a>/g)].map((link) => [link[2], link[1]]),
  ]);
  assert.deepEqual(groups, [
    ['Сервіс', [['Розбір запиту', '../rozbir/'], ['Для кого сервіс', '../dlia-koho/'], ['Ситуації', '../sytuatsii/'], ['Додаткові листи', '../lysty/']]],
    ['Довідка', [['Питання й відповіді', '../pytannia/'], ['Про сервіс і джерела', '../pro-servis/']]],
    ['Документи', [['Публічна оферта', '../oferta/'], ['Конфіденційність', '../konfidentsiinist/']]],
  ]);
  assert.ok(footer.includes('не є банком, юридичною фірмою чи податковим консультантом'));
  assert.ok(footer.includes('сторінки перечитано з 28.11.2026 по 01.12.2026'));
});

test('with contacts in the settings the footer of every page tells how to write', () => {
  const config = { ...CONFIG, contact: { email: 'hello@example.com', telegram: 'vidpovid_banku' } };
  const html = pageDocument(page(), { config, assets: ASSETS, known: KNOWN });
  const footer = html.slice(html.indexOf('<footer'), html.indexOf('</footer>'));
  assert.ok(footer.includes('<p class="site-footer__contact">Написати нам: <a href="mailto:hello@example.com">hello@example.com</a> або <a href="https://t.me/vidpovid_banku" rel="noopener noreferrer" target="_blank">Telegram: @vidpovid_banku</a></p>'));
  // Без контактів рядка немає взагалі: порожнього «Написати нам» ніхто не побачить.
  const bare = pageDocument(page(), { config: CONFIG, assets: ASSETS, known: KNOWN });
  assert.equal(bare.includes('site-footer__contact'), false);
  assert.equal(bare.includes('Написати нам'), false);
  // Так само в перегляді одним файлом.
  const single = singleDocument([page({ path: '' }), page()], { config, css: '', js: '', known: KNOWN });
  assert.ok(single.includes('<p class="site-footer__contact">Написати нам: <a href="mailto:hello@example.com">hello@example.com</a>'));
});
