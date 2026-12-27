# RPM — Auditoria de Excelência Visual, Automotive Precision & Qualidade (Fase 08)

- **Projeto:** RPM — Inteligência sobre rodas (`RPM-etapa-09`)
- **Fase:** Fase 08 — *Visual Excellence, Automotive Precision & Premium Experience*
- **Data da conclusão técnica:** 2026-12-18
- **Commit base (Antes):** `7406343` (Fase 7)
- **Orçamento operacional:** **`R$ 0`** (`0` dependências adicionadas, `0` serviços pagos, `0` alterações destrutivas no PostgreSQL Neon Free)
- **Veredito técnico final (Gate Independente SENTINEL):** **`READY`** (`0` achados `CRITICAL`, `0` `HIGH`, `0` `MEDIUM`) — *aprovação estética definitiva sujeita à validação humana do usuário.*

---

## 1. Diagnóstico Inicial (Baseline Antes da Fase 08)

A auditoria estática dos 82 arquivos de interface (`src/components/**` e `src/app/**`) somada à captura real em Chrome Headless (`1440×900` e `390×844` nas 7 rotas principais) revelou cinco bloqueios críticos (**P0**) e oportunidades estruturais (**P1**):

1. **P0.1 — Página inicial com cara de painel administrativo técnico:** o destaque superior exibia *"Dados rastreáveis de catálogo, FIPE e consumo oficial."* acompanhado de 3 caixas grandes de contadores (`584`, `583`, `30`), sem fotografia automotiva no hero e com excesso de cartões aninhados (*box-in-box*).
2. **P0.2 — Design system descentralizado:** **`1.400`** ocorrências literais de cores hexadecimais em arquivos TSX/TS (apesar de `globals.css` já definir tokens `--rpm-*`), dificultando manutenção e consistência de contraste.
3. **P0.3 — Densidade excessiva nos cards e descoberta travada:** em `/explorar`, o painel de filtros permanentemente aberto com 6 campos empurrava os cards abaixo da dobra; cada `VehicleCard` sobrepunha 4 badges sobre a fotografia e empilhava seletores compactos competindo com título e cotação FIPE.
4. **P0.4 — Legibilidade e ergonomia mobile:** **`103`** ocorrências de micro-textos (`9–10,5 px`), **`23`** controles compactos (`h-6`/`h-7`/`24–28 px`) e truncamento visível de `"Simulado..."` com reticências no dock inferior em `390 px`.
5. **P0.5 — Semântica e acessibilidade de controles:** **`28`** ocorrências de `<Link><Button>` aninhados no código-fonte (`24` elementos interativos aninhados no DOM de `/explorar`, `6` em `/`, `3` em `/explorar/[id]` e `1` em `/garagem`), violando HTML5 e WCAG 2.2.

---

## 2. Evolução Quantitativa Medida (Antes vs. Depois)

| Indicador de Higiene & Acessibilidade (`src/components/**` + `src/app/**`) | Antes (Fase 7) | Depois (Fase 8) | Delta |
| --- | ---: | ---: | --- |
| Cores hex literais em classes Tailwind/JSX | `1.400` | **`0`** | **`-100%`** |
| Cores hex totais em TSX/TS (apenas constantes JS ECharts/3D e `viewport.themeColor`) | `1.400` | **`19`** | **`-98,6%`** |
| Controles interativos aninhados (`<Link><Button>` no código) | `28` | **`0`** | **`-100%`** |
| Controles interativos aninhados no DOM real (`63` combinações rota × viewport) | `34` | **`0`** | **`-100%`** |
| Micro-textos `< 11 px` (`text-[9px]`..`text-[10.5px]`) | `103` | **`0`** | **`-100%`** |
| Controles interativos `< 32 px` (`h-6`/`h-7`/`24–28 px`) | `23` | **`0`** | **`-100%`** |
| Suíte automatizada Vitest (arquivos / testes) | `31` / `188` | **`32` / `194`** | **`+6` testes P8/WCAG** |
| Dependências adicionadas (`package.json`) | — | **`0`** | Orçamento `R$ 0` preservado |

