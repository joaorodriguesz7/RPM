import type { CompareVehicleColumnData } from '@/shared/api-contracts';
import type {
  ComparisonDerivedRow,
  ComparisonResult,
  ComparisonSpecRow,
  IncompatibilityReason,
} from '@/modules/comparison/domain/comparison-engine';
import { formatBrlDisplay } from '@/shared/money';
import type { DataStatus, EquipmentStatus } from '@/shared/provenance';

/**
 * Pure, OWASP-safe CSV and Markdown exporters for RPM technical vehicle comparisons.
 *
 * Security & Editorial guarantees:
 * - CSV formula injection defense: prefixes any cell whose raw or trimmed value starts with
 *   =, +, -, @, \t, or \r with a single quote (') BEFORE RFC-4180 quoting.
 * - Prepends UTF-8 BOM (\uFEFF) for Excel pt-BR compatibility.
 * - Preserves explicit provenance states: Desconhecido ≠ Ausente, Opcional, Não aplicável, Conflitante.
 * - Never declares an arbitrary global winner and always includes the non-commercial disclaimer.
 */

const CSV_FORMULA_TRIGGER_RE = /^[=+\-@\t\r]/;
const UTF8_BOM = '\uFEFF';

const EDITORIAL_DISCLAIMER =
  'Aviso editorial RPM: Comparação técnica factual baseada exclusivamente em atributos normalizados e evidências registradas. Desconhecido ≠ Ausente (ausência de fonte verificada nunca equivale a item ausente ou zero). Sem vencedor global arbitrário e sem recomendação comercial.';

const STATUS_LABELS: Record<DataStatus | EquipmentStatus, string> = {
  verified: 'Verificado',
  standard: 'De série',
  optional: 'Opcional',
  absent: 'Ausente',
  unknown: 'Desconhecido',
  not_applicable: 'Não aplicável',
  conflict: 'Conflitante',
  stale: 'Desatualizado',
};

const INCOMPATIBILITY_REASON_LABELS: Record<IncompatibilityReason, string> = {
  unit_mismatch: 'unidades distintas',
  methodology_mismatch: 'metodologias/protocolos distintos',
  fuel_context_mismatch: 'contextos de combustível distintos',
};

/**
 * OWASP CSV Formula Injection Defense:
 * Prefixes any value whose raw or left-trimmed text starts with =, +, -, @, \t, or \r
 * with a single quote (') so spreadsheet engines treat it strictly as literal text.
 */
export function neutralizeCsvFormula(value: string): string {
  if (CSV_FORMULA_TRIGGER_RE.test(value) || CSV_FORMULA_TRIGGER_RE.test(value.trimStart())) {
    return `'${value}`;
  }
  return value;
}

function escapeCsvCell(value: string): string {
  const neutralized = neutralizeCsvFormula(value);
  return `"${neutralized.replace(/"/g, '""')}"`;
}

function escapeMarkdownCell(value: string): string {
  return value
    .replace(/\r\n|\r|\n/g, ' ')
    .replace(/\|/g, '\\|')
    .trim();
}

function formatNumberPtBr(value: string): string {
  return value.replace('.', ',');
}

function formatYearLabel(modelYear: number | null, isZeroKm: boolean): string {
  if (isZeroKm) {
    return modelYear ? `0 km · ${modelYear}` : '0 km';
  }
  return modelYear ? String(modelYear) : 'Desconhecido';
}

function formatVehicleColumnHeader(col: CompareVehicleColumnData): string {
  const v = col.detail.vehicle;
  const year = formatYearLabel(v.modelYear, v.isZeroKm);
  return `${v.manufacturer} ${v.model} ${v.versionName} (${year})`;
}

function formatIncompatibilitySummary(reasons: readonly IncompatibilityReason[]): string {
  if (reasons.length === 0) {
    return 'Metodologia incompatível';
  }
  const labels = reasons.map((r) => INCOMPATIBILITY_REASON_LABELS[r] ?? r);
  return `Metodologia incompatível (${labels.join('; ')})`;
}

function formatDeltaSuffix(deltaFromMinPercent: string | null, hasDifference: boolean): string {
  if (deltaFromMinPercent === null || !hasDifference) return '';
  const numeric = Number(deltaFromMinPercent);
  if (!Number.isFinite(numeric)) return '';
  if (numeric === 0) return ' [menor valor]';
  const sign = numeric > 0 ? '+' : '';
  return ` [${sign}${formatNumberPtBr(deltaFromMinPercent)}% vs menor]`;
}

