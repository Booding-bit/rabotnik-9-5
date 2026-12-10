---
version: alpha
name: Відповідь банку
description: Сервис, который помогает ответить банку на запрос по финмониторингу. Образ «канцелярия»: чернильный синий, белая бумага, тонкие латунные линии. Спокойно, как у юриста, а не как у стартапа. Источник правды для значений: src/css/app.css (:root); этот файл описывает их и правила, при расхождении прав CSS, а этот файл надо поправить.

colors:
  bg: "#f5f6f8"
  surface: "#ffffff"
  surface-2: "#eceff4"
  ink: "#0e1b2e"
  muted: "#556173"
  line: "#dce1e9"
  line-strong: "#838e9e"
  accent: "#17407f"
  accent-hover: "#0f2f62"
  accent-ink: "#ffffff"
  accent-soft: "#e8eef8"
  ok: "#17693f"
  warn: "#8a5000"
  danger: "#a8231c"
  paper: "#ffffff"
  paper-ink: "#14161a"
  deep: "#0d1f3c"
  deep-2: "#16305a"
  deep-ink: "#f3f6fb"
  brass: "#b58d3d"
  brass-deep: "#dcbd7a"

typography:
  h1:
    fontFamily: Spectral
    fontSize: clamp(1.9rem, 1.35rem + 2.5vw, 3rem)
    fontWeight: 500
    lineHeight: 1.1
    letterSpacing: -0.012em
  h2:
    fontFamily: Spectral
    fontSize: clamp(1.5rem, 1.27rem + 1.05vw, 2rem)
    fontWeight: 500
    lineHeight: 1.17
    letterSpacing: -0.012em
  h3:
    fontFamily: Inter
    fontSize: 1.0625rem
    fontWeight: 600
    lineHeight: 1.35
  body:
    fontFamily: Inter
    fontSize: 1rem
    fontWeight: 400
    lineHeight: 1.6
  label-caps:
    fontFamily: Inter
    fontSize: 0.8125rem
    fontWeight: 600
    letterSpacing: 0.1em
    textTransform: uppercase
  paper:
    fontFamily: Times New Roman
    note: только внутри образца письма в банк, чтобы он выглядел как настоящий документ

rounded:
  default: 12px
  small: 8px

spacing:
  container: 1184px
  container-narrow: 808px
  prose: 744px
  gutter: 16px до 900px ширины, 32px шире
  card-padding: clamp(18px, 12px + 1.6vw, 26px)

components:
  btn: синяя заливка accent, белый текст, высота от 48px, радиус 8px, вес 600
  btn--ghost: прозрачная, рамка line-strong, текст accent
  btn--quiet: текстовая ссылка с подчёркиванием, высота 40px
  card: surface, рамка 1px line, радиус 12px, тень shadow-1
---

## Overview

Посетитель напуган письмом банка. Сайт должен успокаивать и выглядеть как аккуратная контора: много воздуха, бумага, ровные линии, синие чернила. Один запоминающийся момент на главной: живой пример «запрос банка → готовые документы». Никакой игривости, неона, градиентов «как у ИИ», эмодзи-меток.

## Colors

- Основной цвет действий один: `accent` (чернильный синий). Второго яркого цвета нет.
- `brass` (латунь) только для тонких линий, рамок тарифа и фокуса на тёмных блоках, не для заливки кнопок.
- Тёмные блоки (`deep`) для призыва к действию и главного тарифа.
- `ok`, `warn`, `danger` только для смысла (готово, внимание, отказ), всегда с мягким фоном `*-soft`.
- Есть тёмная тема по `prefers-color-scheme: dark` и `data-theme`; новый цвет добавляй в обе темы.

## Typography

- Заголовки h1/h2: Spectral (засечки, 500). Текст, h3, кнопки: Inter. Оба шрифта лежат в `src/fonts/`, кириллица и латиница, запросов к чужим серверам нет.
- Шрифт Times только для образца письма в банк.
- Длинные украинские слова на узком экране переносятся с дефисом (`hyphens: auto` до 20em).

## Layout

- Контейнер `.wrap` 1184px, узкий 808px, текст 744px. Поля 16px, на ширине от 900px 32px, с учётом выреза телефона.
- Проверка обязательна на 375, 390, 768, 820, 1024, 1440, 1920 (`site-programmer-kit/qa/qa-shots.cjs`).

## Elevation & Depth

Три тени `shadow-1..3`, все мягкие, синеватые. Обычная карточка только `shadow-1`. Больше теней не вводить.

## Shapes

Радиус 12px у карточек, 8px у кнопок и полей. Скругления «пилюлей» нет.

## Components

Кнопки `.btn` и варианты `--ghost`, `--quiet`, `--danger`, `--small`, `--block`. Карточка `.card`. Фокус: обводка 2px `accent` (на тёмном `brass-deep`). Новый компонент сначала ищи в `app.css`, потом добавляй (правило ponytail).

## Do's and Don'ts

### Do
- Писать тексты по-украински, спокойно и конкретно; потом прогнать `/unslop:unslop` по аналогии.
- Держать один синий цвет действий и много белого.
- Уважать `prefers-reduced-motion`: анимации там выключены.

### Don't
- Не делать сайт похожим на конкретный банк (цвета, шрифты, логотип monobank, ПриватБанку и т.п.): человек может решить, что это сам банк.
- Не подключать шрифты, картинки и скрипты с чужих серверов.
- Не добавлять видео, 3D, анимацию прокрутки: не тот тон для финансового сервиса.
