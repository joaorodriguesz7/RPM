# Gates G2, G3, G4 e G5 — Relatório de Cobertura Real, Cross-Check e Comparação

**Data da execução:** 2026-12-11 / 2026-12-12 UTC  
**Artefatos brutos sanitizados:**
- `docs/evidence/fipex-homologation.json`
- `docs/evidence/fipe-cross-check.json`
- `docs/evidence/specs-sources-homologation.json`
- `docs/evidence/storage-ops-benchmark.json`

---

## Gate G2 — Catálogo FIPE (PASS técnico; sujeito à pendência legal de G1 para deploy público)

- **Fonte validada:** `fipeX` (`https://api.fipex.com.br/v1` + `fipex-labs/dataset` release `v2026.12.0`).
- **Requisições executadas:** `79/79` bem-sucedidas (`0` falhas).
- **Abrangência real do dataset FIPE:**
  - **Períodos de referência:** `312` meses contínuos, de **`2001-01`** (`fipe_id 62`, `11.844` preços) até **`2026-12`** (`fipe_id 340`, `51.488` preços), com **0 lacunas de calendário**.
  - **Total exato de registros históricos somados nos 312 períodos:** **`9.683.317`** linhas de preço.
  - **Marcas de automóveis (`carro`):** `109` marcas (confirmado igualmente em `Parallelum v2` e `BrasilAPI`).
  - **Chaves e particularidades reais descobertas:**
    - `fipe_code` (`NNNNNN-N`) + `model_year` + `fuel` (`id`/`acronym`/`name`) + `reference` (`year`, `month`).
    - **Ano especial zero-km comprovado:** no `fipeX` aparece como `model_year: null` com `is_zero_km: true` (query `year=zero`), enquanto na `Parallelum v2` e na FIPE tradicional utiliza código `32000`. O modelo de banco precisará normalizar esse caso com coluna explícita `is_zero_km boolean` em vez de depender de `32000` mágico.
    - O `fipeX` também entrega `body_type_name` (ex.: `Hatch`, `Sedã`, etc.) por modelo/preço.
- **Busca real da matriz obrigatória (10/10 famílias encontradas):**
  - Uno (`72` modelos), Gol (`174`), Celta, Prisma, Civic, Corolla, Onix, HB20, Strada e Dolphin (`5` modelos, incluindo `is_zero_km: true`), cobrindo décadas de **1980/1990/2000/2010/2020**.

---

## Gate G3 — Histórico FIPE e Conferência Cruzada (PASS técnico; BrasilAPI reprovada por instabilidade)

### Séries históricas reais validadas (`fipeX /v1/prices/history`)

Todas as **10 famílias** retornaram séries mensais completas, ordenadas, com `0` lacunas internas e `30/30` amostras recentes validadas contra `FipePointSchema` (0 erros de schema, 0 preços zerados):

| Família | Modelo real selecionado | Ano | Combustível | Código FIPE | Pontos | Início → Fim | 1º preço → `2026-12` | Lacunas |
|---|---|---:|---|---|---:|---|---|---:|
| Uno | Uno 1.6 mpi 2p e 4p | 1994 | Gasolina | `001054-5` | 312 | `2001-01` → `2026-12` | R$ 8.289,00 → R$ 5.522,00 | 0 |
| Gol | Gol 1.6 Mi Power Total Flex 8V 4p | 2003 | Flex | `005190-0` | 284 | `2003-05` → `2026-12` | R$ 27.324,00 → R$ 21.573,00 | 0 |
| Celta | Celta 1.0/ Super 1.0 MPFI VHC 8v 5p | 2003 | Gasolina | `004227-7` | 292 | `2002-09` → `2026-12` | R$ 16.420,00 → R$ 13.902,00 | 0 |
| Prisma | PRISMA Sed. ADVANT. 1.0 8V FlexPower 4p | 2015 | Flex | `004452-0` | 150 | `2014-07` → `2026-12` | R$ 39.145,00 → R$ 42.924,00 | 0 |
| Civic | Civic Coupe EX/ EXS 1.6 16V 2p | 1991 | Gasolina | `014019-8` | 312 | `2001-01` → `2026-12` | R$ 10.041,00 → R$ 11.335,00 | 0 |
| Corolla | Corolla Altis 1.8 16V Aut. (Híbrido) | 2020 | Híbrido | `002182-2` | 87 | `2019-10` → `2026-12` | R$ 115.208,00 → R$ 116.336,00 | 0 |
| Onix | ONIX HATCH 1.0 12V Flex 5p Mec. | 2020 | Flex | `004519-5` | 83 | `2020-02` → `2026-12` | R$ 45.979,00 → R$ 54.809,00 | 0 |
| HB20 | HB20 1 Million 1.6 Flex 16V Aut. | 2019 | Flex | `015165-3` | 100 | `2018-09` → `2026-12` | R$ 58.451,00 → R$ 66.369,00 | 0 |
| Strada | Strada Adventure1.8/ 1.8 LOCKER Flex CD | 2010 | Flex | `001283-1` | 209 | `2009-08` → `2026-12` | R$ 45.588,00 → R$ 46.830,00 | 0 |
| Dolphin | Dolphin EV GS (Elétrico) | 2024 | Elétrico | `095007-6` | 41 | `2023-08` → `2026-12` | R$ 142.761,00 → R$ 115.077,00 | 0 |

