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


---

## Checkpoint — Fase 3 (Arquitetura 3 Camadas, Pipeline ETL Neon, Explorar & Mercado com ECharts)

- **Data / fase / objetivo:** 2026-12-13 / Fase 3 / Implementar a infraestrutura Neon PostgreSQL (TLS + migration + auditoria de cota + recuperação de falhas), a arquitetura escalável de ingestão em 3 camadas (fipeX + Inmetro PBEV automatizado + curadoria auditada com lote inicial de 20 versões cobrindo as 10 famílias da matriz), as APIs v1 de catálogo e mercado e os módulos **Explorar** (`/explorar` e `/explorar/[id]`) e **Mercado** (`/mercado`) com **Apache ECharts** carregado sob demanda.
- **Branch / commit ou diff:** branch `main` (working tree sobre commit `0873356`; **não commitado nem enviado ao remoto** — aguardando autorização explícita do usuário).
- **Documentos lidos / decisões aprovadas:** Autorização da Fase 3 pelo usuário (G4 em 3 camadas escaláveis; G1 em acesso privado/pessoal com publicação aberta da FIPE bloqueada; Neon Free via `.env.local`). Decisões formalizadas em `docs/adr/ADR-0003-data-governance-g1-g4-and-neon-etl.md`.
- **Especialistas invocados:**
  - `NEXUS` (infraestrutura Neon + scripts `db:*`/`etl:run`, ingestão 3 camadas com Ports & Adapters, normalizador/deduplicador/matcher semiautomatizado, parser PBEV `unpdf`, módulos `catalog`/`market`, 4 Route Handlers v1, testes unitários/API/integração).
  - `AURA` (React Query provider, workspaces reais `/explorar`, `/explorar/[id]` e `/mercado` fiéis ao blueprint, `FipeEchartsChart` modular com lazy load exclusivo em `/mercado` + tabela acessível alternativa, testes UI).
  - `SENTINEL` (auditoria independente de segurança da Fase 3 — 1ª rodada `BLOCKED` com 1 HIGH, 1 MEDIUM, 3 LOW; após correção dos 5 achados e suíte de regressão `tests/security/phase3-security.test.ts`, revalidação independente retornou **`PASS` / `READY`**).
  - `PRIME` (contratos compartilhados `src/shared/api-contracts.ts`, `ADR-0003`, lote inicial curado de 20 versões nas 10 famílias, refinamento do parser PBEV contra o PDF oficial 2026 real, correções de segurança, integração, build, smoke test e documentação).
- **Arquivos criados/alterados e justificativa:**
  - Governança e contratos: `docs/adr/ADR-0003-data-governance-g1-g4-and-neon-etl.md`, `src/shared/api-contracts.ts`, `next.config.ts` (HSTS em produção), `package.json` (`echarts@6.1.0`, `@tanstack/react-query@5.108.7`, `unpdf@3.0.0` + scripts `test:integration`, `db:verify`, `db:migrate`, `db:storage-audit`, `etl:run`).
  - Banco de dados Neon e CLIs operacionais: `src/infrastructure/db/{env,client}.ts`, `scripts/db/{verify-connection,migrate,storage-audit,run-etl}.ts`.
  - Ingestão escalável em 3 camadas (Ports & Adapters): `src/modules/ingestion/domain/{ports,normalizer,deduplicator,matcher}.ts`, `src/modules/ingestion/infrastructure/{http-client,fipex-provider,inmetro-pbev-parser,curated-specs-provider,drizzle-ingestion-repository}.ts`, `src/modules/ingestion/application/run-etl-pipeline.ts`, `src/modules/ingestion/index.ts`.
  - Lote inicial de validação curada (20 versões / 10 famílias): `data/curated-specs/{schema.ts,README.md,matrix-10-families-seed.json}`.
  - Catálogo, Mercado e APIs v1: `src/modules/catalog/**`, `src/modules/market/**`, `src/app/api/v1/{catalog/route.ts,vehicles/[id]/route.ts,market/[id]/history/route.ts,market/rankings/route.ts}`.
  - Interface Explorar, Detalhe e Mercado (ECharts lazy): `src/components/providers/query-provider.tsx`, `src/components/market/{fipe-echarts-chart,market-echarts-lazy}.tsx`, `src/components/domain/{vehicle-card,explore-workspace,vehicle-detail-workspace,market-workspace}.tsx`, `src/app/{layout.tsx,explorar/page.tsx,explorar/[id]/page.tsx,mercado/page.tsx}`.
  - Evidências e testes: `docs/evidence/G4-pbev-2026-extraction-proof.json`, `tests/ingestion/{normalizer-matcher,inmetro-pbev-parser,etl-pipeline,curated-specs-batch}.test.ts`, `tests/api/catalog-market-routes.test.ts`, `tests/integration/neon-db.integration.test.ts`, `tests/security/phase3-security.test.ts`, `tests/ui/{explore-workspace,vehicle-detail,market-workspace}.test.tsx`.