function formatDerivedValue(rowKey: ComparisonDerivedRow['key'], value: string, unit: string): string {
  if (rowKey === 'cost_per_cv_brl') {
    try {
      return `${formatBrlDisplay(value)}/cv`;
    } catch {
      return `R$ ${formatNumberPtBr(value)}/cv`;
    }
  }
  return `${formatNumberPtBr(value)} ${unit}`.trim();
}

function isElectricFuel(fuelType: string): boolean {
  const norm = fuelType
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '');
  return norm === 'electric' || norm === 'eletrico';
}

interface ExportTableRow {
  section: string;
  attribute: string;
  values: string[];
  note: string;
}

function buildExportRows(
  columns: readonly CompareVehicleColumnData[],
  engineAnalysis?: ComparisonResult | null,
): ExportTableRow[] {
  const rows: ExportTableRow[] = [];

  // 1. Canonical identity & FIPE reference
  rows.push({
    section: 'Identidade',
    attribute: 'Fabricante',
    values: columns.map((c) => c.detail.vehicle.manufacturer),
    note: '',
  });
  rows.push({
    section: 'Identidade',
    attribute: 'Modelo',
    values: columns.map((c) => c.detail.vehicle.model),
    note: '',
  });
  rows.push({
    section: 'Identidade',
    attribute: 'Versão',
    values: columns.map((c) => c.detail.vehicle.versionName),
    note: '',
  });
  rows.push({
    section: 'Identidade',
    attribute: 'Ano-modelo',
    values: columns.map((c) => formatYearLabel(c.detail.vehicle.modelYear, c.detail.vehicle.isZeroKm)),
    note: '',
  });
  rows.push({
    section: 'Identidade',
    attribute: 'Combustível / Propulsão',
    values: columns.map((c) => c.detail.vehicle.fuelType || 'Desconhecido'),
    note: '',
  });
  rows.push({
    section: 'Referência FIPE',
    attribute: 'Código FIPE',
    values: columns.map((c) => c.detail.vehicle.fipeCode ?? 'Desconhecido'),
    note: '',
  });
  rows.push({
    section: 'Referência FIPE',
    attribute: 'Mês de referência FIPE',
    values: columns.map((c) => c.detail.vehicle.latestFipeReferenceMonth ?? 'Desconhecido'),
    note: '',
  });
  rows.push({
    section: 'Referência FIPE',
    attribute: 'Valor FIPE (BRL)',
    values: columns.map((c) =>
      c.detail.vehicle.latestFipePriceBrl
        ? formatBrlDisplay(c.detail.vehicle.latestFipePriceBrl)
        : STATUS_LABELS[c.detail.vehicle.fipeStatus] ?? 'Desconhecido',
    ),
    note: 'Preço médio mensal de referência — não é oferta comercial',
  });
  rows.push({
    section: 'Referência FIPE',
    attribute: 'Variação FIPE 12 meses (%)',
    values: columns.map((c) =>
      c.yoy12mVariationPercent !== null
        ? `${Number(c.yoy12mVariationPercent) > 0 ? '+' : ''}${formatNumberPtBr(c.yoy12mVariationPercent)}%`
        : 'Desconhecido',
    ),
    note: 'Últimos 12 meses observados na mesma identidade canônica',
  });

  // 2. Derived Indicators (ComparisonEngine when available, fallback to column fields)
  if (engineAnalysis && engineAnalysis.derivedRows.length > 0) {
    for (const dRow of engineAnalysis.derivedRows) {
      const cellMap = new Map(dRow.cells.map((cell) => [cell.versionId, cell]));
      const values = columns.map((col) => {
        const cell =
          cellMap.get(col.detail.vehicle.id) ?? cellMap.get(col.detail.vehicle.canonicalKey);
        if (!cell) return 'Desconhecido';
        if (cell.status === 'verified' && cell.value !== null) {
          const formatted = formatDerivedValue(dRow.key, cell.value, dRow.unit);
          const delta =
            dRow.comparability === 'comparable'
              ? formatDeltaSuffix(cell.deltaFromMinPercent, dRow.hasDifference)
              : '';
          return `${formatted}${delta}`;
        }
        return STATUS_LABELS[cell.status] ?? 'Desconhecido';
      });

      const note =
        dRow.comparability === 'comparable' && dRow.relativeSpreadPercent !== null && dRow.hasDifference
          ? `Amplitude relativa: ${formatNumberPtBr(dRow.relativeSpreadPercent)}%`
          : dRow.comparability === 'insufficient_data'
            ? 'Dados verificados insuficientes para comparação numérica'
            : '';

      rows.push({
        section: 'Indicadores derivados',
        attribute: `${dRow.label} (${dRow.unit})`,
        values,
        note,
      });
    }
  } else {
    rows.push({
      section: 'Indicadores derivados',
      attribute: 'Relação peso-potência (kg/cv)',
      values: columns.map((c) =>
        c.weightToPowerKgPerCv ? `${formatNumberPtBr(c.weightToPowerKgPerCv)} kg/cv` : 'Desconhecido',
      ),
      note: 'Derivado de peso e potência verificados da mesma versão',
    });
    rows.push({
      section: 'Indicadores derivados',
      attribute: 'Potência específica (cv/L)',
      values: columns.map((c) => {
        if (isElectricFuel(c.detail.vehicle.fuelType)) return 'Não aplicável';
        return c.specificPowerCvPerLiter
          ? `${formatNumberPtBr(c.specificPowerCvPerLiter)} cv/L`
          : 'Desconhecido';
      }),
      note: 'Não aplicável a veículos 100% elétricos',
    });
    rows.push({
      section: 'Indicadores derivados',
      attribute: 'Torque específico (Nm/L)',
      values: columns.map((c) => {
        if (isElectricFuel(c.detail.vehicle.fuelType)) return 'Não aplicável';
        return c.specificTorqueNmPerLiter
          ? `${formatNumberPtBr(c.specificTorqueNmPerLiter)} Nm/L`
          : 'Desconhecido';
      }),
      note: 'Não aplicável a veículos 100% elétricos',
    });
    rows.push({
      section: 'Indicadores derivados',
      attribute: 'Custo por cv (R$/cv)',
      values: columns.map((c) =>
        c.costPerCvBrl ? `${formatBrlDisplay(c.costPerCvBrl)}/cv` : 'Desconhecido',
      ),
      note: 'Derivado de FIPE vigente e potência verificada da mesma versão',
    });
  }

  // 3. Engine specRows (authoritative comparability & incompatibility markers)
  const exportedSpecKeys = new Set<string>();
  if (engineAnalysis && engineAnalysis.specRows.length > 0) {
    for (const sRow of engineAnalysis.specRows) {
      exportedSpecKeys.add(sRow.key);
      rows.push(formatEngineSpecRow(sRow, columns));
    }
  }

  // 4. Remaining verified/tracked technical specs from columns not covered by engineAnalysis.specRows
  const extraSpecMeta = new Map<string, { label: string; group: string }>();
  for (const col of columns) {
    for (const spec of col.detail.specs) {
      if (!exportedSpecKeys.has(spec.key) && !extraSpecMeta.has(spec.key)) {
        extraSpecMeta.set(spec.key, { label: spec.label, group: spec.group });
      }
    }
  }
  for (const [key, meta] of extraSpecMeta.entries()) {
    const values = columns.map((col) => {
      const spec = col.detail.specs.find((s) => s.key === key);
      if (!spec) return 'Desconhecido';
      if (spec.value && spec.value.trim().length > 0) {
        const unitPart = spec.unit ? ` ${spec.unit}` : '';
        const fuelPart = spec.fuel ? ` (${spec.fuel})` : '';
        return `${formatNumberPtBr(spec.value)}${unitPart}${fuelPart}`;
      }
      return STATUS_LABELS[spec.status] ?? 'Desconhecido';
    });

    const methodologies = Array.from(
      new Set(
        columns
          .map((col) => col.detail.specs.find((s) => s.key === key)?.methodology)
          .filter((m): m is string => Boolean(m)),
      ),
    );
    const note =
      methodologies.length > 1
        ? `Metodologia incompatível (${methodologies.join(' vs ')})`
        : methodologies[0] ?? '';

    rows.push({
      section: `Especificações (${meta.group})`,
      attribute: meta.label,
      values,
      note,
    });
  }

  // 5. PBEV Consumption records (preserving exact fuel, cycle, and unit without mixing)
  const consumptionKeys = new Map<string, { fuel: string; cycle: string; unit: string }>();
  for (const col of columns) {
    for (const rec of col.detail.consumption) {
      const ck = `${rec.fuel.toLowerCase()}|${rec.cycle}|${rec.unit}`;
      if (!consumptionKeys.has(ck)) {
        consumptionKeys.set(ck, { fuel: rec.fuel, cycle: rec.cycle, unit: rec.unit });
      }
    }
  }
  const cycleLabels: Record<string, string> = {
    urban: 'Urbano',
    highway: 'Rodoviário',
    combined: 'Combinado',
  };
  for (const [ck, meta] of consumptionKeys.entries()) {
    const values = columns.map((col) => {
      const rec = col.detail.consumption.find(
        (r) => `${r.fuel.toLowerCase()}|${r.cycle}|${r.unit}` === ck,
      );
      if (!rec) return 'Desconhecido';
      return `${formatNumberPtBr(rec.value)} ${rec.unit} (PBEV ${rec.referenceYear})`;
    });
    rows.push({
      section: 'Consumo PBEV',
      attribute: `${meta.fuel} · ${cycleLabels[meta.cycle] ?? meta.cycle} (${meta.unit})`,
      values,
      note: 'Ciclo Inmetro PBEV preservado sem conversão entre unidades distintas',
    });
  }

  // 6. Equipment matrix (strictly distinguishing De série / Opcional / Ausente / Desconhecido)
  const equipmentMeta = new Map<string, { name: string; category: string }>();
  for (const col of columns) {
    for (const eq of col.detail.equipment) {
      if (!equipmentMeta.has(eq.code)) {
        equipmentMeta.set(eq.code, { name: eq.name, category: eq.category });
      }
    }
  }
  for (const [code, meta] of equipmentMeta.entries()) {
    const values = columns.map((col) => {
      const eq = col.detail.equipment.find((e) => e.code === code);
      if (!eq) return 'Desconhecido';
      const label = STATUS_LABELS[eq.status] ?? 'Desconhecido';
      return eq.notes ? `${label} (${eq.notes})` : label;
    });
    rows.push({
      section: `Equipamentos (${meta.category})`,
      attribute: meta.name,
      values,
      note: 'Desconhecido ≠ Ausente',
    });
  }

  return rows;
}

