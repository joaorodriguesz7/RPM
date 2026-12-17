# RPM — Release Readiness, FinOps & Runbook Operacional (v1 · Fase 6)

- **Produto:** RPM — Inteligência sobre rodas (`rpm-automotive-intelligence` `v0.1.0`)
- **Data da revisão:** 2026-12-17
- **Responsável operacional:** ORBIT (Cloud, DevOps & SRE) · Gate de Segurança: SENTINEL (**`READY`**)
- **Ambiente de produção alvo:** Vercel Hobby (`https://rpm-sigma-lime.vercel.app/`) + Neon Free PostgreSQL `18.7` (`sa-east-1`, `endpointFingerprint: "6c099a60"`)
- **Enquadramento de uso e orçamento:** **Uso privado/pessoal e não comercial** (`ADR-0003` / Gate G1) · Orçamento estritamente **`R$ 0`**
- **Veredito operacional:** **`APROVADO PARA RELEASE PRIVADO/PESSOAL (COM CONDIÇÕES OPERACIONAIS VERIFICADAS)`** — publicação pública aberta de dados FIPE permanece **bloqueada pelo Gate G1 (`ADR-0003`)**.

---

## 1. Resumo Executivo e Veredito Operacional

O monólito Next.js (`16.5.1`) + Drizzle ORM (`0.45.4`) + Neon PostgreSQL (`18.7`) concluiu as Fases 1 a 5 e a auditoria de hardening da Fase 6 com zero vulnerabilidades conhecidas, zero erros de lint/tipagem/build, `177/177` testes automatizados aprovados (incluindo integração ao vivo contra a branch Neon de produção), auditoria de segurança independente **`READY`** (`0` achados CRITICAL/HIGH/MEDIUM/LOW) e custo mensal verificado em **`R$ 0`**.

### 1.1 Matriz de Gates (G0–G8, Segurança e FinOps)

| Gate | Escopo | Status Atual | Evidência Verificada |
|---|---|---|---|
| **G0** | Diagnóstico, baseline e toolchain | **`PASS`** | Monólito strict `Next.js 16.5.1` / `React 19.3.1` / `pnpm@12.26.0`, `docs/PROGRESSO.md`. |
| **G1** | Governança jurídica de dados (FIPE) | **`BLOQUEADO P/ PÚBLICO` · `PASS` P/ PRIVADO** | `ADR-0003`: acesso privado/pessoal protegido (`robots.ts`, `X-Robots-Tag: noindex, nofollow`, Vercel Deployment Protection); provedores isolados via *Ports & Adapters*. |
| **G2** | Catálogo FIPE real | **`PASS`** | `584` versões ativas no Neon (`6c099a60`), `583/584` (`99,83%`) com snapshot FIPE real (última ref. `2026-12`); `1` ausência real documentada (`HB20 Sense Plus 2026`). |
| **G3** | Histórico FIPE e conferência amostral | **`PASS` (técnico)** | Séries mensais reais em janela quente (`36` meses), `0` discrepâncias `fipeX × Parallelum v2`, lacunas renderizadas com `connectNulls: false` em ECharts lazy. |
| **G4** | Especificações técnicas e consumo (3 camadas) | **`PASS` (lote v1) · EXPANSÃO PROGRESSIVA** | Camada 1 FIPE (`583`), Camada 2 Inmetro PBEV (`52` versões casadas no banco; parser validado em `1.080` linhas oficiais 2026), Camada 3 curadoria com `Evidence` (`30` versões nas 10 famílias) e `574/584` (`98,29%`) fotos compatíveis por geração (`428` URLs distintas). |
| **G5** | Comparador automotivo lado a lado | **`PASS`** | `GET`/`POST /api/v1/compare`, indicadores derivados (`kg/cv`, `cv/L`, `Nm/L`, `R$/cv`), selo de metodologia incompatível, exportação CSV/Markdown segura (OWASP). |
| **G6** | Armazenamento e cota Neon Free | **`PASS`** | **`17,95 MB` / `1.024 MB` (`1,75%`)** — **`750,05 MB`** de folga abaixo do teto seguro de `768 MB` (`25%` de reserva obrigatória em `scripts/db/storage-audit.ts`). |
| **G7** | Operação ETL, idempotência e recuperação | **`PASS`** | Migration `0000` (`29` tabelas, idempotente), staging transacional com preservação do lote anterior em falha e `3/3` testes de integração ao vivo no Neon Free. |
| **G8** | Palco Ruby Studio 3D licenciado | **`PASS`** | `fiat-uno-2001-bma.glb` (`9,07 MB`, CC BY 4.0) + `studio_small_09_1k.hdr` (`1,54 MB`, CC0 1.0), `0` bytes no Postgres, `0` reqs fora de `/garagem` ou pré-clique, **`60 FPS`** (`16,66 ms/frame`) em Desktop e Mobile (`docs/evidence/G8-3d-homologation.md`). |
| **SENTINEL** | Gate independente de segurança (OWASP ASVS L2 / LGPD) | **`READY`** | **`0` CRITICAL · `0` HIGH · `0` MEDIUM · `0` LOW** (anti-IDOR, CSRF fail-closed, anti Pre-Account Takeover `409`, rate limit IP + e-mail, `private, no-store` em `/api/v1/auth/*` e `/api/v1/me/*`, LGPD export + delete). |
| **FinOps** | Orçamento estritamente gratuito | **`PASS` (`R$ 0`)** | Vercel Hobby + Neon Free + GitHub Actions Free; zero SaaS pago de auth, storage ou observabilidade externa. |

