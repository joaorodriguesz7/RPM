# Motores de cálculo e contratos

Motores puros, determinísticos, versionados, testáveis sem React ou banco. Entradas monetárias em decimal string ou centavos; arredondamento explicitado por etapa; taxas em unidades inequívocas. Datas e fluxos documentados. Limitar valores, prazos e precisão para impedir abuso. Não misturar estimativas com dados observados. Todos os resultados apresentam premissas e memória de cálculo.

| Motor | Entrada e lógica | Resultado |
|---|---|---|
| FinanceEngine | preço, entrada, prazo n, taxa mensal i, encargos explícitos, sistema Price/SAC | parcelas, juros, saldo, custo total; tabela de amortização |
| AmortizationEngine | cronograma, saldo, data, aporte, modo reduzir prazo/parcela | cronograma recalculado e economia estimada; regras contratuais explicitadas |
| ConsortiumEngine | crédito, taxa administração, fundo reserva, seguro, prazo, lance, modalidade | cenário de desembolso, saldo e parcela; reajuste e contemplação não garantidos |
| FuelEngine | km, km/l por combustível/ciclo, preço por litro, período | litros e gasto; R$/km |
| OwnershipEngine | aquisição, combustível, manutenção, impostos/seguro informados, estacionamento, depreciação, período | total e mensal, detalhamento, premissas e itens não incluídos |
| DepreciationEngine | série histórica de mesma identidade e moeda | variações mensais/acumuladas; cenários separados do observado |
| ComparisonEngine | versões normalizadas e evidência | diferenças, indicadores derivados, campos incompatíveis/lacunas |

## Fórmulas de referência

Principal PV = preço - entrada + custos financiados declarados (não negativos). Price: PMT = PV * i / (1 - (1+i)^(-n)); i=0: PMT=PV/n. Cada período: juros = saldo anterior*i, amortização = parcela - juros; ajustar centavos e saldo final de modo documentado. SAC: amortização base = PV/n, juros sobre saldo anterior; parcela = amortização + juros. Taxa efetiva anual = (1+i)^12-1 para taxa mensal efetiva; não confundir taxa nominal. CET exige fluxos e encargos suficientes, metodologia apropriada e validação; não rotular simples taxa como CET.

Combustível: litros = distância/consumo em km/l, custo = litros*preço/litro. Para kWh/100 km: energia = distância*consumo/100, custo = energia*preço/kWh; não misturar ciclos. Variação percentual = (valor final/valor inicial - 1)*100 para base positiva; ausência de base -> indisponível. Peso-potência = kg/cv; potência específica = cv/litro; torque específico = Nm/litro; normalizar unidades, não confundir cv com hp. Custo por cv exige FIPE e potência da mesma identidade. Custo de propriedade não duplica preço integral e depreciação: declarar se fluxo de caixa (compra/financiamento) ou custo econômico (perda de valor e juros); não somar ambos como mesma despesa.

Consórcio: respeitar contrato e modalidade de lance, não inventar probabilidade de contemplação. Diferenciar lance próprio e embutido, abatimento de saldo ou prazo, regras de reajuste e eventuais seguros. Amortização extraordinária exige data, saldo e taxa aplicáveis; cenários simplificados devem ser identificados. Seguro, impostos e manutenção são premissas editáveis ou dados autorizados, nunca valores universais.

## Casos de teste obrigatórios

Taxa zero, entrada integral, prazo inválido, números negativos, juros extremos, precisão de centavos, última parcela e saldo zero, soma das amortizações igual ao principal, comparação de reduzir prazo/parcela, lance maior que permitido, ausência de dados de consumo, divisão por zero, dados de combustíveis e ciclos diferentes, períodos sem cotação. Testar resultados de referência conhecidos e conferir Price com metodologia do Banco Central. Persistir versão de fórmula e premissas ao salvar simulação. Não exibir recomendação comercial ou promessa financeira.
