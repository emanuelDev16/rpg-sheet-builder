---
name: ttrpg-rules-arbiter
description: "Acionar ao auditar, projetar ou corrigir regras de RPG de mesa no GridSheet (fichas, motor de dados, VTT, régua, iniciativa, condições e inimigos) nos sistemas WoD V20, WoD V5, D&D 5e SRD e Cyberpunk RED."
---

# TTRPG Rules Arbiter (GridSheet)

Audita e orienta regras de RPG de mesa com fidelidade estrita à edição (RAW vs. RAI) no GridSheet Web (nunca alterar `android/`).

## Quando Usar
- Auditoria, design ou correção de fichas, motor de rolagem, VTT, régua, iniciativa, condições e fichas de inimigos.
- Antes de ler arquivos grandes (> 500 linhas), localize símbolos com `git grep` (ver `.agent/rules/token-efficiency.md`).

## Regras Obrigatórias por Sistema

### 1. WoD V20 vs. WoD V5 (Nunca Misturar Edições)
- **WoD V20:** dificuldade = TN `2–10`; `1`s cancelam sucessos (botch sem sucessos); rolagem de **Soak**; dano na trilha `/X*` (Contundente/Letal/Agravado); **Blood Pool**; iniciativa `1d10 + DES + RAC`.
- **WoD V5:** dificuldade = **Meta de Sucessos** em `6+` (pares de `10` = crítico); **sem Soak**; dano Superficial `÷2` (arredondado para cima); **Hunger Dice** (Messy Critical / Bestial Failure); iniciativa narrativa/simultânea.
- **Invariante:** separar explicitamente RAW de RAI; jamais portar mecânica de V20 para V5 ou vice-versa e preservar catálogos/presets WoD intactos.

### 2. D&D 5e SRD
- **Grade e Distância:** `5 ft` por quadrado; diagonal padrão **Chebyshev** ou regra opcional `5-10-5`.
- **Iniciativa:** `1d20 + DES`.
- **14 Condições SRD:** Blinded, Charmed, Deafened, Frightened, Grappled, Incapacitated, Invisible, Paralyzed, Petrified, Poisoned, Prone, Restrained, Stunned, Unconscious.
- **Inimigos / Statblock:** CA, PV, Deslocamento, Ataque e ND.

### 3. Cyberpunk RED
- **Grade e Alcance DV:** grade `2m`; faixas de DV por arma em `0–6m`, `7–12m`, `13–25m` e `26–50m`.
- **Iniciativa:** `1d10 + REF` (sem explosão de dado).
- **Armadura & Dano:** Armor SP separada (**Cabeça / Corpo**) com ablação `-1`; ferimentos `-2` (Seriously Wounded) e `-4` (Mortally Wounded); **Cobertura com HP**.

## Fronteira Arquitetural (GridSheet)
- Isolar lógica em `src/core/<sys>*` e rotear via `SystemAdapter` (`src/core/systems/`), sem acoplar regras específicas em módulos genéricos.
- Preservar `additionalProperties: false` em `shared/presets/schema.v2.json` e registrar deltas em `docs/android-sync-backlog.md`.

## Formato de Auditoria Obrigatório
Responder sempre nesta ordem exata antes de propor ou aplicar código:

1. **Veredito (TL;DR):** conformidade RAW/RAI por sistema em 2–3 frases.
2. **Divergências RAW (`arquivo:linha`):** regra oficial vs. comportamento atual.
3. **Plano de Correção Isolado por `SystemAdapter`:** mudanças cirúrgicas por módulo (`src/core/systems/*`, `src/core/<sys>*`, `src/core/vtt/*`) e testes necessários.