### Conferência cruzada (`fipeX` × `Parallelum v2` × `BrasilAPI`) — Referência `dezembro/2026`

| Código FIPE | Veículo | `fipeX` | `Parallelum v2` | `BrasilAPI` | Resultado |
|---|---|---:|---:|---|---|
| `001054-5` | Fiat Uno 1.6 mpi (1994, Gasolina) | R$ 5.522,00 | R$ 5.522,00 | HTTP 500 | **MATCH EXATO** (`fipeX = Parallelum`) |
| `005190-0` | VW Gol 1.6 Mi Power (2003, Flex) | R$ 21.573,00 | R$ 21.573,00 | HTTP 500 | **MATCH EXATO** (`fipeX = Parallelum`) |
| `004227-7` | GM Celta 1.0 VHC (2003, Gasolina) | R$ 13.902,00 | R$ 13.902,00 | HTTP 500 | **MATCH EXATO** (`fipeX = Parallelum`) |
| `004452-0` | GM Prisma Advantage 1.0 (2015, Flex) | R$ 42.924,00 | R$ 42.924,00 | HTTP 500 | **MATCH EXATO** (`fipeX = Parallelum`) |
| `014019-8` | Honda Civic Coupe EX/EXS (1991, Gasolina) | R$ 11.335,00 | R$ 11.335,00 | HTTP 500 | **MATCH EXATO** (`fipeX = Parallelum`) |
| `002182-2` | Toyota Corolla Altis Híbrido (2020, Híbrido) | R$ 116.336,00 | R$ 116.336,00 | HTTP 500 | **MATCH EXATO** (`fipeX = Parallelum`) |

- **Discrepâncias `fipeX` × `Parallelum v2`:** **0 em 6** (`100%` idênticos centavo a centavo).
- **Falha real registrada (`BrasilAPI`):** `GET /api/fipe/tabelas/v1` e todas as 6 consultas `GET /api/fipe/preco/v1/{codigo}` retornaram **HTTP 500**. Conclusão: **descartar `BrasilAPI` como fonte primária ou fallback crítico**.
- **Nota de rigor:** ainda resta uma conferência amostral manual direta no portal oficial `fipe.org.br` (não automatizada por respeito aos termos oficiais) para carimbar conferência primária humana.

---

## Gate G4 — Fichas Técnicas, Consumo e Segurança (**BLOCKED — REQUER DECISÃO HUMANA**)

### Diagnóstico objetivo das fontes candidatas

1. **Automóveis Brasil (`automoveisbrasil.com.br` / `api.automoveisbrasil.com.br`) — INSUFICIENTE E INSTÁVEL:**
   - **Licença:** `CC BY 4.0` confirmada em `/metodologia`.
   - **Falha operacional crítica:** a API pública `https://api.automoveisbrasil.com.br/v1/public/specs/...` retornou **HTTP 502 Bad Gateway** em múltiplas tentativas independentes (`15,1 s` de latência até falha).
   - **Cobertura severamente limitada:** `sitemap/1.xml` contém apenas **79 modelos recentes (2025/2026 / 0 km)** — cobrindo apenas **5/10 famílias da matriz** (`Corolla Cross`, `Onix/Onix Plus`, `HB20`, `Strada`, `Dolphin/Dolphin Mini`).
   - **Modelos históricos (1990/2000/2010):** `Uno`, `Gol`, `Celta`, `Prisma` e `Civic` estão **ausentes** do sitemap e suas rotas `/carros/{marca}/{modelo}` retornaram **HTTP 500 (`__next_error__`)**.
2. **Inmetro PBEV (`gov.br/inmetro`) — APROVADA PARA CONSUMO (2015–2026):**
   - `200 OK` (78 ms); **12 ciclos anuais oficiais em PDF** disponíveis para download direto (`2015` até `mascara-pbev-2026_19_jan-rev01.pdf`).
   - Cobre consumo urbano/rodoviário por combustível (etanol, gasolina, diesel, kWh/autonomia EV), categoria, motorização básica, câmbio e classificação energética **a partir de 2015** (não cobre décadas 1990/2000 nem equipamentos de conforto/segurança detalhados).