### 1.2 Telemetria Consolidada de Qualidade e Runtime

- **Automação e Supply Chain:** `pnpm audit --audit-level=moderate` (`0` vulnerabilidades), `eslint .` (`0` erros/warnings), `tsc --noEmit` (`0` erros), `vitest run` (**`31/31` arquivos, `177/177` testes PASS**, incluindo `3/3` integração Neon ao vivo), `next build` (**`36` rotas PASS**).
- **Auditoria Chrome Headless E2E, WCAG 2.2 AA e Core Web Vitals:** todas as `7` rotas centrais (`/`, `/explorar`, `/explorar/[id]`, `/comparar`, `/mercado`, `/simuladores`, `/garagem`) verificadas em Desktop (`1440×900`) e Mobile (`390×844`):
  - `0` erros estruturais WCAG 2.2 AA · `0 px` de overflow horizontal · `0` erros de console/CSP · `0` requisições 3D fora de `/garagem`.
  - **LCP:** `64–2.056 ms` (integralmente abaixo da meta `<= 2.500 ms`).
  - **CLS (registro transparente):** observado deslocamento de layout durante hidratação assíncrona de consultas em `/comparar?v=...` (`0,39`), `/simuladores?v=...` (`0,16`) e `/` em produção (`0,89`) — classificado como oportunidade de melhoria pós-v1 na Seção 6 (não ocultado).

### 1.3 Pré-condição Obrigatória Antes de Abrir Tráfego em Produção

1. Confirmar **`NEXT_PUBLIC_APP_URL=https://rpm-sigma-lime.vercel.app`** definida nas Environment Variables de **Production** na Vercel (obrigatória para CSRF estrito `https:` sem fallback de `X-Forwarded-Host` e para redirecionamentos seguros de Google OAuth quando habilitado).
2. Manter **Vercel Deployment Protection** (Vercel Authentication) ativo no projeto enquanto o Gate **G1** restringir a publicação aberta de dados FIPE (`ADR-0003`).

---

## 2. Matriz de Variáveis de Ambiente (Local vs Preview vs Produção Vercel)

> **Regra absoluta de segurança:** nenhum valor real, senha, connection string ou token é armazenado no Git, em logs ou nesta documentação. Em desenvolvimento local, utilizar exclusivamente `.env.local` (ignorado em `.gitignore`) a partir do modelo `.env.example`.

