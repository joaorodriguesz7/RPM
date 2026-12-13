# ADR-0003 — Governança Jurídica G1 (Acesso Privado + Provedores Substituíveis), Arquitetura G4 em 3 Camadas Escaláveis e Operação Neon Free

- **Status:** Aceita (estratégia autorizada pelo usuário; gates **G1** e **G4** permanecem em homologação até comprovação prática completa)
- **Data:** 2026-12-12
- **Fase:** Fase 3 — Ingestão Real, Banco Neon Free, `Explorar` e `Mercado` (Apache ECharts)

---

## 1. Contexto

Na auditoria detalhada dos gates G1 e G4 (pós-Fase 2), comprovou-se que:
1. Os Termos de Uso da Fundação FIPE restringem reprodução/divulgação sem autorização formal, mesmo quando agregadores como `fipeX` declaram `CC0-1.0`.
2. `Automóveis Brasil` não fornece fichas técnicas completas (API fora do ar em `502`/timeout; páginas SSR limitadas a FIPE + PBEV + IPVA de 79 modelos recentes) e `Wikidata` não possui cobertura técnica útil para versões brasileiras.
3. O **Inmetro PBEV** disponibiliza 12 ciclos anuais oficiais (`2015–2026`) sob Dados Abertos Federais (`1.116` versões só no ciclo `2026`, incluindo consumo, emissões, câmbio, direção assistida, ar-condicionado e autonomia elétrica).
4. O orçamento operacional permanece estritamente **R$ 0** (Neon Free `1.024 MB` + Vercel Hobby), com **Comparador Automotivo** e **Mercado FIPE** preservados integralmente como pilares centrais.

---

## 2. Decisões

### D1. Enquadramento jurídico G1 e isolamento de provedores
- **Acesso privado/pessoal inicialmente:** o RPM operará em desenvolvimento e uso privado/pessoal, condicionado às permissões aplicáveis às fontes.
- **Publicação aberta dos dados FIPE bloqueada:** nenhum deploy público aberto exibindo dados FIPE será liberado até esclarecimento formal dos direitos de utilização, armazenamento e redistribuição.
- **Conferência amostral ≠ autorização legal:** a conferência amostral contra a FIPE oficial (e cross-check `fipeX` × `Parallelum v2`) valida apenas **integridade e exatidão numérica**, nunca conferindo permissão jurídica de redistribuição.
- **Provedores substituíveis (Ports & Adapters):** o domínio (`catalog`, `market`, `comparison`, `ingestion`) jamais importa detalhes do `fipeX`. Toda ingestão e consulta externa passa por interfaces explícitas (`FipeDataProvider`, `ConsumptionDataProvider`, `SpecsEnrichmentProvider`), permitindo trocar o provedor de preços ou fichas sem alterar regras de negócio, schema canônico ou UI.

### D2. Arquitetura G4 em 3 camadas escaláveis (não dependente de cadastro manual)
1. **Camada 1 — Catálogo e Mercado FIPE (universal):** suporte a milhares de veículos/versões/anos (`51.488+` combinações ativas em `2026-12`), via pipeline ETL em staging, normalização canônica (`is_zero_km`, aliases de fabricante/modelo/combustível), deduplicação determinística e carga idempotente na janela quente do Neon Free (`36–60` meses, mantendo margem `>25%` sobre `1.024 MB`), com histórico completo (`2001–2026`) servido via camada adaptadora cacheada/compactada sob demanda.
2. **Camada 2 — Enriquecimento automatizado Inmetro PBEV (`2015–2026`):** parser determinístico multiplataforma (`unpdf` sobre PDFs oficiais do Inmetro) + motor semiautomatizado de normalização e matching (`exact` / `reviewed_candidate` / `ambiguous_blocked`, nunca associando anos/motores conflitantes), preenchendo automaticamente consumo por combustível/ciclo, emissões, energia (`MJ/km`), autonomia EV, câmbio, direção assistida e ar-condicionado para milhares de versões.
3. **Camada 3 — Curadoria auditada progressiva + pipeline semiautomatizado de enriquecimento:** arquivos declarativos versionados e validados por Zod (`data/curated-specs/*.json`) com `Evidence` obrigatória por campo/bloco (documentos oficiais das montadoras BR e fatos públicos do Latin NCAP com link oficial). O lote inicial de **20–30 versões completas cobrindo as 10 famílias da matriz** é estritamente um **marco de validação inicial**, não o teto do catálogo.

### D3. Neon Free como PostgreSQL oficial e governança de banco
- Conexão exclusivamente server-side via `DATABASE_URL` (pooled para runtime) e `DATABASE_URL_UNPOOLED` (direct para migrations/DDL), lidas de `.env.local` nunca versionado no Git.
- Exigência de TLS (`sslmode=require` para hosts remotos Neon) e mascaramento de credenciais em qualquer erro/log.
- Controles obrigatórios implementados na Fase 3:
  - Runner determinístico de migration (`migrations/0000_cool_professor_monster.sql`) com tabela de controle e verificação de integridade referencial.
  - Pipeline ETL transacional (`staging -> Zod validation -> normalize -> deduplicate -> diff -> atomic upsert -> audit log em data_imports`), preservando o lote anterior intacto em caso de falha e expondo flag `stale` quando desatualizado.
  - Auditoria automatizada de armazenamento (`scripts/db/storage-audit.ts` via `pg_database_size` / `pg_total_relation_size`) bloqueando carga que reduza a margem livre do Neon Free abaixo de `25%` (`> 768 MB`).
  - Suíte de testes de integração (`tests/integration/neon-db.integration.test.ts`) pronta para validar migration, constraints, idempotência e rollback diretamente contra o Neon Free assim que `.env.local` estiver populado.

### D4. Visualização de Mercado com Apache ECharts sob demanda
- `echarts@6.1.0` (Apache-2.0) integrado com importação modular *tree-shaken* (`echarts/core`, `LineChart`, `GridComponent`, `TooltipComponent`, `LegendComponent`, `DataZoomComponent`, `CanvasRenderer`) e carregamento lazy client-only exclusivamente na rota `/mercado`.
- Lacunas de séries FIPE renderizadas obrigatoriamente com `connectNulls: false` (nunca interpoladas nem zeradas) e acompanhadas de alternativa tabular/textual acessível (WCAG 2.2 AA).

---

## 3. Critérios de saída para aprovação real de G1 e G4

- **G1** só passa a `PASS` para publicação aberta mediante parecer/autorização clara sobre os dados FIPE ou substituição por fonte com licença aberta inequívoca.
- **G4** só passa a `PASS` após comprovação prática de: (a) ingestão real FIPE + PBEV no Neon Free dentro da cota (`<= 768 MB`), (b) taxa de matching auditada com zero conflitos publicados automaticamente, e (c) lote inicial de 20–30 versões com evidências primárias verificadas alimentando o catálogo/comparador sem campos fictícios.