function formatEngineSpecRow(
  sRow: ComparisonSpecRow,
  columns: readonly CompareVehicleColumnData[],
): ExportTableRow {
  const cellMap = new Map(sRow.cells.map((cell) => [cell.versionId, cell]));
  const values = columns.map((col) => {
    const cell = cellMap.get(col.detail.vehicle.id) ?? cellMap.get(col.detail.vehicle.canonicalKey);
    if (!cell) return 'Desconhecido';
    if (cell.value !== null && cell.value.trim().length > 0) {
      const unitPart = cell.unit ? ` ${cell.unit}` : '';
      const methodPart =
        sRow.comparability === 'incompatible_methodology' && cell.methodology
          ? ` [${cell.methodology}]`
          : '';
      const delta =
        sRow.comparability === 'comparable'
          ? formatDeltaSuffix(cell.deltaFromMinPercent, sRow.hasDifference)
          : '';
      return `${formatNumberPtBr(cell.value)}${unitPart}${methodPart}${delta}`;
    }
    return STATUS_LABELS[cell.status] ?? 'Desconhecido';
  });

  const note =
    sRow.comparability === 'incompatible_methodology'
      ? formatIncompatibilitySummary(sRow.incompatibilityReasons)
      : sRow.comparability === 'comparable' &&
          sRow.relativeSpreadPercent !== null &&
          sRow.hasDifference
        ? `Amplitude relativa: ${formatNumberPtBr(sRow.relativeSpreadPercent)}%`
        : '';

  return {
    section: `Especificações (${sRow.group})`,
    attribute: sRow.label,
    values,
    note,
  };
}

