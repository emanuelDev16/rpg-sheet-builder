# Economia de Tokens e Eficiência de Contexto

- **Ignorar Diretórios**: Nunca varrer `node_modules/`, `dist/`, `android/` ou lockfiles.
- **Localização Prévia**: Antes de abrir arquivos grandes (> 500 linhas, como `src/index.css`, `src/core/i18n.ts`, `src/core/paperSheetModel.ts`, `src/App.tsx`, `shared/presets/presets.v2.json`, `src/core/xpSystem.ts`, `src/components/FieldPrimitives.tsx`, `src/components/BentoCard.tsx`), mapeie linhas ou chaves via `git grep`, `git ls-files`, PowerShell `Select-String` ou Node (`rg` não está instalado no Windows).
- **Leitura Cirúrgica**: Leia somente trechos necessários; não carregue arquivos completos de grande porte no contexto.
- **Edições Cirúrgicas**: Use substituições pontuais (`edit_file`); nunca reescreva um arquivo inteiro para alterar funções.
- **Fronteiras Claras**: Limite cada workstream a 3–5 arquivos com fronteiras exclusivas.
- **Respostas Concisas**: Em tarefas de alteração de código, feche em até 10 linhas (`branch`, `git status -sb`, `git diff --stat`, contagem de testes e achados objetivos); ignore este teto em auditorias, relatórios ou explicações pedidas pelo usuário.