- **Comandos executados e resultados reais:**
  - `pnpm peers check`: PASS (0 conflitos).
  - `pnpm audit --audit-level=moderate`: PASS (`No known vulnerabilities found`).
  - Prova ao vivo `InmetroPbevProvider.fetchCycleRecords({ cycleYear: 2026 })`: PASS em `1,50 s` sobre o PDF oficial 2026 (`mascara-pbev-2026_19_jan-rev01.pdf`, SHA-256 `b09b91b0...2da61ff`) — **`1.080` versões extraídas** (`47` marcas, `274` modelos, `0` vazamentos de categoria para marca, `9` registros `EHR`, `32` linhas quebradas/incompletas corretamente isoladas em `rejectedLines` sem fabricação de valores).
  - `pnpm run lint`: PASS (0 erros, 0 warnings).
  - `pnpm run typecheck`: PASS (0 erros).
  - `pnpm test`: PASS (**22/23 arquivos aprovados, 1 pulado; 100/100 testes ativos aprovados, 3 de integração Neon pulados pela ausência de `.env.local`**).
  - `pnpm run build`: PASS (Next.js `16.5.1` Turbopack em `1,12 s`, 0 erros, **0 warnings Turbopack**).
  - Auditoria de bundle `.next/static/chunks/`: ECharts + ZRender isolados em chunk único lazy (`0l8vzwvcnwapn.js`, `537 KB` raw), com **zero referências** no HTML inicial de `/`, `/explorar`, `/comparar`, `/mercado`, `/simuladores` e `/garagem`.
  - Smoke test de produção (`next start -p 3199`): HTTP `200` em todas as 7 rotas web + `/api/v1/health`, `/api/v1/catalog` (`databaseState: "not_configured"`) e `/api/v1/market/rankings`; HTTP `400` para `sort` SQLi, cursor corrompido e `period` inválido; HTTP `503` com mensagem genérica segura (sem vazamento de DB/host) em `/api/v1/vehicles/[id]` e `/api/v1/market/[id]/history`; headers HSTS, CSP, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff` e ausência de `X-Powered-By` confirmados.
- **Testes executados / falhos / não executados:**
  - Executados e aprovados: 100 testes Vitest cobrindo domínio puro, contratos/SSRF, normalização/deduplicação/matching, parser PBEV 2026 (incluindo edge cases reais `Sub Compacto`, `Fora de Estrada Compacto`, `N.A.`, `EHR`, `A - 6`, `DTC - 7`), lote curado de 20 versões nas 10 famílias, pipeline ETL idempotente + recuperação de falhas, APIs v1, regressão de segurança (7/7) e UI (`Explorar`, `Detalhe`, `Mercado`).
  - **Não executados nesta etapa (bloqueados pela ausência de `.env.local` com Neon `DATABASE_URL`):** `pnpm run db:verify`, `pnpm run db:migrate`, `pnpm run etl:run`, `pnpm run db:storage-audit` e `tests/integration/neon-db.integration.test.ts` (3 testes pulados intencionalmente com `describe.skipIf`). Também pendentes: conferência amostral manual contra o portal oficial `fipe.org.br` e auditoria visual Playwright/`axe-core` em 390/768/1024/1440 px.
- **Fontes, licenças, hashes e evidências:** SHA-256 do PDF Inmetro PBEV 2026 gravado em `docs/evidence/G4-pbev-2026-extraction-proof.json`. Lote inicial curado (`data/curated-specs/matrix-10-families-seed.json`) contém 20 versões reais com `Evidence` primária (fichas oficiais de montadoras + Latin NCAP), zero campos fabricados (`null`/`unknown` explícitos quando ausentes). Nenhum segredo real no repositório.
- **Cotas e custo verificado:** R$ 0 gasto; nenhum serviço pago ou cartão habilitado. Guarda de orçamento do Neon Free configurada em `768 MB` (`25%` de margem sobre `1.024 MB`) em `scripts/db/storage-audit.ts` e `src/infrastructure/db/env.ts`.
- **Status honesto dos gates (NÃO presumidos aprovados):**
  - **G1 (jurídico FIPE):** **EM ABERTO / BLOQUEADO PARA PUBLICAÇÃO PÚBLICA** — acesso privado/pessoal formalizado em `ADR-0003`; provedores desacoplados via `Ports & Adapters`; publicação aberta dos dados FIPE segue bloqueada até esclarecimento de licenciamento/redistribuição.
  - **G4 (cobertura de fichas técnicas):** **EM HOMOLOGAÇÃO PROGRESSIVA (NÃO APROVADO DEFINITIVAMENTE)** — camada automatizada Inmetro PBEV 2026 comprovada ao vivo (`1.080` versões) e lote inicial curado validado (`20` versões / `10` famílias), porém ainda pendentes de carga real no Neon Free, medição da taxa de matching FIPE × PBEV × Curado sobre milhares de versões e expansão das fichas para o Comparador.
  - **Gate de segurança SENTINEL (Fase 3):** **`PASS` (`READY`)** para o escopo de código entregue (com ressalva transparente de executar `test:integration` assim que `.env.local` estiver disponível).
- **Riscos, bloqueios, decisões pendentes:**
  1. Fornecer `.env.local` com `DATABASE_URL` e `DATABASE_URL_UNPOOLED` do **Neon Free** para executar a carga real (`db:verify` → `db:migrate` → `etl:run` → `db:storage-audit` → `test:integration`) e medir o consumo real em MB e a taxa real de matching.
  2. Realizar conferência amostral manual contra `fipe.org.br` (exatidão apenas — não substitui autorização legal de G1).
  3. Migrar `script-src 'self' 'unsafe-inline'` para CSP com nonce em fase futura (risco residual não bloqueante registrado pelo SENTINEL).
- **Próximo passo proposto (aguardar autorização):**
  1. Autorizar commit/push da Fase 3 no repositório Git (se desejado).
  2. Adicionar `.env.local` com as URLs do Neon Free e executar o roteiro de ativação/validação real do banco + ETL (`db:verify`, `db:migrate`, `etl:run`, `db:storage-audit`, `test:integration`) para comprovar G4/G6 em ambiente real antes de iniciar a **Fase 4 — Comparador Automotivo completo e auditoria visual/a11y**.


---

## Checkpoint — Fase 3 (Ativação Real no Neon Free `sa-east-1` & Validação Ponta a Ponta)

- **Data / fase / objetivo:** 2026-12-13 / Fase 3 (Ativação Operacional) / Validar conectividade TLS, aplicar migration `0000` (29 tabelas), executar pipeline ETL real de 3 camadas (`fipeX` + `Inmetro PBEV 2026` + `29` versões curadas), auditar cota real do Neon Free e executar testes de integração e smoke test das APIs contra PostgreSQL real.
- **Branch / commit ou diff:** branch `main` (sobre `77e76a7`; correções reais descobertas durante a ativação em banco vivo ainda locais aguardando autorização para commit/push). `.env.local` permanece estritamente fora do Git (`.gitignore:16`).
- **Correções técnicas aplicadas durante a ativação real:**
  - `scripts/db/verify-connection.ts` e `tests/integration/neon-db.integration.test.ts`: reconhecido o transporte HTTPS/TLS 1.3 nativo do `@neondatabase/serverless` (`transportSecurity: 'neon-https-tls'`), mantendo exigência de `sslmode=require|verify-ca|verify-full` em hosts remotos e `ssl=on` em PostgreSQL remoto não-Neon.
  - `src/modules/ingestion/infrastructure/fipex-provider.ts`: ajustado schema Zod para aceitar `model_year` omitido (`undefined`) em registros zero-km (`is_zero_km: true`) conforme contrato real da API `fipeX v1`.
  - `src/modules/ingestion/application/run-etl-pipeline.ts`: pares homônimos ambíguos do PDF oficial Inmetro PBEV 2026 (`23` chaves) passam a ser isolados em quarentena (sem sobrescrita silenciosa) sem abortar a carga FIPE/PBEV/Curado; conflitos FIPE e erros de validação continuam abortando o lote (fail-closed).
  - `src/modules/ingestion/infrastructure/drizzle-ingestion-repository.ts`: auto-registro transacional de `data_sources` para fontes primárias das fichas curadas (montadoras/Latin NCAP) garantindo integridade referencial de `source_evidence`, + inserção em lotes de `250` linhas em `fipe_prices` (reduzindo a duração total do ETL de >3 min para `1m10s`).
- **Comandos executados e resultados reais no Neon Free (`sa-east-1`, PostgreSQL `18.7`):**
  - `pnpm run db:verify`: **PASS** (`ok: true`, `postgresMajorVersion: 18`, `sslModeConfigured: "require"`, `transportSecurity: "neon-https-tls"`).
  - `pnpm run db:migrate` (2 execuções consecutivas): **PASS** (`29/29` tabelas criadas, `missingTables: []`, `missingConstraints: []`, idempotência confirmada em `1,0 s`).
  - `pnpm run etl:run -- --source=all --window-months=36`: **PASS** em `1m10s` (`status: "succeeded"`, `published: true`, `stale: false`, `latestReferenceMonth: "2026-12"`, `fipeRaw: 1332`, `fipeConflicts: 0`, `pbevRaw: 1080`, `pbevNormalized: 1016`, `pbevMatchedExact: 3`, `pbevReviewedCandidates: 24`, `curatedLoaded: 29`, `inserted: 1432`, `snapshotsRefreshed: 45`).
  - `pnpm run db:storage-audit`: **PASS** (`totalDatabaseMb: 10.77 MB` — **`1,05%` do limite Neon Free de `1.024 MB`** e `1,40%` do orçamento seguro de `768 MB`, com `1.013,23 MB` livres).
  - `pnpm run test:integration`: **PASS (`3/3` testes ao vivo no Neon em `1,77 s`)** — valida TLS/PG18/29 tabelas, `CHECK (price_cents > 0)`, `UNIQUE NULLS NOT DISTINCT` para zero-km com rollback limpo e cota `<= 768 MB`.
  - `pnpm run lint && pnpm run typecheck && pnpm test && pnpm run build`: **PASS** — `0` erros/warnings, **`23/23` suítes e `103/103` testes aprovados (`0` skipped)**, build Next.js `16.5.1` em `638 ms`.
  - Smoke test de produção (`next start`) contra Neon real: `/api/v1/health` (`databaseConfigured: true`), `/api/v1/catalog` (`databaseState: "ready"`, `74` veículos ativos em `9` montadoras com preços FIPE reais), `/api/v1/vehicles/[id]` (`200 OK`), `/api/v1/market/[id]/history?period=3y` (`200 OK`, série mensal real `2024-01`→`2026-12` para `BYD Dolphin EV GS 0 km`), `/api/v1/market/rankings?metric=top_depreciation&period=1y` (`38/74` avaliados com variações FIPE reais).
- **Status honesto dos gates:**
  - **G6 (armazenamento Neon Free):** **COMPROVADO EM PRODUÇÃO PARA O LOTE ATUAL** (`10,77 MB / 768 MB` seguros).
  - **G7 (idempotência, transações e integridade referencial):** **COMPROVADO NO NEON REAL** (`db:migrate` 2x, `test:integration` 3/3 com `SAVEPOINT`/`ROLLBACK`, rollback real verificado antes da correção de `data_sources`).
  - **G1 (jurídico FIPE):** **PERMANECE BLOQUEADO PARA PUBLICAÇÃO PÚBLICA ABERTA** — manter **Deployment Protection / Vercel Authentication** ativo no projeto da Vercel (uso privado/pessoal) conforme `ADR-0003`.
  - **G4 (cobertura de fichas técnicas):** **EM HOMOLOGAÇÃO PROGRESSIVA** — carga real das 10 famílias ativa (`74` versões no catálogo), porém a taxa de matching automático PBEV (`pbevMatchedExact: 3`, `pbevReviewedCandidates: 24`) e a expansão de catálogo para milhares de versões + fichas técnicas continuam em evolução para a Fase 4 (Comparador).
- **Próximo passo proposto:**
  1. Autorizar commit e push dos 5 ajustes reais de ETL/Neon para `origin/main` (e confirmar `DATABASE_URL` nas Environment Variables da Vercel + Redeploy, com Deployment Protection ligado).
  2. Recarregar `/explorar` e `/mercado` no deploy da Vercel para conferir os **74 veículos reais** e gráficos FIPE ativos.
  3. Autorizar o início da **Fase 4 — Comparador Automotivo (lado a lado, exportação, expansão de matching PBEV/FIPE e auditoria visual/a11y)**.


---

## Checkpoint — Fase 3B (Saneamento do Catálogo, Imagens e Cobertura FIPE)

- **Data / fase / objetivo:** 2026-12-14 / Fase 3B / Auditar e corrigir cobertura de imagens, duplicidade/repetição visual, qualidade de assets (removendo interiores/conceitos/corrida), cobertura de preços FIPE e vínculos `vehicle_versions` ↔ `fipe_current_snapshots` sem refatorações desnecessárias, sem subagentes, sem dados fictícios e sem avançar para a Fase 4.
- **Branch / commit ou diff:** branch `main` sobre `44cca8d` (8 arquivos cirúrgicos alterados + atualização de `docs/PROGRESSO.md`).
- **Causas raiz identificadas na auditoria baseline (Neon + Vercel):**
  1. **Imagens faltando (400/577 versões, 43/60 modelos):** a API MediaWiki da Wikimedia Commons passou a servir thumbnails (`iiurlwidth=960`) em `https://thumb.wikimedia.org/wikipedia/commons/thumb/...`, enquanto `seed-verified-photos.ts` aceitava apenas `https://upload.wikimedia.org/...`, descartando fotos de alta resolução dos modelos modernos e retendo apenas 17 URLs antigas (incluindo 6 inadequadas: painel `armaturenbrett` no Uno, tela `UConnect` no Argo, conceito no Fastback, protótipo no Tiggo 5X, corrida `Motorsport` no HB20 e close de farol no Cronos).
  2. **Repetição excessiva (média 10,41 versões/URL; pico 15×):** o seeder associava 1 única URL a todas as gerações de cada modelo sem variação por geração/versão e sem `ORDER BY` determinístico de prioridade na consulta de catálogo.
  3. **Cobertura FIPE (27 versões sem snapshot):** (a) 24 versões curadas em `matrix-10-families-seed.json` estavam com `fipeCode: null`; (b) 2 duplicatas legadas da Run 1 permaneciam `active` sem vínculo FIPE após o merge; (c) `refreshSnapshotsInsideTx` filtrava apenas `reference_month = '2026-12'`, omitindo `GWM Haval H6 1.5 (Hibrido) 2025` (`096005-5`, último mês FIPE observado `2024-06`); (d) buscas por substring em `fipeX` geraram 4 modelos mal rotulados entre marcas (`Ferrari/Lamborghini/Maserati Strada`, `Hyundai Pulse`).