| Variável | Escopo / Exposição | Obrigatória? | Local (`.env.local`) | Preview (Vercel) | Produção (Vercel) | Papel Operacional e Validação em Código |
|---|---|---|---|---|---|---|
| `DATABASE_URL` | Server-only (Segredo) | **Sim** (catálogo, mercado, auth e garagem) | String pooled Neon **branch dev/staging** ou Postgres local (`sslmode=require` obrigatório p/ remoto) | Branch Neon **isolado de preview** (ou omitida p/ degradar em `not_configured`; **não** expor a PRs de forks não confiáveis) | String **pooled** Neon Free `sa-east-1` (`6c099a60`) com `sslmode=require` | Lida em `src/infrastructure/db/env.ts` e `client.ts`; bloqueia qualquer host remoto sem `sslmode=require\|verify-ca\|verify-full` e mascara credenciais em erros (`redactDatabaseUrl`). |
| `DATABASE_URL_UNPOOLED` | Server-only (Segredo) | Recomendada (obrigatória para DDL/migrations) | String direct/unpooled Neon (usada por `db:migrate`, `db:verify`, `etl:run`) | Opcional (somente se executar migrations em branch de preview) | String **unpooled/direct** Neon Free `sa-east-1` (ou uso apenas em CLI administrativa local) | Priorizada por `migrationUrl` em `getDatabaseEnvConfig()`; fallback para `DATABASE_URL` caso ausente. Evita erros de DDL através do PgBouncer. |
| `NEXT_PUBLIC_APP_URL` | Pública (build + runtime) | **Obrigatória em Produção** | `http://localhost:3000` | URL HTTPS do preview ou omitida se Preview não usar OAuth (atenção ao comportamento abaixo) | **`https://rpm-sigma-lime.vercel.app`** | Em `session-store.ts` (`assertSameOriginMutation`), trava a origem permitida para CSRF e **desativa leitura de `X-Forwarded-Host`**. Em `/api/v1/auth/google*`, ausência em `NODE_ENV=production` retorna HTTP `503` fail-closed. |
| `AUTH_GOOGLE_ID` | Server-only (Segredo/Config) | Opcional | Opcional (vazia desativa botão Google OAuth) | Opcional (manter vazia em Preview para evitar callback dinâmico) | Opcional — preencher apenas ao ativar Google OAuth | Lida em `src/modules/identity/application/auth-service.ts`. OAuth PKCE S256 só habilita quando `AUTH_GOOGLE_ID` **e** `AUTH_GOOGLE_SECRET` estão presentes. |
| `AUTH_GOOGLE_SECRET` | Server-only (Segredo) | Opcional | Opcional (par de `AUTH_GOOGLE_ID`) | Opcional (manter vazia) | Opcional — preencher junto com `AUTH_GOOGLE_ID` | Segredo OAuth 2.0 do Google Cloud Console. Callback autorizado obrigatório: `https://rpm-sigma-lime.vercel.app/api/v1/auth/google/callback`. |
| `AUTH_SECRET` | Reservada / Legada (`.env.example`) | **Não utilizada no runtime atual** | Deixar vazia | Não configurar | Não configurar | Remanescente do placeholder Auth.js da Fase 2. Após `ADR-0004`, o RPM usa sessões opacas CSPRNG de 256 bits (`SHA-256` em `sessions`) e `crypto.scrypt` nativo; `0` leituras de `process.env.AUTH_SECRET` em `src/`. |
| `NEXT_TELEMETRY_DISABLED` | Build/CI | Opcional (`1` no CI) | Opcional (`1`) | Opcional (`1`) | Opcional (`1`) | Desativa telemetria de build do Next.js (já configurada como `'1'` em `.github/workflows/ci.yml`). |

### Notas Críticas de Isolamento entre Ambientes

- **Preview vs Produção:** se `NEXT_PUBLIC_APP_URL` for marcada com escopo *Production + Preview* apontando para o domínio de produção, mutações autenticadas feitas na URL efêmera `*.vercel.app` de Preview ainda aceitarão o host da requisição (`reqUrl.host`), mas redirecionamentos OAuth redirecionariam para produção. Portanto, configure **`NEXT_PUBLIC_APP_URL` estritamente no escopo `Production`** na Vercel.
- **Ativação futura de Google OAuth:** ao cadastrar `AUTH_GOOGLE_ID` e `AUTH_GOOGLE_SECRET` em Produção, registrar exatamente `https://rpm-sigma-lime.vercel.app/api/v1/auth/google/callback` em *Authorized redirect URIs* no Google Cloud Console, verificar que `NEXT_PUBLIC_APP_URL=https://rpm-sigma-lime.vercel.app` está presente e realizar **Redeploy** (variáveis `NEXT_PUBLIC_*` são injetadas em tempo de build).

---

## 3. Arquitetura de Runtime, Cache e FinOps (Vercel Hobby + Neon Free)

### 3.1 Topologia e Alinhamento Regional

- **Aplicação Web & APIs:** Next.js `16.5.1` (App Router, `36` rotas) hospedado na **Vercel Hobby**, sem `vercel.json` redundante (detecção nativa Next.js + cabeçalhos centralizados em `next.config.ts`). Rotas de autenticação/garagem operam explicitamente em `runtime = 'nodejs'` (requerido para `node:crypto` `scrypt` e driver `@neondatabase/serverless`).
- **Banco de Dados:** **Neon Free PostgreSQL `18.7`** na região **`sa-east-1` (São Paulo)** com acesso HTTP/TLS 1.3 via `@neondatabase/serverless` (`transportSecurity: "neon-https-tls"`), garantindo baixa latência para o público brasileiro e ausência de esgotamento de conexões TCP em funções serverless.
- **Ativos Estáticos 3D e Marca:** servidos diretamente pela Edge Network da Vercel (`public/assets/3d/*`, `public/brand/*`), com **`0` bytes armazenados no PostgreSQL**.

### 3.2 FinOps e Inventário de Cotas Gratuitas (`R$ 0`)

> **Conformidade de termos:** os planos **Vercel Hobby** e **Neon Free** são elegíveis **exclusivamente para uso pessoal e não comercial**. Antes de qualquer abertura comercial, elevação de tráfego ou contratação de plano pago, é obrigatória autorização explícita do usuário e revisão das cotas vigentes nos painéis oficiais dos provedores. Nenhuma garantia de SLA/uptime comercial é assumida no tier gratuito.

