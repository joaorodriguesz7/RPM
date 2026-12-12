# Arquitetura técnica proposta

## Stack e princípios

Monólito modular em Next.js App Router, React, TypeScript strict, pnpm. Tailwind + primitives Radix acessíveis + componentes autorais; Motion; ECharts sob demanda; Three.js/R3F/Drei e pós-processamento seletivo. Drizzle ORM e migrations PostgreSQL no Neon; Zod; Auth.js (Google OAuth candidato); TanStack Query para estado remoto interativo e Zustand somente para estado complexo local. Decimal.js ou equivalente auditado. Vitest, Testing Library, Playwright, axe-core, ESLint, GitHub Actions. Versionar dependências apenas após verificar compatibilidade e licenças; não tratar stack proposta como homologada.

## Limites e estrutura

```text
src/app/                    # layouts, rotas públicas/privadas, handlers
src/modules/
  catalog/{domain,application,infrastructure,ui}/
  comparison/{domain,application,infrastructure,ui}/
  market/{domain,application,infrastructure,ui}/
  simulations/{domain,application,infrastructure,ui}/
  garage/{domain,application,infrastructure,ui}/
  identity/{domain,application,infrastructure,ui}/
  ingestion/{domain,application,infrastructure}/
src/components/             # UI compartilhada e tokens
src/engine3d/                # cena, loaders, materiais, câmera, performance
src/infrastructure/         # db, auth, logs, storage, adapters compartilhados
src/shared/                 # unidades, dinheiro, erros, contratos, utilitários
scripts/                    # ingestão, auditorias e tarefas reproduzíveis
public/                     # assets leves autorizados
migrations/                 # migrations SQL versionadas (ou drizzle/)
tests/                      # fixtures, integração e E2E
docs/adr/                   # decisões arquiteturais
```

Domain não importa React, Next, ORM ou SDK de terceiros. Application orquestra portas e casos de uso; infrastructure implementa portas; UI usa contratos, não acessa DB. Server Components podem chamar casos de uso server-only diretamente; Route Handlers para contratos HTTP e interações cliente. Server Actions apenas para mutações internas adequadas; mesmas regras de autorização. Não duplicar regra de negócio entre handlers e componentes.

## Modelo relacional inicial

| Entidade | Chaves e relações essenciais |
|---|---|
| manufacturers | id, nome, slug único |
| vehicle_models | manufacturer_id, nome, aliases; unicidade por fabricante |
| vehicle_generations | model_id, mercado, intervalo de anos, código de geração |
| vehicle_versions | generation_id, ano-modelo, nome, engine_id, transmission_id, combustível e identidade canônica |
| engines / transmissions | atributos mecânicos normalizados e origem |
| vehicle_specs / vehicle_equipment / fuel_consumption | version_id, atributo normalizado, valor/unidade/status e evidência; múltiplos registros se metodologia difere |
| fipe_codes | código, categoria e aliases; não assumir correspondência 1:1 com versão técnica |
| fipe_version_links | código, ano-modelo/combustível, version_id, evidência, confiança e status |
| fipe_prices | código, ano-modelo, referência mensal, combustível se necessário, moeda BRL, centavos ou decimal exato; chave composta conforme identidade efetiva do dataset |
| data_sources / source_evidence / data_imports | URL, licença, data, hash, versão de parser, origem, execução, resultado, cobertura |
| vehicle_assets | version/generation_id, tipo, URL/chave, licença, autor, checksum, variantes, status |
| users / accounts / sessions | identidade e sessões conforme adapter Auth.js |
| favorites / comparisons / saved_simulations | owner_id, referência canônica, snapshot de premissas e versão do motor |
| garage_vehicles / garage_services / garage_expenses / garage_refuels / garage_odometer | owner_id por veículo, relação validada, data, km e valores monetários exatos |

Não tomar tabela acima como DDL final. Verificar chave real de FIPE (incluindo anos especiais como zero-km, se existentes), tipo de combustível e categoria. Usar constraints, FK, índices seletivos, UNIQUE para idempotência, transações, soft-delete apenas onde justificado. Índices por código/ano/referência, normalização de busca e owner_id. Medir cardinalidade e custo antes de importar histórico completo. Não duplicar arquivos grandes em Postgres. Testar migração e recuperação antes de produção.

## Contratos HTTP candidatos (versão interna v1)

| Método / rota | Contrato |
|---|---|
| GET /api/v1/catalog | filtros tipados, cursor, limite máximo, ordenação permitida |
| GET /api/v1/vehicles/:id | identidade, grupos de specs, evidência e disponibilidade |
| POST /api/v1/compare | 2–4 ids canônicos; resposta de diferenças e lacunas, sem persistência implícita |
| GET /api/v1/market/:id/history | período, moeda, pontos ordenados, lacunas e referência |
| GET /api/v1/market/rankings | métrica, período e universo de cobertura |
| POST /api/v1/simulations/:type | premissas validadas, resultado e versão da fórmula |
| GET/POST /api/v1/me/garage | listagem/criação por sessão |
| PATCH/DELETE /api/v1/me/garage/:id | mutação autorizada por owner e objeto |
| GET/POST /api/v1/me/favorites | estado do usuário, idempotência |

Respostas de erro consistentes: code, mensagem segura, requestId, fieldErrors opcionais. HTTP 400/401/403/404/409/429/503 conforme semântica. Zod nas fronteiras, cursor opaco, limites contra abuso, nunca SQL ou stack trace ao cliente. Respostas públicas podem ter cache por identidade/mês; pessoais devem ser privadas e não compartilhadas. Segredos server-only.

## Dados e operação

ETL executado localmente ou por job autorizado (GitHub Actions, se cotas e rede permitirem): manifest -> download permitido -> hash -> staging -> validação -> normalização -> diff -> transação -> publicação -> relatório. Nunca publicar lote inválido. Retry com backoff, timeout, orçamento de requisições e circuit breaker. DuckDB/Parquet candidato a processamento histórico offline; avaliar como servir histórico no runtime sem consultar arquivos inteiros a cada requisição. Armazenar séries por identidade em artefatos compactos ou banco conforme benchmark, licença e cotas; não prometer histórico completo antes do teste.

Vercel Hobby e Neon Free como opções preferenciais, sem cartões ou excedentes automáticos não autorizados. Conexão pooled adequada ao runtime; migrations em ambiente controlado. Cotas e elegibilidade precisam ser conferidas antes do deploy. R2 opcional somente com aprovação explícita de faturamento e limite. Deploy preview e produção separados; secrets e DB isolados. CI: lint, typecheck, testes, build; checks visuais e segurança conforme fase. Logs estruturados sem dados pessoais, correlation ID, métricas de falhas/latência/importação; sem observabilidade paga obrigatória.