/**
 * Generates an OWASP-hardened RFC-4180 CSV with UTF-8 BOM for pt-BR Excel compatibility.
 */
export function buildComparisonCsv(
  columns: readonly CompareVehicleColumnData[],
  engineAnalysis?: ComparisonResult | null,
): string {
  const headers = [
    'Grupo',
    'Atributo',
    ...columns.map(formatVehicleColumnHeader),
    'Observação metodológica',
  ];

  const rows = buildExportRows(columns, engineAnalysis);
  const lines: string[] = [headers.map(escapeCsvCell).join(',')];

  for (const row of rows) {
    const cells = [row.section, row.attribute, ...row.values, row.note];
    lines.push(cells.map(escapeCsvCell).join(','));
  }

  // Editorial policy & disclaimer footer rows
  const policyText = engineAnalysis?.editorialPolicy ?? EDITORIAL_DISCLAIMER;
  lines.push(
    ['Aviso editorial', 'Política de comparabilidade', ...columns.map(() => ''), policyText]
      .map(escapeCsvCell)
      .join(','),
  );
  lines.push(
    ['Aviso editorial', 'Disclaimer', ...columns.map(() => ''), EDITORIAL_DISCLAIMER]
      .map(escapeCsvCell)
      .join(','),
  );

  return `${UTF8_BOM}${lines.join('\r\n')}\r\n`;
}