| Recurso / Provedor | Plano Atual | Custo Verificado | Consumo Medido Atual | Limite / Teto Operacional | Controle Implementado |
|---|---|---:|---|---|---|
| **Neon PostgreSQL — Armazenamento** | Neon Free (`sa-east-1`) | **`R$ 0`** | **`17,95 MB`** (`1,75%` de `1.024 MB`) | Limite plano: `1.024 MB` · **Teto seguro interno (Gate G6): `768 MB`** (**`750,05 MB`** de folga útil; `1.006,05 MB` brutos) | `pnpm run db:storage-audit` (`scripts/db/storage-audit.ts`) falha com `exit 1` se ultrapassar `768 MB`; janela quente ETL limitada a `36–60` meses. |
| **Neon PostgreSQL — Compute / Scale-to-zero** | Neon Free | **`R$ 0`** | Sob demanda (escala a zero em inatividade) | Cota mensal de CU-hours do plano Free (verificar saldo no console Neon) | Cache CDN `s-maxage=300` nas APIs de leitura reduz drástica e diretamente as invocações ao banco. |
| **Vercel — Hosting / CDN / Functions** | Vercel Hobby | **`R$ 0`** | Uso privado/pessoal baixo | Cotas mensais Hobby (Fast Data Transfer, Function Invocations, Image Optimization — acompanhar no dashboard Vercel Usage) | Lazy loading estrito de 3D (`0` bytes fora de `/garagem` ou pré-clique) e ECharts (`0` bytes fora de `/mercado`); `Cache-Control: immutable` (1 ano) para `10,61 MB` de ativos 3D. |
| **Ativos 3D (`public/assets/3d/`)** | Estático no Git/CDN | **`R$ 0`** | `fiat-uno-2001-bma.glb` (`9,07 MB`) + `studio_small_09_1k.hdr` (`1,54 MB`) = **`10,61 MB`** | Nenhum binário no Neon; sem hotlinking externo | Carregado apenas mediante clique explícito no palco `/garagem` com cache `max-age=31536000, immutable`. |
| **GitHub Actions — CI** | Free (repositório GitHub) | **`R$ 0`** | 1 job único (`ubuntu-latest`, `timeout-minutes: 15`, sem matriz multiplicada) | Minutos gratuitos do plano GitHub | `concurrency.cancel-in-progress: true` evita execuções redundantes em pushes consecutivos. |
| **Imagens do Catálogo** | Wikimedia Commons / fontes licenciadas + `next/image` | **`R$ 0`** | `428` URLs distintas (`574/584` versões compatíveis) | Formatos `image/avif`, `image/webp` com allowlist explícita em `next.config.ts` | Apenas `upload.wikimedia.org` e `thumb.wikimedia.org` em `images.remotePatterns` e CSP `img-src`. |

### 3.3 Política de Cache, Segurança HTTP e Bloqueio de Indexação (G1)