*(Observação transparente: os únicos `19` hex remanescentes em `src/components` + `src/app` pertencem estritamente a APIs não-CSS — `ECHARTS_PALETTE` em `fipe-echarts-chart.tsx` [14], `FIPE_SERIES_COLORS` em `market-echarts-lazy.tsx` [4] e `viewport.themeColor` em `app/layout.tsx` [1] — além de `STUDIO_3D_PALETTE` [12] em `src/engine3d/ruby-studio-canvas.tsx` para materiais/luzes WebGL.)*

---

## 3. Problemas Críticos P0 Resolvidos

- **P0.1 (Página inicial editorial automotiva):** `HomeWorkspace` redesenhado com hero assimétrico `.rpm-studio-hero`, fotografia real licenciada de veículo do catálogo em iluminação de estúdio, headline *Automotive Precision*, **Comparador Rápido** protagonista logo abaixo, personalização honesta para usuários autenticados (Favoritos e Minha Garagem), Radar FIPE e Destaques em superfícies abertas (`Card variant="open"` / `.rpm-hairline`), e cobertura da base movida para a faixa secundária de transparência no rodapé.
- **P0.2 (Design system centralizado):** expansão integral de `:root` e `@theme inline` em `src/app/globals.css` (superfícies `rpm-bg`, `rpm-side`, `rpm-inset`, `rpm-surface`, `rpm-input`, `rpm-raised`, `rpm-elevated`, `rpm-hover`, `rpm-border`; escala Ruby Metallic calibrada AA/AAA; escala tipográfica `rpm-text`, `rpm-label`, `rpm-secondary`, `rpm-muted`; status semânticos; utilitários `@layer components` `.rpm-hairline`, `.rpm-glass`, `.rpm-glass-topbar`, `.rpm-glass-dock`, `.rpm-studio-hero`, `.rpm-studio-stage`, `.rpm-input`, `.rpm-safe-bottom`).
- **P0.3 (Progressive disclosure nos cards):** `VehicleCard` reestruturado em hierarquia rigorosa de 6 níveis (1. foto `16:10` limpa com único pill superior + botão Favoritar `h-10 w-10`; 2. fabricante/geração/modelo/versão; 3. cotação FIPE tabular em destaque + cobertura; 4. resumo técnico essencial; 5. seletores dinâmicos de Ano/Câmbio/Motorização com `min-h-[36px] sm:min-h-[32px]`; 6. ações alinhadas em `<ButtonLink>`), preservando 100% do agrupamento inteligente de famílias e gerações.
- **P0.4 (Legibilidade e ergonomia mobile):** alvos primários elevados para `44–48 px` em mobile (`Button`/`ButtonLink`, `.rpm-input`, dock mobile `min-h-[48px]` com `viewportFit: 'cover'` e `.rpm-safe-bottom`), zero micro-textos `< 11 px` e dock inferior sem truncamento (`Início · Explorar · Comparar · Mercado · Simulador · Garagem`).
- **P0.5 (Semântica e acessibilidade dos controles):** criação de `buttonVariants` e `ButtonLink` em `src/components/ui/button.tsx` e substituição de 100% das 28 ocorrências de `<Link><Button>` em 9 arquivos (`home-workspace`, `vehicle-detail-workspace`, `compare-workspace`, `garage-workspace`, `explore-workspace`, `vehicle-card`, `app-shell`, `not-found`, `market-workspace`).

---

## 4. Melhorias P1 Implementadas (Seções 7–19)

