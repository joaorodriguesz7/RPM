# ADR-0002 — Fundação do Monólito Modular, Schema Drizzle Pós-G6, Motores Determinísticos e Design System Autoral

- **Status:** Aceita (Fase 2 concluída; sujeita a revisão visual humana da logo transparente e decisões G1/G4 antes da Fase 3/4)
- **Data:** 2026-12-11
- **Fase:** Fase 2 — Fundação do Monólito, Design System Base & Motores Puros

---

## 1. Contexto

Após a homologação prática da Fase 1 (ADR-0001), estabeleceu-se a fundação do aplicativo web mantendo orçamento **R$ 0**, zero dados fictícios, segurança por padrão e separação rigorosa entre domínio puro, infraestrutura e interface.

---

## 2. Decisões

### D1. Stack validada com zero vulnerabilidades e zero conflitos de peer
- **Web & UI:** `next@16.5.1` (App Router + Turbopack), `react@19.3.1`, `tailwindcss@4.3.5`, `@radix-ui/react-{dialog,popover,tabs,tooltip}`, `motion@15.0.2`, `lucide-react@1.89.0`, `sharp@0.35.6`.
- **Domínio & Dados:** `decimal.js@10.6.0`, `zod@4.6.7`, `drizzle-orm@0.45.4`, `drizzle-kit@0.31.11`, `@neondatabase/serverless@1.2.2`.
- **Qualidade & CI:** `typescript@5.9.3` (`strict`, `noUncheckedIndexedAccess`, `noImplicitOverride`), `eslint@9.39.5` + `eslint-config-next@16.5.1`, `vitest@4.1.12`, `@testing-library/react@16.3.3`, GitHub Actions (`.github/workflows/ci.yml`).
- **Supply chain:** `pnpm-workspace.yaml` autoriza explicitamente `allowBuilds: { esbuild: true, sharp: true }` e aplica override `@esbuild-kit/core-utils>esbuild >= 0.25.0`, resultando em **`0` vulnerabilidades** (`pnpm audit --audit-level=moderate`) e **`0` conflitos de peer** (`pnpm peers check`).

### D2. Motores de cálculo puros e determinísticos
- Implementados 7 motores independentes de React/Next/ORM em `src/modules/simulations/domain/` e `src/modules/comparison/domain/`: `FinanceEngine` (`finance-v1.0`), `AmortizationEngine` (`amortization-v1.0`), `ConsortiumEngine` (`consortium-v1.0`), `FuelEngine` (`fuel-v1.0`), `OwnershipEngine` (`ownership-v1.0`), `DepreciationEngine` (`depreciation-v1.0`) e `ComparisonEngine` (`comparison-v1.0`).
- **Regras invariantes:**
  - Aritmética integralmente em `Decimal` (`ROUND_HALF_UP`, precisão 28 dígitos), jamais `float` canônico.
  - Ajuste documentado de centavos na última parcela garantindo saldo final `0.00` e soma das amortizações igual ao principal `PV`.
  - Conferência de referência Banco Central (Price R$ 50.000,00 em 48x a 1,50% a.m. = **R$ 1.468,75** exatos).
  - `OwnershipEngine` exige escolha explícita `accountingMode: 'cashflow' | 'economic'` para impedir dupla contagem entre compra/financiamento e depreciação.
  - `ComparisonEngine` preserva `globalWinner: null`, marca `incompatible_methodology` em ciclos/protocolos distintos e diferencia `unknown` de `absent`.

### D3. Schema relacional Drizzle ORM (29 tabelas) alinhado ao Gate G6
- Modelado em `src/infrastructure/db/schema.ts` com migration SQL gerada em `migrations/0000_cool_professor_monster.sql` (`drizzle-kit check` PASS).
- Valores monetários exclusivamente em `bigint` centavos (`price_cents`, `amount_cents`, `total_cost_cents`) com constraints `CHECK (> 0)` / `CHECK (>= 0)`.
- `fipe_prices` incorpora as descobertas reais da Fase 1: `is_zero_km boolean not null default false`, `model_year smallint` nullable, `UNIQUE NULLS NOT DISTINCT` (PostgreSQL 15+ / Neon) e tabela dedicada `fipe_current_snapshots` para rankings instantâneos mantendo o armazenamento na janela quente dentro da margem do Neon Free.
- `getDb()` é lazy e server-only: não quebra build/import quando `DATABASE_URL` não está configurada e lança `DomainError(503)` se invocada sem ambiente.

### D4. Segurança de borda e cabeçalhos HTTP
- `next.config.ts` configura `poweredByHeader: false`, `Content-Security-Policy` (compatível com workers/blobs para futura cena 3D sem relaxar `object-src`/`frame-ancestors`), `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy` e `Permissions-Policy`.
- Route Handlers `/api/v1/health` e `/api/v1/simulations/[type]` aplicam `z.strictObject`, limite de payload de 64 KB, `Cache-Control: no-store`, `X-Request-Id` UUID e envelope padronizado sem stack traces ou PII.

### D5. Identidade visual, logo oficial e regra de zero dados fictícios
- Logo oficial `references/rpm-logo-oficial.webp` convertida via script reproduzível (`scripts/brand/prepare-logo-assets.ts`) com remoção de fundo por flood-fill + color un-matting de bordas (eliminando halo branco sobre `#090A0C`) sem qualquer redesenho da geometria original, gerando `public/brand/rpm-logo-mark.{webp,png}`, `src/app/icon.png` e `src/app/apple-icon.png`.
- `AppShell` preserva exatamente 6 áreas (`Início`, `Explorar`, `Comparar`, `Mercado`, `Simuladores`, `Minha garagem`), contraste WCAG AA (`#8C1025` em ações com texto `#F2F1F0`; `#DC7387` para acentos textuais/foco), `MotionConfig reducedMotion="user"`, e estados honestos sem nenhum dado fictício nas telas dependentes das Fases 3–5.

---

## 3. Consequências

- **Positivas:** o monólito compila em produção (`next build`), possui 58 testes automatizados cobrindo homologação, domínio, API e UI, e o módulo `/simuladores` já opera ponta a ponta com os motores reais.
- **Pendências para próximas fases:** aprovação visual humana da logo transparente recortada; aplicação real da migration `0000` em branch Neon Free (Fase 3); auditoria visual em navegador real nos 4 breakpoints (`390/768/1024/1440 px`) com Playwright/`axe-core`; desbloqueio humano dos Gates G1 e G4 antes da liberação pública de Mercado e Comparador.