- **Correções cirúrgicas aplicadas:**
  - `data/curated-specs/matrix-10-families-seed.json`: adicionados 24 códigos FIPE oficiais verificados ao vivo via `fipeX` (mantendo apenas `HB20 Sense Plus 2026` como `null` por não possuir cotação FIPE para 2026).
  - `src/modules/ingestion/infrastructure/drizzle-ingestion-repository.ts`: `refreshSnapshotsInsideTx` atualizado para `DISTINCT ON (fipe_code, is_zero_km, model_year, fuel_code) ORDER BY reference_month DESC` preservando o mês real observado; Stage 4 depreca duplicatas curadas órfãs antigas sem vínculo FIPE quando a versão FIPE equivalente é enriquecida.
  - `src/modules/ingestion/infrastructure/fipex-provider.ts`: adicionada guarda `EXPECTED_BRAND_BY_FAMILY` (impedindo vazamento entre marcas) e busca ampliada para `curatedTargets` com `fipeCode`. Saneados os 4 modelos mal rotulados no Neon (`Ferrari 360`, `Lamborghini Gallardo`, `Maserati GranTurismo`, `Hyundai Creta`, além de `Fiat Pulse` e `Fiat Strada` reais).
  - `scripts/db/seed-verified-photos.ts` + `next.config.ts` + `src/modules/catalog/infrastructure/drizzle-catalog-repository.ts`: suporte verificado a `https://thumb.wikimedia.org/wikipedia/commons/` (CSP `img-src` + `images.remotePatterns`), remoção de `?utm_*`, filtros estritos contra interiores/conceitos/corrida/pré-1995, pool multi-foto de até 6 exteriores distintos por modelo, regra explícita de prioridade de asset principal (`version_id` `priority: 100/90` > `generation_id` `priority: 80/60` > fallback editorial) aplicada em SQL e arquivamento dos assets legados inadequados.
  - `src/components/domain/{vehicle-card,vehicle-detail-workspace}.tsx`: placa editorial Ruby Studio elegante para ausência real de fotografia licenciada e texto explícito `"Sem cotação FIPE"` quando sem preço.
- **Resultados reais antes → depois (Neon Free `sa-east-1`):**
  - **Cobertura de imagens:** `177/577 (30,7%)` → **`584/584 (100,0%)`** versões; `17/60 (28,3%)` → **`60/60 (100,0%)`** modelos; assets diretos por versão `0` → **`465` (`79,6%`)**; fotos inadequadas ativas `6` (`63` versões) → **`0`**.
  - **Duplicidade de imagens:** `17` → **`312`** URLs distintas (`18,4×`); média `10,41` → **`1,87`** versões/URL (`-82%`); pico máximo `15×` → **`5×`** (`0` URLs ≥10×, `0` URLs compartilhadas entre modelos distintos).
  - **Cobertura FIPE:** `550/577 (95,32%)` → **`583/584 (99,83%)`** versões com snapshot FIPE (`27` → **`1`** única pendência real: `Hyundai HB20 Sense Plus 1.0 Kappa 12V Flex Mec. 2026`); versões curadas unificadas com FIPE `17` → **`29`**; registros em `fipe_prices` `16.086` → **`17.051`**.
  - **Armazenamento Neon Free (Gate G6):** **`17,79 MB`** (`1,74%` de `1.024 MB`, **`1.006,21 MB`** livres).
- **Validação local:** `pnpm run lint` (0 erros), `pnpm run typecheck` (0 erros), `pnpm test` (**`25/25` arquivos, `121/121` testes PASS**, incluindo `3/3` testes ao vivo no Neon), `pnpm run build` (PASS), `pnpm audit --audit-level=moderate` (`0` vulnerabilidades).
- **Pendências explícitas (não ocultadas):**
  1. `Hyundai HB20 Sense Plus 1.0 Kappa 12V Flex Mec. (2026)`: sem cotação FIPE para ano-modelo `2026` (`015234-0` só existe para `2024`, `2025` e `0 km` na FIPE).
  2. `GWM Haval H6 1.5 (Hibrido) (2025)` (`096005-5`): última referência FIPE observada em `2024-06` (exibida honestamente com mês `2024-06`).
  3. **G1 (jurídico FIPE):** publicação aberta da FIPE continua sob bloqueio do ADR-0003; manter proteção de acesso no deploy da Vercel até resolução jurídica.
  4. **Fase 4 (Comparador avançado / expansão para milhares de versões):** aguarda aprovação explícita do usuário.