- **Primitivas UI & Motion (Seções 7 e 16):** refinamento de `Button`/`ButtonLink`, `Card` (`variant="default" | "elevated" | "open" | "studio"`), `Badge`, `Dialog`, `Popover`, `Tooltip`, `Tabs` (indicador ativo Ruby + transição `250 ms`), `Toast`, `Skeleton`, `EmptyState`, `ErrorState`, `StaleState`, `PageHeader`, `MetricCard`, `PeriodSelector`, `ProvenancePopover` (removida menção obsoleta à "Fase 3" e imposto `"Fonte"` no `aria-label`), `DifferenceFilter`, `SimulatorInput` e `AuthDialog`. Liquid Glass restrito a topbar, dock mobile, overlays, popovers, modais e controles flutuantes da garagem. Animações estritamente em `transform`/`opacity` com `@media (prefers-reduced-motion: reduce)`.
- **AppShell & Navegação (Seção 8):** sidebar desktop `236 px` com barra indicadora vertical Ruby à esquerda do item ativo; **trilho compacto de tablet (`76 px`, `md`–`lg`)** com `Tooltip` Radix acessível em cada item; dock inferior mobile com `.rpm-glass-dock`, safe areas e conformidade estrita WCAG 2.2 SC 2.5.3 (*Label in Name*).
- **Explorar & Fichas Técnicas (Seções 10 e 11):** barra de descoberta compacta com filtros avançados colapsáveis por padrão, chips removíveis de filtros ativos e fallback fotográfico editorial autoral honesto para veículos sem imagem; Ficha Técnica com hero `.rpm-studio-hero`, faixa aberta de 4 specs headline e distinção estrita `Desconhecido ≠ Ausente`.
- **Comparador (Seção 12):** barras superiores de identidade por slot (`Veículo 1..4` em Ruby, Platinum, Amber, Emerald) sem vencedor global arbitrário, alinhamento horizontal de fotos `16:10`, faixa de **Panorama inicial de diferenças** com barras visuais proporcionais em unidades compatíveis e `SpecTable` com cabeçalho `sticky top-0` e coluna de atributo `sticky left-0`.
- **Mercado FIPE (Seção 13):** terminal financeiro escuro com protagonismo tabular do valor FIPE, variação acumulada e mês de referência; estado vazio compacto com chips rápidos (altura reservada anti-CLS); ECharts com grade ultradiscreta, tooltip tabular Liquid Glass seguro (`escapeHtml`), gradiente Ruby sutil e preservação estrita de `connectNulls: false` e `smooth: false`; ranking em lista aberta `.rpm-hairline`.
- **Simuladores (Seção 14):** separação em 2 colunas (`Configuração e Premissas` vs `Resultados e Memória de Cálculo` sticky à direita), valor financeiro protagonista, barras proporcionais visuais e parâmetros opcionais expansíveis — sem modificar fórmulas nem motores determinísticos (`0` fetches no mount bare).
- **Minha Garagem — Ruby Studio 3D (Seção 15):** refinamento da direção de fotografia em `ruby-studio-canvas.tsx` (key softbox, spine strip, rim light Ruby traseiro, piso acetinado, `ContactShadows` 1-frame e transições esféricas suaves `THREE.Spherical` respeitando `prefers-reduced-motion`, mantendo `frameloop="demand"` e **60 FPS**); palco ocioso cinematográfico `.rpm-studio-stage`, controles flutuantes `.rpm-glass`, seletor `Showroom Gate G8 (4)` preservando os exatos 4 ativos CC BY 4.0 + HDRI CC0 e integração de abas pessoais lazy (`Favoritos`, `Comparações`, `Simulações`).

---

## 5. Arquivos Modificados e Criados

- **Tokens, Layout & Rota 404 (3):** `src/app/globals.css`, `src/app/layout.tsx`, `src/app/not-found.tsx`
- **Primitivas UI (9):** `src/components/ui/{button,card,dialog,popover,skeleton,states,tabs,toast,tooltip}.tsx`
- **Shell & Navegação (4):** `src/components/layout/{app-shell,brand-logo,page-header,search-command-dialog}.tsx`
- **Domínio & 6 Áreas (16):** `src/components/domain/{auth-dialog,compare-header,compare-workspace,difference-filter,explore-workspace,garage-stage-frame,garage-workspace,home-workspace,market-workspace,metric-card,period-selector,provenance-popover,simulator-input,spec-table,vehicle-card,vehicle-detail-workspace}.tsx`
- **Mercado, Simuladores & 3D (4):** `src/components/market/{fipe-echarts-chart,market-echarts-lazy}.tsx`, `src/components/simulators/simulators-workbench.tsx`, `src/engine3d/ruby-studio-canvas.tsx`
- **Testes (2):** `tests/ui/phase8-accessibility.test.tsx` *(novo — 6 testes de regressão P0/WCAG 2.2 AA)*, `tests/ui/domain-components.test.tsx` *(ajuste de query do `ProvenancePopover`)*
- **Documentação (2):** `docs/VISUAL-EXCELLENCE-AUDIT.md` *(novo)*, `docs/PROGRESSO.md` *(delta Fase 08)*
- **Intactos (`0` alterações):** `src/app/api/**`, `src/modules/**`, `src/shared/**`, `migrations/**`, `next.config.ts`, `src/app/robots.ts`, `package.json`, `public/assets/3d/manifest.json`.

