# Diretrizes do Projeto GridSheet (Web)

## Stack & Comandos
- **Escopo Ativo**: Exclusivamente Web (PWA offline-first): React 19, TypeScript, Vite, Tailwind CSS v4, IndexedDB, GridSheet Online opcional (Supabase) e Mesa 2D VTT (Canvas 2D, Fog of War, Pings, Cloudflare R2).
- **Persistência & Sync**: IndexedDB cliente-side (`sheetsStore.ts`, `vttLocalStore.ts`), servidor Express opcional em `server.ts` (sync LAN autenticado) e Supabase opcional (Auth/RLS/Realtime).
- **Módulo Android Pausado**: Diretório `android/` pausado; não altere código Kotlin nem execute tarefas Gradle.
- **Estilização & Ambiente**: Tailwind CSS v4 com tokens CSS em `src/index.css` (`light`/`dark`/`eink`); Node.js 20+ com npm.
- **Validação Canônica**: `npm run verify` (`audit:local` + `lint` + `test:all` + `vite build --base=/rpg-sheet-builder/`), em paridade com `.github/workflows/ci-pr.yml`.
- **Suíte de Testes**: `npm run test:all` (Vitest + `node:test`), `npm run test:fuzz` (`FUZZ_SEED` para `fast-check`) e `npm run test:e2e` (Playwright Chromium em `e2e/`).
- **Auditoria Local**: `npm run audit:local` (tetos de governança/componentes, zero conflitos Git, tokens proibidos e `android/` intocado).
- **Critério de Aceite**: Exit Code 0 obrigatório e zero testes pulados (`skipped`) na validação Web.

## Mapa de Arquivos
- `@shared/presets/`: Contrato `schema.v2.json` (`additionalProperties: false`), `presets.v2.json` e `fixtures/`.
- `src/core/formula.ts`: Motor determinístico de expressões e fórmulas sem interpretadores dinâmicos.
- `src/core/pureHtmlExporter.ts`: Exportador HTML autônomo / impressão A4 com `escapeHtml`, `sanitizeUrl` e CSP.
- `src/core/sheetsStore.ts`: Camada cliente-side IndexedDB para fichas, snapshots e configurações locais.
- `src/core/i18n.ts` & `src/core/i18n/`: Dicionários `pt-BR`/`en`/`es` (`online.ts`, `vtt.ts`, `wod.ts`, `dnd5e.ts`, `cyberpunk.ts`) e `presetI18n*.ts`.
- `src/core/systems/`: `SystemRegistry` e contratos `SystemAdapter` (`progressionKind`, `capabilities`, `migrateSheet`).
- `src/core/xpSystem.ts` & `src/core/wodRelationshipMap.ts`: Motor de experiência WoD, catálogos e Mapa de Relacionamentos.
- `src/core/online/`: Cliente Supabase opcional (`supabaseClient.ts`), tipos e serviço de campanhas/rolagens/mapa (`onlineCampaignService.ts`).
- `src/core/vtt/`: Câmera 2D (`camera.ts`), modelo de cena (`vttSceneModel.ts`), Fog of War (`fogOfWar.ts`), solo store (`vttLocalStore.ts`) e sync Realtime (`vttService.ts`).
- `src/utils/`: Layout bento masonry (`bentoLayout.ts`), `dotRating.ts` e `wodPoolComposer.ts`.
- `src/components/`: Primitivas e shell (`BentoCard`, `FieldPrimitives`, `SheetModal`, `RollComposer`, `Wizard`).
- `src/components/online/`: Lobby/Auth (`OnlineLobbyView`, `OnlineAuthCard`), sala (`CampaignRoomPanel`) e mapa compartilhado (`CampaignRelationshipMapPanel`).
- `src/components/vtt/`: Mesa 2D lazy-loaded (`VttBoardView`, `VttCanvasStage`, `VttFogToolbar`, `VttSidebarPanel`).
- `src/workers/pdfIndexer.worker.ts`: Worker off-thread para extração de texto e busca OCR em livros de regras.
- `src/index.css` & `src/App.tsx`: Tokens semânticos (`light`, `dark`, `eink`), `@media print` e shell da aplicação.
- `supabase/migrations/`: Migrações SQL/RLS (`0001_campaigns_and_rls.sql`, `0002_vtt_scenes_and_rls.sql`, `0003_vtt_fog_and_coterie_map.sql`).
- `e2e/` & `playwright.config.ts`: Suíte Playwright E2E Chromium desktop/mobile (offline, temas, online graceful, VTT e Fog/MVP).
- `scripts/audit-project.mjs`, `docs/android-sync-backlog.md` & `server.ts`: Auditoria, backlog Android e sync LAN.

## Invariantes Críticas
- **Contrato JSON**: Manter `additionalProperties: false` em todos os objetos de `@shared/presets/schema.v2.json`.
- **Motor de Fórmulas**: Proibido `eval` ou `new Function` em `src/core/formula.ts`; preservar limites de recursão e ciclo.
- **Exportação HTML**: Preservar `escapeHtml`, `sanitizeUrl` e CSP restritiva em `@src/core/pureHtmlExporter.ts`.
- **Segurança de Sincronização**: Exigir bind `127.0.0.1` e verificação via `crypto.timingSafeEqual` em `@server.ts`; manter RLS e degradação offline em `online/` e `vtt/`.
- **Temas & E-Ink**: Usar apenas tokens CSS semânticos em `light`/`dark`/`eink`; zero sombras, gradientes ou animações no `eink`.
- **Internacionalização**: Manter paridade estrita de chaves entre `pt-BR`, `en` e `es` validada por `src/core/i18n.test.ts`.
- **Modularidade de Arquivos**: Manter arquivos novos com no máximo 200 linhas e responsabilidades exclusivas.
- **Preservação de Regras**: Preservar intactos os catálogos, presets e mecânicas de WoD V5 e V20.
- **Sanitização de URLs**: Bloquear esquemas inseguros (`javascript:`, `data:` exceto imagens raster) em links, assets e battlemaps (`https://`).
- **Proteção Contra Poluição**: Rejeitar recursivamente chaves `__proto__` e `constructor` em payloads de importação e sync.
- **Validação Sem Coerção Insegura**: Nunca usar `String(val)` em valores não confiáveis durante validação; exigir `typeof val === 'string'`.
- **Normalizers & Backlog Android**: Normalizers (`normalize*State`/`createDefault*State`) preservam sub-estados opcionais; deltas de `schema.v2.json` vão para `docs/android-sync-backlog.md`.
- **Isolamento de Sistemas**: Isolar novas regras de RPG em `src/core/<sys>*` sem acoplamentos nos módulos genéricos.
- **Popovers & Camadas Z**: Popovers/dropdowns usam `<AnchoredPopover>` (`createPortal` em `document.body`) e tokens `--z-*`; nunca `position: absolute` em containers com `overflow`.

## Governança & Skills
- **Diretrizes e Regras**: Ver `@.agent/rules/` (`token-efficiency.md`, `ui-accessibility.md`) para eficiência, validação e acessibilidade UI.
- **Micro-Skills**: Usar `gridsheet-i18n-auditor`, `gridsheet-print-designer`, `gridsheet-system-adapter` e `gridsheet-qa-runner` em `@.agent/skills/`.