- **Execução e validação em produção na Vercel (`https://rpm-sigma-lime.vercel.app/` · branch Neon `6c099a60` · commit `0b90cb7`, CI `#49298117423` SUCCESS):**
  - Após o usuário escolher a **Opção B** (alinhando `.env.local` à branch Neon de produção `6c099a60`, `PostgreSQL 18.7`, `29` tabelas), foram executados diretamente nessa branch o ETL direcionado (`strada,pulse`), o saneamento transacional dos 4 modelos mal rotulados, o arquivamento dos 78 assets legados e o seed multi-foto verificado (`--max-photos=6`, `60/60` modelos, `100%` idempotente).
  - **Métricas finais comprovadas na branch de produção (`6c099a60`):**
    - Imagens: `177/577 (30,7%)` → **`584/584 (100,0%)`** versões; `17/60 (28,3%)` → **`60/60 (100,0%)`** modelos; assets diretos por `version_id` `0` → **`468/584 (80,1%)`**; fotos inadequadas ativas `6` (`63` versões) → **`0`**.
    - Duplicidade: `17` → **`316`** URLs distintas (`18,6×`); média `10,41` → **`1,85`** versões/URL (`-82,2%`); pico máximo `15×` → **`4×`** (`0` URLs ≥5×, `0` compartilhadas entre modelos distintos).
    - Cobertura FIPE: `550/577 (95,32%)` → **`583/584 (99,83%)`** versões com snapshot (`1` única pendência real: `HB20 Sense Plus 2026`); curadas unificadas `17` → **`29`**; `fipe_prices` `16.086` → **`17.051`**; armazenamento Neon Free **`17,37 MB` (`1,70%` de `1.024 MB`, `1.006,63 MB` livres)**.
  - **Validação ao vivo (API + navegador real Chrome headless CDP em `https://rpm-sigma-lime.vercel.app/`):**
    - `pnpm run test:integration` contra `6c099a60`: **3/3 PASS (`1,88 s`)**.
    - `/api/v1/health`: `endpointFingerprint: "6c099a60"`, `activeVersionsCount: 584`, `withFipeCount: 583`, `withPbevCount: 52`, `withCuratedSpecsCount: 30`, `latestReferenceMonth: "2026-12"`, `diagnosticCode: "ok"`.
    - `/api/v1/catalog?limit=24`: `24/24` com foto (`11` distintas) e `24/24` com FIPE; `?q=corolla+2025`: `6/6` com foto (`5` distintas) e `6/6` FIPE; `?q=fiat+strada`: `18/18` apenas `Fiat` (`6` distintas) e `18/18` FIPE; `/api/v1/market/rankings`: `512/584 (87,67%)` avaliados (`2025-12` → `2026-12`); `/api/v1/market/[id]/history?period=3y`: `28` pontos mensais reais.
    - Chrome headless real: `/` (`7/7` `<img>` carregadas, `0` quebradas, `9` preços `R$`), `/explorar` (`27/27` `<img>` carregadas, `0` quebradas, `13` fontes distintas, `24` preços `R$`), `/explorar?q=corolla+2025` (`9/9` `<img>`, `7` distintas, `6` preços `R$`), `/explorar/[id]` (`4/4` `<img>`, preço FIPE e ficha completos), `/mercado` (`30` valores `R$`) e `/comparar`, todos com **`0` erros de console, `0` falhas de CSP e `0` imagens quebradas**.

---

## Checkpoint — Reorganização Inteligente do Catálogo Automotivo (Pós-Fase 3B)

- **Data / escopo / modo:** 2026-12-14 / Reorganização, curadoria de consulta e seletores dinâmicos no Explorar, Ficha Técnica, Comparador, Mercado e Pesquisa Global (`0` subagentes; nenhum registro excluído do banco; sem avanço para a Fase 4).
- **Arquitetura de curadoria implementada (camada de consulta e apresentação):**
  - `src/modules/catalog/domain/catalog-grouper.ts`: motor puro e determinístico que agrupa os `584` registros ativos por `(fabricante, modelo, submodelo, geração/era, versão comercial)` sem criar cards separados apenas por ano-modelo, mantendo todas as combinações reais dentro de `variants[]`, aplicando teto curado de até `3` (`2–4`) versões relevantes por família na visão padrão (`view=curated`) e intercalando famílias na ordenação padrão `sort=relevance` (pontuação 100% factual: FIPE verificada, fotografia verificada, cobertura técnica e recência — sem métricas fictícias de popularidade).
  - `src/shared/api-contracts.ts`, `src/modules/catalog/domain/catalog-contracts.ts`, `src/modules/catalog/application/catalog-service.ts`, `src/modules/catalog/infrastructure/drizzle-catalog-repository.ts`: extensão aditiva e retrocompatível de `GET /api/v1/catalog` (`view=curated|all_groups|raw`, `sort=relevance`, `model`, `variants[]`, `familyHiddenGroups`, `totalRawVersions`) e `GET /api/v1/vehicles/[id]` (`siblingVariants[]` e `relatedTrims[]`).
  - `src/components/domain/vehicle-card.tsx` e `src/components/domain/explore-workspace.tsx`: seletores inline de **Ano-modelo**, **Câmbio (Manual / Automático)** e **Motorização** (somente quando existirem ≥2 opções reais), atualizando dinamicamente FIPE (sempre da variante exata, nunca herdando preço de outro ano/versão), foto, cobertura, PBEV e links; botão discreto **"Ver todas as versões"** global (`view=raw`) e por modelo (`+N`).
  - `src/components/domain/vehicle-detail-workspace.tsx`, `src/components/domain/home-workspace.tsx`, `src/components/domain/compare-header.tsx`, `src/components/domain/compare-workspace.tsx`, `src/components/domain/market-workspace.tsx`, `src/components/layout/app-shell.tsx`: barra **"Configurar versão"** na ficha técnica, seletor inline por slot no Comparador, seletor de série principal no Mercado (atualizando ECharts), destaques curados na Home e busca global (`⌘K`) agrupada.
  - **Saneamento pontual de precisão fotográfica na branch Neon `6c099a60`:** substituídas fotos de submodelos/gerações trocadas em `BYD Dolphin Mini` (fotos reais de `BYD Seagull`), `BYD Song Pro` (fotos reais de `BYD Song Pro DM-i`, removendo `BYD Seal 6`), `Chevrolet Onix Hatch` (fotos de Hatch), `Honda Civic G6/G10` e adicionado filtro `autocross|karting|grand_prix|exhibición` em `scripts/db/seed-verified-photos.ts`.
- **Evidências de validação (build local + Neon `6c099a60`):**
  - `pnpm run lint`: **PASS** (`0` erros, `0` warnings).
  - `pnpm run typecheck`: **PASS** (`0` erros).
  - `pnpm test`: **PASS (`26/26` arquivos, `124/124` testes)** — inclui `tests/unit/catalog-grouper.test.ts`, novos testes de seleção dinâmica em `tests/ui/explore-workspace.test.tsx` e `3/3` testes de integração ao vivo no Neon.
  - `pnpm run build`: **PASS** (`Next.js 16.5.1`).
  - **E2E local (`next start` + Chrome headless contra Neon `6c099a60`):** `584/584` registros preservados (`view=raw: 584`), `153` cards curados (`170` grupos comerciais, `12/12` modelos distintos na página 1); redução comprovada nos 8 modelos-chave (`Dolphin 13→4`, `Song Plus 12→3`, `Onix 14→3`, `Prisma 12→4`, `Civic 12→6` em 4 gerações, `Corolla 19→6`, `Gol 9→4`, `HB20 7→5`); troca interativa no card do Onix (`R$ 83.192,00` → `Automático R$ 86.670,00` → `2025 R$ 81.061,00`) e na ficha `/explorar/[id]` com `0` erros de console.
- **Próximo passo:** aguardar autorização do usuário para `git commit` e `git push` para `origin/main` (publicação na Vercel) e execução da validação final no ambiente de produção (`https://rpm-sigma-lime.vercel.app/`).

---

## Checkpoint — Expansão e Saneamento do Acervo Fotográfico (Pós-Fase 3B / Catálogo Agrupado)

- **Data / escopo / modo:** 2026-12-14 / Script reutilizável de importação fotográfica em lote multi-fonte (CarImages Rights HuggingFace + CarImages.org + Wikimedia Commons + TrustCar CarAPI + Openverse) com validação visual/licença, SHA-256 + dHash perceptual 64 bits, otimização WebP e persistência transacional na branch Neon de produção (`6c099a60`), preservando integralmente a Fase 3B (`584` versões, `583` com FIPE, `0` subagentes, `R$ 0`, sem avançar para a Fase 4).
- **Arquivos criados/atualizados:** `scripts/media/photo-matcher.ts`, `scripts/media/import-vehicle-photos.ts`, `tests/unit/photo-matcher.test.ts`, `package.json` (`media:import-photos`).
- **Execução em 2 etapas na branch de produção Neon (`6c099a60`):**
  1. **Simulação (`--dry-run`):** `362` válidas preservadas, `222` sinalizadas, `211` validadas, `0` escrita em banco.
  2. **Aplicação (`--apply`):** **`212`** novos vínculos validados gravados em transação (`124` `carimages_hf`, `75` `wikimedia_commons`, `13` `openverse`; `carapi.trustcar.info` indisponível por `ENOTFOUND`), **`202`** imagens otimizadas em WebP (`114.893 KB` → `19.830 KB`, `-82,7%`), `495` assets de versão isolados (`generation_id = NULL`), armazenamento Neon Free **`17,95 MB`** (`1,75%`).
- **Métricas antes → depois (Neon `6c099a60`):**
  - Cobertura: `584/584` (com `60` URLs cruzando gerações) → **`574/584` (`98,29%`)** 100% compatíveis com a geração + **`10`** versões antigas sem foto compatível limpas honestamente (`Ford Ka 2010–2013`, `Chevrolet Montana 2004/2010`, `Chevrolet S10 Blazer 2000–2002`).
  - Duplicidades/variedade: `325` → **`428`** URLs distintas (`+31,7%`); média `1,80` → **`1,34`** usos/URL (`-25,6%`); URLs cruzando gerações (≥6 anos) `60` → **`0`** (`-100%`); cross-model `0`; URLs ≥5× `0`; máximo `4×`.
