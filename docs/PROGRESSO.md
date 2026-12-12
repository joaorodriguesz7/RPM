# RPM — Registro de progresso

## Baseline da etapa 09

- Produto, nome, slogan, cor principal, seis abas, protótipo e logo oficial definidos pelo usuário.
- Arquitetura e fontes candidatas documentadas nas etapas 07–08; etapa 09 consolida propostas e regras de trabalho. Ainda não existe homologação prática dessas fontes neste pacote.
- Comparador e mercado FIPE são requisitos centrais. Garagem 3D Nível 3 preservada. Orçamento zero, pessoal e não comercial.
- Nenhum código de produto, migration, API, importação, teste de runtime ou deploy foi executado na etapa 09.
- Próximo: etapa 10 — roadmap, prompts por fase e ordem de execução; gate de diagnóstico e homologação antes de liberar implementação dependente.

## Modelo de checkpoint (preencher, não presumir aprovação)

- Data / fase / objetivo:
- Branch / commit ou diff:
- Documentos lidos / decisões aprovadas:
- Arquivos alterados e justificativa:
- Comandos executados e resultados reais:
- Testes executados / falhos / não executados:
- Screenshots e métricas, com ambiente:
- Fontes, licenças, hashes e evidências:
- Cotas e custo verificado:
- Riscos, bloqueios, decisões pendentes:
- Critérios de aceitação satisfeitos e não satisfeitos:
- Próximo passo proposto (aguardar autorização se mudar de fase):

---

## Checkpoint — Fase 1 (Setup Git/Toolchain e Homologação de Dados G1–G7)

- **Data / fase / objetivo:** 2026-12-11 / Fase 1 (Etapa 10) / Inicializar repositório Git e toolchain mínimo, auditar supply chain e executar homologação prática reproduzível das fontes centrais (Gates G1–G7).
- **Branch / commit ou diff:** branch `main` inicializada em `RPM-etapa-09/` com remote `origin` apontando para `https://github.com/joaorodriguesz7/RPM.git` (autorizado pelo usuário). Nenhum arquivo original da Etapa 09 foi removido ou sobrescrito.
- **Documentos lidos / decisões aprovadas:** `PROMPT-MESTRE.md`, `AGENTS.md`, `README.md`, `docs/01` a `docs/07`, `docs/PROGRESSO.md`, `references/RPM-DESIGN-BLUEPRINT.md`, `references/rpm-design-blueprint.html` e `references/rpm-logo-oficial.webp` (inspecionada: `1536×1024`, WebP sem alfa). Fase 1 autorizada pelo usuário. Decisões registradas em `docs/adr/ADR-0001-workspace-runtime-and-sources.md`.
- **Arquivos criados/alterados e justificativa:**
  - `.gitignore`, `package.json`, `pnpm-workspace.yaml`, `pnpm-lock.yaml`, `tsconfig.json`, `vitest.config.ts`: bootstrap mínimo strict de homologação e testes com `pnpm` e `esbuild` aprovado explicitamente.
  - `scripts/homologation/lib/http.ts`, `scripts/homologation/lib/contracts.ts`, `scripts/homologation/lib/etl-staging.ts`: cliente HTTP com allowlist SSRF, contratos Zod de evidência/dinheiro decimal e motor transacional de staging/idempotência/rollback/stale.
  - `scripts/homologation/check-fipex.ts`, `scripts/homologation/check-fipe-apis.ts`, `scripts/homologation/check-specs-sources.ts`, `scripts/homologation/benchmark-storage.ts`: scripts reproduzíveis de homologação G1–G7.
  - `tests/homologation/contracts.test.ts`, `tests/homologation/etl-idempotency.test.ts`: testes automatizados de SSRF, parser decimal, detecção de lacunas e idempotência/rollback ETL.
  - `docs/evidence/G1-legal-matrix.md`, `docs/evidence/G2-G5-coverage-report.md`, `docs/evidence/G6-G7-storage-ops-benchmark.md` + JSONs sanitizados (`fipex-homologation.json`, `fipe-cross-check.json`, `specs-sources-homologation.json`, `storage-ops-benchmark.json`).
  - `docs/adr/ADR-0001-workspace-runtime-and-sources.md`: ADRs de workspace, runtime, arquitetura híbrida FIPE e bloqueio G4.
