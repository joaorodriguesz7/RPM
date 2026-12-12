# Segurança, performance, testes e aceitação

## Threat model mínimo

| Ameaça | Controle | Teste |
|---|---|---|
| IDOR / acesso cruzado | checar sessão e owner em cada operação, não confiar no ID cliente | usuário A não lê/edita/exclui dados de B |
| XSS / dados importados | validação, escape, evitar HTML arbitrário, CSP compatível | cargas maliciosas em nomes/descrições |
| CSRF | proteções Auth.js, validação de origem em mutações, cookies adequados | requisição cross-origin rejeitada |
| SQL injection | queries parametrizadas, filtros/ordenação allowlist | payloads em pesquisa e API |
| SSRF / ingestão | allowlist de fontes, validar redirects, limites de tamanho/timeouts | URLs privadas/restritas rejeitadas |
| abuso e cotas | limites por endpoint, cache, orçamento e backoff, logs sanitizados | 429 e indisponibilidade externa tratada |
| vazamento de secrets | server-only, .env.example sem valores, secret scanning | build cliente e Git sem credenciais |
| supply chain / assets | lockfile, auditoria/licença, validação de GLB e downloads | dependência vulnerável e asset inválido bloqueados |
| privacidade | coleta mínima, exportação/exclusão, retenção documentada | fluxos pessoais autorizados; nenhuma PII em log |

OAuth Google via Auth.js candidato. Consulta pública sem login. Autorização administrativa explícita no servidor. Cookies HttpOnly/Secure conforme ambiente; session rotation/revogação conforme mecanismo escolhido. CORS e CSP restritos; headers compatíveis com WebGL/asset CDN. Políticas LGPD a validar antes da publicação, sem alegar conformidade automática. Não solicitar placa, Renavam ou CPF para o núcleo.

## Metas mensuráveis propostas

LCP <= 2,5 s, INP <= 200 ms, CLS <= 0,1 como metas de experiência (p75 de campo quando houver tráfego, laboratório como proxy durante desenvolvimento). 60 FPS no ambiente 3D compatível, medir em hardware descrito, não inventar resultado. Definir budgets de JS/GLB e latência de API com baseline real; não carregar Three/ECharts em rotas sem necessidade. Paginador e índices para catálogo, imagens responsivas, cache público versionado por período, pessoal privado. Testar rede lenta, carregamento a frio, mobile, reduced motion, falha de fontes e cotas. Se limite gratuito exceder, reduzir desperdício e arquitetura, não ativar cobrança.

## Pirâmide de testes

Vitest domínio (fórmulas, validação, matching, lacunas), Testing Library componentes, integração com PostgreSQL isolado de produção, contratos de API, fixtures de fonte explicitamente isoladas, Playwright E2E (visitante explora, compara, mercado, simula; conta salva favoritos/garagem e isolamento entre contas), regressão visual em breakpoints, axe-core, navegação teclado/toque, Lighthouse e métricas de frames. Testes de integração real com fonte têm cotas e são opt-in, não chamados indiscriminadamente na CI. Testar importação idempotente, rollback, recuperação de falha de WebGL e fallback fotográfico.

## Gates

- G0: workspace inventariado, referências preservadas, plano e decisões pendentes explícitos.
- Dados: gates G1–G8 de `03-DADOS-E-HOMOLOGACAO.md`, incluindo cobertura aprovada e viabilidade financeira; nenhum núcleo liberado sem evidência real.
- Implementação por módulo: critérios de produto, API e segurança satisfeitos, sem dados fictícios em produção.
- Design: screenshots revisados vs protótipo, estados, responsividade, acessibilidade e motion testados.
- Release: lint/typecheck/test/build reais aprovados; migrations e recuperação documentadas; licenças e procedência rastreáveis; deploy e faturamento autorizados; limitações visíveis.

Em cada checkpoint, registrar comandos e saídas reais, inclusive falhas. Não inventar porcentagens de cobertura, performance, auditoria ou conclusão. Não aprovar release só com build. A etapa 10 detalhará ordem e prompts de execução, sem confundir etapas de planejamento com implementação.