---

## 6. Auditoria Visual Real (Chrome Headless) e Correções Capturadas na Inspeção

A aplicação compilada (`next build` + `next start`) foi auditada em **Chrome Headless real** antes e depois das alterações, com inspeção visual humana/agente das screenshots em `1440×900`, `768×1024` e `390×844` (incluindo modais `Pesquisa global ⌘K`, `Modo visitante` e palco 3D ativo).

**Quatro defeitos reais foram capturados na primeira inspeção visual das capturas "Depois" e corrigidos antes do fechamento:**
1. **Deslocamento de modais em Tailwind v4:** `@keyframes rpm-dialog-in/out` aplicava `transform: translate(-50%, -50%)` somado ao `translate: -50% -50%` do Tailwind v4 (`-translate-x-1/2 -translate-y-1/2`), deslocando diálogos para o quadrante superior esquerdo. Corrigido removendo o `translate` duplicado dos keyframes; ambos os modais (`⌘K` e `Modo visitante`) ficaram perfeitamente centralizados.
2. **Regressão transitória de CLS em `/mercado` (`0,1843` → `0,0084`):** a faixa de sugestões rápidas carregava assincronamente empurrando o gráfico. Corrigido com slot de altura reservada (`min-h-[46px]`) e pills skeleton.
3. **Desalinhamento vertical de fotos no Comparador:** `justify-between` em `CompareHeader` deslocava o card sem seletor de variantes em relação ao card com seletor. Corrigido com alinhamento ao topo + `mt-auto` na ação inferior.
4. **Placeholder cortado no Comparador Rápido da Home:** abreviado para `"Veículo 1 · marca ou modelo"` / `"Veículo 2 · marca ou modelo"`.

**E mais 4 refinamentos oriundos do gate independente SENTINEL:**
- **H1 (`HIGH`, corrigido):** rótulo mobile `"Simular"` violava WCAG 2.2 SC 2.5.3 (*Label in Name*) contra `aria-label="Simuladores"`; atualizado para `"Simulador"` (`"simuladores".includes("simulador") === true`), preservando legibilidade sem truncamento e conformidade total SC 2.5.3.
- **M1 (`MEDIUM`, corrigido):** `<p>` filhos diretos de `<dl><div>` na cobertura da Home convertidos para `<dd>` (HTML5 / WCAG 2.2 SC 1.3.1 válido).
- **M2 (`MEDIUM`, corrigido):** `ProvenancePopover` passou a garantir `"Fonte"` no `aria-label` automaticamente (`Fonte — ...`).
- **L2 (`LOW`, mitigado):** borda em repouso de `.rpm-input` elevada para `rgba(255, 255, 255, 0.24)` (`hover: 0.36`).

---

## 7. Métricas Efetivamente Medidas (Build Final + Chrome Headless)

### 7.1 Validação Técnica (CLI)

| Comando | Resultado | Detalhes |
| --- | --- | --- |
| `pnpm audit --audit-level=moderate` | **PASS** | `0` vulnerabilidades |
| `pnpm run lint` (`eslint .`) | **PASS** | `0` erros, `0` warnings |
| `pnpm run typecheck` (`tsc --noEmit`) | **PASS** | `0` erros |
| `pnpm test` (`vitest run`) | **PASS** | **`32/32` arquivos · `194/194` testes** (incl. `3/3` integração ao vivo Neon Free `6c099a60`) |
| `pnpm run build` (`Next.js 16.5.1` Turbopack) | **PASS** | `40` rotas compiladas (`938 ms` compile, `4,3 s` TS) |
| **Gate Independente SENTINEL** | **`READY`** | `0` `CRITICAL`, `0` `HIGH`, `0` `MEDIUM` |