| Superfície / Rota | `Cache-Control` Verificado em Código | Cabeçalhos Adicionais / Comportamento |
|---|---|---|
| `/assets/3d/(models\|hdri)/:path*` | `public, max-age=31536000, immutable` (`next.config.ts`) | Evita re-download de `9,07 MB` (GLB) e `1,54 MB` (HDRI) na borda e no navegador. |
| `GET /api/v1/catalog`, `GET /api/v1/vehicles/[id]`, `GET /api/v1/compare`, `GET /api/v1/market/[id]/history`, `GET /api/v1/market/rankings` | `public, s-maxage=300, stale-while-revalidate=3600` (quando `databaseState === 'ready'`); **`no-store`** em erros ou `not_configured` | `X-Request-Id` em 100% das respostas; absorve rajadas na borda Vercel por 5 min + revalidação assíncrona por 1 h. |
| `POST /api/v1/compare`, `POST /api/v1/simulations/[type]` | `no-store` | Execução estritamente *read-only* / pura, sem persistência implícita em banco; limite de corpo `8 KB` (`413`) em `POST /api/v1/compare`. |
| `GET /api/v1/health` | `no-store` (`dynamic = 'force-dynamic'`) | Consulta leve ao schema e contadores agregados; nunca cacheia estado de saúde. |
| `/api/v1/auth/*` e `/api/v1/me/*` (todas as 19 rotas, sucesso e erro) | **`private, no-store`** (`PRIVATE_NO_STORE_CACHE_CONTROL`) | `X-Request-Id`, cookie `rpm_session` (`HttpOnly; SameSite=Lax; Path=/; Secure` em prod), isolamento por `ownerId`, CSRF fail-closed. |
| Todas as rotas (`/(.*)`) | Global (`next.config.ts`) | `Content-Security-Policy` (sem `unsafe-eval` em prod, `frame-ancestors 'none'`, `object-src 'none'`), `Strict-Transport-Security` (`max-age=63072000; includeSubDomains; preload` em prod), `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, `poweredByHeader: false`. |
| **Bloqueio de Indexação (Gate G1 / `ADR-0003`)** | Camada dupla obrigatória | `src/app/robots.ts` serve `User-Agent: *` + `Disallow: /` em `/robots.txt` **e** `next.config.ts` injeta **`X-Robots-Tag: noindex, nofollow`** em `/(.*)`. Complementar com **Vercel Deployment Protection** ativo no projeto. |

---

## 4. Pipeline CI/CD e Checklist Pré/Pós-Deploy

### 4.1 Revisão do Pipeline CI (`.github/workflows/ci.yml`)

O CI executa um único job enxuto (`Lint, Typecheck, Tests & Build`) em `push` e `pull_request` para `main`, sem duplicar deploys (o deploy é delegado à integração nativa Git → Vercel):

1. **Controles presentes e validados:**
   - `concurrency` com `cancel-in-progress: true` por workflow/ref e `timeout-minutes: 15`.
   - `pnpm install --frozen-lockfile` (reprodutibilidade estrita do lockfile) com Node `24` LTS (compatível com `engines.node >= 22.22.2` em `package.json`).
   - Portões em sequência: `pnpm audit --audit-level=moderate` → `pnpm run lint` → `pnpm run typecheck` → `pnpm test` → `pnpm run build` (`NEXT_TELEMETRY_DISABLED: '1'`).
   - **Isolamento de segredos no CI:** `DATABASE_URL` não é exposta ao GitHub Actions (protegendo a branch Neon de produção contra PRs externos); os `3` testes de integração (`tests/integration/neon-db.integration.test.ts`) são ignorados automaticamente no CI via `describe.skipIf` e executados manualmente/localmente contra Neon Free antes de cada release (`3/3` PASS verificado).
2. **Melhorias não bloqueantes identificadas na auditoria de CI/CD (backlog pós-v1):**
   - Declarar explicitamente `permissions: { contents: read }` no topo de `.github/workflows/ci.yml` (princípio do menor privilégio para `GITHUB_TOKEN`).
   - Fixar as GitHub Actions (`actions/checkout`, `pnpm/action-setup`, `actions/setup-node`) por **commit SHA imutável** em vez de tags móveis (`@v4`, `@v6`).
   - Confirmar nas configurações do projeto Vercel que o **Node.js Version** está em `22.x` ou `24.x` (compatível com `engines.node >= 22.22.2`).

### 4.2 Checklist Pré-Deploy (Antes de Autorizar Push/Promoção para Produção)

- [ ] CI verde na revisão candidata (`audit`, `lint`, `typecheck`, `test`, `build` = PASS).
- [ ] Gate SENTINEL sem bloqueadores (`0` CRITICAL / `0` HIGH) — confirmado **`READY`**.
- [ ] `pnpm run test:integration` (`3/3` PASS) e `pnpm run db:storage-audit` (`<= 768 MB`) validados localmente contra a branch alvo (`6c099a60` — confirmado `17,95 MB`).
- [ ] Variáveis de ambiente em **Vercel → Settings → Environment Variables (Production)** conferidas:
  - `DATABASE_URL` (pooled Neon `6c099a60`, `sslmode=require`).
  - `NEXT_PUBLIC_APP_URL=https://rpm-sigma-lime.vercel.app` (escopo **Production**).
  - `AUTH_GOOGLE_ID` / `AUTH_GOOGLE_SECRET` ausentes (ou ambos preenchidos + callback registrado no Google Cloud).
- [ ] **Vercel Deployment Protection** confirmado ativo enquanto Gate **G1** mantiver restrição de acesso privado/pessoal.
- [ ] Registrar o ID/URL do deployment anterior estável no painel da Vercel antes de promover (garantia de rollback instantâneo em <1 min).
- [ ] Nenhuma migration destrutiva pendente (Migration `0000` já aplicada e idempotente; 29/29 tabelas intactas).

### 4.3 Bateria de Smoke Tests Pós-Deploy (Produção)

> Se o **Vercel Deployment Protection** estiver ativo, autentique a sessão no navegador ou utilize `vercel curl` / cabeçalho de bypass autorizado do projeto. Os comandos abaixo são estritamente **somente leitura** (`GET`/`HEAD`):

