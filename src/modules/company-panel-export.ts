import type { CompanyPanelAsset, CompanyPanelContract } from './company-panel-view';

const inventoryStatusLabels: Record<string, string> = {
  available: 'Disponible',
  assigned: 'Asignado',
  maintenance: 'En mantenimiento',
  repair: 'En reparación',
  retired: 'Retirado',
  lost: 'Extraviado',
};

const conditionLabels: Record<string, string> = {
  new: 'Nuevo',
  good: 'Buen estado',
  fair: 'Estado regular',
  damaged: 'Con daños observados',
};

function csvCell(value: string) {
  const safeValue = /^[\s]*[=+\-@]/.test(value) ? `'${value}` : value;
  return `"${safeValue.replace(/"/g, '""')}"`;
}

function csvDocument(rows: string[][]) {
  return `\ufeff${rows.map((row) => row.map(csvCell).join(',')).join('\r\n')}`;
}

function timestampValue(value: number | null) {
  if (value === null) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString();
}

function specificationValue(specifications: Record<string, string>) {
  return JSON.stringify(Object.fromEntries(
    Object.entries(specifications).sort(([first], [second]) => first.localeCompare(second, 'es')),
  ));
}

export function buildCompanyInventoryCsv(
  companyName: string,
  companyId: string,
  assets: CompanyPanelAsset[],
) {
  return csvDocument([
    [
      'Empresa',
      'ID de empresa',
      'Código de activo',
      'Equipo',
      'Categoría',
      'Fabricante',
      'Modelo',
      'Número de serie',
      'Estado',
      'Responsable',
      'Ubicación',
      'Fecha de compra',
      'Último mantenimiento',
      'Última inspección',
      'Notas',
      'Especificaciones',
      'Archivado',
      'Última actualización',
    ],
    ...assets.map((asset) => [
      companyName,
      companyId,
      asset.assetTag,
      asset.name,
      asset.categoryName,
      asset.manufacturer,
      asset.model,
      asset.serialNumber,
      asset.archived ? 'Retirado' : inventoryStatusLabels[asset.status] ?? asset.status,
      asset.assignedToName,
      asset.locationName,
      asset.purchaseDate,
      asset.lastMaintenanceDate,
      asset.lastInspectionDate,
      asset.notes,
      specificationValue(asset.specifications),
      asset.archived ? 'Sí' : 'No',
      timestampValue(asset.updatedAt),
    ]),
  ]);
}

export function buildCompanyContractsCsv(
  companyName: string,
  companyId: string,
  contracts: CompanyPanelContract[],
) {
  return csvDocument([
    [
      'Empresa',
      'ID de empresa',
      'Número de contrato',
      'Código de activo',
      'Equipo',
      'Categoría',
      'Fabricante',
      'Modelo',
      'Número de serie',
      'Especificaciones',
      'Persona receptora',
      'Correo receptor',
      'Departamento receptor',
      'Responsable anterior',
      'Entregado por',
      'Condición',
      'Accesorios',
      'Observaciones',
      'Cláusulas',
      'Firma receptora registrada',
      'Firma entregador registrada',
      'Fecha de entrega',
    ],
    ...contracts.map((contract) => [
      companyName,
      companyId,
      contract.contractNumber,
      contract.assetTag,
      contract.assetName,
      contract.categoryName,
      contract.manufacturer,
      contract.model,
      contract.serialNumber,
      specificationValue(contract.specifications),
      contract.recipientName,
      contract.recipientEmail,
      contract.recipientDepartment,
      contract.previousRecipientName,
      contract.deliveredByName,
      conditionLabels[contract.condition] ?? contract.condition,
      contract.accessories,
      contract.observations,
      contract.clauses,
      contract.recipientSigned ? 'Sí' : 'No',
      contract.delivererSigned ? 'Sí' : 'No',
      timestampValue(contract.deliveredAt),
    ]),
  ]);
}