### 7.2 Core Web Vitals, DOM & Isolamento 3D (Desktop `1440×900` e Mobile `390×844`)

| Rota | Viewport | LCP (meta `≤ 2500 ms`) | CLS (meta `≤ 0,10`) | Overflow X | Interativos Aninhados | Req. 3D | Erros Console/CSP |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `/` | `1440` | `1.048 ms` | **`0,0000`** | `0 px` | **`0`** | `0` | `0` |
| `/explorar` | `1440` | `764 ms` | **`0,0010`** | `0 px` | **`0`** | `0` | `0` |
| `/explorar/[id]` | `1440` | `328 ms` | **`0,0000`** | `0 px` | **`0`** | `0` | `0` |
| `/comparar?v=...` | `1440` | `460 ms` | **`0,0000`** | `0 px` | **`0`** | `0` | `0` |
| `/mercado` | `1440` | `60 ms` | **`0,0084`** | `0 px` | **`0`** | `0` | `0` |
| `/simuladores?v=...` | `1440` | `1.404 ms` | **`0,0000`** | `0 px` | **`0`** | `0` | `0` |
| `/garagem` (ocioso) | `1440` | `60 ms` | **`0,0000`** | `0 px` | **`0`** | `0` | `0` |
| `/` | `390` | `1.172 ms` | **`0,0000`** | `0 px` | **`0`** | `0` | `0` |
| `/explorar` | `390` | `116 ms` | **`0,0000`** | `0 px` | **`0`** | `0` | `0` |
| `/explorar/[id]` | `390` | `100 ms` | **`0,0000`** | `0 px` | **`0`** | `0` | `0` |
| `/comparar?v=...` | `390` | `412 ms` | **`0,0000`** | `0 px` | **`0`** | `0` | `0` |
| `/mercado` | `390` | `48 ms` | **`0,0000`** | `0 px` | **`0`** | `0` | `0` |
| `/simuladores?v=...` | `390` | `336 ms` | **`0,0000`** | `0 px` | **`0`** | `0` | `0` |
| `/garagem` (ocioso) | `390` | `56 ms` | **`0,0000`** | `0 px` | **`0`** | `0` | `0` |

- **Matriz multi-resolução completa (`320`, `375`, `390`, `430`, `768`, `1024`, `1280`, `1440`, `1920 px` × `7` rotas = `63` verificações):** **`0` ocorrências** de overflow horizontal, **`0`** erros de console/CSP e **`0`** controles interativos aninhados.
- **Ruby Studio 3D (`/garagem` ativo):** carregamento sob demanda em **`1.757 ms`**, **`60 FPS`** sustentados (`16,67 ms/frame` durante transição orbital entre presets), `0` erros WebGL.

---

## 8. Limitações Remanescentes, Riscos e Ajustes Adiáveis

- **Aprovação estética humana:** a validação técnica e automatizada foi integralmente cumprida, mas o julgamento estético final em tela real permanece com o usuário.
- **Ambiente de produção (Vercel):** todas as alterações estão validadas em build local de produção conectado ao Neon Free `6c099a60`; a publicação em `https://rpm-sigma-lime.vercel.app/` aguarda autorização explícita para `git commit` e `git push`.
- **INP em dispositivos móveis físicos:** não foi medido em hardware móvel real (somente emulação Chrome Headless desktop/mobile).
- **Ajuste adiável (`LOW` / backlog SENTINEL L1, pré-existente):** nos 3 comboboxes (`compare-header.tsx`, `home-workspace.tsx`, `market-workspace.tsx`), mover `role="listbox"` diretamente para `<ul>` com `role="presentation"` em `<li>` e estados vazios fora do elemento `listbox` para rigor absoluto de `aria-required-children`.
- **Riscos residuais:** baixo — nenhum contrato de backend, schema PostgreSQL ou dependência externa foi modificado; o principal cuidado em futuras iterações é manter o uso dos tokens `rpm-*` e `<ButtonLink>` em novos componentes para evitar regressão de hex literais ou aninhamento interativo.

---

## 9. Veredito Técnico Final