- **Qualidade:** `pnpm run lint` (`0` erros), `pnpm run typecheck` (`0` erros), `pnpm test` (**`27/27` suítes, `128/128` testes PASS**); verificado ao vivo na API de produção `https://rpm-sigma-lime.vercel.app/`.

---

## Checkpoint — Fase 4 (Comparador Automotivo Completo + Conectividade Simuladores ↔ Catálogo Real)

- **Data / fase / objetivo:** 2026-12-14 / Fase 4 (autorizada pelo usuário; encerramento dos trabalhos do dia após conclusão) / Integrar o `ComparisonEngine` na camada HTTP (`GET` e `POST /api/v1/compare`), evoluir a UI do `/comparar` (indicadores derivados, incompatibilidade metodológica, link compartilhável, exportação CSV/Markdown com defesa OWASP e presets dinâmicos reais) e conectar `/simuladores` e `/explorar/[id]` ao catálogo real com premissas editáveis.
- **Branch / estado do banco:** branch `main` (aguardando autorização de `git commit` e `git push`); banco Neon Free de produção (`6c099a60`) mantido estritamente **somente leitura** durante toda a Fase 4 (todo o saneamento da Fase 3B, agrupamento inteligente e acervo fotográfico permanecem intactos).
- **Especialistas acionados:** **NEXUS** (backend `ComparisonService` + `GET`/`POST /api/v1/compare`), **AURA** (UI `/comparar`, `/explorar/[id]` e `/simuladores`) e **SENTINEL** (gate independente de segurança, privacidade, integridade factual e WCAG 2.2 AA).
- **Arquivos criados/alterados e justificativa:**
  - `src/shared/api-contracts.ts`: extensão aditiva e retrocompatível (`ComparePostRequest`, `CompareVehicleColumnData.specificPowerCvPerLiter`/`specificTorqueNmPerLiter`, `CompareVehiclesResponse.data.engineAnalysis`).
  - `src/modules/comparison/application/comparison-service.ts`, `src/modules/comparison/index.ts`, `src/app/api/v1/compare/route.ts`: serviço somente leitura `ComparisonService` acoplado ao `ComparisonEngine` (`compareVehicleVersions`), expondo `GET` (retrocompatível, `onlyDifferences`, cache CDN quando `ready`) e `POST /api/v1/compare` (validação estrita `z.strictObject`, cap de `8 KB` com HTTP `413`, `Content-Type: application/json` `415`, `Cache-Control: no-store`, zero persistência implícita, 5xx sanitizado e `globalWinner: null`).
  - `src/components/domain/compare-export.ts`: exportadores puros **CSV** (UTF-8 BOM + neutralização OWASP de formula injection `=`, `+`, `-`, `@`, `\t`, `\r` antes do escape RFC-4180 + `try/finally` em `revokeObjectURL`) e **Markdown** (identidade canônica, FIPE, mês de referência, indicadores derivados, `Desconhecido ≠ Ausente` e disclaimer não comercial).
  - `src/components/domain/spec-table.tsx`, `src/components/domain/compare-workspace.tsx`: exibição dos indicadores derivados (`kg/cv`, `cv/L`, `Nm/L`, `R$/cv`) com deltas factuais (`deltaNote`), selo acessível `"Metodologia incompatível"` (ícone + texto + justificativa), faixa **Resumo de comparabilidade**, ações **Copiar link**, **Exportar CSV** e **Exportar Markdown**, link contextual `/simuladores?v=...` e até 3 presets dinâmicos no estado vazio resolvidos ao vivo via `/api/v1/catalog` (sem IDs fictícios).
  - `src/components/domain/vehicle-detail-workspace.tsx`, `src/app/simuladores/page.tsx`, `src/components/simulators/simulators-workbench.tsx`: CTA `"Simular custos"` na ficha técnica; substituição do selo obsoleto `"Motores ativos · Fase 2"` por `"Motores auditados · Base real"`; suporte a `/simuladores?v=<vehicleId>` validado via `VehicleIdParamSchema` e barra **"Carregar premissas de um veículo real"** (picker sob demanda via `/api/v1/catalog` sem requisições no mount quando `v` não é informado) pré-preenchendo FIPE e consumo PBEV compatível de forma 100% editável, com limpeza segura na troca de veículos para impedir contaminação entre modelos ou unidades (`km/le` vs `km/l` vs `kWh/100km`).
  - `tests/api/compare-route.test.ts`, `tests/ui/compare-workspace.test.tsx`, `tests/ui/simulators-workbench.test.tsx`: cobertura completa de API, segurança (`__proto__`, `413`, `415`, SQLi, 5xx sanitizado), incompatibilidade metodológica, exportação segura e pré-preenchimento/troca de veículos nos simuladores.
- **Gate independente SENTINEL:** veredito **`READY`** (`0` CRITICAL, `0` HIGH). Os `2` achados **MEDIUM** (possível herança de FIPE/PBEV ao trocar de veículo e validação `.`/`..` em `/simuladores?v=`) e `2` **LOW** (hierarquia WAI-ARIA `listbox` no picker e rejeição explícita de `__proto__`/`constructor`/`prototype` em `GET /api/v1/compare`) reportados pelo auditor foram integralmente corrigidos e cobertos por testes de regressão.
- **Comandos executados e resultados reais:**
  - `pnpm run lint` (`eslint .`): **PASS** (`0` erros, `0` warnings).
  - `pnpm run typecheck` (`tsc --noEmit`): **PASS** (`0` erros).
  - `pnpm test` (`vitest run`): **PASS** (**`28/28` arquivos, `144/144` testes** — inclui `9/9` em `compare-route.test.ts`, `7/7` em `compare-workspace.test.tsx`, `8/8` em `simulators-workbench.test.tsx` e `3/3` testes de integração ao vivo no Neon Free `6c099a60`).
  - `pnpm run build` (`next build` Next.js `16.5.1` Turbopack): **PASS** (`16/16` rotas compiladas, `/simuladores` renderizado sob demanda para `?v=`).
- **Cotas e orçamento:** custo operacional mantido em **`R$ 0`**; armazenamento Neon Free preservado (`17,95 MB`, `1,75%` da cota de `1.024 MB`); zero novas dependências instaladas.
- **Pendências / bloqueios não resolvidos nesta fase:** nenhum para a Fase 4; `G1` segue sob enquadramento privado/pessoal (`ADR-0003`) para publicação pública de dados FIPE.
- **Próximo passo proposto:** aguardar autorização do usuário para `git commit` e `git push` para `origin/main` (publicação na Vercel); **Fase 5 (Autenticação, Conta e Garagem 3D Nível 3)** reservada para a continuidade ao decorrer da semana, mediante autorização.

---

## Checkpoint — Fase 5 (Autenticação, Conta, Garagem Pessoal, LGPD e Ruby Studio 3D Nível 3 / Gate G8)

- **Data / fase / objetivo:** 2026-12-16 / Fase 5 (autorizada pelo usuário) / Entregar autenticação pessoal opcional (E-mail/Senha `scrypt` + sessões opacas SHA-256 + Google OAuth 2.0 PKCE opcional), favoritos sincronizados, Garagem Pessoal completa com isolamento por usuário, controles LGPD (exportação JSON + exclusão permanente) e palco WebGL 2 **Ruby Studio 3D Nível 3** homologado no **Gate G8** com fallback fotográfico honesto.
- **Branch / estado do banco:** branch `main` (aguardando autorização de `git commit` e `git push`); zero migrations destrutivas executadas no Neon Free de produção (`6c099a60`) — reutilizadas integralmente as 11 tabelas pessoais já criadas na Migration `0000`, preservando `100%` dos dados do catálogo/FIPE/fotos.
- **Especialistas acionados:** **NEXUS** (módulos `identity` e `garage` + 19 rotas HTTP `/api/v1/auth/*` e `/api/v1/me/*` + testes IDOR/CSRF/LGPD), **AURA** (motor 3D `src/engine3d/`, `AuthProvider`, `AuthDialog`, `AppShell` com Conta/Favoritos/LGPD, `GarageStageFrame` e `GarageWorkspace`) e **SENTINEL** (gate independente inicial `BLOCKED` → correções de `F-01`–`F-08` → revalidação focada por delta **`READY`**).
- **Dependências & Gate G8 (3D licenciado):**
  - Pacotes MIT compatíveis com React `19.3.1`: `three@0.187.0`, `@react-three/fiber@9.8.2`, `@react-three/drei@10.7.9`, `@types/three@0.187.0` (`pnpm audit --audit-level=moderate`: **`0` vulnerabilidades**).
  - Ativos estáticos verificados em `public/assets/3d/` (`0` bytes no PostgreSQL):
    - `models/fiat-uno-2001-bma.glb`: **Fiat Uno 2001** (Sketchfab `cf685e42e7b54f348f6d5c145f1175dc` via `allenai/objaverse`, autor **B.M.A**, licença **CC BY 4.0**, `9.511.980` bytes / `9,07 MB`, `110.209` triângulos, `32` meshes, SHA-256 `ce107402...`, correspondência `generation_representative` estrita à 1ª geração Tipo 146 / Mille).
    - `hdri/studio_small_09_1k.hdr`: **Poly Haven Studio Small 09 (1K)** (**CC0 1.0**, `1.615.248` bytes / `1,54 MB`, MD5/SHA-256 verificados).
  - Documentação criada: `docs/evidence/G8-3d-homologation.md` e `docs/adr/ADR-0004-auth-personal-garage-and-g8-3d.md`.