```bash
BASE_URL="https://rpm-sigma-lime.vercel.app"

# 1. Saúde da aplicação e integridade da branch Neon (esperado: status="ok", diagnosticCode="ok", fingerprint="6c099a60", 29 tabelas, 584 versões)
curl -fsS -D - "$BASE_URL/api/v1/health"

# 2. Sessão anônima segura + Cache-Control privado (esperado: HTTP 200, Cache-Control: private, no-store, X-Request-Id presente)
curl -fsS -D - "$BASE_URL/api/v1/auth/me"

# 3. Bloqueio de indexação Gate G1 (esperado: "User-Agent: *" + "Disallow: /" e header "X-Robots-Tag: noindex, nofollow")
curl -fsS -D - "$BASE_URL/robots.txt"

# 4. Ativo 3D estático Gate G8 (esperado: HTTP 200, Cache-Control: public, max-age=31536000, immutable, ~9,5 MB)
curl -fsSI "$BASE_URL/assets/3d/models/fiat-uno-2001-bma.glb"
curl -fsSI "$BASE_URL/assets/3d/hdri/studio_small_09_1k.hdr"

# 5. Catálogo em modo ready + cache CDN + cabeçalhos de segurança (esperado: HTTP 200, databaseState="ready", s-maxage=300)
curl -fsS -D - "$BASE_URL/api/v1/catalog?limit=1" | head -n 40

# 6. Rota /garagem + headers HSTS/CSP/X-Frame-Options/X-Robots-Tag (esperado: HTTP 200, sem referência a GLB no HTML inicial)
curl -fsSI "$BASE_URL/garagem"
```

**Validação complementar em navegador pós-deploy (manual rápida):**
1. Abrir `/` e `/explorar` → conferir fotos carregadas (`0` quebradas) e preços FIPE reais; confirmar na aba Network **`0` downloads `.glb`/`.hdr`**.
2. Abrir `/garagem` → confirmar estado anônimo seguro, testar cadastro/login (se aplicável em conta de teste), clicar em **Inspecionar palco 3D** e confirmar carregamento único de `fiat-uno-2001-bma.glb` + `studio_small_09_1k.hdr` sem erros no Console/CSP.

---

## 5. Observabilidade, Sinais de Alerta e Runbook de Incidentes / Rollback

### 5.1 Observabilidade Nativa (`R$ 0`) e Correlação

Sem adicionar ferramentas pagas ou envio de dados pessoais a terceiros, a operação apoia-se em:
- **Vercel Runtime Logs & Function Metrics:** filtráveis por prefixo estruturado de rota (`[api/v1/health]`, `[api/v1/catalog]`, `[api/v1/compare]`, `[api/v1/auth/*]`, `[api/v1/me/*]`) e pelo cabeçalho **`X-Request-Id`** devolvido em todas as APIs (sucesso e erro).
- **Redação automática de dados sensíveis:** todos os erros logados passam por `sanitizeErrorMessage()` (`src/infrastructure/db/env.ts`), mascarando `postgres://user:pass@`, `Bearer ***`, hashes `scrypt$***` e parâmetros `password|secret|token|code_verifier`.
- **Health Check (`/api/v1/health`):** retorna `status` (`ok` | `degraded`), `endpointFingerprint` (SHA-256 truncado de `host/db`, sem expor host real), `tablesCount`, `activeVersionsCount`, `withFipeCount`, `latestReferenceMonth` e `diagnosticCode`.
- **Auditoria de banco sob demanda:** `pnpm run db:verify` (TLS + PG18) e `pnpm run db:storage-audit` (uso por tabela vs teto `768 MB`).

### 5.2 Sinais de Alerta e Diagnóstico de `diagnosticCode` (`/api/v1/health`)

| `diagnosticCode` | `status` | Causa Raiz Provável | Ação Corretiva Imediata |
|---|---|---|---|
| `ok` | `ok` | Operação normal; verificar se `endpointFingerprint === "6c099a60"` e `tablesCount === 29`. | Nenhuma. Se `activeVersionsCount === 0`, verificar se a URL aponta para branch vazio. |
| `not_configured` | `ok` | `DATABASE_URL` ausente ou vazia no ambiente Vercel. | Configurar `DATABASE_URL` (pooled, `sslmode=require`) no escopo correto da Vercel e executar **Redeploy**. |
| `invalid_url` | `degraded` | URL malformada, protocolo diferente de `postgres://`/`postgresql://`, ou ausência de `sslmode=require\|verify-ca\|verify-full` em host remoto. | Corrigir `DATABASE_URL` garantindo `?sslmode=require` (ou `verify-full`) e sem caracteres truncados; executar **Redeploy**. |
| `auth_failed` | `degraded` | Erro PostgreSQL `28P01` / `28000` (senha rotacionada, role incorreta ou credencial revogada no Neon). | Validar credencial na branch Neon `6c099a60`, atualizar `DATABASE_URL` na Vercel (somente com autorização para rotação) e fazer **Redeploy**. |
| `missing_schema` | `degraded` | Erro PostgreSQL `42P01` / `42703` (branch Neon novo sem Migration `0000` aplicada ou apontando para banco errado). | Conferir `endpointFingerprint`; se for o alvo correto, aplicar `pnpm run db:migrate` com `DATABASE_URL_UNPOOLED` após autorização explícita. |
| `connection_error` | `degraded` | Indisponibilidade transitória do endpoint Neon, suspensão por cota de CU-hours atingida, ou timeout de rede. | Checar status/uso no Console Neon (`sa-east-1`). Se cota de compute atingida, ver Seção 5.5; se indisponibilidade Neon, aguardar recuperação e revalidar `/api/v1/health`. |