**FASE 08 TECNICAMENTE CONCLUÍDA — `READY` (SENTINEL).** Todos os 5 problemas críticos **P0** e todas as melhorias **P1** previstas nas seções 6 a 22 foram implementadas no código-fonte, auditadas visualmente em navegador real nas 9 resoluções, cobertas por testes de regressão (`194/194` passando) e aprovadas no gate independente de segurança e acessibilidade, preservando integralmente o orçamento de **`R$ 0`**, o isolamento 3D e os contratos de dados reais do RPM.


---

## 10. Revisão 2 — Premium Automotive Art Direction (Referência `80k-ferrstudio.vercel.app`)

- **Data:** 2026-12-27
- **Commit base anterior:** `08cccd8`
- **Referência visual prioritária inspecionada em Chrome Headless:** `https://80k-ferrstudio.vercel.app/` (Home, seção *Featured*, página individual de veículo e mobile `390×844` — estudada exclusivamente para composição, direção artística, silêncio visual e escala automotiva, **sem copiar marca, código ou ativos**).
- **Orçamento operacional:** **`R$ 0`** (`0` novas dependências, `0` serviços pagos, `0` alterações em APIs/banco/migrações/`next.config.ts`).
- **Veredito técnico final (Gate Independente SENTINEL):** **`READY`** (`0` `CRITICAL`, `0` `HIGH`, `0` `MEDIUM`, `0` `LOW`).

### 10.1 Decisões de Direção Artística (Identidade 100% Original RPM)
1. **Silêncio visual e contenção:** redução drástica de caixas aninhadas (*box-in-box*), bordas repetidas e acúmulo de badges sobre fotografias; adoção de linhas técnicas calmas chave-valor (`.rpm-spec-row`), espaço negativo generoso e sidebar/topbar silenciosos (`border-white/[0.05]`, `max-w-[1400px]`).
2. **Apresentação automotiva de estúdio com honestidade de ativos:** criação de `src/components/domain/automotive-stage.tsx` (`AutomotivePhotoFrame`, `StudioTurntableRing`, `HorizontalDiscoveryRail`) + `.rpm-detail-stage`, `.rpm-search-spotlight`, `.rpm-breakout-frame`, `.rpm-contact-shadow` e coreografia `.rpm-reveal*` em `src/app/globals.css`. Como as 574 fotografias reais licenciadas do catálogo (CarImages / Wikimedia Commons / Openverse) são fotografias retangulares (não recortes PNG transparentes), aplicou-se **enquadramento padronizado `16:10`/`16:9` com *breakout* controlado acima da borda do card (`-mt-8`), vinheta de estúdio e sombra de contato elíptica profunda** — tratando Fiat Uno, VW Gol, Onix, Corolla, Civic e SUVs com o mesmo rigor visual de um supercarro, sem hacks destrutivos ou simulações falsas.
3. **Home Editorial (`home-workspace.tsx`):** abertura centralizada com tipografia display monumental (`Inteligência sobre rodas.`, até `72 px`), pílula protagonista de busca ao vivo (`.rpm-search-spotlight` com `role="combobox"`, `aria-expanded`, `aria-controls`, fechamento em `Escape`/`onBlur` sem oclusão de foco WCAG 2.2 SC 2.4.11), atalhos diretos discretos, **Trilho Horizontal "Destaques do catálogo"** já visível na dobra inicial com *breakout* e setas circulares `←`/`→`, **Banda "Em destaque" assimétrica** em grande escala sobre plataforma giratória, Radar FIPE, Comparador Rápido e `<dl>` secundário de cobertura da base.
4. **Explorar (`explore-workspace.tsx`, `vehicle-card.tsx`):** filtros em faixa aberta silenciosa (colapsáveis para critérios avançados) e showroom cards com *breakout* superior, sombra de contato, zero poluição de badges na foto, linhas `.rpm-spec-row` e preservação integral dos seletores dinâmicos de Ano/Câmbio/Motorização.
5. **Ficha Individual Imersiva + 3D Elegível (`vehicle-detail-workspace.tsx`):** palco monumental `.rpm-detail-stage` com marca d'água tipográfica gigante do fabricante em camada de fundo, veículo em grande escala sobre `StudioTurntableRing` + sombra de contato, **faixa horizontal de telemetria rápida integralmente acima da dobra em `1440×900`** (FIPE, Ano/Versão, Potência, Torque, Consumo PBEV) e **inspeção 3D Ruby Studio estritamente sob demanda (`next/dynamic({ ssr: false })`) SOMENTE quando `resolveHomologated3dAsset` casa com um dos 4 modelos CC BY 4.0 homologados** (zero download 3D no load inicial; modelos inelegíveis mantêm apresentação fotográfica pura sem simular 3D).
6. **Comparador, Mercado FIPE e Simuladores:** alinhamento integral à direção silenciosa (`AutomotivePhotoFrame` + contato no `CompareHeader`, superfícies abertas no `CompareWorkspace`/`SpecTable`, protagonismo FIPE + animação interpretativa ECharts `520 ms cubicOut` desativada sob `prefers-reduced-motion` preservando rigorosamente `connectNulls: false` e `smooth: false`, e `SimulatorsWorkbench` com `.rpm-hero-rim`, `.rpm-spec-row` e zero alteração nos motores determinísticos).
7. **Minha Garagem — Ruby Studio 3D (`ruby-studio-canvas.tsx`, `garage-stage-frame.tsx`, `garage-workspace.tsx`):** palco em largura total acima da faixa arquitetural de KPIs, palco ocioso cinematográfico com `StudioTurntableRing` + silhueta minimalista, e novo `<StudioTurntableStage />` em Three.js com anel arquitetural + filete Ruby metálico no piso 3D (`dispose()` completo no unmount, `0` alocações por frame em `useFrame`, `frameloop="demand"`, **`60 FPS`**).

