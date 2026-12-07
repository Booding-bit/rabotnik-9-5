# Проверка перед «готово»: блокеров нет

2026-12-07 16:28 · страниц: 15 · ширины: 375 (тач), 768 (тач), 1024, 1440 · десктоп с обычной полосой прокрутки · axe-core 4.14.1 (WCAG 2.0–2.2 A/AA) · qa-shots 1.0.0

Итого: блокеров 0, важных 0, мелочей 0, для сведения 5. Скорость снята локально без замедления сети и процессора (только скрипты придержаны на 250 мс, чтобы страница рисовалась до JS, как в реальной сети): это ориентир, не замер телефона в мобильной сети.

## Для сведения — 5

1. **Длинный meta description** (2): /lysty/: 185 знаков; /dlia-koho/: 177 знаков. Выдача покажет примерно 150–160 знаков. _Страницы: /lysty/, /dlia-koho/; ширины: 375._
2. **Нет og:image** — ссылка в мессенджерах и соцсетях будет без картинки-превью. _Страницы: все страницы (15); ширины: 375._
3. **Длинный <title>** (1): /dlia-koho/: 73 знаков. Поисковик покажет примерно 60 знаков. _Страницы: /dlia-koho/; ширины: 375._
4. **Текстовые файлы без сжатия (gzip/brotli)** (6): / — 39 КБ, со сжатием ≈ 10 КБ; /assets/app.7a5f0070ff.css — 60 КБ, со сжатием ≈ 14 КБ; /assets/app.540d9700e6.js — 620 КБ, со сжатием ≈ 167 КБ; /pytannia/ — 21 КБ, со сжатием ≈ 6 КБ; /pro-servis/ — 32 КБ, со сжатием ≈ 9 КБ; /dlia-koho/fop/ — 22 КБ, со сжатием ≈ 6 КБ. Сервер отдал их как есть. Локальный сервер часто не сжимает — тогда это поправка к весу в таблице, а не ошибка; на хостинге проверьте заголовок content-encoding. _Страницы: все страницы (15); ширины: 375, 768, 1024, 1440._
5. **Цели касания меньше 44×44 (совет)** (33): `nav.site-footer__group:nth-of-type(1) > ul > li:nth-of-type(1) > a` «Розбір запиту» 101×19; `nav.site-footer__group:nth-of-type(1) > ul > li:nth-of-type(2) > a` «Для кого сервіс» 117×19; `nav.site-footer__group:nth-of-type(1) > ul > li:nth-of-type(3) > a` «Ситуації» 61×19 — /, /pro-servis/, /dlia-koho/, /dlia-koho/fop/, /sytuatsii/; `nav.site-footer__group:nth-of-type(1) > ul > li:nth-of-type(4) > a` «Додаткові листи» 121×19 — /, /pro-servis/, /dlia-koho/fop/, /sytuatsii/; `nav.site-footer__group:nth-of-type(2) > ul > li:nth-of-type(1) > a` «Питання й відповіді» 143×19; `nav.site-footer__group:nth-of-type(2) > ul > li:nth-of-type(2) > a` «Про сервіс і джерела» 158×19 — /, /servis/, /pytannia/, /pro-servis/, /paket/ и ещё 9; и ещё 27 (см. report.json). Норма WCAG выполнена, но пальцем удобнее 44×44. _Страницы: все страницы (15); ширины: 375, 768._

## Страницы

Снимки в `shots/`: `<страница>-<ширина>-first.png` (первый экран), `-full.png` (целиком), `-reduced.png` (первый экран при «уменьшить движение»).