**Outros sinais operacionais para monitorar no painel Vercel / Neon:**
- **Taxa de HTTP `5xx` > 1%** ou picos de HTTP `403` (`CSRF_REJECTED`) pós-deploy → suspeitar imediatamente de `NEXT_PUBLIC_APP_URL` ausente ou divergente do domínio real.
- **Picos de HTTP `429`** em `/api/v1/auth/*` → abuso ou tentativa de brute-force contida pelo `SlidingWindowRateLimiter` (confirmar que Deployment Protection está ativo).
- **Armazenamento Neon > `600 MB` (aviso) / `> 768 MB` (bloqueio automático G6)** → congelar expansão ETL e auditar tabelas com `pnpm run db:storage-audit`.

### 5.3 Runbook de Rollback Instantâneo da Aplicação (Vercel)

> **Princípio SRE:** reverter código na Vercel **não** reverte dados ou DDL no PostgreSQL. Como a v1 mantém a Migration `0000` intacta e retrocompatível, o rollback de aplicação é **seguro e instantâneo (< 1 minuto)**.

1. **Contenção imediata (Painel Vercel):**
   - Acessar **Vercel Dashboard → Projeto RPM → Deployments**.
   - Localizar o último deployment de **Production** com status `Ready` comprovadamente saudável.
   - Abrir o menu `⋯` → **Instant Rollback** (ou **Promote to Production**).
2. **Alternativa via CLI (somente com autorização explícita do usuário):**
   - Listar deployments recentes: `vercel ls`
   - Executar rollback para o deployment anterior verificado: `vercel rollback <deployment-url-ou-id>`
3. **Validação pós-rollback:**
   - Reexecutar os smoke tests da Seção 4.3 (`/api/v1/health`, `/api/v1/auth/me`, `/robots.txt`, `/garagem`).
   - Preservar os logs sanitizados do deployment com falha (nunca apagar evidências) para análise de causa raiz antes de novo deploy.

### 5.4 Runbook de Recuperação de Schema e ETL (Neon Free)

1. **Falha durante execução de ETL (`pnpm run etl:run`):**
   - O pipeline executa `staging → validação Zod → normalização → deduplicação → upsert atômico em transação` e grava trilha em `data_imports`.
   - Em caso de erro de fonte externa ou validação, a transação sofre `ROLLBACK` automático, **preservando integralmente o lote publicado anterior** (Gate G7).
   - Ação: inspecionar o registro mais recente em `data_imports` (`status = 'failed'`), corrigir o parâmetro/fonte, validar primeiro com `--dry-run` (`pnpm run etl:run -- --dry-run`) e somente após confirmação reaplicar a carga idempotente.
2. **Corrupção acidental de dados ou alteração indevida no banco Neon:**
   - **Nunca** restaurar diretamente sobre produção sem testar antes e sem autorização explícita do usuário.
   - **Procedimento seguro via Neon Branching + Point-in-Time Restore (PITR):**
     1. Consultar no Console Neon a janela de retenção de histórico efetivamente disponível no plano Free atual (não assumir janela superior à exibida no painel; *RPO/RTO não foram testados em exercício de restauração — validar antes de assumir metas rígidas*).
     2. Criar um **branch isolado** a partir do timestamp imediatamente anterior ao incidente (usando o recurso *Restore / Branch from timestamp* do Neon).
     3. Validar nesse branch isolado `pnpm run db:verify`, integridade das `29` tabelas, contagem de `vehicle_versions`/`fipe_current_snapshots` e dados de `users`/`garage_vehicles`.
     4. Somente após aprovação explícita do usuário, promover a restauração ou redirecionar `DATABASE_URL` e revalidar `/api/v1/health` (`endpointFingerprint` atualizado).
3. **Reconstrução determinística do catálogo (se necessário em ambiente limpo):**
   - `pnpm run db:verify` → `pnpm run db:migrate` (cria as `29` tabelas + `9` constraints críticas de `migrations/0000_cool_professor_monster.sql`) → `pnpm run etl:run -- --source=all --window-months=36` → `pnpm run db:storage-audit` → `pnpm run test:integration`.
   - *Atenção:* esse fluxo reconstrói catálogo/FIPE/PBEV/curadoria, mas **não** recupera contas ou registros pessoais da garagem (`users`, `garage_*`), que dependem exclusivamente de PITR/snapshot Neon.

### 5.5 Plano de Mitigação de Cotas (Orçamento `R$ 0`)