- **Hardening de segurança validado no Gate SENTINEL (`READY`):**
  - `F-01` (HIGH): fail closed (`409 CONFLICT`) contra Pre-Account Takeover no `upsertGoogleUser`.
  - `F-02` (HIGH): leitura de IP de borda/último hop de `X-Forwarded-For` (`at(-1)`), throttle por e-mail normalizado no login e `SlidingWindowRateLimiter` limitado a `maxKeys = 5.000` com eviction `O(1)`.
  - `F-03` (MEDIUM): `assertSameOriginMutation` fail-closed (`403`) sem `Origin`/`Referer`/`X-Requested-With: RPM`, bloqueio de `Sec-Fetch-Site !== 'same-origin'`, `https:` obrigatório em produção e ignora `X-Forwarded-Host` quando `NEXT_PUBLIC_APP_URL` estiver definida.
  - `F-04`/`F-05` (MEDIUM/LOW): rate limit (`oauth`) nos endpoints Google OAuth, limpeza oportunista de `verification_tokens` expirados e exigência de `NEXT_PUBLIC_APP_URL` em produção.
  - `F-06`/`F-08`/`F-09d` (LOW/INFO): limpeza imediata do cache local (`['favorites']`/`['garage']`) ao excluir conta, cálculo cronológico flex reiniciando âncora na troca de combustível e validação de prefixo `/assets/3d/` em `RubyStudioCanvas`.
- **Comandos executados e resultados reais:**
  - `pnpm audit --audit-level=moderate`: **PASS** (`No known vulnerabilities found`).
  - `pnpm run lint` (`eslint .`): **PASS** (`0` erros, `0` warnings).
  - `pnpm run typecheck` (`tsc --noEmit`): **PASS** (`0` erros).
  - `pnpm test` (`vitest run`): **PASS** (**`31/31` arquivos, `175/175` testes** — inclui `15/15` em `password-and-garage.test.ts`, `11/11` em `auth-garage-routes.test.ts`, `5/5` em `garage-workspace.test.tsx`, `5/5` em `app-shell.test.tsx` e `3/3` integração ao vivo no Neon Free `6c099a60`).
  - `pnpm run build` (`next build` Next.js `16.5.1` Turbopack): **PASS** (`35` rotas compiladas).
  - **Chrome Headless real (`next start` local, Gate G8):** `/` (`0` reqs 3D/GLB/HDRI em `63` reqs), `/garagem` pré-clique (`0` reqs GLB/HDRI), Desktop `1440×900` e Mobile `390×844` após clique em *Inspecionar palco 3D*: **`60 FPS`** (`16,66 ms/frame`), **`0` erros de console**, **`0` violações de CSP**, screenshots revisados visualmente.
- **Cotas e orçamento:** custo operacional **`R$ 0`**; armazenamento Neon Free inalterado (`17,95 MB`, `1,75%`).
- **Próximo passo proposto:** aguardar autorização do usuário para `git commit` e `git push` para `origin/main` (publicação na Vercel); após deploy, seguir para a **Fase 6 (Hardening Final, Performance/WCAG/E2E e Release Readiness)** mediante autorização.

---

## Checkpoint — Fase 6 (Hardening Final, Validação E2E/WCAG/Web Vitals e Release Readiness v1)

- **Data / fase / objetivo:** 2026-12-16 / Fase 6 (autorizada pelo usuário — encerramento do roadmap v1) / Fechar todos os itens residuais do gate da Fase 5 (`F-07`, `F-09c`, `F-09d`), otimizar cache imutável FinOps para ativos 3D, blindar indexação pública sob `ADR-0003`, executar auditoria ponta a ponta real (E2E, WCAG 2.2 AA e Core Web Vitals) em Desktop/Mobile + produção Vercel, e aprovar os gates independentes **SENTINEL** e **ORBIT** para **Release Readiness**.
- **Especialistas acionados:** **SENTINEL** (Gate Final de Segurança e Privacidade — veredito **`READY`**, `0` críticos, `0` altos, `0` médios, `0` baixos) e **ORBIT** (Auditoria Operacional, FinOps `R$ 0`, CI/CD e Runbook de Rollback em `docs/RELEASE-READINESS.md` — veredito **`READY` para uso privado/pessoal sob Gate G1**).
- **Arquivos criados/alterados e justificativa:**
  - `src/infrastructure/db/env.ts` (`F-09c`): `sanitizeErrorMessage` estendida para mascarar também `Bearer\s+\S+`, `scrypt\$[^\s"'`]+`, `code_verifier=` e `refresh_token=`.
  - `src/modules/garage/application/garage-service.ts`, `src/modules/garage/index.ts` (`F-07`): soft quotas por conta (`GARAGE_ACCOUNT_QUOTAS`: `50` veículos, `500` favoritos, `5.000` lançamentos por coleção/veículo, HTTP `409 CONFLICT` na criação preservando re-favorito idempotente e `PATCH` no limite).
  - `next.config.ts` e `src/app/robots.ts`: `Cache-Control: public, max-age=31536000, immutable` estritamente em `/assets/3d/(models|hdri)/:path*` (FinOps + `docs/05-GARAGEM-3D.md`) e bloqueio duplo de indexação (`Disallow: /` + `X-Robots-Tag: noindex, nofollow`) em conformidade com o `ADR-0003` (Gate G1).
  - `src/app/garagem/page.tsx` e `src/components/domain/garage-workspace.tsx` (`F-09d`): feedback acessível e dispensável para `?auth_error=oauth_cancelled` com allowlist exata (zero reflexão de query string).
  - `.github/workflows/ci.yml`: permissão explícita de privilégio mínimo (`permissions: contents: read`).
  - `tests/domain/password-and-garage.test.ts` e `tests/api/auth-garage-routes.test.ts`: testes de regressão para mascaramento `F-09c` e quotas `F-07`.
  - `docs/RELEASE-READINESS.md`: checklist completo de release, matriz de variáveis de ambiente (Local/Preview/Produção), FinOps (`Vercel Hobby + Neon Free`, `R$ 0`), smoke tests pós-deploy e runbooks de incidentes/rollback.
- **Comandos executados e evidências reais:**
  - `pnpm audit --audit-level=moderate`: **PASS** (`0` vulnerabilidades).
  - `pnpm run lint` (`eslint .`): **PASS** (`0` erros, `0` warnings).
  - `pnpm run typecheck` (`tsc --noEmit`): **PASS** (`0` erros).
  - `pnpm test` (`vitest run`): **PASS** (**`31/31` arquivos, `177/177` testes**, incluindo `3/3` integração ao vivo no Neon Free `6c099a60`).
  - `pnpm run build` (`Next.js 16.5.1` Turbopack): **PASS** (`36` rotas, incluindo `/robots.txt`).
  - **Auditoria Chrome Headless real (build local Desktop `1440×900` + Mobile `390×844` e produção Vercel `https://rpm-sigma-lime.vercel.app/`):**
    - Todas as 7 rotas core (`/`, `/explorar`, `/explorar/[id]`, `/comparar`, `/mercado`, `/simuladores`, `/garagem`): **`0` erros estruturais WCAG 2.2 AA**, **`0 px` overflow horizontal**, **`0` erros de console/CSP**, **`0` requisições 3D fora de `/garagem`**, **LCP `64–2.056 ms`** (abaixo da meta `<= 2.500 ms`), cabeçalhos confirmados (`robots.txt` `200`, `X-Robots-Tag: noindex, nofollow`, `immutable` em `.glb`/`.hdr`).
    - **Nuance CLS registrada com transparência:** CLS `0,0000–0,052` na maioria das rotas; hidratação assíncrona em `/comparar?v=...` (`0,39`), `/simuladores?v=...` (`0,16`) e `/` em prod (`0,89`) documentada em `docs/RELEASE-READINESS.md` como melhoria pós-v1.
