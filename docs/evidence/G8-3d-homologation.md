# Gate G8 — Relatório de Homologação 3D (Ruby Studio Nível 3)

- **Data:** 2026-12-16
- **Fase:** Fase 5 (Autenticação, Conta e Garagem 3D Nível 3)
- **Status do Gate G8:** **APROVADO (Prova de Conceito Real Licenciada + Fallback Fotográfico Honesto)**
- **Referência normativa:** `docs/05-GARAGEM-3D.md` e `docs/03-DADOS-E-HOMOLOGACAO.md`

---

## 1. Inventário de Ativos Licenciados (Self-Hosted Estático, 0 Bytes no PostgreSQL)

Todos os arquivos 3D e de iluminação permanecem hospedados como ativos estáticos versionados sob `public/assets/3d/` com manifesto auditável (`public/assets/3d/manifest.json`), sem hotlinking de terceiros, sem binários no Neon PostgreSQL e com orçamento operacional **`R$ 0`**.

### 1.1 Modelo 3D Homologado — Veículo Real

| Campo | Valor Verificado |
|---|---|
| **Asset ID** | `fiat-uno-2001-bma-cc-by-4` |
| **Título** | Fiat Uno 2001 (1ª geração · Tipo 146 / Mille) |
| **Arquivo local** | `public/assets/3d/models/fiat-uno-2001-bma.glb` |
| **Fonte primária** | [Sketchfab — Fiat Uno 2001](https://sketchfab.com/3d-models/fiat-uno-2001-cf685e42e7b54f348f6d5c145f1175dc) |
| **Espelho público auditado** | `allenai/objaverse` (`glbs/000-009/cf685e42e7b54f348f6d5c145f1175dc.glb`) |
| **Autor** | [B.M.A](https://sketchfab.com/B.M.A) |
| **Licença** | **CC BY 4.0** (`http://creativecommons.org/licenses/by/4.0/`) |
| **SHA-256** | `ce1074022a5e149ff852e37bf4e8e3d07e4794b2da51baf6f4a5cd9dc127d7c0` |
| **Tamanho** | **`9.511.980` bytes (`9,07 MB`)** — dentro da faixa alvo `5–15 MB` |
| **Formato / Extensões** | glTF 2.0 binário (`glTF` v2, `Sketchfab-12.67.0`), `extensionsUsed: []` (zero decoder WASM externo) |
| **Geometria / Materiais** | `32` meshes, `32` primitivos, **`110.209` triângulos**, `4` materiais, `7` texturas, `0` animações |
| **Correspondência** | **`generation_representative`** — exclusivamente 1ª geração **Fiat Uno Tipo 146 / Mille** (`<= 2013`, excluindo `evo`, `attracti`, `way`, `vivace`, `sporting`, `drive`, `ciao`, `novo uno`). |

### 1.2 Iluminação HDRI de Estúdio

| Campo | Valor Verificado |
|---|---|
| **Asset ID** | `polyhaven-studio-small-09-1k` |
| **Arquivo local** | `public/assets/3d/hdri/studio_small_09_1k.hdr` |
| **Fonte / Autor** | [Poly Haven — Studio Small 09](https://polyhaven.com/a/studio_small_09) (Sergej Majboroda) |
| **Licença** | **CC0 1.0 (Domínio Público)** (`https://creativecommons.org/publicdomain/zero/1.0/`) |
| **MD5 / SHA-256** | MD5 `d5d7eb9d26d341d6aa4d11c1a54fd97c` (conferido contra API Poly Haven) · SHA-256 `e7cfda5f4e98e623db12b8bfd0184e048488e4855d9c83e2751fb44a32e80c45` |
| **Tamanho** | **`1.615.248` bytes (`1,54 MB`)** |

---

## 2. Dependências 3D e Isolamento de Bundle

- **Pacotes instalados (MIT, compatíveis com React `19.3.1` e Next.js `16.5.1`):** `three@0.187.0`, `@react-three/fiber@9.8.2`, `@react-three/drei@10.7.9`, `@types/three@0.187.0`.
- **Auditoria supply chain (`pnpm audit --audit-level=moderate`):** `No known vulnerabilities found`.
- **Isolamento estrito:** `three`, `@react-three/fiber`, `@react-three/drei` e `GLTFLoader` são importados exclusivamente em `src/engine3d/ruby-studio-canvas.tsx`, carregado sob demanda via `next/dynamic({ ssr: false })` somente em `/garagem` após existência de ativo homologado ou clique explícito do usuário.

---

## 3. Medição Real em Navegador (Chrome Headless sobre `next start` Local)

- **Ambiente de teste:** macOS (Apple Silicon / ANGLE Metal WebGL 2), Google Chrome Headless (`--headless=new`), build de produção `Next.js 16.5.1` em `http://127.0.0.1:3099`.

| Cenário / Viewport | Requisições 3D em `/` ou pré-clique | Ativos carregados após clique | Tempo de carga observado | FPS medido (`rAF` em transição) | Erros Console / CSP / ErrorBoundary |
|---|---:|---|---:|---:|---:|
| **Home (`/`)** | `0` (de `63` reqs) | N/A | N/A | N/A | `0` / `0` / N/A |
| **Desktop `1440×900` (`/garagem`)** | `0` pré-clique | `studio_small_09_1k.hdr` + `fiat-uno-2001-bma.glb` | `2.611 ms` (warm `0,8 s` GLB) | **`60 FPS`** (`16,66 ms/frame`, `91` frames) | `0` / `0` / `false` |
| **Mobile `390×844` (`/garagem`, DPR cap `1.5`)** | `0` pré-clique | `studio_small_09_1k.hdr` + `fiat-uno-2001-bma.glb` | `2.531 ms` (cache navegador) | **`60 FPS`** (`16,67 ms/frame`, `91` frames) | `0` / `0` / `false` |

---

## 4. Critérios Visuais, Resiliência e Limitações Honestamente Declaradas

- **Cena Ruby Studio:** fundo ciclorama escuro (`#0A0C10`), `ACESFilmicToneMapping` (`1.08`), iluminação IBL CC0 + `<Lightformer>` de estúdio com acento sutil Ruby (`#D1193E`), piso fosco com anel de calibração e `<ContactShadows>` assadas em `1` frame, `frameloop="demand"` em repouso, enquadramento adaptativo para mobile portrait, controle por mouse/toque/teclado (`1–4`, `←`/`→`, `R`) e `prefers-reduced-motion`.
- **Resiliência:** `RubyStudioErrorBoundary`, detecção WebGL2 com fallback automático para modo fotográfico, tratamento de `webglcontextlost`/`webglcontextrestored`, guarda de prefixo `/assets/3d/` e `dispose()` explícito de geometrias/materiais/texturas ao desmontar.
- **Limitação declarada:** apenas a 1ª geração **Fiat Uno (Tipo 146 / Mille)** possui GLB homologado nesta etapa; todos os demais modelos do catálogo utilizam **modo fotográfico honesto** no palco Ruby Studio com 100% das funções de garagem pessoal ativas, jamais substituindo por modelo genérico ou carroceria incorreta.