3. **ANP (`gov.br/anp`), BCB SGS (`api.bcb.gov.br`), IBGE SIDRA (`servicodados.ibge.gov.br`) — APROVADAS (100% `200 OK`):**
   - Fontes de apoio aos Simuladores e análises econômicas validadas ponta a ponta.
4. **Latin NCAP (`latinncap.com`) — CONDICIONAL (`200 OK`):**
   - Utilizável para registro factual de estrelas/ano/protocolo com link oficial de evidência; não possui API JSON aberta.

### Por que o Gate G4 permanece BLOQUEADO

Não existe atualmente uma API pública aberta, gratuita, estável e licenciada que entregue **fichas técnicas completas + lista de equipamentos (série/opcional/ausente)** para o parque automotivo brasileiro das décadas de 1990–2020. Forjar ou inferir dados por IA/scraping proibido violaria diretamente `PROMPT-MESTRE.md` e `AGENTS.md`.

### Alternativas legais propostas para aprovação do usuário (antes de liberar o Comparador completo)

1. **Arquitetura de Fichas em Camadas Auditadas (Recomendada — R$ 0):**
   - **Camada 1 (Ampla — 100% automatizada e legal):** Catálogo + Mercado FIPE (`fipeX`) para todas as famílias/anos + **Inmetro PBEV (2015–2026)** via parser determinístico de PDF (consumo oficial, eficiência energética, emissões, motorização/câmbio presentes na tabela) + **ANP/BCB/IBGE**.
   - **Camada 2 (Curadoria estruturada com evidência primária):** Banco de fichas técnicas e equipamentos versionado em JSON/YAML auditável dentro do repositório (`data/curated-specs/`), preenchido a partir de **documentos/fichas oficiais das montadoras e Latin NCAP** (com `documentLocator`, edição, mercado BR e `Evidence` por campo), começando em lotes prioritários da lista de `docs/01-PRODUTO.md` (ex.: lote inicial de 15–30 versões emblemáticas reais das 10 famílias da matriz).
   - **Camada 3 (Complemento condicional):** `Automóveis Brasil` (CC BY 4.0 com atribuição) usada apenas como fonte secundária opcional para modelos 2025/2026 quando a API estiver saudável, sempre com fallback para `unknown` (nunca bloqueando o app).
   - **Transparência obrigatória na UI:** qualquer campo sem evidência homologada exibe explicitamente `Desconhecido` (nunca `0`, nunca ausente presumido), e a página/comparador mostra o índice real de preenchimento da ficha.
2. **Definição de limiar mínimo de lançamento (para sua aprovação):** aprovar qual cobertura mínima de fichas técnicas curadas (ex.: `20` versões reais das famílias prioritárias + cobertura ampla Inmetro PBEV 2015–2026 para consumo + cobertura integral FIPE) libera o Comparador para a Fase 4.

---

## Gate G5 — Prova de Comparação Real (PASS parcial — FIPE validado; specs bloqueadas por G4)

Executadas 2 comparações reais em `docs/evidence/storage-ops-benchmark.json` usando aritmética decimal exata em centavos (`BigInt`), zero mistura de versões e explicitação rigorosa de lacunas:

1. **Comparação entre eras distintas (33 anos de diferença):**
   - **Veículo A:** Honda Civic Coupe EX/EXS 1.6 16V 2p (1991, Gasolina, FIPE `014019-8`) — **R$ 11.335,00** (`2026-12`)
   - **Veículo B:** BYD Dolphin EV GS (Elétrico) (2024, Elétrico, FIPE `095007-6`) — **R$ 115.077,00** (`2026-12`)
   - **Diferença FIPE verificada:** `+R$ 103.742,00` (`+915,23%`); combustíveis distintos explicitados (`sameFuelType: false`); potência, torque, consumo e equipamentos marcados explicitamente como `status: "unknown"` (bloqueio G4).
2. **Comparação contemporânea (mesmo ano-modelo 2020):**
   - **Veículo A:** Toyota Corolla Altis 1.8 16V Aut. Híbrido (2020, Híbrido, FIPE `002182-2`) — **R$ 116.336,00** (`2026-12`)
   - **Veículo B:** GM Chevrolet Onix Hatch 1.0 12V Flex 5p Mec. (2020, Flex, FIPE `004519-5`) — **R$ 54.809,00** (`2026-12`)
   - **Diferença FIPE verificada:** `-R$ 61.527,00` (`-52,88%`); combustíveis distintos explicitados; campos técnicos sem fonte homologada preservados como `unknown`.