- **Comandos executados e resultados reais:**
  - `git init -b main`: PASS (repo criado em `RPM-etapa-09/.git/`).
  - `pnpm install` + `pnpm approve-builds esbuild -y`: PASS (`zod@4.6.7`, `vitest@4.1.12`, `typescript@5.9.3`, `tsx@4.19.3`).
  - `pnpm audit --audit-level=moderate`: PASS (`No known vulnerabilities found`, após atualizar `vitest` de `3.2.7` → `4.1.12` e `zod` de `3.25.76` → `4.6.7`).
  - `pnpm run typecheck` (`tsc --noEmit`): PASS (0 erros).
  - `pnpm test` (`vitest run`): PASS (`2` arquivos, `11/11` testes em `297 ms` no Node `v26.13.0`).
  - `pnpm run homologate:fipex`: PASS (`79/79` requests OK; `312` meses `2001-01`→`2026-12`; `9.683.317` linhas históricas exatas; `10/10` famílias da matriz com série completa e `0` lacunas; `30/30` pontos validados).
  - `pnpm run homologate:apis`: PASS parcial (`15/22` OK; `6/6` códigos FIPE reais conferidos com `0` discrepâncias entre `fipeX` e `Parallelum v2`; `BrasilAPI` retornou HTTP `500` em `/tabelas/v1` e em `6/6` consultas `/preco/v1/{codigo}`).
  - `pnpm run homologate:specs`: concluído (`18/21` OK; `Automóveis Brasil` com API em HTTP `502`, catálogo de apenas `79` modelos recentes/`5/10` famílias e HTTP `500` em legados; `Inmetro PBEV` `200 OK` com 12 ciclos PDF `2015–2026`; `ANP`, `BCB SGS`, `IBGE SIDRA` e `Latin NCAP` `200 OK`).
  - `pnpm run homologate:benchmark`: PASS (`29,42 ms`, G6 modelado com linhas reais, G7 `4/4` asserções `true`, G5 com 2 pares reais e lacunas explícitas).
- **Testes executados / falhos / não executados:**
  - Executados e aprovados: 11 testes unitários Vitest (SSRF guard, dinheiro decimal, lacunas de série, schema FIPE, idempotência/rollback/stale ETL) + 4 scripts reais de homologação.
  - Falhas reais registradas (não ocultadas): `BrasilAPI` FIPE HTTP 500; `api.automoveisbrasil.com.br` HTTP 502 e cobertura limitada (5/10 famílias, zero modelos históricos).
  - Não executados nesta fase: integração Postgres real (Neon branch), testes de UI/Playwright/a11y e Gate G8 3D (pertencem às Fases 2–5).
- **Screenshots e métricas, com ambiente:** N/A (Fase 1 sem UI). Ambiente: macOS `darwin-arm64`, Node `v26.13.0`, pnpm `12.26.0`.
- **Fontes, licenças, hashes e evidências:** SHA-256, status HTTP, latências e licenças registrados integralmente em `docs/evidence/G1-legal-matrix.md` e nos 4 JSONs em `docs/evidence/`. Nenhum arquivo restrito redistribuído; nenhum segredo no repo.
- **Cotas e custo verificado:** R$ 0 gasto; nenhum serviço pago ou cartão habilitado. Neon Free (`1.024 MB`, orçamento seguro `768 MB` com margem `25%`) e Vercel Hobby (`100 GB` transfer) verificados; arquitetura híbrida FIPE mantém Postgres em `~400–430 MB` (`58–61%` livres).
- **Riscos, bloqueios, decisões pendentes:**
  1. **Bloqueio G1 (jurídico para deploy público):** Termos oficiais da FIPE restringem redistribuição sem licença, mesmo com `fipeX` em `CC0-1.0`. Requer decisão humana antes de exposição pública aberta.
  2. **Bloqueio G4 (cobertura de fichas técnicas):** `Automóveis Brasil` instável (HTTP 502) e sem modelos históricos; requer aprovação da estratégia em camadas (Inmetro PBEV 2015–2026 + fichas curadas com evidência de montadoras/Latin NCAP) e do limiar mínimo de versões curadas para liberar o Comparador.
  3. **Pendentes para Fase 2:** confirmação de promoção ou manutenção da raiz em `RPM-etapa-09/`, autorização para tratar transparência/favicon da logo oficial (`rpm-logo-oficial.webp`), e escolha entre Node 26 local vs. Node LTS.