/**
 * Generates a structured Markdown comparison report preserving units, provenance states,
 * methodological incompatibility warnings, and the editorial non-commercial disclaimer.
 */
export function buildComparisonMarkdown(
  columns: readonly CompareVehicleColumnData[],
  engineAnalysis?: ComparisonResult | null,
): string {
  const vehicleHeaders = columns.map(formatVehicleColumnHeader);
  const rows = buildExportRows(columns, engineAnalysis);

  const lines: string[] = [];
  lines.push('# Comparação técnica — RPM (Inteligência sobre rodas)');
  lines.push('');
  lines.push('## Versões comparadas');
  columns.forEach((col, index) => {
    const v = col.detail.vehicle;
    const fipeText = v.latestFipePriceBrl
      ? `${formatBrlDisplay(v.latestFipePriceBrl)} (FIPE ${v.fipeCode ?? 'N/D'} · Ref. ${v.latestFipeReferenceMonth ?? 'N/D'})`
      : 'FIPE indisponível';
    lines.push(
      `${index + 1}. **${escapeMarkdownCell(formatVehicleColumnHeader(col))}** — Combustível: ${escapeMarkdownCell(v.fuelType)} · ${escapeMarkdownCell(fipeText)}`,
    );
  });
  lines.push('');

  if (engineAnalysis) {
    const comparableCount = engineAnalysis.specRows.filter(
      (r) => r.comparability === 'comparable',
    ).length;
    lines.push('## Resumo de comparabilidade (ComparisonEngine)');
    lines.push(
      `- Atributos numericamente comparáveis: **${comparableCount}**`,
    );
    lines.push(
      `- Atributos com metodologia incompatível: **${engineAnalysis.stats.incompatibleSpecRowCount}**`,
    );
    lines.push(`- Política editorial: ${engineAnalysis.editorialPolicy}`);
    lines.push('');
  }

  lines.push('## Matriz comparativa');
  lines.push('');
  const headerCells = [
    'Grupo',
    'Atributo',
    ...vehicleHeaders.map(escapeMarkdownCell),
    'Observação metodológica',
  ];
  lines.push(`| ${headerCells.join(' | ')} |`);
  lines.push(`| ${headerCells.map(() => '---').join(' | ')} |`);

  for (const row of rows) {
    const mdCells = [
      escapeMarkdownCell(row.section),
      escapeMarkdownCell(row.attribute),
      ...row.values.map(escapeMarkdownCell),
      escapeMarkdownCell(row.note || '—'),
    ];
    lines.push(`| ${mdCells.join(' | ')} |`);
  }

  lines.push('');
  lines.push('---');
  lines.push(`> ${EDITORIAL_DISCLAIMER}`);
  if (engineAnalysis?.meta.disclaimer) {
    lines.push(`> ${engineAnalysis.meta.disclaimer}`);
  }
  lines.push('');

  return lines.join('\n');
}

/**
 * Triggers a client-side file download from an in-memory text payload.
 */
export function triggerTextDownload(filename: string, content: string, mimeType: string): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const safeFilename = filename.replace(/[/\\?%*:|"<>]/g, '-');
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = safeFilename;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  try {
    anchor.click();
  } finally {
    if (anchor.parentNode) {
      anchor.parentNode.removeChild(anchor);
    }
    URL.revokeObjectURL(url);
  }
}
