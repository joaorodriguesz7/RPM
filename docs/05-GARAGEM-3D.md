# Garagem 3D — Ruby Studio (nome interno proposto)

Creative Engineering Nível 3 obrigatório para a experiência dedicada. Não transformar o restante do RPM em um showroom WebGL. O usuário deve conseguir usar a garagem e acessar dados pessoais mesmo se GPU ou asset estiver indisponível. Cobertura 3D não é cobertura FIPE.

## Arquitetura e arte

Three.js, React Three Fiber, Drei, WebGL 2 como caminho inicial sujeito à compatibilidade. Canvas client-only, lazy-loaded, error boundary e fallback foto autorizada. Cena de estúdio autoral com piso, luzes amplas, HDRI licenciado, reflexos, sombras de contato, PBR, tone mapping, câmera orbital e enquadramentos cinematográficos. Bloom apenas se fizer sentido. Controle por mouse, toque e teclado; zoom e órbita limitados para não perder o veículo. Renderização sob demanda em cena estática, ciclo contínuo apenas durante animações. Sem animação de portas, interior ou personalização que o modelo não suporte. Manter escala física e proporções reais.

## Pipeline

1. Identificar fabricante/modelo/geração/versão; revisar licença, autor, direitos de terceiros, disponibilidade de download. Candidatos Sketchfab Gol Quadrado, Uno 2001 e Uno Turbo i.e. 1995 foram identificados, não homologados. Poly Haven é candidato a HDRI/texturas; verificar licença de cada asset.
2. Inspecionar arquivo em Blender, verificar topologia, escala, normais, UVs, materiais e ausência de conteúdo inesperado. Registrar correspondência com fotografias autorizadas; se apenas geração corresponde, indicar isso, nunca rotular como versão exata.
3. Ajustar materiais físicos (carroceria, metal, vidro, borracha), luz, sombras e compressão glTF. Exportar GLB, gerar preview autorizado e checksum, manter manifest com autor, URL, licença e versão. Compressão Meshopt ou Draco após benchmark; KTX2 quando vantajoso.
4. Avaliar custo de download, memória GPU, triângulos, draw calls, resolução das texturas e fps em hardware identificado. Peso inicial pretendido 5–15 MB por modelo, não garantia; perfil adaptativo, DPR limitado, LOD se necessário, reduzir pós-processamento em dispositivos fracos.
5. Publicar somente asset homologado, com créditos e licença. Assets de alto peso não entram em Postgres. Avaliar armazenamento estático ou object storage autorizado, cotas e faturamento. Não assumir que R2 é sempre gratuito. Não hotlink sem permissão.

## Runtime

`GarageStage` carrega metadados primeiro e GLB sob demanda. Cancelar downloads quando possível; liberar geometria/material/texture e listeners ao trocar de veículo. Tratar falha de rede, progress real, timeout, fallback foto ou estado indisponível, perda/restauração de contexto WebGL. Cache por hash de conteúdo. Não iniciar downloads de todos os carros ao carregar catálogo. Registrar métricas sem dados pessoais.

## Gate visual

Prova de conceito de pelo menos um carro licenciado, real e correspondente; screenshot da cena, relatório de licença, bytes e medição fps em desktop e mobile disponíveis. Alvo 60 FPS no hardware compatível; não declarar atingido sem medir. Avaliar qualidade visual contra blueprint e referências de estúdio. Se asset inadequado, procurar opção legal ou aprovar redução de cobertura com o usuário; nunca substituir por veículo genérico. Garagem pessoal permanece funcional sem 3D naquele veículo.