### 10.2 Evidências Reais Medidas (Revisão 2)
- **CLI:** `pnpm audit --audit-level=moderate` (`0` vulns), `pnpm run lint` (`0` erros/warnings), `pnpm run typecheck` (`0` erros), `pnpm test` (**`32/32` arquivos · `197/197` testes PASS**), `pnpm run build` (**`40` rotas**).
- **Chrome Headless real (`64` verificações — 7 rotas core + `/explorar/[peugeot-208]` elegível ao 3D × 9 resoluções `320–1920 px`):**
  - **LCP:** **`36–960 ms`** (`960 ms` Home desktop, `492 ms` Home mobile, `328 ms` Ficha Corolla, `700 ms` Ficha Peugeot 208 3D-elegível — muito abaixo da meta `≤ 2.500 ms`).
  - **CLS:** **`0,0000–0,0038`** (`0,0000` em 12/15 medições primárias — 26× abaixo da meta `≤ 0,10`).
  - **Overflow horizontal / Interativos aninhados / Erros console & CSP / Requisições 3D em carga padrão:** **`0`** em todas as `64/64` verificações (inclusive em `/explorar/[peugeot-208]` antes do clique em 3D).
  - **Ruby Studio 3D ativo:** carga sob demanda em **`1.774 ms`**, **`60 FPS`** sustentados (`16,67 ms/frame`).
- **Gate Independente SENTINEL:** **`READY`** após correção e regressão automatizada de `H1` (`HeroSearchSpotlight` teclado/blur/ARIA), `M2` (`Favoritar` *Label in Name*), `L3` (`HorizontalDiscoveryRail` deps) e `L4` (teste unitário 3D opt-in).

### 10.3 Limitações Reais Documentadas
- **Natureza das fotografias externas do catálogo:** as imagens reais licenciadas disponíveis nas fontes gratuitas (CarImages / Wikimedia Commons / Openverse) são fotografias retangulares com cenários externos/internos variados, não recortes transparentes de estúdio; o tratamento editorial padroniza escala, vinheta, sombra de contato e *breakout* sem inventar recortes artificiais. Alguns registros isolados (ex.: foto upstream do porta-malas no Peugeot 208 2026) dependem de futura rodada de curadoria fotográfica (fora do escopo de banco desta fase) e já contam com inspeção 3D homologada opt-in quando elegíveis.
- **Publicação em produção:** validado em build local conectado ao Neon Free `6c099a60`; aguarda autorização explícita do usuário para `git commit` e `git push` para `origin/main`.
