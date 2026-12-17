# ADR-0004 — Autenticação, Isolamento de Garagem Pessoal, LGPD e Gate G8 (Ruby Studio 3D)

- **Status:** Aprovado e implementado (Fase 5)
- **Data:** 2026-12-16
- **Relacionado:** `ADR-0001`, `ADR-0002`, `ADR-0003`, `docs/02-ARQUITETURA.md`, `docs/05-GARAGEM-3D.md`, `docs/07-QUALIDADE-E-SEGURANCA.md`

---

## Contexto

Na Fase 5, o RPM introduz identidade pessoal opcional (favoritos sincronizados e **Minha Garagem** com veículos vinculados ao catálogo real, manutenção, abastecimentos, despesas e odômetro) e o palco 3D **Ruby Studio Nível 3** (Gate G8), mantendo rigorosamente:

1. **Orçamento operacional `R$ 0`** (sem SaaS pagos de autenticação, sem storage pago adicional e sem alteração destrutiva no Neon Free `6c099a60`).
2. **Consulta pública aberta sem login** para `/`, `/explorar`, `/comparar`, `/mercado` e `/simuladores`.
3. **Privacidade mínima (LGPD):** zero coleta de placa, Renavam ou CPF; portabilidade (exportação JSON) e eliminação total de conta.
4. **Segurança OWASP ASVS L2:** isolamento estrito por `ownerId` (anti-IDOR), proteção CSRF fail-closed, proteção contra brute-force e Pre-Account Takeover.

---

## Decisões Arquiteturais

### D1 — Autenticação Dual (E-mail/Senha `scrypt` + Google OAuth 2.0 PKCE Opcional) sobre o Schema Existente
- **Decisão:** Utilizar as tabelas já provisionadas na Migration `0000` (`users`, `accounts`, `sessions`, `verification_tokens`) sem exigir nova migration na branch Neon de produção:
  - **Sessões opacas em banco (`sessions`):** token aleatório CSPRNG de 256 bits no cookie `rpm_session` (`HttpOnly; SameSite=Lax; Path=/` + `Secure` em produção, TTL de 14 dias), armazenando exclusivamente `SHA-256(token)` no PostgreSQL para revogação instantânea e rotação de sessão em login/cadastro.
  - **Credenciais (`scrypt` nativo Node.js):** `crypto.scrypt` (`N=16384, r=8, p=1, keylen=64`) com salt CSPRNG de 16 bytes, `timingSafeEqual` e verificação dummy em e-mail inexistente para mitigar enumeração por timing; persistido em `accounts` (`provider = 'credentials'`).
  - **Google OAuth 2.0 PKCE S256:** habilitado automaticamente quando `AUTH_GOOGLE_ID` e `AUTH_GOOGLE_SECRET` estiverem configurados; utiliza `state` + `code_verifier` de uso único em `verification_tokens` (com limpeza oportunista de expirados) e exige `email_verified = true` e `NEXT_PUBLIC_APP_URL` explícita em produção.
  - **Prevenção de Pre-Account Takeover (fail closed):** `upsertGoogleUser` rejeita com HTTP `409 CONFLICT` qualquer tentativa de vinculação silenciosa por e-mail sobre uma conta `credentials` pré-existente não verificada.

### D2 — Hardening de Fronteira HTTP (CSRF, Rate Limit, IDOR e LGPD)
- **CSRF (`assertSameOriginMutation`):** aplicado a todas as mutações (`POST`/`PATCH`/`DELETE`), rejeitando qualquer `Sec-Fetch-Site !== 'same-origin'`, desconsiderando `X-Forwarded-Host` quando `NEXT_PUBLIC_APP_URL` está configurada, exigindo `https:` em produção e falhando fechado (`403`) na ausência simultânea de `Origin`, `Referer` e `X-Requested-With: RPM`.
- **Rate Limiting:** `SlidingWindowRateLimiter` com teto rígido (`maxKeys = 5.000`, prune a cada 60 s e eviction `O(1)`), leitura de IP por cabeçalhos de borda confiáveis / último hop (`at(-1)`) de `X-Forwarded-For`, e throttle secundário por e-mail normalizado no login (`429` + `Retry-After`) e nos fluxos OAuth.
- **Cache privado:** `Cache-Control: private, no-store` e `X-Request-Id` em 100% dos endpoints `/api/v1/auth/*` e `/api/v1/me/*` (sucesso e erro).
- **IDOR e Domínio Financeiro:** todas as consultas e mutações filtram explicitamente por `ownerId = session.user.id`; sub-recursos (`services`, `refuels`, `expenses`, `odometer`) validam posse do veículo pai antes de operar (`404` uniforme); valores monetários convertidos via `Decimal.js` para `bigint` centavos; cálculo de consumo real percorre abastecimentos em ordem cronológica global do veículo, reiniciando a âncora na troca de combustível ou unidade (`km/l` vs `kWh/100km`).
- **LGPD:** `GET /api/v1/me/export` exporta exclusivamente os dados do titular (sem hashes de senha, tokens de sessão ou OAuth); `DELETE /api/v1/me` exige confirmação explícita `{ confirm: "EXCLUIR" }`, remove em cascata via PostgreSQL `ON DELETE CASCADE`, revoga o cookie e purga caches locais (`['favorites']`, `['garage']`).

### D3 — Ruby Studio 3D (Gate G8) Self-Hosted, Lazy-Loaded e Sem Modelos Genéricos
- **Decisão:** Hospedar ativos estáticos licenciados em `public/assets/3d/` (`fiat-uno-2001-bma.glb`, CC BY 4.0, `9,07 MB`; `studio_small_09_1k.hdr`, CC0 1.0, `1,54 MB`) com manifesto verificado por SHA-256, guarda de prefixo `/assets/3d/`, CSP `connect-src 'self' blob:` e isolamento de bundle exclusivo em `/garagem` (`next/dynamic({ ssr: false })`). Veículos sem GLB homologado exibem foto verificada do catálogo no palco Ruby Studio com 100% da garagem funcional.

---

## Riscos Residuais Aceitos (Não Bloqueantes)
- Rate limiter in-memory é por instância/processo; antes de escalar para tráfego multi-instância elevado, migrar para armazenamento distribuído (ex.: Redis/Upstash ou tabela dedicada).
- Quotas por usuário em coleções da garagem (ex.: teto de 50 veículos / 5.000 lançamentos) e paginação de históricos extensos ficam planejadas para o endurecimento de produção na Fase 6.
