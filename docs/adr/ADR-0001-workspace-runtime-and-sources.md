# ADR-0001 — Organização do Workspace, Runtime/Toolchain e Estratégia de Fontes Pós-Homologação

- **Status:** Proposta (aguardando validação humana para decisões marcadas como bloqueantes)
- **Data:** 2026-12-11
- **Fase:** Fase 1 — Setup Git/Toolchain e Homologação de Dados (Gates G0, G1–G7)

---

## 1. Contexto

Na inicialização do RPM, o pacote da Etapa 09 encontrava-se em `/Users/joaopaulo/Projetos Faculdade/RPM/RPM-etapa-09/` sem repositório Git inicializado. O ambiente local dispunha de `Node v26.13.0` (non-LTS), `pnpm 12.26.0`, `git 2.54.0` e `python3 3.9.6`, enquanto `docker`, `psql`, `duckdb`, `blender`, `gh` e `vercel` estavam indisponíveis no shell sandboxado.

A homologação prática (Gates G1–G7) produziu evidências concretas sobre licenças, estabilidade de APIs, cobertura de fichas técnicas e volume real do histórico FIPE (`9.683.317` linhas em `312` meses).

---

## 2. Decisões

### D1. Raiz do repositório Git (hipótese reversível)
- Inicializado `git init -b main` em `RPM-etapa-09/` para co-localizar `package.json`, `scripts/`, `tests/`, `docs/` e `references/` sem mover nem sobrescrever a extração original da Etapa 09 e sem duplicar a pasta `docs/`.
- **Reversibilidade:** caso o usuário deseje promover o repositório para `/Users/joaopaulo/Projetos Faculdade/RPM/`, basta mover o conteúdo (incluindo `.git`) um nível acima após fechar as abas abertas em `RPM-etapa-09/`.

### D2. Toolchain e política supply-chain
- Padronizado `pnpm` com lockfile e `pnpm-workspace.yaml` autorizando explicitamente apenas `onlyBuiltDependencies: [esbuild]` (exigência de segurança do pnpm v12).
- Dependências mínimas de Fase 1 atualizadas para versões sem vulnerabilidades conhecidas (`pnpm audit --audit-level=moderate`: **0 vulnerabilidades**): `zod@4.6.7`, `vitest@4.1.12`, `typescript@5.9.3`, `tsx@4.19.3`.
- Compatibilidade com `Node v26.13.0` verificada para TypeScript/Vitest/scripts HTTP (`11/11` testes e `0` erros de tipagem). **Ressalva:** ao instalar Next.js + Drizzle + Playwright na Fase 2, validar novamente compatibilidade nativa com Node 26 ou fixar `.nvmrc` em Node LTS (22/24) para CI/Vercel.

### D3. Estratégia de fontes FIPE e arquitetura híbrida de armazenamento (Gates G2, G3, G6)
- **Descartar `BrasilAPI`** para consultas FIPE críticas: comprovada instabilidade (HTTP 500 em `/tabelas/v1` e 6/6 endpoints `/preco/v1/{codigo}`).
- **Adotar `fipeX` como fonte técnica primária de catálogo/histórico** (`79/79` OK, `0` lacunas em `312` meses, `6/6` match exato com `Parallelum v2`) e **`Parallelum v2` apenas para cross-check amostral** dentro da cota gratuita (`500 req/dia`), **condicionando o deploy público aberto à decisão humana sobre o risco jurídico dos Termos de Uso subjacentes da Fundação FIPE (Gate G1)**.
- **Não armazenar os 312 meses integrais (`9,68M` linhas) no Neon Free:** o benchmark G6 comprovou que a carga integral consome `1.312–1.912 MB`, estourando o teto de `1.024 MB` do Neon Free.
- **Adotar arquitetura híbrida no Neon Free (Cenário B2/C + arquivo compacto):**
  1. Neon Postgres mantém catálogo completo, snapshot do mês vigente (rankings instantâneos) e janela quente de **36 a 60 meses** (`~400–430 MB` totais -> `58–61%` de margem livre, bem acima dos `25%` exigidos).
  2. Séries anteriores a 3–5 anos ("máximo disponível", até `2001-01`) servidas sob demanda via camada server-side com cache imutável por mês de referência / artefatos compactos gzip (`~4,85 B/ponto`, projeção de `~44,8 MB` para toda a história).
  3. Modelar veículos zero-km com coluna booleana explícita `is_zero_km` (`model_year` nullable ou convenção documentada), evitando acoplamento frágil ao código mágico `32000`.

### D4. Bloqueio do Gate G4 (Fichas técnicas) e estratégia legal em camadas
- **`Automóveis Brasil` não pode ser fonte única do núcleo de Comparação:** apesar da licença `CC BY 4.0` confirmada, `api.automoveisbrasil.com.br` retornou **HTTP 502** e o catálogo cobre apenas `79` modelos recentes (`5/10` famílias da matriz; `0` modelos de 1990/2000).
- **Proposta para desbloqueio de G4 (sujeita à aprovação do usuário):**
  1. Ingerir **Inmetro PBEV (2015–2026)** via parser determinístico de PDF para consumo oficial/eficiência energética.
  2. Construir camada curada e versionada de fichas técnicas/equipamentos (`data/curated-specs/`) com `Evidence` primária de documentos oficiais das montadoras + Latin NCAP, começando por um lote mínimo aprovado das famílias prioritárias de `docs/01-PRODUTO.md`.
  3. Tratar `Automóveis Brasil` apenas como enriquecimento opcional (com atribuição CC BY 4.0) quando disponível, mantendo `status: "unknown"` em qualquer lacuna.

### D5. Fontes auxiliares aprovadas para Simuladores e Análises
- **ANP** (`.zip`/`.csv` de combustíveis), **BCB SGS** (`ODbL` — Selic `432` e taxa veículos PF `25471`) e **IBGE SIDRA** (IPCA `1737`) homologadas com `200 OK` e aprovadas para integração opcional e transparente nos Simuladores (sempre editáveis pelo usuário, sem promessa financeira).

---

## 3. Consequências

- **Positivas:** evita retrabalho estrutural no schema Postgres/Drizzle (impedindo estouro silencioso do Neon Free), elimina dependência quebrada da `BrasilAPI` e da API instável do `Automóveis Brasil`, zera vulnerabilidades de supply chain já no bootstrap.
- **Negativas / Trade-offs:** exige decisão explícita do responsável sobre (a) risco jurídico FIPE antes de publicação aberta e (b) tamanho mínimo do lote curado de fichas técnicas para liberar o Comparador; requer desenvolvimento de parser determinístico de PDFs PBEV do Inmetro nas fases de ingestão.