- **Cotas e orçamento:** custo operacional **`R$ 0`**; armazenamento Neon Free inalterado (`17,95 MB` / `1,75%` de `1.024 MB`, `750,05 MB` abaixo do teto seguro de `768 MB`).
- **Ação operacional recomendada na Vercel:** confirmar `NEXT_PUBLIC_APP_URL=https://rpm-sigma-lime.vercel.app` no escopo `Production` e manter **Deployment Protection** ativo enquanto o Gate G1 permanecer em uso pessoal/privado.
- **Próximo passo proposto:** aguardar autorização do usuário para `git commit` e `git push` da **Fase 6** para `origin/main` (fechamento oficial do release v1 na Vercel).

---

## Checkpoint — Fase 7 (Pós-v1: Zero-CLS SSR, Favoritos, Comparações/Simulações Salvas e Expansão 3D Gate G8 Multi-Modelo)

- **Data / fase / objetivo:** 2026-12-16 / Fase 7 (escopo selecionado pelo usuário) / Eliminar saltos de layout (CLS `<= 0,10` em todas as rotas via hidratação SSR), habilitar botão **Favoritar (❤️)** sincronizado em cards e ficha técnica, persistir **Comparações Salvas** e **Simulações Salvas** na conta com cobertura LGPD completa, e expandir o **Gate G8 (Ruby Studio 3D)** de `1` para **`4` modelos reais CC BY 4.0** homologados.
- **Especialistas acionados:** **NEXUS** (APIs autenticadas `/api/v1/me/comparisons` e `/api/v1/me/simulations`, quotas `100`/`200`, exportação LGPD completa e testes IDOR/CSRF/3D), **AURA** (hidratação SSR zero-CLS em `/`, `/comparar`, `/simuladores`, Favoritos sincronizados, UI de Comparações/Simulações salvas e Showroom Gate G8 multi-modelo) e **SENTINEL** (gate independente **`READY`** — `0` críticos, `0` altos, `0` médios; ajuste preventivo `P7-01` [LOW] + `P7-02` [INFO] incorporados imediatamente).
- **Novos modelos 3D CC BY 4.0 homologados (`public/assets/3d/manifest.json`, `0` bytes no PostgreSQL):**
  - `honda-civic-eg6-rifdanzz.glb` (**Honda Civic 5ª Geração EG6**, `rifdanzz`, CC BY 4.0, `1,60 MB`, `21.594` tri, SHA-256 `0bf94a7d...`).
  - `peugeot-208-muha692.glb` (**Peugeot 208 2ª Geração CMP**, `muha692`, CC BY 4.0, `1,46 MB`, `20.522` tri, SHA-256 `03d74d75...`).
  - `lamborghini-gallardo-alieeen.glb` (**Lamborghini Gallardo 1ª Geração**, `ALIEEEN`, CC BY 4.0, `6,36 MB`, `82.146` tri, `26` materiais PBR, SHA-256 `8f249dff...`).
  - Mantido o **Fiat Uno 2001** (`B.M.A`, CC BY 4.0, `9,07 MB`) + HDRI **Poly Haven `studio_small_09_1k.hdr`** (CC0 1.0, `1,54 MB`). Rejeitados `1995 Honda Civic DX` (game-ripped / 1 material) e `Toyota Hilux` (`328` draw calls).
- **Principais arquivos criados/alterados:**
  - Backend: `src/shared/api-contracts.ts`, `src/modules/garage/{domain/garage-contracts.ts,infrastructure/drizzle-garage-repository.ts,application/garage-service.ts,index.ts}`, `src/app/api/v1/me/comparisons/{route.ts,[id]/route.ts}`, `src/app/api/v1/me/simulations/{route.ts,[id]/route.ts}`.
  - Frontend & 3D: `src/app/{page.tsx,comparar/page.tsx,simuladores/page.tsx}`, `src/components/providers/auth-provider.tsx`, `src/components/domain/{home-workspace.tsx,compare-workspace.tsx,vehicle-card.tsx,vehicle-detail-workspace.tsx,garage-stage-frame.tsx,garage-workspace.tsx}`, `src/components/simulators/simulators-workbench.tsx`, `src/engine3d/asset-manifest.ts`, `public/assets/3d/manifest.json`.
  - Testes & Docs: `tests/api/auth-garage-routes.test.ts`, `tests/domain/password-and-garage.test.ts`, `tests/ui/{home-workspace.test.tsx,compare-workspace.test.tsx,simulators-workbench.test.tsx,garage-workspace.test.tsx}`, `docs/evidence/G8-3d-homologation.md`.
- **Evidências reais medidas (local prod build + Chrome Headless):**
  - `pnpm audit --audit-level=moderate`: **PASS** (`0` vulnerabilidades).
  - `pnpm run lint` (`eslint .`): **PASS** (`0` erros, `0` warnings).
  - `pnpm run typecheck` (`tsc --noEmit`): **PASS** (`0` erros).
  - `pnpm test` (`vitest run`): **PASS** (**`31/31` arquivos, `188/188` testes**, incluindo `3/3` integração ao vivo no Neon Free `6c099a60`).
  - `pnpm run build` (`Next.js 16.5.1` Turbopack): **PASS** (`40` rotas compiladas).
  - **Core Web Vitals & 3D Chrome Headless:**
    - **CLS:** **`0,0000`** em `/`, `/explorar/[id]`, `/comparar?v=...`, `/mercado`, `/simuladores?v=...` e `/garagem` (Desktop e Mobile) e `0,0008` em `/explorar` (queda de `0,89`/`0,39`/`0,16` para `0,0000`, `100%` dentro da meta `<= 0,10`!).
    - **LCP:** `56–548 ms`; **overflow horizontal:** `0 px`; **erros console/CSP:** `0`; **botões Favoritar:** `24` em `/explorar` + `1` em `/explorar/[id]`.
    - **Novos modelos 3D:** `Honda Civic EG6`, `Peugeot 208` e `Lamborghini Gallardo` renderizados a **`60 FPS`** (`0` erros, `Showroom Gate G8 (4)` acoplado abaixo do canvas sem obstrução visual).
- **Orçamento / cota:** **`R$ 0`**; Neon Free inalterado (`17,95 MB`, `1,75%`).
- **Próximo passo proposto:** aguardar autorização do usuário para `git commit` e `git push` da **Fase 7** para `origin/main` (publicando na Vercel).


---

## Checkpoint — Fase 8 (Visual Excellence, Automotive Precision & Premium Experience)

- **Data / fase / objetivo:** 2026-12-18 / Fase 8 (`VISUAL EXCELLENCE, AUTOMOTIVE PRECISION & PREMIUM EXPERIENCE`) / Resolver 100% dos bloqueios críticos **P0** (`P0.1–P0.5`) e executar todas as melhorias **P1** (Seções 7–22) elevando o RPM à direção artística autoral **Automotive Precision** nas 6 áreas, primitivas UI, responsividade (`320–1920 px`), microinterações e Ruby Studio 3D, preservando contratos de API/BD, `188+` testes e orçamento **`R$ 0`**.
- **Especialistas acionados:** **AURA** em 3 waves coordenadas (Wave 1: fundação do design system, `ButtonLink` e `AppShell`; Wave 2 em paralelo: Início editorial, Explorar e Fichas Técnicas; Wave 3 em paralelo: Comparador, Mercado FIPE, Simuladores e Ruby Studio 3D) e **SENTINEL** (gate independente final de acessibilidade WCAG 2.2 AA, segurança e regressão — apontou 1 bloqueio `H1` + `M1`/`M2`/`L2`, todos corrigidos e revalidados para veredito final **`READY`**).
- **Resolução dos P0 e consolidação quantitativa (Antes → Depois em `src/components/**` + `src/app/**`):**
  - **P0.1 (Home editorial automotiva):** hero `.rpm-studio-hero` assimétrico com fotografia real licenciada em iluminação de estúdio, **Comparador Rápido** protagonista, personalização honesta para usuários autenticados, Radar FIPE/Destaques em superfícies abertas e cobertura da base reposicionada como faixa secundária de transparência.
  - **P0.2 (Design system centralizado):** cores hex literais em classes Tailwind/JSX reduzidas de **`1.400` → `0`** (`-100%`), migradas para tokens semânticos `rpm-*` em `src/app/globals.css` (`@theme inline` + `@layer components`).
  - **P0.3 (Cards com progressive disclosure):** `VehicleCard` limpo em 6 níveis + barra de descoberta compacta em `/explorar` com filtros avançados colapsáveis por padrão.
  - **P0.4 (Legibilidade e ergonomia mobile):** micro-textos `< 11 px` reduzidos de **`103` → `0`**; controles interativos `< 32 px` reduzidos de **`23` → `0`**; alvos mobile `44–48 px`, `viewportFit: 'cover'`, `.rpm-safe-bottom`, trilho tablet compacto `76 px` com `Tooltip` Radix e dock mobile sem truncamento (`Início · Explorar · Comparar · Mercado · Simulador · Garagem`).
  - **P0.5 (Controles semânticos):** criação de `buttonVariants` + `ButtonLink` em `src/components/ui/button.tsx`; `<Link><Button>` aninhados reduzidos de **`28` → `0`** (`0` no DOM real).
