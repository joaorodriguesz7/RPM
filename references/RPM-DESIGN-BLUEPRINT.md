# RPM — Design Blueprint v0.1

**Inteligência sobre rodas.** | Etapa 06 — proposta para aprovação.

## Produto
Plataforma pessoal, não comercial, para entusiastas brasileiros. Não é marketplace, loja, simulador de corrida ou ferramenta de consulta documental. Priorizar comparador, FIPE e garagem 3D. Orçamento operacional inicial zero dentro de limites gratuitos; fontes autorizadas e dados rastreáveis. Não inventar dados nem substituir o carro real por outro sem identificação explícita.

## Sistema visual
- Ruby Metallic `#8C1025` (marca e ações primárias), `#D45368` (acento claro), `#090A0C` (fundo), `#111316` (superfície), `#1C1F24` (elevada), `#353941` (divisórias), `#A5A9B1` (secundário), `#F2F1F0` (principal). Validar contraste WCAG AA; não usar rubi escuro como texto pequeno sobre grafite.
- Space Grotesk (títulos), Inter (UI), IBM Plex Mono (métricas); fontes abertas e hospedadas localmente quando possível. A prévia HTML usa fontes do sistema; logo de conta-giros provisória, não aprovada.
- Grid de 12 colunas, espaçamento 4/8/12/16/24/32/48 px; sidebar desktop 218–240 px, topo 64–72 px, cartões com bordas discretas e raios 12–18 px. Liquid Glass seletivo em controles e menus; tabelas e gráficos sólidos.
- Desktop: sidebar persistente; tablet: sidebar compacta; celular: navegação inferior proposta com seis abas, validar legibilidade e áreas de toque. Favoritos e configurações devem permanecer acessíveis pelo perfil no mobile.

## Telas
1. **Início:** garagem em destaque (ou convite não comercial para cadastrar veículo), comparador rápido, radar FIPE dos favoritos e atividade recente. Nada de banners de venda. Sem veículo, priorizar descoberta e comparação.
2. **Explorar:** pesquisa, filtros por carroceria/marca/ano/faixa FIPE, catálogo e ficha por versão. Ficha interna com visão geral, técnica, equipamentos e custos. Diferenciar de série/opcional/ausente/desconhecido. Fotos licenciadas, não ilustrações genéricas rotuladas como carros reais.
3. **Comparar:** 2 veículos por padrão, opção de 3–4; cabeçalhos fixos, escolha de versões, resumo, desempenho, consumo, equipamentos e custos. Exibir potência, torque, velocidade máxima, 0–100, retomadas quando documentadas; consumo urbano/rodoviário por combustível; equipamentos, revisões e peças. Velocidade média é dado de trajeto ou teste, não ficha fixa. Filtro 'Somente diferenças', unidades e fontes. Desconhecido não equivale a ausência. Em celular, scroll horizontal controlado ou comparação em pares.
4. **Mercado:** seleção de veículo/versão, valor FIPE e mês de referência, histórico e variação, comparação de séries, favoritos. Sem cotações inventadas; séries parciais explicitadas, projeções diferenciadas dos dados históricos.
5. **Simuladores:** financiamento, consórcio, combustível e custo de propriedade, incluindo amortização no financiamento. Inputs editáveis, premissas, resultado e memória de cálculo; sem recomendação comercial.
6. **Minha garagem:** palco 3D com câmera e iluminação de estúdio, metadados da versão, FIPE, registros de km e consumo, resumo, manutenção, abastecimentos e despesas. Modelo real com licença, autor e correspondência de geração; alternativa de foto autorizada ou enviada pelo usuário. Não carregar WebGL no restante do app sem necessidade.

## Motion e interação
- Press 100–150 ms; hover 150–200 ms; estados 180–250 ms; popovers 200–300 ms; páginas 250–400 ms; garagem 600–1200 ms (metas iniciais). Spring seletivo, transições interrompíveis, transform/opacity sempre que possível, feedback imediato.
- Favoritar com preenchimento; tabs com indicador fluido; mudanças numéricas sem atrasar leitura; popover ancorado; skeleton contextual; foco visível, teclado, toque e prefers-reduced-motion.
- Referências: raivcoo.com, 60fps.design, transitions.dev, easyui.site, designs.here, github.com/guanmo-ai/ui-moments, thinkui.xyz, github.com/Leonxlnx/, uizze.com. Estudar e adaptar seletivamente, auditar licenças e dependências; não importar indiscriminadamente nem usar serviços pagos como dependência.

## Aceitação antes de desenvolver
- Aprovação visual da composição e logotipo final; validação de estados vazio/carregamento/erro/indisponibilidade/sucesso em todas as telas; nenhuma promessa de dado indisponível.
- Testar layouts em 1440/1024/768/390 px, teclado e toque, acessibilidade AA e movimento reduzido. Meta 60 FPS em hardware compatível; mensurar em dispositivos reais. Gerar screenshots e revisar comparativamente com referência aprovada antes de fechar cada fase.

## Limites desta entrega
HTML local navegável, sem backend, APIs, cálculo financeiro, persistência ou renderização 3D. Imagens esquemáticas e curvas ilustrativas marcadas. O JavaScript e navegação foram testados em Chromium com conteúdo carregado diretamente; seis páginas, troca de aba do comparador e ausência de overflow horizontal da tela inicial a 390 px. Não é a auditoria final de acessibilidade nem performance. O projeto final deve usar imagens e modelos licenciados, fontes aprovadas, motion completo e design refinado. A logo é provisória.
