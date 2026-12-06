# GridSheet

Construtor e gerenciador agnóstico de fichas para RPG de mesa (*TTRPG*) com PWA Web offline-first (React 19, TypeScript, Vite, Tailwind CSS v4, IndexedDB e `vite-plugin-pwa`), suporte multi-sistema (**World of Darkness V5/V20**, **D&D 5e SRD 5.1**, **Cyberpunk NET//RUNNER** e fichas customizadas), **GridSheet Online** opcional via Supabase e **Mesa 2D VTT**.

* **Demo Web:** [emanueldev16.github.io/rpg-sheet-builder](https://emanueldev16.github.io/rpg-sheet-builder/)

> **Status do módulo Android (`android/`):** desenvolvimento temporariamente pausado. A compilação de APK no GitHub Actions (`.github/workflows/deploy-demo.yml`) permanece *opt-in* manual via `workflow_dispatch` (`build_android: true`).

---

## Principais Recursos

### 1. Fichas Multi-Sistema (`SystemRegistry`)
* **World of Darkness (Vampiro V5 e V20):** Grade 3×3 de Atributos, catálogos completos (`wodClansDisciplinesCatalog.ts`, `wodSkillsCatalog.ts`, `wodAdvantagesCatalog.ts`), `DotRating` acessível, rolador combinado (`WodPoolComposer.tsx`), Manchas/Remorso, Força de Vontade (`Superficial`/`Agravado`/`Impaired`), Potência de Sangue, Frenesi/Rötschreck, assistente de criação em 4 passos (`WodCreationWizard.tsx`) e gerenciador de XP (`XpUpgradeWorkspace.tsx`).
* **Mapa de Relacionamentos / Coterie (`WodRelationshipMapView.tsx`):** Grafo SVG interativo e lista acessível para vínculos da crônica, busca integrada e exportação A4 SVG.
* **D&D 5e SRD 5.1 & Cyberpunk NET//RUNNER:** Adapters isolados via `SystemRegistry` (`src/core/systems/`), progressão por XP/marco (D&D 5e) e IP (Cyberpunk), além de catálogos lazy-loaded (`src/core/catalogs/`).

### 2. PWA Offline-First, PDF/OCR, Exportação e UX
* **PWA & Persistência (`sheetsStore.ts` + `vite.config.ts`):** Precache offline com `vite-plugin-pwa`, bypass `NetworkOnly` para `/api/`, banner de atualização tri-tema, snapshots automáticos em IndexedDB e envelope `schemaVersion: 2` validado por `shared/presets/schema.v2.json`.
* **Busca Offline em PDFs/OCR (`pdfIndexer.worker.ts`):** Indexação off-thread de livros PDF com `pdfjs-dist`, OCR via `tesseract.js` e busca via `MiniSearch` 100% local.
* **Exportação HTML Standalone & Impressão A4 (`pureHtmlExporter.ts`):** Exportação HTML autônoma e impressão A4 unificada (`Ctrl/Cmd+P`) com sanitização XSS (`escapeHtml`, `sanitizeUrl`) e CSP restritiva.
* **Tri-Tema & i18n:** `Light`, `Dark` e `E-Ink` (sem sombras, gradientes ou animações) via `src/index.css`, com tradução completa em `pt-BR`, `en` e `es` (`src/core/i18n.ts`).

### 3. GridSheet Online (Supabase — Opcional, `$0/mês`)
* **Campanhas & Realtime (`src/core/online/`, `src/components/online/`):** Autenticação Email/OTP, políticas RLS, salas de campanha, sincronização de fichas com debounce, log de rolagens em tempo real e **Mapa de Relacionamentos Compartilhado** (`CampaignRelationshipMapPanel.tsx`).
* **Offline-First por Padrão:** Sem `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY`, o app opera integralmente offline sem erros nem dependências externas.

### 4. Mesa 2D VTT (`VttBoardView`)
* **Tabletop 2D Lazy-Loaded (`src/core/vtt/`, `src/components/vtt/`):** Canvas 2D com pan/zoom (`camera.ts`), grade, tokens, persistência solo em IndexedDB (`vttLocalStore.ts`) e sincronização otimista Realtime (`vttService.ts`).
* **Fog of War, Pings & Battlemaps:** Camada de Fog of War com toolbar do Narrador (`fogOfWar.ts`, `VttFogToolbar.tsx`), pings efêmeros em canais Realtime privados (RLS de membros) e suporte a URLs `https://` de battlemaps hospedados em **Cloudflare R2** (`$0/mês`, sem egress fees).

---

## Quick Start

1. **Local Offline (zero configuração):**
   ```bash
   npm ci
   npm run dev
   ```
2. **Sync LAN Opcional (`server.ts`):**
   Copie `.env.example` para `.env` (nunca commite `.env`), defina `SYNC_TOKEN` (opcional em dev; gera token aleatório se vazio) e mantenha `ALLOW_LAN_SYNC=false` (bind padrão `127.0.0.1`).
3. **Online / VTT Opcional (`$0/mês`):**
   Siga [`docs/supabase-setup.md`](docs/supabase-setup.md) aplicando as migrações em `supabase/migrations/` (`0001`–`0003`) e configure battlemaps públicos via [`docs/cloudflare-r2-setup.md`](docs/cloudflare-r2-setup.md).

---

## Comandos Oficiais e Testes (Web)

```bash
npm ci               # Instala dependências exatas do lockfile
npm run dev          # Sobe servidor Express + Vite HMR em desenvolvimento
npm run lint         # Verifica tipagem TypeScript (tsc --noEmit)
npm run test:all     # Executa todas as suítes Vitest (unit + UI) e node:test
npm run test:fuzz    # Executa testes de propriedade fast-check (suporta FUZZ_SEED)
npm run test:e2e     # Executa suíte Playwright E2E (Chromium desktop + mobile)
npm run verify       # Gate completo: audit:local + lint + test:all + vite build --base=/rpg-sheet-builder/
```

---

## Estrutura do Repositório

```text
rpg-sheet-builder/
├── .github/workflows/     # CI (ci-pr.yml) e deploy Web Pages + Android opt-in (deploy-demo.yml)
├── docs/                  # Guias (supabase-setup.md, cloudflare-r2-setup.md, android-sync-backlog.md)
├── e2e/                   # Suíte Playwright E2E (offline, temas, online graceful, VTT, Fog/MVP)
├── shared/presets/        # presets.v2.json, schema.v2.json e fixtures de regressão
├── supabase/migrations/   # Migrações SQL/RLS (0001_campaigns, 0002_vtt_scenes, 0003_vtt_fog_and_coterie_map)
├── src/
│   ├── components/        # Componentes base + subpastas online/, vtt/, wod/, dnd5e/, cyberpunk/, progression/
│   ├── core/              # formula, sheetsStore, pureHtmlExporter, i18n/, systems/, catalogs/, online/, vtt/
│   ├── utils/             # bentoLayout, dotRating, theme, useFocusTrap, wodCreationWizard, wodPoolComposer
│   ├── workers/           # pdfIndexer.worker.ts (extração PDF e OCR off-thread)
│   ├── App.tsx            # Shell principal da aplicação Web
│   └── index.css          # Tokens semânticos (Light, Dark, E-Ink) e regras @media print
├── server.ts              # Servidor Express local para sync autenticado via Bearer token
└── android/               # Módulo Android nativo (pausado)
```