- **Principais arquivos criados/alterados:**
  - `src/app/{globals.css,layout.tsx,not-found.tsx}`, 9 primitivas em `src/components/ui/`, 4 componentes em `src/components/layout/`, 16 componentes em `src/components/domain/`, `src/components/market/{fipe-echarts-chart,market-echarts-lazy}.tsx`, `src/components/simulators/simulators-workbench.tsx`, `src/engine3d/ruby-studio-canvas.tsx`.
  - Testes & auditoria: `tests/ui/phase8-accessibility.test.tsx` *(6 novos testes de regressão P0/WCAG 2.2 AA)*, `tests/ui/domain-components.test.tsx` e `docs/VISUAL-EXCELLENCE-AUDIT.md`.
  - **Zero alterações** em `src/app/api/**`, `src/modules/**`, `src/shared/**`, `migrations/**`, `next.config.ts`, `src/app/robots.ts`, `package.json` e `public/assets/3d/manifest.json`.
- **Evidências reais medidas (build local de produção + Chrome Headless):**
  - `pnpm audit --audit-level=moderate`: **PASS** (`0` vulnerabilidades).
  - `pnpm run lint` / `pnpm run typecheck`: **PASS** (`0` erros, `0` warnings).
  - `pnpm test` (`vitest run`): **PASS** (**`32/32` arquivos, `194/194` testes**, incl. `3/3` integração ao vivo Neon Free `6c099a60`).
  - `pnpm run build` (`Next.js 16.5.1` Turbopack): **PASS** (`40` rotas).
  - **Auditoria Chrome Headless (Antes & Depois em `63` combinações — `7` rotas × `9` resoluções `320–1920 px`):** `0 px` overflow horizontal, `0` controles interativos aninhados, `0` erros console/CSP, `0` requisições 3D fora de `/garagem`, **CLS `0,0000–0,0084`** (`<= 0,10`), **LCP `48–1.404 ms`** (`<= 2.500 ms`), **Ruby Studio 3D a `60 FPS`** (`16,67 ms/frame`, `1.757 ms` carga sob demanda).
  - **Gate Independente SENTINEL:** **`READY`** (`0` `CRITICAL`, `0` `HIGH`, `0` `MEDIUM`).
- **Orçamento / cota:** **`R$ 0`** (`0` novas dependências); Neon Free inalterado (`17,95 MB`, `1,75%`).
- **Próximo passo proposto:** avaliação visual humana pelo usuário e autorização para `git commit` e `git push` da **Fase 8** para `origin/main` (publicando na Vercel).


---

## Checkpoint — Fase 8 · Revisão 2 (Premium Automotive Art Direction — Referência 80K Ferr Studio)

- **Data / fase / objetivo:** 2026-12-27 / Fase 8 (Revisão 2 — *Premium Automotive Art Direction*) / Elevar o RPM ao padrão de direção artística, protagonismo automotivo, silêncio visual e fluidez inspirado em `https://80k-ferrstudio.vercel.app/`, preservando identidade original (`Obsidian`, `Graphite`, `Ruby Metallic #8C1025`, `Platinum`), ativos licenciados reais, 4 modelos 3D CC BY 4.0 e orçamento **`R$ 0`**.
- **Especialistas acionados:** **AURA** em 3 waves coordenadas (Wave 1: `globals.css`, novo `automotive-stage.tsx` e `app-shell.tsx` silencioso; Wave 2 em paralelo: Home editorial + busca spotlight + trilho horizontal + banda *Em destaque*, Explorar com *breakout* e Ficha Individual Imersiva + 3D opt-in elegível; Wave 3 em paralelo: Comparador, Mercado FIPE com animação interpretativa ECharts, Simuladores e Ruby Studio 3D com `<StudioTurntableStage />`) e **SENTINEL** (gate independente final + revalidação incremental → **`READY`**, `0` `CRITICAL`/`HIGH`/`MEDIUM`/`LOW`).
- **Principais entregas implementadas (`16` arquivos modificados + `1` componente novo; `0` mudanças em API/BD/migrações/`package.json`):**
  - `src/components/domain/automotive-stage.tsx` *(novo)*: `AutomotivePhotoFrame` (`breakout`, vinheta calibrada, sombra de contato e fallback honesto), `StudioTurntableRing` e `HorizontalDiscoveryRail`.
  - `src/app/globals.css` & `src/components/layout/app-shell.tsx`: `.rpm-detail-stage`, `.rpm-search-spotlight`, `.rpm-breakout-frame`, `.rpm-contact-shadow`, `.rpm-spec-row`, coreografia `.rpm-reveal*` com `prefers-reduced-motion` estrito e shell silencioso `max-w-[1400px]`.
  - `src/components/domain/{home-workspace,vehicle-card,explore-workspace,vehicle-detail-workspace}.tsx`: Home centralizada com busca spotlight (`role="combobox"`, `Escape`/`onBlur` sem oclusão de foco) + trilho horizontal + banda *Em destaque*; Explorar com showroom cards *breakout*; Ficha Individual monumental com marca d'água de fundo, telemetria horizontal acima da dobra e inspeção 3D Ruby Studio sob demanda exclusivamente para versões compatíveis com os 4 modelos CC BY 4.0 homologados.
  - `src/components/domain/{compare-header,compare-workspace,spec-table,market-workspace,garage-stage-frame,garage-workspace}.tsx`, `src/components/market/fipe-echarts-chart.tsx`, `src/components/simulators/simulators-workbench.tsx`, `src/engine3d/ruby-studio-canvas.tsx`: mesma linguagem silenciosa nas ferramentas analíticas, animação interpretativa ECharts preservando `connectNulls: false` / `smooth: false`, e plataforma giratória arquitetural `<StudioTurntableStage />` em Three.js (`dispose()` completo, `0` alocações/frame, **`60 FPS`**).
  - Testes & documentação: `tests/ui/phase8-accessibility.test.tsx` (`+3` testes de regressão: `AutomotivePhotoFrame`/`HorizontalDiscoveryRail`, `HeroSearchSpotlight` teclado/blur/ARIA e 3D opt-in + *Label in Name* na Ficha), `docs/VISUAL-EXCELLENCE-AUDIT.md` (Seção 10).
- **Evidências reais medidas (build local de produção + Chrome Headless):**
  - `pnpm audit --audit-level=moderate` (`0` vulns), `pnpm run lint` (`0` erros/warnings), `pnpm run typecheck` (`0` erros), `pnpm test` (**`32/32` arquivos · `197/197` testes PASS**), `pnpm run build` (**`40` rotas**).
  - **Chrome Headless (`64` verificações em `320–1920 px` + inspeção visual desktop/tablet/mobile):** `0 px` overflow horizontal, `0` controles aninhados, `0` erros console/CSP, `0` requisições 3D no load padrão (inclusive em `/explorar/[peugeot-208]`), **LCP `36–960 ms`**, **CLS `0,0000–0,0038`**, **Ruby Studio 3D a `60 FPS`** (`16,67 ms/frame`, `1.774 ms` carga sob demanda).
  - **Gate Independente SENTINEL:** **`READY`**.
- **Orçamento / cota:** **`R$ 0`** (`0` novas dependências); Neon Free inalterado (`17,95 MB`, `1,75%`).
- **Próximo passo proposto:** avaliação visual humana pelo usuário e autorização para `git commit` e `git push` para `origin/main` (publicando na Vercel).