| Cenário de Saturação | Sintoma | Mitigação Reversível Sem Custo (`R$ 0`) |
|---|---|---|
| **Neon Storage aproximando-se de `768 MB`** | `db:storage-audit` > `78%` do teto seguro (`> 600 MB`) ou bloqueio em `768 MB` | (1) Congelar novas cargas `--all-cars-pages`; (2) Reduzir `--window-months` (ex.: `36` → `24` meses na janela quente FIPE); (3) Auditar crescimento de `fipe_prices` e `sessions`/`verification_tokens` expirados; nunca contratar upgrade sem aprovação. |
| **Neon Compute (CU-hours) alto** | Aumento de latência ou aviso no Console Neon | (1) Verificar taxa de *cache hit* nas rotas GET (`s-maxage=300`); (2) Garantir ausência de polling desnecessário no frontend ou crawlers (checar Deployment Protection e `robots.txt`); (3) Avaliar aumento de `s-maxage` para `600–900 s` em catálogo/mercado (dados FIPE atualizam mensalmente). |
| **Vercel Hobby Bandwidth / Invocations** | Aviso de cota no painel Vercel Usage | (1) Confirmar `Cache-Control: immutable` nos arquivos `9,07 MB` GLB e `1,54 MB` HDRI e manter opt-in manual no palco `/garagem`; (2) Manter **Deployment Protection** para impedir tráfego automatizado de bots sobre rotas serverless e ativos 3D. |

---

## 6. Riscos Residuais Aceitos e Próximas Evoluções Pós-v1

Todos os riscos abaixo foram analisados em conjunto com **SENTINEL**, **AURA**, **NEXUS** e **PRIME**, sendo considerados **aceitáveis para o lançamento privado/pessoal v1 (`R$ 0`)** e mapeados com gatilho claro de resolução:

1. **CLS em hidratação assíncrona (`/`, `/comparar?v=...`, `/simuladores?v=...`):**
   - *Evidência honesta:* medido CLS de `0,89` em `/` (prod), `0,39` em `/comparar?v=...` e `0,16` em `/simuladores?v=...` devido à entrada assíncrona de blocos após carga de dados client-side (enquanto LCP permanece excelente em `64–2.056 ms`).
   - *Próxima evolução:* reservar altura mínima determinística nos skeletons/containers iniciais e hidratar dados críticos da dobra superior via Server Components / `initialData` do React Query para levar CLS a `<= 0,10` em todas as rotas.
2. **Rate Limiter in-memory por processo (`SlidingWindowRateLimiter`):**
   - *Contexto (`ADR-0004` / SENTINEL):* adequado para uso pessoal/baixo tráfego em Vercel Hobby (`maxKeys = 5.000`, eviction `O(1)`), porém não compartilhado entre múltiplas instâncias serverless simultâneas.
   - *Gatilho de evolução:* antes de qualquer abertura pública de alta concorrência, migrar para armazenamento distribuído (ex.: tabela dedicada com janela curta ou KV/Redis gratuito compatível com orçamento aprovado).
3. **Bloqueio jurídico Gate G1 para exposição pública de dados FIPE:**
   - *Contexto (`ADR-0003`):* publicação pública aberta de cotações FIPE permanece bloqueada até autorização formal da Fundação FIPE ou substituição do adaptador `FipeDataProvider` por fonte de licença aberta inequívoca.
   - *Controle vigente:* `robots.ts` + `X-Robots-Tag: noindex, nofollow` + Vercel Deployment Protection.
4. **Cotas por usuário e paginação na Garagem Pessoal (`ADR-0004`):**
   - *Próxima evolução:* instituir tetos explícitos por conta (ex.: `50` veículos na garagem e `5.000` lançamentos) e paginação cursor-based em históricos extensos de manutenção/abastecimentos antes de escala multiusuário.
5. **Hardening de CSP (`script-src` com nonce) e Supply Chain do CI:**
   - *Próxima evolução:* migrar `script-src 'self' 'unsafe-inline'` em `next.config.ts` para CSP com nonce por requisição (mantendo compatibilidade com cache de páginas públicas); adicionar `permissions: { contents: read }` e fixar ações de terceiros por commit SHA em `.github/workflows/ci.yml`; remover a variável legada não utilizada `AUTH_SECRET` de `.env.example` (ou documentá-la explicitamente como reservada).
6. **Expansão progressiva de cobertura G4 e catálogo 3D G8:**
   - *Próxima evolução:* ampliar gradualmente o matching automatizado PBEV + fichas curadas e novos modelos 3D licenciados (verificando sempre o teto de `768 MB` via `db:storage-audit` e o orçamento de egress da Vercel antes de adicionar novos GLBs).
7. **Teste prático de restauração Neon (DR Drill):**
   - *Próxima evolução:* executar um exercício controlado de restauração PITR em branch isolado (com autorização explícita) para medir e documentar RPO/RTO reais em vez de depender apenas da documentação da plataforma.
