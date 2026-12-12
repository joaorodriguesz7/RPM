# Gates G6 e G7 — Benchmark de Armazenamento, Cotas (R$ 0) e Operação ETL

**Data da execução:** 2026-12-12 UTC  
**Artefato bruto:** `docs/evidence/storage-ops-benchmark.json`  
**Runtime testado:** Node.js `v26.13.0` (`darwin-arm64`), pnpm `12.26.0`, TypeScript `5.9.3`, Vitest `4.1.12`, Zod `4.6.7`.

---

## Gate G6 — Armazenamento e Cotas Gratuitas (**PASS com arquitetura híbrida; FULL Postgres REPROVADO**)

### Escala real medida da base FIPE (`fipeX v2026.12.0`)
- **CSV consolidado completo (`312` meses, `2001-01` a `2026-12`):** `933,35 MB` (`978.684.873` bytes) — cresce ~`5,2 MB/mês`.
- **Parquet consolidado completo:** `124,19 MB` (`130.221.780` bytes) — cresce ~`0,65 MB/mês`.
- **Contagem exata de linhas de preço (soma de `price_count` nos 312 períodos):**
  - **Todos os 312 meses (26 anos):** `9.683.317` linhas
  - **Últimos 60 meses (5 anos):** `2.829.960` linhas
  - **Últimos 36 meses (3 anos):** `1.755.549` linhas
  - **Últimos 12 meses (1 ano):** `606.761` linhas
  - **Mês mais recente (`2026-12`):** `51.488` linhas

### Limites oficiais de infraestrutura gratuita (verificados em 2026)
- **Neon Free:** `1.024 MB` (1 GB) de armazenamento Postgres por projeto (**orçamento seguro com margem ≥ 25% = `768 MB`**), `100 CU-hours/mês` de compute, `5 GB/mês` de egress, `10` branches.
- **Vercel Hobby (pessoal/não comercial):** `100 GB/mês` Fast Data Transfer, `10 GB/mês` Fast Origin Transfer, `1.000.000` requisições CDN, `1.000.000` invocações Function, `4 CPU-hours`.

### Comparativo de cenários de armazenamento Postgres (Neon Free)

*(Premissa conservadora: `200 B/linha` com heap + 2 índices B-tree + fator MVCC/bloat `1,20x`; `135 B/linha` com PK composta compacta única + snapshot do mês atual; `+65 MB` fixos para catálogo, fichas técnicas, evidências, usuários e garagem.)*

| Cenário | Linhas em `fipe_prices` | Estimativa total Postgres | Teto seguro (75% Neon) | Margem livre real | Status G6 |
|---|---:|---:|---:|---:|---|
| **A — Histórico integral 312m (2 índices)** | `9.683.317` | `1.911,95 MB` | `768 MB` | `-86,7%` | **FAIL (estoura 1 GB)** |
| **A2 — Histórico integral 312m (1 PK compacta)** | `9.683.317` | `1.311,69 MB` | `768 MB` | `-28,1%` | **FAIL (estoura 1 GB)** |
| **B — Janela quente 60m / 5a (2 índices)** | `2.829.960` | `604,77 MB` | `768 MB` | `+40,9%` | **PASS** |
| **B2 — Janela quente 60m / 5a (PK compacta + snapshot mês atual)** | `2.829.960` | `429,35 MB` | `768 MB` | **`+58,1%`** | **PASS (Recomendado)** |
| **C — Janela quente 36m / 3a (2 índices)** | `1.755.549` | `399,84 MB` | `768 MB` | **`+61,0%`** | **PASS (Alternativa segura)** |
| **D — Janela quente 12m / 1a + arquivo histórico compacto** | `606.761` | `180,73 MB` | `768 MB` | **`+82,4%`** | **PASS (Menor risco de storage)** |

### Benchmark de séries históricas compactas (para atender "máximo disponível" de até 26 anos sem pagar storage)
- Série de `240` meses no formato compacto `[YYYYMM, cents]`: `4.081 B` JSON bruto → **`1.165 B` gzip** (`4,85 B/ponto`).
- Projeção de **todos os 26 anos de todos os veículos** (`9.683.317` pontos) em artefatos JSON+gzip particionados por prefixo de código FIPE: **`~44,79 MB`** (vs. `124,19 MB` Parquet / `933,35 MB` CSV).
- **Estratégia recomendada (G6):** manter **catálogo completo + snapshot do mês atual (rankings instantâneos) + janela quente de 36–60 meses** no Neon Free (`~400–430 MB`, margem > `58%`) e servir séries anteriores a 3–5 anos ("máximo disponível") sob demanda via **endpoint server-side cacheado** (lendo de artefato estático/particionado versionado ou `fipeX` com cache HTTP imutável por mês de referência). Em produção futura, validar tamanho real via `pg_total_relation_size()` após carga da amostra em branch Neon Free.

---

## Gate G7 — Operação, Idempotência, Rollback e Estado `stale` (**PASS**)

Validado tanto por testes unitários dedicados (`tests/homologation/etl-idempotency.test.ts` — 4/4 PASS) quanto pela execução em `scripts/homologation/benchmark-storage.ts` sobre os **`30` pontos FIPE reais** coletados na Fase 1 (`29,42 ms`, delta de heap `1.007,7 KB`):

| Cenário testado | Comportamento observado | Asserção |
|---|---|---|
| **Run 1 — Carga inicial** | `30` pontos reais validados, hash SHA-256 registrado, `published: true`, `inserted: 30`, `staleFlag: false` | **PASS** |
| **Run 2 — Repetição idêntica (Idempotência)** | Mesmo hash, `published: true`, `inserted: 0`, `updated: 0`, `unchanged: 30` | **PASS** |
| **Run 3 — Lote inválido (`priceBRL = 0.00`)** | Rejeitado na validação de staging (`invalidCount: 1`), **rollback total** (`published: false`), lote anterior preservado intacto, `staleFlag: true` | **PASS** |
| **Run 4 — Falha externa (HTTP 429 simulado)** | `published: false`, lote anterior (`g7-run-2-repeat`) preservado intacto, `staleFlag: true` | **PASS** |
| **Run 5 — Atualização mensal (`2027-01`)** | 5 veículos únicos atualizados atomicamente, `published: true`, `staleFlag: false` (recuperação confirmada) | **PASS** |
| **Detecção de conflito intra-lote (bônus observado)** | Durante teste intermediário, chave duplicada com preços conflitantes no mesmo mês disparou rollback automático (`Conflicting duplicate key in batch`) | **PASS** |

---

## Gate G8 — Garagem 3D (NOT RUN na Fase 1 — planejado para Fase 5 / trilha dedicada)

- Conforme escopo aprovado da Fase 1 (`G1–G7`), a homologação prática de GLB (licença, inspeção Blender, Meshopt/Draco, FPS desktop/mobile e fallback fotográfico) fica registrada como **NOT RUN** e gate obrigatório antes da entrega da cena 3D na Fase 5.
- **Risco já identificado:** `blender` não está acessível no shell sandboxado atual; na fase de G8 será necessário confirmar disponibilidade local do Blender ou fluxo equivalente validado.
