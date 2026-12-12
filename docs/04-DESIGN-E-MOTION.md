# Design system e motion

## Fonte de verdade visual

`references/rpm-design-blueprint.html` é o protótipo navegável aprovado da etapa 06; `references/RPM-DESIGN-BLUEPRINT.md` mantém a proposta original. A logo definitiva é `references/rpm-logo-oficial.webp`: conta-giros estilizado metálico rubi e grafite. A imagem é uma referência raster, não um SVG nem um asset transparente validado. Preparar versões para tema escuro, monocromática e favicon somente após aprovação, sem alterar a geometria da marca. Não usar o símbolo provisório do HTML como definitivo.

## Tokens

| Token | Valor de referência |
|---|---|
| brand/ruby | #8C1025 (oficial) |
| accent/ruby-light | #D45368 |
| bg | #090A0C |
| surface | #111316 |
| elevated | #1C1F24 |
| border | #353941 |
| text-secondary | #A5A9B1 |
| text-primary | #F2F1F0 |

Complementares propostas; validar contraste WCAG AA, especialmente rubi em grafite. Usar acento claro para texto e foco quando necessário. Sem excesso de gradientes, glow, cartões ou bordas. Tipografia proposta Space Grotesk (títulos), Inter (UI) e IBM Plex Mono (métricas), local quando licença permitir. Grid 12 colunas, escala 4/8/12/16/24/32/48, raios 12–18, sidebar desktop 218–240 px, topo 64–72 px. Tablet sidebar compacta; mobile navegação inferior ou composição acessível equivalente, preservando seis áreas. Validar 390/768/1024/1440 px e tamanhos intermediários.

## Componentes obrigatórios

AppShell, navegação, breadcrumb contextual, SearchBox, VehicleCard, VehicleIdentityPicker, SpecTable, CompareHeader, DifferenceFilter, MarketChart, ProvenancePopover, PeriodSelector, MetricCard, SimulatorInput, GarageStage, EmptyState, Skeleton, ErrorState, StaleState, Toast, Dialog, Tooltip. Componentes devem ter contrato acessível, teclado, loading e disabled reais. Tabelas/gráficos densos usam superfícies sólidas e foco em leitura. Gráficos têm alternativas textuais e unidades. Não depender de cor para vencedor, erro ou diferença. Liquid Glass seletivo em controles e menus; nunca sobre dados que percam contraste. Mobile: scroll horizontal controlado para comparador, cabeçalho claro e sem overflow da página.

## Motion

Press 100–150 ms; hover 150–200; estado 180–250; popover 200–300; páginas 250–400; entrada da garagem 600–1200, metas iniciais. Preferir transform/opacity, animação interrompível, feedback imediato, evitar bloqueio durante transições. Favoritos com preenchimento, tabs com indicador fluido, números sem atrasar leitura, skeleton contextual. Reduced motion remove movimento não essencial; sem parallax excessivo ou animação contínua em background. 60 FPS é alvo condicionado a dispositivo. Auditar com trace de frames e dispositivos reais.

## Referências (estudo seletivo, não copiar indiscriminadamente)

raivcoo.com; 60fps.design; transitions.dev; easyui.site; designs.here; github.com/guanmo-ai/ui-moments; thinkui.xyz; github.com/Leonxlnx/; uizze.com; Apple, Vercel, Awwwards. Verificar licenças, acessibilidade, dependências e atualidade antes de incorporar qualquer técnica ou código. A inspiração não substitui a referência aprovada.

## Aceitação visual por fase

Comparar screenshots reais contra o protótipo, registrar diffs intencionais e screenshots de estados. Verificar hierarquia, densidade, alinhamento, legibilidade, foco, toque, contraste, reduced motion, sem layout shift perceptível, sem aspecto genérico. Revisão humana antes de encerrar fases. A logo, tipografia e elementos finais não devem depender de assets inexistentes; comunicar pendências.
