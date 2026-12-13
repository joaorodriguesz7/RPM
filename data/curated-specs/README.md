# Curated Automotive Specs — Camada 3 (ADR-0003)

Este diretório armazena fichas técnicas e listas de equipamentos auditadas do mercado brasileiro (`market: "BR"`), validadas estritamente pelo schema Zod v4 em [`schema.ts`](./schema.ts).

## Regras obrigatórias de governança (Gate G4)

1. **Evidência primária obrigatória em todo bloco e atributo:** cada ficha, bloco de motor/câmbio, item de `specs`, item de `equipment` e registro Latin NCAP exige `evidence` com `sourceTier: "primary"`, URL `https://` oficial (ficha técnica da montadora BR, catálogo oficial ou relatório Latin NCAP), `documentLocator` verificável, `licenseId` e `retrievedAt` (ISO-8601).
2. **Proibição absoluta de valores inventados ou preços zero:**
   - Campos numéricos `verified` devem ser strings decimais canônicas estritamente positivas (ex.: `"126.0"`, `"480"`).
   - Ausência de informação documental deve ser declarada explicitamente como `status: "unknown"` (ou `"not_applicable"`) com `valueNumeric: null` e `valueText: null`.
   - Nunca inferir equipamento ausente sem fonte — usar `"unknown"` quando o catálogo não confirmar.
3. **Expansão progressiva:** adicione arquivos `*.json` conformes a `CuratedVehicleSpecFileSchema` e execute a ingestão com:
   ```bash
   pnpm run etl:run -- --source=curated --dry-run
   ```
