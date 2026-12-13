import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { CuratedVehicleSpecFileSchema } from '../../../../data/curated-specs/schema';
import type {
  CuratedSpecField,
  CuratedSpecsBatchPayload,
  CuratedSpecsLoadOptions,
  CuratedVehicleSpecRecord,
  DataSourceRegistration,
  SpecsEnrichmentProvider,
} from '../domain/ports';

const DEFAULT_CURATED_DIR = resolve(process.cwd(), 'data/curated-specs');

/**
 * Concrete adapter implementing `SpecsEnrichmentProvider` for Layer 3 curated JSON files.
 * Strictly validates every file against `CuratedVehicleSpecFileSchema` (requiring primary Evidence).
 * Never synthesizes or invents records if no curated JSON files exist yet.
 */
export class FileSystemCuratedSpecsProvider implements SpecsEnrichmentProvider {
  readonly providerId = 'curated-oem-br';
  readonly sourceMetadata: DataSourceRegistration = {
    id: 'curated-oem-br',
    name: 'Curadoria Auditada RPM (Fichas Oficiais Montadoras BR + Latin NCAP)',
    sourceTier: 'primary',
    baseUrl: 'https://rpm.local/data/curated-specs',
    licenseId: 'factual-oem-specifications-br',
    termsUrl: null,
    attributionText:
      'Especificações factuais curadas com referência documental primária às montadoras BR e Latin NCAP.',
  };

  private readonly defaultDirectory: string;

  constructor(defaultDirectory = DEFAULT_CURATED_DIR) {
    this.defaultDirectory = defaultDirectory;
  }

  async loadCuratedSpecs(options?: CuratedSpecsLoadOptions): Promise<CuratedSpecsBatchPayload> {
    const dir = options?.directory ?? this.defaultDirectory;
    if (!existsSync(dir)) {
      return { records: [], rejectedFiles: [] };
    }

    const entries = await readdir(dir, { withFileTypes: true });
    const jsonFiles = entries
      .filter((entry) => entry.isFile() && entry.name.endsWith('.json'))
      .map((entry) => entry.name)
      .sort();

    const records: CuratedVehicleSpecRecord[] = [];
    const rejectedFiles: Array<{ file: string; errors: string[] }> = [];

    for (const fileName of jsonFiles) {
      const fullPath = resolve(dir, fileName);
      let rawJson: unknown;
      try {
        const rawText = await readFile(fullPath, 'utf8');
        rawJson = JSON.parse(rawText);
      } catch (error: unknown) {
        rejectedFiles.push({
          file: fileName,
          errors: [
            `Falha ao ler/parsear JSON: ${error instanceof Error ? error.message : String(error)}`,
          ],
        });
        continue;
      }

      const parsed = CuratedVehicleSpecFileSchema.safeParse(rawJson);
      if (!parsed.success) {
        rejectedFiles.push({
          file: fileName,
          errors: parsed.error.issues.map(
            (issue) => `${issue.path.join('.') || 'root'}: ${issue.message}`,
          ),
        });
        continue;
      }

      for (const item of parsed.data.entries) {
        const specs: CuratedSpecField[] = item.specs.map((spec) => ({
          attributeKey: spec.attributeKey,
          attributeGroup: spec.attributeGroup,
          valueText: spec.valueText,
          valueNumeric: spec.valueNumeric,
          unit: spec.unit,
          status: spec.status,
          methodology: spec.methodology,
          fuelContext: spec.fuelContext,
          evidence: spec.evidence,
        }));

        if (item.latinNcap) {
          specs.push({
            attributeKey: 'latin_ncap_adult_stars',
            attributeGroup: 'seguranca',
            valueText: `${item.latinNcap.starsAdult} estrelas (protocolo ${item.latinNcap.protocolYear})`,
            valueNumeric: String(item.latinNcap.starsAdult),
            unit: 'estrelas',
            status: 'verified',
            methodology: `Latin NCAP ${item.latinNcap.protocolYear}`,
            fuelContext: 'default',
            evidence: item.latinNcap.evidence,
          });
        }

        records.push({
          canonicalKey: item.canonicalKey,
          fipeCode: item.fipeCode ?? null,
          manufacturer: item.manufacturer,
          model: item.model,
          generationCode: item.generationCode,
          generationYearStart: item.generationYearStart,
          generationYearEnd: item.generationYearEnd ?? null,
          bodyStyle: item.bodyStyle ?? null,
          versionName: item.versionName,
          trim: item.trim ?? null,
          modelYear: item.modelYear,
          fuelType: item.fuelType,
          curbWeightKg: item.curbWeightKg ?? null,
          engine: item.engine
            ? {
                code: item.engine.code,
                aspiration: item.engine.aspiration ?? null,
                displacementCc: item.engine.displacementCc ?? null,
                cylinders: item.engine.cylinders ?? null,
                powerCv: item.engine.powerCv ?? null,
                powerFuelContext: item.engine.powerFuelContext ?? null,
                torqueNm: item.engine.torqueNm ?? null,
                torqueFuelContext: item.engine.torqueFuelContext ?? null,
                evidence: item.engine.evidence,
              }
            : undefined,
          transmission: item.transmission
            ? {
                code: item.transmission.code,
                type: item.transmission.type,
                gears: item.transmission.gears ?? null,
                drivetrain: item.transmission.drivetrain ?? null,
                evidence: item.transmission.evidence,
              }
            : undefined,
          specs,
          equipment: item.equipment,
          evidence: item.evidence,
        });
      }
    }

    return { records, rejectedFiles };
  }
}
