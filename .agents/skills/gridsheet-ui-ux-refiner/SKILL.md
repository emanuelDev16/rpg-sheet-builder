---
name: gridsheet-ui-ux-refiner
description: "Acionar ao auditar ou refinar UI/UX, hierarquia visual, densidade de HUD (VTT/fichas), responsividade mobile, acessibilidade WCAG 2.2 e consistência tri-tema (light/dark/eink) no GridSheet."
---

# GridSheet UI/UX Refiner

Audita e refina interface, HUD e acessibilidade do GridSheet Web (nunca alterar `android/`), em aderência a `.agent/rules/ui-accessibility.md` e `.agent/rules/token-efficiency.md`.

## Quando Usar
- Auditoria ou refino de hierarquia visual, densidade do HUD (VTT e fichas), responsividade mobile, WCAG 2.2 e consistência tri-tema (`light`/`dark`/`eink`).
- Antes de abrir `src/index.css` ou componentes grandes, localize seletores e tokens via `git grep`.

## Princípios Obrigatórios

### 1. Token Discipline (UI/UX Pro Max)
- Usar exclusivamente tokens semânticos de `src/index.css` (cores, superfícies, tipografia e `--z-*`) com o Tailwind CSS v4 já adotado, sem introduzir shadcn ou novas bibliotecas de UI.
- Aplicar tipografia tabular (`--font-mono` / `JetBrains Mono` com `tabular-nums`) em números, distâncias, HP, dados e contadores.
- Manter escala visual consistente e renderizar popovers/dropdowns via `<AnchoredPopover>` (nunca `position: absolute` dentro de containers com `overflow`).

### 2. Anti-AI-Slop & Intencionalidade (Frontend Design + Impeccable)
- Eliminar cards redundantes, bordas duplicadas, texto genérico de placeholder e excesso de botões competindo por hierarquia visual.
- Preservar o protagonismo do `<canvas>` no VTT: reduzir poluição visual sobre o mapa e colapsar controles secundários.
- Cada controle visível deve justificar sua presença com ação clara e hierarquia única (primária vs. secundária).

### 3. Mobile, WCAG 2.2 & Tri-Tema (Web Accessibility + Mobile UI/UX)
- **Alvos e Mobile:** alvos de toque `>= 36px` (`>= 44px` em ações primárias do HUD mobile) e `font-size >= 16px` em `input`, `select` e `textarea` mobile.
- **Semântica & Teclado:** `type="button"` padrão; foco visível `2px`; `aria-pressed` em toggles; `aria-disabled="true"` com bloqueio em JS quando o foco precisar persistir; Label in Name (WCAG 2.5.3); guard IME (`isComposing || keyCode === 229`).
- **Contraste & Temas:** contraste `>= 4.5:1` em texto e `>= 3:1` em elementos gráficos e badges no canvas; `@media (forced-colors: active)` com bordas visíveis.
- **Modo E-Ink (`[data-theme="eink"]`):** zero `box-shadow`, gradientes, `transition` e `animation`.

## Formato de Auditoria Obrigatório
Antes de editar código, listar no máximo **5 gargalos** ranqueados por impacto:

- **[Crítico | Alto | Médio] Título curto (`arquivo:linha`)** — impacto prático (UX, mobile, WCAG ou tri-tema) + proposta cirúrgica mínima.

Só aplicar edições após alinhar o escopo, mantendo diffs cirúrgicos e validando nos três temas (`light`/`dark`/`eink`).
