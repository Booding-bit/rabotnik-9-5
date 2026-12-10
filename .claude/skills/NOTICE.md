# Навыки из чужих репозиториев — источники и лицензии

Подключены 2026-12-10 по просьбе владельца после разбора роликов YouTube про навыки Claude Code. Лицензия каждого лежит в папке навыка
(`LICENSE`). `ponytail` — см. раздел «Стиль кода» в `CLAUDE.md`.

| Навык | Откуда (коммит) | Лицензия | Что взято |
|---|---|---|---|
| `ui-ux-pro-max` | github.com/nextlevelbuilder/ui-ux-pro-max-skill, `.claude/skills/ui-ux-pro-max` (`95b29e8`) | MIT | `SKILL.md` с пометкой репозитория сверху, `data/`, `references/` и поиск в `scripts/` как есть; без `scripts/tests/` и `validate_data.py` (ходят в сеть), установщика npm и остальных навыков репо |
| `playwright-cli` | github.com/microsoft/playwright-cli, `skills/playwright-cli` (`783ef86`), Microsoft | Apache-2.0 | `SKILL.md` с пометкой репозитория сверху и `references/`; в `allowed-tools` оставлены `playwright-cli` и `npx --no-install playwright` (команды браузера без вопроса, владелец согласен 10.12), убрано `npx playwright:*`, чтобы без вопроса не скачивались браузеры; сам CLI — `npm install -g @playwright/cli@latest` |
| `accessibility-engineering`, `performance-optimization`, `shipping-and-launch` | github.com/addyosmani/agent-skills, `skills/…` (`57d90c8`), Addy Osmani | MIT | три папки как есть, в `SKILL.md` пометка репозитория сверху; `scripts/audit-a11y.sh` у доступности скачивает axe и pa11y через `npx` (сеть, версии закреплены); без крючков `hooks/` и остальных 23 навыков |
