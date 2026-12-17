# Gate G8 — Relatório de Homologação 3D (Ruby Studio Nível 3 · Multi-Modelo)

- **Última atualização:** 2026-12-16 (Fase 7 — expansão para `4` modelos licenciados)
- **Status do Gate G8:** **APROVADO (`4` Modelos Reais CC BY 4.0 + HDRI CC0 1.0 + Fallback Fotográfico Honesto)**
- **Referência normativa:** `docs/05-GARAGEM-3D.md` e `docs/03-DADOS-E-HOMOLOGACAO.md`

---

## 1. Inventário de Ativos Licenciados (Self-Hosted Estático, 0 Bytes no PostgreSQL)

Todos os arquivos 3D e de iluminação permanecem hospedados como ativos estáticos versionados sob `public/assets/3d/` (`Cache-Control: public, max-age=31536000, immutable`), com manifesto auditável (`public/assets/3d/manifest.json`), sem hotlinking de terceiros, sem binários no Neon PostgreSQL e com orçamento operacional **`R$ 0`**.

### 1.1 Modelos 3D Homologados (`4` veículos reais do catálogo)

| Modelo / Asset ID | Autor & Licença | Tamanho | Geometria / Materiais | SHA-256 | Regra de Correspondência Estrita |
|---|---|---:|---|---|---|
| **Fiat Uno 2001** (`fiat-uno-2001-bma-cc-by-4`) | [B.M.A](https://sketchfab.com/B.M.A) · **CC BY 4.0** ([Sketchfab](https://sketchfab.com/3d-models/fiat-uno-2001-cf685e42e7b54f348f6d5c145f1175dc)) | `9,07 MB` (`9.511.980 B`) | `110.209` tri · `32` meshes · `4` mat · `7` tex | `ce1074022a5e149ff852e37bf4e8e3d07e4794b2da51baf6f4a5cd9dc127d7c0` | `generation_representative`: Fiat Uno 1ª geração Tipo 146 / Mille (`<= 2013`, excluindo Novo Uno / Evo / Way / Attractive / Vivace / Sporting / Drive / Ciao) |
| **Honda Civic 5ª Geração (EG6)** (`honda-civic-eg6-rifdanzz-cc-by-4`) | [rifdanzz](https://sketchfab.com/rifdanzz) · **CC BY 4.0** ([Sketchfab](https://sketchfab.com/3d-models/1991-honda-civic-eg6-f81da34570b145deb463fa091604d251)) | `1,60 MB` (`1.677.568 B`) | `21.594` tri · `39` meshes · `11` mat · `1` tex | `0bf94a7d3d3f6dd574a64b15c08820735cdaf78a7213d4d747af438a886d3710` | `generation_representative`: Honda Civic 5ª geração (`1991–1995`, excluindo G6–G11) |
| **Peugeot 208 (2ª geração · CMP)** (`peugeot-208-muha692-cc-by-4`) | [muha692](https://sketchfab.com/muha692) · **CC BY 4.0** ([Sketchfab](https://sketchfab.com/3d-models/peugeot-208-low-poly-1acd0a4c70ea47888040f0c2cda3f408)) | `1,46 MB` (`1.526.372 B`) | `20.522` tri · `7` meshes · `6` mat · `6` tex | `03d74d757224929528c6be9096583596b1a3b963daec7d2482d8595f33e55b3d` | `generation_representative`: Peugeot 208 2ª geração (`>= 2020`, excluindo 1ª geração `2013–2019`) |
| **Lamborghini Gallardo** (`lamborghini-gallardo-alieeen-cc-by-4`) | [ALIEEEN](https://sketchfab.com/ALIEEEN) · **CC BY 4.0** ([Sketchfab](https://sketchfab.com/3d-models/free-lamborghini-gallardo-2004-e6a7d7e98f4c46ca841eb930184b0f09)) | `6,36 MB` (`6.665.604 B`) | `82.146` tri · `43` meshes · `26` mat · `36` tex | `8f249dffc5ffbdf03044ee22829b8fdf1a6b71bcf5160a2b4e13fba605919e57` | `generation_representative`: Lamborghini Gallardo 1ª geração Coupé |

- **Candidatos auditados e rejeitados na curadoria (Fase 7):**
  - `1995 Honda Civic DX (Substep)` — rejeitado por descrição declarar origem extraída de jogo e possuir apenas 1 material sem texturas.
  - `Toyota Hilux (David_Holiday)` — rejeitado por fragmentação de `328` meshes (`328` draw calls) acima do orçamento gráfico alvo.

### 1.2 Iluminação HDRI de Estúdio

| Campo | Valor Verificado |
|---|---|
| **Asset ID** | `polyhaven-studio-small-09-1k` (`public/assets/3d/hdri/studio_small_09_1k.hdr`) |
| **Fonte / Autor** | [Poly Haven — Studio Small 09](https://polyhaven.com/a/studio_small_09) (Sergej Majboroda) |
| **Licença** | **CC0 1.0 (Domínio Público)** (`https://creativecommons.org/publicdomain/zero/1.0/`) |
| **MD5 / SHA-256** | MD5 `d5d7eb9d26d341d6aa4d11c1a54fd97c` · SHA-256 `e7cfda5f4e98e623db12b8bfd0184e048488e4855d9c83e2751fb44a32e80c45` |
| **Tamanho** | **`1.615.248` bytes (`1,54 MB`)** |

---

## 2. Dependências 3D e Isolamento de Bundle

- **Pacotes instalados (MIT, compatíveis com React `19.3.1` e Next.js `16.5.1`):** `three@0.187.0`, `@react-three/fiber@9.8.2`, `@react-three/drei@10.7.9`, `@types/three@0.187.0` (`pnpm audit --audit-level=moderate`: **`0` vulnerabilidades**).
- **Isolamento estrito:** `three`, `@react-three/fiber`, `@react-three/drei` e `GLTFLoader` são importados exclusivamente em `src/engine3d/ruby-studio-canvas.tsx`, carregado sob demanda via `next/dynamic({ ssr: false })` somente em `/garagem` após existência de ativo homologado ou clique explícito do usuário. Todos os `4` GLBs são glTF 2.0 padrão (`extensionsUsed: []`), sem decoder Draco/WASM externo.

---

## 3. Medição Real em Navegador (Chrome Headless sobre `next start` Local)

- **Ambiente de teste:** macOS (Apple Silicon / ANGLE Metal WebGL 2), Google Chrome Headless (`--headless=new`), build de produção `Next.js 16.5.1`.

| Cenário / Modelo | Requisições 3D pré-clique | Tempo de carga | FPS medido (`rAF` em transição) | Erros Console / CSP |
|---|---:|---:|---:|---:|
| **Rotas públicas (`/`, `/explorar`, `/comparar`, `/mercado`, `/simuladores`)** | `0` | N/A | N/A | `0` / `0` |
| **Fiat Uno 2001** (Desktop `1440×900` & Mobile `390×844`) | `0` | `0,8 s` GLB (`2,5 s` total) | **`60 FPS`** (`16,66 ms/frame`) | `0` / `0` |
| **Honda Civic 5ª Geração (EG6)** (Desktop `1440×900`) | `0` | `0,2 s` GLB (`1,6 s` troca) | **`60 FPS`** | `0` / `0` |
| **Peugeot 208 (2ª Geração · CMP)** (Desktop `1440×900`) | `0` | `0,1 s` GLB (`1,6 s` troca) | **`60 FPS`** | `0` / `0` |
| **Lamborghini Gallardo** (Desktop `1440×900`) | `0` | `0,7 s` GLB (`1,8 s` troca) | **`60 FPS`** | `0` / `0` |

---

## 4. Política Visual, Resiliência e Limitações Honestamente Declaradas

- **Showroom Gate G8 acoplado fora do canvas:** no modo demonstração de `/garagem`, o seletor `Showroom Gate G8 (4)` fica posicionado abaixo do palco 3D para que os 4 veículos permaneçam 100% desobstruídos em Desktop e Mobile, com `.dispose()` explícito de geometrias/materiais/texturas a cada troca de modelo.
- **Limitação declarada:** os demais modelos do catálogo sem GLB homologado continuam operando em **modo fotográfico honesto** no palco Ruby Studio, sem jamais substituir por carroceria genérica ou geração incorreta.