- **Critérios de aceitação satisfeitos e não satisfeitos:**
  - Satisfeitos: G0 (diagnóstico), G2 (técnico), G3 (técnico `fipeX` × `Parallelum v2`, 0 discrepâncias), G6 (arquitetura híbrida com >58% de margem no Neon Free), G7 (idempotência/rollback/falha/stale), supply chain 0 vulnerabilidades.
  - Não satisfeitos / Bloqueados por decisão humana: G1 (risco jurídico FIPE subjacente para publicação aberta), G4 (fonte de fichas técnicas completas/equipamentos), G5 completo (specs pendentes de G4), G3 conferência manual primária em `fipe.org.br`, G8 (3D — fase posterior).
- **Próximo passo proposto (aguardar autorização se mudar de fase):** validar as decisões bloqueantes de G1/G4 (e opcionais de workspace/logo) e autorizar o início da **Fase 2 — Fundação do Monólito Next.js/Drizzle, Design System Base (6 áreas fiéis ao blueprint + logo tratada) e os 7 Motores Puros de Cálculo com cobertura Vitest completa** (que não dependem do desbloqueio de G4 para avançar com máxima qualidade!).

---

## Checkpoint — Fase 2 (Fundação do Monólito, Design System Base & Motores Puros)

- **Data / fase / objetivo:** 2026-12-11 / Fase 2 / Construir o monólito modular Next.js App Router + Drizzle ORM (29 tabelas + migration SQL), os 7 motores determinísticos de cálculo + APIs v1, o Design System autoral com AppShell das 6 áreas fiel ao blueprint (logo oficial transparente sem redesenho), CI GitHub Actions e cobertura de testes unitários/API/UI.
- **Branch / commit ou diff:** branch `main` (sobre commit base `473b979`; commit e push da Fase 2 autorizados pelo usuário para `origin/main`).
- **Documentos lidos / decisões aprovadas:** `docs/01`, `docs/02`, `docs/04`, `docs/06`, `docs/07`, `references/RPM-DESIGN-BLUEPRINT.md`, `references/rpm-design-blueprint.html`, `references/rpm-logo-oficial.webp`, `docs/adr/ADR-0001-workspace-runtime-and-sources.md`. Decisões consolidadas em `docs/adr/ADR-0002-monolith-design-system-and-engines.md`.
- **Especialistas invocados:** `NEXUS` (domínio puro, schema Drizzle, migration SQL, APIs v1, testes domínio/API) e `AURA` (Design System, AppShell das 6 áreas, rotas base sem dados fictícios, `/simuladores` interativo, testes UI), em paralelo com fronteiras disjuntas de arquivos; integração e verificação conduzidas por `PRIME`.
- **Arquivos criados/alterados e justificativa:**
  - Configuração e CI: `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `tsconfig.json`, `next.config.ts`, `postcss.config.mjs`, `eslint.config.mjs`, `vitest.config.ts`, `tests/setup.ts`, `.env.example`, `.github/workflows/ci.yml`, `drizzle.config.ts`.
  - Marca oficial (fiel sem redesenho): `scripts/brand/prepare-logo-assets.ts`, `public/brand/rpm-logo-mark.{webp,png}`, `src/app/icon.png`, `src/app/apple-icon.png`.
  - Camada compartilhada: `src/shared/{money,units,errors,provenance}.ts`.
  - Domínio puro (7 motores): `src/modules/simulations/domain/{finance,amortization,consortium,fuel,ownership,depreciation}-engine.ts`, `src/modules/simulations/domain/index.ts`, `src/modules/comparison/domain/{comparison-engine,index}.ts`.
  - Dados e HTTP v1: `src/infrastructure/db/{schema,client}.ts`, `migrations/0000_cool_professor_monster.sql`, `migrations/meta/*`, `src/app/api/v1/health/route.ts`, `src/app/api/v1/simulations/[type]/route.ts`.
  - Design System e 6 rotas: `src/app/{globals.css,layout.tsx,page.tsx,loading.tsx,error.tsx,not-found.tsx}`, `src/app/{explorar,comparar,mercado,simuladores,garagem}/page.tsx`, `src/components/{ui,layout,domain,simulators}/*`.
  - Testes: `tests/domain/*` (7 arquivos), `tests/api/v1-routes.test.ts`, `tests/ui/*` (3 arquivos).
  - Documentação: `docs/adr/ADR-0002-monolith-design-system-and-engines.md`.
- **Comandos executados e resultados reais:**
  - `pnpm peers check`: PASS (`No peer dependency issues found`).
  - `pnpm audit --audit-level=moderate`: PASS (`No known vulnerabilities found`).
  - `pnpm run db:generate && pnpm run db:check`: PASS (`29` tabelas na migration `0000_cool_professor_monster.sql`).
  - `pnpm exec tsx scripts/brand/prepare-logo-assets.ts`: PASS (recorte `587×432` com un-matting; verificado visualmente sobre `#090A0C`).
  - `pnpm run lint`: PASS (0 erros, 0 warnings).
  - `pnpm run typecheck`: PASS (0 erros).
  - `pnpm test`: PASS (**13/13 suítes, 58/58 testes em `2,36 s`** — 11 homologação + 32 domínio/API + 15 UI).
  - `pnpm run build`: PASS (Next.js `16.5.1` Turbopack — compilado em `3,4 s`, `10/10` páginas estáticas/dinâmicas geradas).
- **Testes executados / falhos / não executados:**
  - Executados e aprovados: 58 testes Vitest (todos os casos obrigatórios de `docs/06-SIMULADORES.md`, incluindo Price referência BCB R$ 50.000/48x/1,50% = R$ 1.468,75; contratos HTTP v1; acessibilidade/interação UI) + smoke test de servidor de produção `next start`.
  - Não executados nesta fase: aplicação real da migration em PostgreSQL/Neon (depende de `DATABASE_URL` na Fase 3), Playwright E2E + `axe-core` + screenshots comparativos em 390/768/1024/1440 px em navegador real (pendentes para auditoria visual dedicada) e Gate G8 3D (Fase 5).
- **Screenshots e métricas, com ambiente:** Logo transparente verificada visualmente sobre `#090A0C` (sem halo branco, geometria intacta). Screenshots de navegador das 6 rotas pendentes de ambiente Playwright/Chromium (Fase 3/6). Ambiente: macOS `darwin-arm64`, Node `v26.13.0`, pnpm `12.26.0`.
- **Fontes, licenças, hashes e evidências:** Zero dados fictícios nas telas; todas as dependências em licenças permissivas (MIT/ISC/Apache-2.0); nenhum segredo no repositório.
- **Cotas e custo verificado:** R$ 0 gasto; nenhum serviço contratado ou cartão habilitado.
- **Riscos, bloqueios, decisões pendentes:**
  1. Aprovação visual humana do asset recortado da logo oficial (`public/brand/rpm-logo-mark.webp`) e da estética base.
  2. **Bloqueio G4 (antes da Fase 4 — Comparador):** definir estratégia em camadas (Inmetro PBEV 2015–2026 + fichas curadas com evidência de montadoras/Latin NCAP) e lote mínimo inicial de versões curadas.
  3. **Bloqueio G1 (antes de deploy público):** decisão formal sobre exibição pública dos dados FIPE via `fipeX` diante dos Termos de Uso da Fundação FIPE.
  4. **Para iniciar Fase 3 (Ingestão, `Explorar` e `Mercado`):** disponibilizar `DATABASE_URL` / `DATABASE_URL_UNPOOLED` de um banco gratuito no **Neon Free** (ou Postgres local) para aplicar a migration `0000` e executar o ETL real de catálogo + FIPE + Inmetro PBEV.
- **Critérios de aceitação satisfeitos e não satisfeitos:**
  - Satisfeitos: monólito modular strict compilando em produção, 7 motores puros determinísticos testados contra todos os casos extremos de `06-SIMULADORES.md`, schema Drizzle de 29 tabelas + migration SQL, AppShell fiel às 6 áreas + `/simuladores` funcional ponta a ponta, headers de segurança, 0 vulnerabilidades, 0 dados fictícios.
  - Não satisfeitos / Pendentes de próximas fases: aplicação real da migration em Postgres/Neon (Fase 3), screenshots reais em 390/768/1024/1440 px com Playwright/`axe-core`, e desbloqueio humano de G1/G4.
- **Próximo passo proposto (aguardar autorização se mudar de fase):** autorizar commit/push da Fase 2, validar decisões de **G1/G4** e prover `DATABASE_URL` (Neon Free) ou Postgres local para iniciar a **Fase 3 — Ingestão Real (FIPE janela quente + Inmetro PBEV), `Explorar` e `Mercado` (ECharts sob demanda)**.
