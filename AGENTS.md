# AGENTS.md — Instruções persistentes do RPM

## Mandato

- RPM, slogan “Inteligência sobre rodas.”, pt-BR, pessoal e não comercial, orçamento operacional zero. Comparador e FIPE são centrais; garagem 3D é obrigatória como experiência dedicada. Preservar seis abas e logo oficial.
- Sinapse é a régua mínima; design autoral, performance, segurança e arquitetura não podem ser simplificados por conveniência.
- Leia `PROMPT-MESTRE.md`, `docs/` pertinentes e `docs/PROGRESSO.md` antes de modificar o projeto. Preserve `references/` como fonte visual; logo oficial prevalece sobre logotipo provisório.

## Modo de trabalho

1. Inventariar workspace, branch, estado Git, código e dependências. Não apagar nem sobrescrever trabalho existente. Não executar comandos destrutivos.
2. Executar somente a fase autorizada. Apresentar plano curto, critérios e riscos. Não expandir escopo silenciosamente.
3. Implementar em mudanças revisáveis; manter componentes, domínio e infraestrutura separados; reusar contratos e tokens. Não duplicar sistemas.
4. Validar com testes reais e registrar comandos, resultados, evidências e falhas. Não declarar comando/teste/build aprovado sem execução.
5. Atualizar `docs/PROGRESSO.md` e ADRs relevantes; apresentar diff resumido, pendências e próximo gate. Fazer checkpoint local apenas conforme autorização; não push/deploy sem consentimento.

## Guardrails de dados

- Nenhum dado fictício em produção. Mocks explícitos e isolados. Nunca preencher lacunas com média, IA ou outra versão sem identificação e metodologia aprovadas.
- Distinguir fonte primária, intermediária, estimativa e cálculo derivado; manter licença, data, unidade, abrangência, evidência e versão do importador.
- A ausência de informação não significa zero ou ausência de equipamento. Conflito ou correspondência incerta bloqueia publicação daquele campo.
- Não raspar fontes proibidas, contornar rate limits ou redistribuir dados/arte sem direito. Não enviar segredos para logs, testes ou commits.
- Homologar FIPE e comparador antes da entrega pública do núcleo. Falhas devem bloquear o gate e exigir alternativa aprovada. Não reduzir o núcleo por conta própria.

## Guardrails de código

- TypeScript strict, sem `any` injustificado; domínio puro, valores monetários decimais, Zod nas fronteiras. SQL parametrizado. Autorização server-side por objeto e usuário; não confiar em IDs, preços ou roles fornecidos pelo cliente.
- Gerenciar dependências com pnpm e lockfile, sem atualizar pacotes indiscriminadamente. Verificar compatibilidade e licenças. Registrar ADR para decisões de longo alcance.
- Sem cobranças, recursos pagos ou contratação automática. Se serviço gratuito exige cartão, medição, upgrade ou risco de excedente, relatar antes de habilitar.
- Testes de unidades, integração, E2E, acessibilidade e regressão visual conforme fase. Preservar reduced motion. Carregar motor 3D apenas no módulo correspondente; tratar falhas de GPU e assets ausentes.

## Checkpoint

Relatar objetivo, commit ou diff, arquivos, comandos e resultado real, métricas, evidências, migrações, licenças, riscos, decisões pendentes e próxima ação. Falhas não são omitidas. Etapas de planejamento não equivalem a código funcional.
