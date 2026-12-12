# Dados, procedência e homologação obrigatória

Estado inicial: investigação documental da etapa 08. Nenhuma integração end-to-end homologada. O núcleo FIPE + comparador não pode ser rebaixado a módulo opcional. Não confundir licença declarada por agregador com autorização do titular dos dados subjacentes.

## Registro de fontes candidatas

| Fonte | Uso | Evidência necessária |
|---|---|---|
| https://www.fipe.org.br/pt-br/indices/veiculos | referência primária e conferência amostral | procedimento autorizado; sem pressupor API oficial |
| https://github.com/fipex-labs/dataset | histórico e catálogo FIPE; CC0 declarada pelo mantenedor | manifesto, cobertura, licença/redistribuição subjacente, schema, hashes, amostras, tamanho e atualização |
| https://fipe.api.br/docs/api | API independente complementar | endpoint real, resposta, cotas, autorização de cache/histórico, contrato e atualização |
| https://brasilapi.com.br/ | alternativa comunitária | cobertura e termos, teste de respostas |
| Automóveis Brasil (índice de fichas técnicas) | candidato a especificações; CC BY 4.0 declarada | localizar documentação/API oficial, testar acesso e cobertura, validar atribuição e licença de valores/evidências |
| https://www.gov.br/inmetro/ | tabelas PBEV | download autorizado, ano/protocolo, mapeamento por versão e combustível |
| Fabricantes e manuais | specs/equipamentos/manutenção | documento, edição, mercado e direitos de uso de dados e imagens distintos |
| https://www.latinncap.com/ | segurança | protocolo, ano, configuração testada e termos de reutilização |
| https://www.gov.br/anp/ | combustíveis | CSV, período, localização, unidade e metodologia |
| https://www.bcb.gov.br/ | indicadores e referência de cálculos | série, unidade, periodicidade, premissas |
| https://www.ibge.gov.br/ | inflação e indicadores opcionais | série, base, período, metodologia |
| Senatran | estatísticas de frota complementares | cobertura e licença; sem dados pessoais |

Carpedia fica excluída sem autorização de reutilização. Fontes novas exigem mesmo processo. Não automatizar a consulta oficial FIPE em massa sem permissão.

## Contrato de evidência e qualidade

```ts
type DataStatus = 'verified' | 'unknown' | 'not_applicable' | 'conflict' | 'stale';
type EquipmentStatus = 'standard' | 'optional' | 'absent' | 'unknown' | 'not_applicable' | 'conflict';
type Evidence = {
  sourceId: string;
  originalSourceId?: string; // origem primária se houver intermediário
  url: string;
  documentLocator?: string;
  licenseId: string;
  retrievedAt: string;
  referencePeriod?: string;
  methodology?: string;
  market?: string;
  importRunId: string;
  contentHash?: string;
};
type SpecValue = {
  vehicleVersionId: string;
  field: string;
  value: string | boolean | null; // decimal canônico como string
  unit?: string;
  fuel?: string;
  status: DataStatus;
  evidence: Evidence[];
};
type FipePoint = {
  fipeCode: string;
  modelYear: string;
  fuel?: string;
  referenceMonth: string; // YYYY-MM
  priceBRL: string; // decimal exato, nunca zero para lacuna
  evidence: Evidence;
};
```

Contratos conceituais; schemas Zod e mapeamento físico após inspeção real. `verified` indica validação documentada, não garantia absoluta. Valores desconhecidos são null; divergências conservam evidência e entram em revisão. Evidências podem referir documentos sem copiar material protegido. Atribuição CC BY inclui autor/fonte, licença e alterações quando aplicável. Distinguir licença do dado, licença de foto, marca e geometria 3D.

## Matching e publicação

Identidade canônica: fabricante, modelo, geração, mercado BR, versão, ano-modelo, combustível, motor, câmbio, tração quando relevante. Normalizar aliases e unidades mantendo original. Matching exato ou associação revisada; fuzzy matching apenas gera candidatos. Nunca associar automaticamente anos, versões ou motorizações conflitantes. Guardar confiança e motivo. Preço FIPE não implica ficha técnica completa. Uma versão com ficha parcial deve indicar cobertura real. Compare campos em unidades/métodos compatíveis; campos incompatíveis não entram em ranking.

## Prova de conceito: protocolo de homologação

Executar antes de liberar módulos dependentes; não chamar fonte de homologada antes de satisfazer critérios. Criar `docs/evidence/` com logs sanitizados, manifestos, scripts e resultados, sem redistribuir arquivos restritos. Matriz de veículos de teste: Uno, Gol, Celta, Prisma, Civic, Corolla, Onix, HB20, Strada e Dolphin; selecionar versões/anos reais após consulta, abrangendo 1990/2000/2010/2020 quando existentes. Registrar todas as tentativas, inclusive falhas, sem selecionar apenas sucessos.

| Gate | Teste reproduzível | Aceitação proposta |
|---|---|---|
| G1 legal | registrar termos, licença, origem, atribuição e permissão de uso/cache/redistribuição por fonte | evidência suficiente para cada fonte publicada; fonte incerta bloqueada |
| G2 FIPE catálogo | baixar snapshot autorizado real, validar colunas/chaves, parse e busca | linhas válidas, unicidade, contagem por período e categoria, busca real de todas as famílias da amostra quando existentes |
| G3 FIPE histórico | consultar séries reais, pelo menos 12 referências quando disponíveis, lacunas e mês recente; conferir amostras oficiais | zero discrepância não explicada em código/ano/mês/preço das amostras conferidas; cobertura quantificada e lacunas não preenchidas |
| G4 specs | obter evidências licenciadas para amostra de versões; medir preenchimento por categoria e década | identidade comprovada; motor, potência/torque, câmbio e consumo quando aplicáveis, com unidades e evidências; publicar relatório de campos ausentes; limiar de cobertura comercialmente útil precisa de aprovação do usuário |
| G5 comparação | comparar duas versões reais de anos distintos e duas contemporâneas, verificar diferenças manualmente | diferenças corretas, nenhuma mistura de versões, lacunas explicitadas |
| G6 armazenamento | benchmark de importação, consultas de história, tamanho real incluindo índices, transferência, tempo e memória | plano dentro das cotas com margem proposta de 25%; se exceder, testar particionamento/artefatos autorizados, não contratar |
| G7 operação | repetir importação, simular falha de fonte, limite e atualização mensal | idempotência, lote anterior preservado, stale identificado, sem contornar cotas |
| G8 3D | obter um GLB real autorizado, conferir modelo/geração e rodar em navegador/dispositivo | licença registrada, renderização real, fps/tempo/memória medidos e fallback honesto |

Amostra pequena não comprova cobertura integral. O gate de cobertura deve produzir distribuição por ano e categoria, além de contagem de versões com preço e specs. Reportar o denominador conhecido, método de amostragem, limitações e proposta de expansão. Aprovar com usuário a cobertura mínima de lançamento antes de liberar o comparador e mercado. Não trocar a base por mocks para “passar” gate. Não prometer gratuidade ilimitada; a estratégia de histórico deve ser medida no runtime escolhido.