| Страница | LCP, мс (375 / 768 / 1024 / 1440) | CLS max | Передано КБ / запросов (375) | Целиком |
|---|---|---|---|---|
| / | 144 / 164 / 164 / 124 | 0.006 | 897 / 13 | [375](shots/index-375-full.png) [768](shots/index-768-full.png) [1024](shots/index-1024-full.png) [1440](shots/index-1440-full.png) |
| /servis/ | 368 / 368 / 364 / 364 | 0.000 | 865 / 13 | [375](shots/servis-375-full.png) [768](shots/servis-768-full.png) [1024](shots/servis-1024-full.png) [1440](shots/servis-1440-full.png) |
| /pytannia/ | 80 / 80 / 416 / 548 | 0.000 | 879 / 13 | [375](shots/pytannia-375-full.png) [768](shots/pytannia-768-full.png) [1024](shots/pytannia-1024-full.png) [1440](shots/pytannia-1440-full.png) |
| /pro-servis/ | 124 / 112 / 168 / 140 | 0.000 | 890 / 13 | [375](shots/pro-servis-375-full.png) [768](shots/pro-servis-768-full.png) [1024](shots/pro-servis-1024-full.png) [1440](shots/pro-servis-1440-full.png) |
| /paket/ | 368 / 372 / 384 / 392 | 0.000 | 865 / 13 | [375](shots/paket-375-full.png) [768](shots/paket-768-full.png) [1024](shots/paket-1024-full.png) [1440](shots/paket-1440-full.png) |
| /rozbir/ | 176 / 88 / 72 / 72 | 0.000 | 865 / 13 | [375](shots/rozbir-375-full.png) [768](shots/rozbir-768-full.png) [1024](shots/rozbir-1024-full.png) [1440](shots/rozbir-1440-full.png) |
| /lysty/ | 152 / 372 / 100 / 372 | 0.000 | 865 / 13 | [375](shots/lysty-375-full.png) [768](shots/lysty-768-full.png) [1024](shots/lysty-1024-full.png) [1440](shots/lysty-1440-full.png) |
| /konfidentsiinist/ | 108 / 100 / 296 / 292 | 0.000 | 867 / 13 | [375](shots/konfidentsiinist-375-full.png) [768](shots/konfidentsiinist-768-full.png) [1024](shots/konfidentsiinist-1024-full.png) [1440](shots/konfidentsiinist-1440-full.png) |
| /oferta/ | 96 / 120 / 64 / 68 | 0.000 | 867 / 13 | [375](shots/oferta-375-full.png) [768](shots/oferta-768-full.png) [1024](shots/oferta-1024-full.png) [1440](shots/oferta-1440-full.png) |
| /404.html | 96 / 92 / 112 / 80 | 0.000 | 864 / 13 | [375](shots/404-375-full.png) [768](shots/404-768-full.png) [1024](shots/404-1024-full.png) [1440](shots/404-1440-full.png) |
| /dlia-koho/ | 140 / 88 / 92 / 88 | 0.000 | 868 / 13 | [375](shots/dlia-koho-375-full.png) [768](shots/dlia-koho-768-full.png) [1024](shots/dlia-koho-1024-full.png) [1440](shots/dlia-koho-1440-full.png) |
| /dlia-koho/fop/ | 92 / 92 / 112 / 112 | 0.000 | 880 / 13 | [375](shots/dlia-koho-fop-375-full.png) [768](shots/dlia-koho-fop-768-full.png) [1024](shots/dlia-koho-fop-1024-full.png) [1440](shots/dlia-koho-fop-1440-full.png) |
| /sytuatsii/ | 124 / 112 / 92 / 132 | 0.000 | 872 / 13 | [375](shots/sytuatsii-375-full.png) [768](shots/sytuatsii-768-full.png) [1024](shots/sytuatsii-1024-full.png) [1440](shots/sytuatsii-1440-full.png) |
| /sytuatsii/kredyt/ | 132 / 96 / 144 / 112 | 0.000 | 868 / 13 | [375](shots/sytuatsii-kredyt-375-full.png) [768](shots/sytuatsii-kredyt-768-full.png) [1024](shots/sytuatsii-kredyt-1024-full.png) [1440](shots/sytuatsii-kredyt-1440-full.png) |
| /paket/lyst/ | 400 / 376 / 120 / 392 | 0.000 | 865 / 13 | [375](shots/paket-lyst-375-full.png) [768](shots/paket-lyst-768-full.png) [1024](shots/paket-lyst-1024-full.png) [1440](shots/paket-lyst-1440-full.png) |

Снимок «целиком» обрезан на 12000 px у: / @375 (16979 px), / @768 (12368 px).

## Как читать

- Блокер: горизонтальная прокрутка (и окна, и главного блока прокрутки; на десктопе — с обычной полосой прокрутки, поэтому видна ошибка width: 100vw), ошибки консоли и JS, незагруженные файлы, нарушения axe уровня critical/serious. Пока они есть, код выхода 1.
- Важно: нет видимого фокуса (сверяется по пикселям), Tab уходит в невидимое или в спрятанное за overflow: hidden, мелкие цели касания, мало контраста у текста на градиенте или картинке (меряется по пикселям), анимация при «уменьшить движение», спрятанное переполнение с текстом, экран закрыт плашкой больше чем на 60 %. Мелочи: картинки, скорость, плашка на 30–60 % экрана, окно «Покинуть сайт?». Для сведения: мета-теги и советы; «axe просит проверить глазами» — только то, что не удалось измерить по пикселям.
- Не проверено здесь: Safari/WebKit и Firefox, реальные телефоны, медленная сеть, логика форм. Снимки 1x (deviceScaleFactor 1).
