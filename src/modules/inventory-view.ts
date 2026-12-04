import { escapeHtml } from './escape-html';
import { formatAttachmentSize } from './ticket-attachments';
import { ticketDisplayNumber } from './ticket-number';
import {
  INVENTORY_HISTORY_IMAGE_ACCEPT,
  INVENTORY_HISTORY_REPORT_ACCEPT,
  INVENTORY_REPORT_ACCEPT,
  MAX_INVENTORY_ATTACHMENTS,
} from './inventory-attachments';
import { PRIORITY_LABELS, STATUS_LABELS } from '../types';
import type {
  InventoryAsset,
  InventoryArchiveFilter,
  InventoryAttachment,
  InventoryCategory,
  InventoryHistoryEntry,
  InventoryLocation,
  InventoryStatus,
  InventorySpecificationField,
  InventorySpecificationType,
  Ticket,
  UserProfile,
} from '../types';

export const INVENTORY_STATUS_LABELS: Record<InventoryStatus, string> = {
  available: 'Disponible',
  assigned: 'Asignado',
  maintenance: 'En mantenimiento',
  repair: 'En reparación',
  retired: 'Retirado',
  lost: 'Extraviado',
};

export const INVENTORY_ARCHIVE_FILTER_LABELS: Record<InventoryArchiveFilter, string> = {
  active: 'Equipos activos',
  archived: 'Equipos retirados',
  all: 'Todos los equipos',
};

const specificationValuesByForm = new WeakMap<HTMLFormElement, {
  values: Record<string, string>;
  types: Record<string, InventorySpecificationType>;
}>();

export const INVENTORY_SPECIFICATION_TYPE_LABELS: Record<InventorySpecificationType, string> = {
  text: 'Texto',
  number: 'Número',
  date: 'Fecha',
  checkbox: 'Casilla',
};

function isInventorySpecificationType(value: string): value is InventorySpecificationType {
  return Object.hasOwn(INVENTORY_SPECIFICATION_TYPE_LABELS, value);
}

export function normalizeInventorySpecificationFields(value: unknown): InventorySpecificationField[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    const name = typeof entry === 'string'
      ? entry.trim()
      : isRecord(entry) && typeof entry.name === 'string'
        ? entry.name.trim()
        : '';
    const type = isRecord(entry) && typeof entry.type === 'string'
      && isInventorySpecificationType(entry.type)
      ? entry.type
      : 'text';
    return name ? [{ name, type }] : [];
  }).slice(0, 20);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function formatInventoryDate(value: string) {
  if (!value) return '—';
  const date = new Date(`${value}T00:00:00`);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString('es', { dateStyle: 'medium' });
}
function formatInventoryTimestamp(value: InventoryHistoryEntry['createdAt']) {
  return value?.toDate().toLocaleString('es', { dateStyle: 'medium', timeStyle: 'short' }) ?? 'Ahora';
}

function localDateValue() {
  const date = new Date();
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
  return date.toISOString().slice(0, 10);
}

function renderInventoryAssetRows(
  assets: InventoryAsset[],
  categories: InventoryCategory[],
  locations: InventoryLocation[],
) {
  if (!assets.length) {
    return '<div class="empty-state"><h2>No hay equipos que mostrar</h2><p>Agrega equipos o ajusta los filtros.</p></div>';
  }
  return `<div class="inventory-asset-list">${assets.map((asset) => `
    <article class="inventory-asset-row">
      <button class="inventory-asset-summary" type="button" data-action="inventory-detail" data-id="${escapeHtml(asset.id)}">
        <span class="inventory-asset-tag">${escapeHtml(asset.assetTag)}</span>
        <span class="inventory-asset-main"><strong>${escapeHtml(asset.name)}</strong><small>${escapeHtml([categories.find((category) => category.id === asset.categoryId)?.name ?? asset.categoryName, asset.manufacturer, asset.model].filter(Boolean).join(' · '))}</small></span>
        <span class="inventory-status inventory-status-${asset.status}">${INVENTORY_STATUS_LABELS[asset.status]}</span>
        <span class="inventory-asset-meta"><strong>${escapeHtml(asset.assignedToName || 'Sin asignar')}</strong><small>${escapeHtml((locations.find((location) => location.id === asset.locationId)?.name ?? asset.locationName) || 'Sin ubicación')}</small></span>
      </button>
      ${asset.archivedAt ? '<span class="inventory-archived-badge">Retirado</span>' : ''}
      ${asset.archivedAt ? '' : `<button class="inventory-qr-button" type="button" data-action="inventory-qr" data-id="${escapeHtml(asset.id)}" aria-label="Ver QR de ${escapeHtml(asset.name)}">QR</button>`}
    </article>`).join('')}</div>`;
}

function renderSpecificationValue(type: InventorySpecificationType, value: string) {
  if (type === 'checkbox') {
    return `<input data-inventory-spec-value type="checkbox" ${value === 'true' ? 'checked' : ''} aria-label="Valor de especificación">`;
  }
  return `<input data-inventory-spec-value type="${type}" maxlength="200" value="${escapeHtml(value)}" placeholder="Valor" aria-label="Valor de especificación">`;
}

function renderSpecificationTypeSelect(type: InventorySpecificationType, disabled: boolean) {
  return `<select data-inventory-spec-type aria-label="Tipo de campo" ${disabled ? 'disabled' : ''}>${Object.entries(INVENTORY_SPECIFICATION_TYPE_LABELS).map(([key, label]) => `<option value="${key}" ${type === key ? 'selected' : ''}>${label}</option>`).join('')}</select>`;
}

function renderSpecificationRow(name: string, value: string, type: InventorySpecificationType, custom: boolean) {
  return `<div class="inventory-spec-row" data-inventory-spec-row data-inventory-spec-custom="${custom}">
    <input data-inventory-spec-name maxlength="60" aria-label="Nombre de especificación" value="${escapeHtml(name)}" ${custom ? 'placeholder="Ej. Color"' : 'readonly'}>
    ${renderSpecificationTypeSelect(type, !custom)}
    ${renderSpecificationValue(type, value)}
    ${custom ? '<button class="button secondary compact-button" type="button" data-action="inventory-remove-spec" aria-label="Quitar especificación">×</button>' : ''}
  </div>`;
}

function renderSpecificationRows(
  category: InventoryCategory | undefined,
  values: Record<string, string>,
  types: Record<string, InventorySpecificationType>,
  categories: InventoryCategory[],
) {
  const categoryFields = normalizeInventorySpecificationFields(category?.specificationFields);
  const categoryKeys = new Set(categories.flatMap((item) =>
    normalizeInventorySpecificationFields(item.specificationFields).map((field) => field.name.toLocaleLowerCase())));
  const categoryRows = categoryFields.map((field) => renderSpecificationRow(
    field.name,
    Object.entries(values).find(([name]) => name.toLocaleLowerCase() === field.name.toLocaleLowerCase())?.[1] ?? '',
    field.type,
    false,
  ));
  const customRows = Object.entries(values)
    .filter(([name]) => !categoryKeys.has(name.toLocaleLowerCase()))
    .map(([name, value]) => renderSpecificationRow(name, value, types[name] ?? 'text', true));
  return [...categoryRows, ...customRows].join('');
}

function inventorySpecificationFormState(form: HTMLFormElement) {
  const existing = specificationValuesByForm.get(form);
  if (existing) return existing;
  const rawValues: unknown = JSON.parse(form.dataset.inventorySpecifications ?? '{}');
  const rawTypes: unknown = JSON.parse(form.dataset.inventorySpecificationTypes ?? '{}');
  if (!isRecord(rawValues) || !isRecord(rawTypes)) {
    throw new Error('No se pudieron cargar las especificaciones guardadas del equipo.');
  }
  const values = Object.fromEntries(
    Object.entries(rawValues).filter((entry): entry is [string, string] => typeof entry[1] === 'string'),
  );
  const types = Object.fromEntries(
    Object.entries(rawTypes).filter((entry): entry is [string, InventorySpecificationType] =>
      typeof entry[1] === 'string' && isInventorySpecificationType(entry[1])),
  );
  const state = { values, types };
  specificationValuesByForm.set(form, state);
  return state;
}

export function updateInventorySpecificationFields(form: HTMLFormElement, categories: InventoryCategory[]) {
  const state = inventorySpecificationFormState(form);
  const categoryId = form.querySelector<HTMLSelectElement>('[data-inventory-category]')?.value;
  const category = categories.find((item) => item.id === categoryId);
  const currentCategoryFields = normalizeInventorySpecificationFields(category?.specificationFields);
  const currentCategoryNames = new Set(currentCategoryFields.map((field) => field.name.toLocaleLowerCase()));
  const allCategoryNames = new Set(categories.flatMap((item) =>
    normalizeInventorySpecificationFields(item.specificationFields).map((field) => field.name.toLocaleLowerCase())));
  const visibleNames = new Set<string>();
  form.querySelectorAll<HTMLElement>('[data-inventory-spec-row]').forEach((row) => {
    const name = row.querySelector<HTMLInputElement>('[data-inventory-spec-name]')?.value.trim();
    const valueControl = row.querySelector<HTMLInputElement>('[data-inventory-spec-value]');
    const value = valueControl?.type === 'checkbox'
      ? String(valueControl.checked)
      : valueControl?.value.trim() ?? '';
    if (name) {
      const normalizedName = name.toLocaleLowerCase();
      if (allCategoryNames.has(normalizedName) && !currentCategoryNames.has(normalizedName)) return;
      const existingName = Object.keys(state.values).find((key) => key.toLocaleLowerCase() === normalizedName);
      if (existingName && existingName !== name) {
        delete state.values[existingName];
        delete state.types[existingName];
      }
      state.values[name] = value;
      const selectedType = row.querySelector<HTMLSelectElement>('[data-inventory-spec-type]')?.value ?? 'text';
      state.types[name] = isInventorySpecificationType(selectedType) ? selectedType : 'text';
      visibleNames.add(normalizedName);
    }
  });
  Object.keys(state.values).forEach((name) => {
    if (!visibleNames.has(name.toLocaleLowerCase()) && !allCategoryNames.has(name.toLocaleLowerCase())) {
      delete state.values[name];
      delete state.types[name];
    }
  });
  specificationValuesByForm.set(form, state);
  const fields = form.querySelector<HTMLElement>('[data-inventory-spec-fields]');
  if (fields) fields.innerHTML = renderSpecificationRows(category, state.values, state.types, categories);
}

export function inventorySpecificationsFromForm(form: HTMLFormElement) {
  const specifications: Record<string, string> = {};
  const specificationTypes: Record<string, InventorySpecificationType> = {};
  const names = new Set<string>();
  const rows = form.querySelectorAll<HTMLElement>('[data-inventory-spec-row]');
  if (rows.length > 30) throw new Error('Cada equipo puede tener hasta 30 especificaciones.');
  rows.forEach((row) => {
    const name = row.querySelector<HTMLInputElement>('[data-inventory-spec-name]')?.value.trim() ?? '';
    const valueControl = row.querySelector<HTMLInputElement>('[data-inventory-spec-value]');
    const value = valueControl?.type === 'checkbox'
      ? String(valueControl.checked)
      : valueControl?.value.trim() ?? '';
    const custom = row.dataset.inventorySpecCustom === 'true';
    const selectedType = row.querySelector<HTMLSelectElement>('[data-inventory-spec-type]')?.value ?? 'text';
    const type = isInventorySpecificationType(selectedType) ? selectedType : 'text';
    if (!name) {
      if (custom && (valueControl?.type === 'checkbox' ? value === 'true' : Boolean(value))) {
        throw new Error('Completa el nombre de cada especificación adicional.');
      }
      if (custom) return;
      throw new Error('Cada especificación de categoría debe tener un nombre.');
    }
    if (name.length > 60 || value.length > 200 || names.has(name.toLocaleLowerCase())) {
      throw new Error('Cada especificación debe tener un nombre único de hasta 60 caracteres y un valor de hasta 200 caracteres.');
    }
    names.add(name.toLocaleLowerCase());
    specifications[name] = value;
    specificationTypes[name] = type;
  });
  return { specifications, specificationTypes };
}

export function renderInventoryCustomSpecificationRow() {
  return renderSpecificationRow('', '', 'text', true);
}

export function updateInventorySpecificationType(row: HTMLElement) {
  const typeSelect = row.querySelector<HTMLSelectElement>('[data-inventory-spec-type]');
  const valueControl = row.querySelector<HTMLInputElement>('[data-inventory-spec-value]');
  if (!typeSelect || !valueControl || !isInventorySpecificationType(typeSelect.value)) return;
  if (typeSelect.value === 'checkbox') {
    const checked = valueControl.type === 'checkbox' ? valueControl.checked : valueControl.value === 'true';
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.dataset.inventorySpecValue = '';
    checkbox.setAttribute('aria-label', 'Valor de especificación');
    checkbox.checked = checked;
    valueControl.replaceWith(checkbox);
    return;
  }
  const value = valueControl.type === 'checkbox'
    ? (typeSelect.value === 'text' ? String(valueControl.checked) : '')
    : valueControl.value;
  valueControl.type = typeSelect.value;
  valueControl.value = value;
}

export function renderInventorySpecificationDefinitionRow(field: InventorySpecificationField = { name: '', type: 'text' }) {
  return `<div class="inventory-category-spec-row" data-inventory-category-spec-row>
    <input data-category-spec-name maxlength="60" value="${escapeHtml(field.name)}" placeholder="Ej. Memoria RAM" aria-label="Nombre de especificación">
    <select data-category-spec-type aria-label="Tipo de campo">${Object.entries(INVENTORY_SPECIFICATION_TYPE_LABELS).map(([key, label]) => `<option value="${key}" ${field.type === key ? 'selected' : ''}>${label}</option>`).join('')}</select>
    <button class="button secondary compact-button" type="button" data-action="inventory-remove-category-spec" aria-label="Quitar especificación">×</button>
  </div>`;
}

export function inventorySpecificationFieldsFromForm(form: HTMLFormElement) {
  const rows = form.querySelectorAll<HTMLElement>('[data-inventory-category-spec-row]');
  const fields: InventorySpecificationField[] = [];
  const names = new Set<string>();
  rows.forEach((row) => {
    const name = row.querySelector<HTMLInputElement>('[data-category-spec-name]')?.value.trim() ?? '';
    const selectedType = row.querySelector<HTMLSelectElement>('[data-category-spec-type]')?.value ?? 'text';
    if (!name) return;
    if (name.length > 60 || !isInventorySpecificationType(selectedType)
      || names.has(name.toLocaleLowerCase())) {
      throw new Error('Usa nombres únicos de hasta 60 caracteres y selecciona un tipo válido para cada especificación.');
    }
    names.add(name.toLocaleLowerCase());
    fields.push({ name, type: selectedType });
  });
  if (fields.length > 20) throw new Error('Cada categoría admite hasta 20 especificaciones.');
  return fields;
}

export function renderInventoryPage(
  assets: InventoryAsset[],
  categories: InventoryCategory[],
  locations: InventoryLocation[],
  currentUserId: string,
  canManage: boolean,
  error = '',
  loading = false,
  search = '',
  statusFilter: InventoryStatus | '' = '',
  categoryFilter = '',
  archiveFilter: InventoryArchiveFilter = 'active',
) {
  const visibleAssets = assets.filter((asset) => {
    const matchesSearch = !search || [
      asset.assetTag, asset.name, asset.categoryName, asset.serialNumber,
      categories.find((category) => category.id === asset.categoryId)?.name ?? '',
      asset.assignedToName ?? '',
      locations.find((location) => location.id === asset.locationId)?.name ?? asset.locationName,
    ].some((value) => value.toLocaleLowerCase().includes(search.toLocaleLowerCase()));
    const archived = Boolean(asset.archivedAt);
    const matchesArchive = !canManage
      ? !archived
      : archiveFilter === 'all' || (archiveFilter === 'archived' ? archived : !archived);
    return matchesSearch
      && matchesArchive
      && (!statusFilter || asset.status === statusFilter)
      && (!categoryFilter || asset.categoryId === categoryFilter)
      && (canManage || asset.assignedToUid === currentUserId);
  });
  const availableCount = visibleAssets.filter((asset) => asset.status === 'available').length;
  const assignedCount = visibleAssets.filter((asset) => asset.status === 'assigned').length;
  const serviceCount = visibleAssets.filter((asset) => asset.status === 'maintenance' || asset.status === 'repair').length;

  return `
    <section class="inventory-panel">
      ${error ? `<div class="notice error" role="alert">${escapeHtml(error)}</div>` : ''}
      <div class="inventory-heading">
        <div><p class="eyebrow">ACTIVOS DE TI</p><h1>Inventario</h1><p class="muted">Equipos, responsables, ubicaciones y mantenimiento de tu empresa.</p></div>
        <div class="inventory-heading-actions">
          <button class="button secondary" type="button" data-action="inventory-scan">▣ Escanear QR</button>
          ${canManage ? '<button class="button primary" type="button" data-action="inventory-new">＋ Registrar equipo</button>' : ''}
        </div>
      </div>
      <div class="inventory-kpis">
        <article><strong>${visibleAssets.length}</strong><span>Equipos visibles</span></article>
        <article><strong>${availableCount}</strong><span>Disponibles</span></article>
        <article><strong>${assignedCount}</strong><span>Asignados</span></article>
        <article><strong>${serviceCount}</strong><span>En mantenimiento o reparación</span></article>
      </div>
      ${canManage ? `
        <section class="inventory-config">
          <div class="inventory-config-header"><div><h2>Categorías y ubicaciones</h2><p class="muted">Organiza los activos por tipo de equipo y sede.</p></div>
            <div class="inventory-config-actions">
              <button class="button secondary compact-button" type="button" data-action="inventory-add-category">＋ Categoría</button>
              <button class="button secondary compact-button" type="button" data-action="inventory-add-location">＋ Ubicación</button>
            </div>
          </div>
          <div class="inventory-config-columns">
            <div><h3>Categorías</h3>${categories.length ? `<ul>${categories.map((category) => `<li><span><strong>${escapeHtml(category.name)}</strong><small>${(category.specificationFields ?? []).length} especificaciones${category.description ? ` · ${escapeHtml(category.description)}` : ''}</small></span><button class="button secondary compact-button" type="button" data-action="inventory-edit-category" data-id="${escapeHtml(category.id)}">Editar</button><button class="button secondary compact-button" type="button" data-action="inventory-category-history" data-id="${escapeHtml(category.id)}">Bitácora</button></li>`).join('')}</ul>` : '<p class="muted">Aún no hay categorías.</p>'}</div>
            <div><h3>Ubicaciones</h3>${locations.length ? `<ul>${locations.map((location) => `<li><span><strong>${escapeHtml(location.name)}</strong>${location.description ? `<small>${escapeHtml(location.description)}</small>` : ''}</span><button class="button secondary compact-button" type="button" data-action="inventory-edit-location" data-id="${escapeHtml(location.id)}">Editar</button></li>`).join('')}</ul>` : '<p class="muted">Aún no hay ubicaciones.</p>'}</div>
          </div>
        </section>` : ''}
      <div class="inventory-toolbar">
        <label class="search"><span>⌕</span><input id="inventory-search" type="search" placeholder="Buscar por equipo, serie, responsable…" value="${escapeHtml(search)}"></label>
        <select id="inventory-status-filter" aria-label="Filtrar por estado">
          <option value="">Todos los estados</option>
          ${Object.entries(INVENTORY_STATUS_LABELS).map(([key, label]) => `<option value="${key}" ${statusFilter === key ? 'selected' : ''}>${label}</option>`).join('')}
        </select>
        ${canManage ? `<select id="inventory-category-filter" aria-label="Filtrar por categoría"><option value="">Todas las categorías</option>${categories.map((category) => `<option value="${escapeHtml(category.id)}" ${categoryFilter === category.id ? 'selected' : ''}>${escapeHtml(category.name)}</option>`).join('')}</select>` : ''}
        ${canManage ? `<select id="inventory-archive-filter" aria-label="Filtrar equipos retirados">${Object.entries(INVENTORY_ARCHIVE_FILTER_LABELS).map(([key, label]) => `<option value="${key}" ${archiveFilter === key ? 'selected' : ''}>${label}</option>`).join('')}</select>` : ''}
        <span class="result-count">${visibleAssets.length} equipos</span>
      </div>
      ${loading
        ? '<div class="inventory-loading"><span class="spinner"></span><p>Cargando inventario en tiempo real…</p></div>'
        : renderInventoryAssetRows(visibleAssets, categories, locations)}
    </section>`;
}

export function renderInventoryAssetForm(
  categories: InventoryCategory[],
  locations: InventoryLocation[],
  users: UserProfile[],
  asset?: InventoryAsset,
  attachmentsAvailable = false,
) {
  const activeCategories = categories.filter((category) => category.active);
  const activeLocations = locations.filter((location) => location.active);
  const selectedCategory = activeCategories.find((category) => category.id === asset?.categoryId) ?? activeCategories[0];
  const initialSpecifications = asset?.specifications ?? {};
  const initialSpecificationTypes = asset?.specificationTypes ?? {};
  return `
    <form id="inventory-asset-form" class="dialog-content" data-asset-id="${escapeHtml(asset?.id ?? '')}" data-inventory-specifications="${escapeHtml(JSON.stringify(initialSpecifications))}" data-inventory-specification-types="${escapeHtml(JSON.stringify(initialSpecificationTypes))}">
      <div class="dialog-heading"><div><p class="eyebrow">${asset ? 'ACTUALIZAR ACTIVO' : 'NUEVO ACTIVO'}</p><h2>${asset ? 'Editar equipo' : 'Registrar equipo'}</h2></div><button class="icon-button" type="button" data-action="close-modal" aria-label="Cerrar">×</button></div>
      ${!activeCategories.length || !activeLocations.length ? '<div class="notice error">Crea al menos una categoría y una ubicación antes de registrar equipos.</div>' : ''}
      <div class="form-grid">
        <label>Nombre del equipo<input name="name" maxlength="100" required value="${escapeHtml(asset?.name ?? '')}" placeholder="Ej. Laptop de recepción"></label>
        <label>Categoría<select name="categoryId" data-inventory-category required>${activeCategories.map((category) => `<option value="${escapeHtml(category.id)}" ${asset?.categoryId === category.id || (!asset && category.id === activeCategories[0]?.id) ? 'selected' : ''}>${escapeHtml(category.name)}</option>`).join('')}</select></label>
        <label>Fabricante<input name="manufacturer" maxlength="80" value="${escapeHtml(asset?.manufacturer ?? '')}" placeholder="Ej. Dell"></label>
        <label>Modelo<input name="model" maxlength="80" value="${escapeHtml(asset?.model ?? '')}" placeholder="Ej. Latitude 5440"></label>
        <label>Número de serie<input name="serialNumber" maxlength="100" value="${escapeHtml(asset?.serialNumber ?? '')}"></label>
        <label>Ubicación<select name="locationId" required>${activeLocations.map((location) => `<option value="${escapeHtml(location.id)}" ${asset?.locationId === location.id ? 'selected' : ''}>${escapeHtml(location.name)}</option>`).join('')}</select></label>
        <label>Asignado a<select name="assignedToUid"><option value="">Sin asignar</option>${users.filter((user) => user.active).map((user) => `<option value="${escapeHtml(user.uid)}" ${asset?.assignedToUid === user.uid ? 'selected' : ''}>${escapeHtml(user.name)} · ${escapeHtml(user.department || user.role)}</option>`).join('')}</select></label>
        <label>Estado<select name="status">${Object.entries(INVENTORY_STATUS_LABELS).map(([key, label]) => `<option value="${key}" ${asset?.status === key || (!asset && key === 'available') ? 'selected' : ''}>${label}</option>`).join('')}</select></label>
        <label>Fecha de compra<input name="purchaseDate" type="date" value="${escapeHtml(asset?.purchaseDate ?? '')}"></label>
        <label>Último mantenimiento<input name="lastMaintenanceDate" type="date" value="${escapeHtml(asset?.lastMaintenanceDate ?? '')}"></label>
        <label>Última revisión<input name="lastInspectionDate" type="date" value="${escapeHtml(asset?.lastInspectionDate ?? '')}"></label>
      </div>
      <section class="inventory-specifications">
        <div class="inventory-specifications-heading"><div><h3>Especificaciones</h3><p class="muted">Incluye características del equipo; las de la categoría aparecen listas para completar.</p></div><button class="button secondary compact-button" type="button" data-action="inventory-add-spec">＋ Especificación</button></div>
        <div class="inventory-spec-fields" data-inventory-spec-fields>${renderSpecificationRows(selectedCategory, initialSpecifications, initialSpecificationTypes, categories)}</div>
      </section>
      <label>Notas<textarea name="notes" rows="3" maxlength="1000" placeholder="Condición, accesorios u otra información">${escapeHtml(asset?.notes ?? '')}</textarea></label>
      <section class="inventory-upload-section">
        <div><h3>Reportes del equipo</h3><p class="muted">Adjunta informes, documentos o videos. Hasta ${MAX_INVENTORY_ATTACHMENTS} archivos de 20 MB.</p></div>
        <label class="inventory-file-picker ${attachmentsAvailable && (asset?.attachments?.length ?? 0) < MAX_INVENTORY_ATTACHMENTS ? '' : 'inventory-file-picker-disabled'}">
          <span aria-hidden="true">＋</span><span>Adjuntar reportes</span>
          <input name="inventoryReports" type="file" multiple accept="${INVENTORY_REPORT_ACCEPT}" ${attachmentsAvailable && (asset?.attachments?.length ?? 0) < MAX_INVENTORY_ATTACHMENTS ? '' : 'disabled'} aria-label="Adjuntar reportes del equipo">
        </label>
        <small class="muted">${attachmentsAvailable ? `${asset?.attachments?.length ?? 0} de ${MAX_INVENTORY_ATTACHMENTS} reportes guardados; los nuevos se añadirán a los existentes.` : 'Adjuntos no configurados en este proyecto.'}</small>
        <div class="selected-attachments" aria-live="polite"></div>
      </section>
      <label class="inventory-qr-option"><input name="generateQr" type="checkbox" value="true"> Generar y mostrar el QR al guardar</label>
      <div class="dialog-actions"><button class="button secondary" type="button" data-action="close-modal">Cancelar</button><button class="button primary" type="submit" ${!activeCategories.length || !activeLocations.length ? 'disabled' : ''}>${asset ? 'Guardar equipo' : 'Registrar equipo'}</button></div>
    </form>`;
}

export function renderInventoryDefinitionForm(kind: 'category' | 'location', item?: InventoryCategory | InventoryLocation) {
  const label = kind === 'category' ? 'categoría' : 'ubicación';
  const specificationFields = item && 'specificationFields' in item
    ? normalizeInventorySpecificationFields(item.specificationFields)
    : [];
  return `
    <form id="inventory-definition-form" class="dialog-content" data-kind="${kind}" data-id="${escapeHtml(item?.id ?? '')}">
      <div class="dialog-heading"><div><p class="eyebrow">INVENTARIO DE TI</p><h2>${item ? 'Editar' : 'Agregar'} ${label}</h2></div><button class="icon-button" type="button" data-action="close-modal" aria-label="Cerrar">×</button></div>
      <label>Nombre<input name="name" maxlength="80" required value="${escapeHtml(item?.name ?? '')}" placeholder="${kind === 'category' ? 'Ej. Computadoras' : 'Ej. Oficina principal'}"></label>
      <label>Descripción<textarea name="description" rows="3" maxlength="250" placeholder="Información opcional">${escapeHtml(item?.description ?? '')}</textarea></label>
      ${kind === 'category' ? `<section class="inventory-category-specifications">
        <div class="inventory-specifications-heading"><div><h3>Especificaciones de la categoría</h3><p class="muted">Cada característica tendrá su propio campo y tipo.</p></div><button class="button secondary compact-button" type="button" data-action="inventory-add-category-spec">＋ Añadir campo</button></div>
        <div class="inventory-category-spec-fields" data-inventory-category-specifications>${specificationFields.map((field) => renderInventorySpecificationDefinitionRow(field)).join('') || renderInventorySpecificationDefinitionRow()}</div>
        <small class="muted">Hasta 20 características. Aparecerán por separado al completar cada equipo.</small>
      </section>` : ''}
      <div class="dialog-actions"><button class="button secondary" type="button" data-action="close-modal">Cancelar</button><button class="button primary" type="submit">Guardar</button></div>
    </form>`;
}

export function renderInventoryDetailDialog(
  asset: InventoryAsset,
  history: InventoryHistoryEntry[],
  canManage: boolean,
  attachmentsAvailable: boolean,
  linkedTickets: Ticket[] = [],
) {
  const customSpecifications = Object.entries(asset.specifications ?? {})
    .filter((entry): entry is [string, string] => typeof entry[1] === 'string' && Boolean(entry[1].trim()));
  return `
    <section class="inventory-detail">
      <div class="dialog-heading"><div><p class="eyebrow">${escapeHtml(asset.assetTag)} · ${escapeHtml(asset.categoryName)}</p><h2>${escapeHtml(asset.name)}</h2></div><button class="icon-button" type="button" data-action="close-modal" aria-label="Cerrar">×</button></div>
      <div class="inventory-detail-layout">
        <div class="inventory-detail-main">
          ${asset.archivedAt ? `<div class="inventory-archived-notice"><strong>Equipo retirado del inventario</strong><small>${escapeHtml(asset.archivedByName || 'Usuario no disponible')} · ${formatInventoryTimestamp(asset.archivedAt)}</small><p>${escapeHtml(asset.archiveReason || 'No se registró un motivo.')}</p></div>` : ''}
          <div class="inventory-detail-actions">${asset.archivedAt
            ? canManage ? `<button class="button primary" type="button" data-action="inventory-restore" data-id="${escapeHtml(asset.id)}">Reintegrar al inventario</button>` : ''
            : `<button class="button secondary" type="button" data-action="inventory-qr" data-id="${escapeHtml(asset.id)}">Mostrar QR</button>${canManage ? `<button class="button secondary" type="button" data-action="inventory-edit" data-id="${escapeHtml(asset.id)}">Editar equipo</button><button class="button danger" type="button" data-action="inventory-archive" data-id="${escapeHtml(asset.id)}">Retirar equipo</button>` : ''}`}</div>
          <div class="inventory-detail-grid">
            <div><small>Estado</small><span class="inventory-status inventory-status-${asset.status}">${INVENTORY_STATUS_LABELS[asset.status]}</span></div>
            <div><small>Responsable</small><strong>${escapeHtml(asset.assignedToName || 'Sin asignar')}</strong></div>
            <div><small>Ubicación</small><strong>${escapeHtml(asset.locationName || 'Sin ubicación')}</strong></div>
            <div><small>Fabricante y modelo</small><strong>${escapeHtml([asset.manufacturer, asset.model].filter(Boolean).join(' ') || '—')}</strong></div>
            <div><small>Número de serie</small><strong>${escapeHtml(asset.serialNumber || '—')}</strong></div>
            <div><small>Compra</small><strong>${formatInventoryDate(asset.purchaseDate)}</strong></div>
            <div><small>Último mantenimiento</small><strong>${formatInventoryDate(asset.lastMaintenanceDate)}</strong></div>
            <div><small>Última revisión</small><strong>${formatInventoryDate(asset.lastInspectionDate)}</strong></div>
          </div>
          ${customSpecifications.length ? `<section class="inventory-detail-specs"><h3>Especificaciones del equipo</h3><div>${customSpecifications.map(([name, value]) => {
            const displayValue = asset.specificationTypes?.[name] === 'checkbox'
              ? value === 'true' ? 'Sí' : 'No'
              : value;
            return `<div><small>${escapeHtml(name)}</small><strong>${escapeHtml(displayValue)}</strong></div>`;
          }).join('')}</div></section>` : ''}
          ${asset.notes ? `<p class="inventory-notes">${escapeHtml(asset.notes)}</p>` : ''}
          ${canManage && asset.latestEquipmentContractId ? `<section class="inventory-report-list"><h3>Contrato de entrega</h3><button class="button secondary" type="button" data-action="open-equipment-contract" data-id="${escapeHtml(asset.latestEquipmentContractId)}">Ver e imprimir última constancia</button></section>` : ''}
          <section class="inventory-report-list">
            <h3>Reportes del equipo</h3>
            ${renderInventoryAttachmentButtons(asset.attachments ?? [], asset.id, 'reports', asset.id)
              || '<p class="muted">Aún no hay reportes adjuntos.</p>'}
          </section>
          <section class="inventory-linked-tickets">
            <div class="inventory-linked-tickets-heading"><h3>Tickets vinculados</h3><span>${linkedTickets.length}</span></div>
            ${linkedTickets.length ? `<div class="inventory-linked-tickets-list">${linkedTickets.map((ticket) => `
              <button class="inventory-linked-ticket" type="button" data-action="detail" data-id="${escapeHtml(ticket.id)}">
                <span class="inventory-linked-ticket-meta"><strong>${escapeHtml(ticketDisplayNumber(ticket))}</strong><span class="badge status-${ticket.status}">${STATUS_LABELS[ticket.status]}</span><span class="badge priority-${ticket.priority}">${PRIORITY_LABELS[ticket.priority]}</span></span>
                <strong class="inventory-linked-ticket-title">${escapeHtml(ticket.title)}</strong>
                <small>${escapeHtml(ticket.createdByName)} · ${ticket.createdAt?.toDate().toLocaleDateString('es') ?? 'Fecha no disponible'}</small>
              </button>`).join('')}</div>` : '<p class="muted">Los tickets asociados a este equipo aparecerán aquí.</p>'}
          </section>
        </div>
        <aside class="inventory-detail-sidebar">
          ${canManage && !asset.archivedAt ? `<form id="inventory-log-form" class="inventory-log-form" data-id="${escapeHtml(asset.id)}">
            <h3>Registrar mantenimiento o revisión</h3>
            <div class="form-grid">
              <label>Tipo<select name="type"><option value="maintenance">Mantenimiento</option><option value="inspection">Revisión</option></select></label>
              <label>Fecha<input name="date" type="date" required value="${localDateValue()}"></label>
            </div>
            <label>Detalle<textarea name="description" rows="2" maxlength="500" required placeholder="Trabajo realizado, observaciones o próximos pasos"></textarea></label>
            <section class="inventory-upload-section">
              <div><h3>Imágenes de la bitácora</h3><p class="muted">Adjunta fotos del equipo o del trabajo realizado.</p></div>
              <label class="inventory-file-picker ${attachmentsAvailable ? '' : 'inventory-file-picker-disabled'}">
                <span aria-hidden="true">＋</span><span>Adjuntar imágenes</span>
                <input name="inventoryImages" type="file" multiple accept="${INVENTORY_HISTORY_IMAGE_ACCEPT}" ${attachmentsAvailable ? '' : 'disabled'} aria-label="Adjuntar imágenes a la bitácora">
              </label>
              <small class="muted">${attachmentsAvailable ? 'JPEG, PNG, GIF o WebP; comparte el límite de 5 archivos y 20 MB por archivo.' : 'Adjuntos no configurados en este proyecto.'}</small>
              <div class="selected-attachments" aria-live="polite"></div>
            </section>
            <section class="inventory-upload-section">
              <div><h3>Reportes y documentos</h3><p class="muted">Adjunta informes, documentos o videos para guardarlos en esta entrada del historial.</p></div>
              <label class="inventory-file-picker ${attachmentsAvailable ? '' : 'inventory-file-picker-disabled'}">
                <span aria-hidden="true">＋</span><span>Adjuntar reportes</span>
                <input name="inventoryHistoryReports" type="file" multiple accept="${INVENTORY_HISTORY_REPORT_ACCEPT}" ${attachmentsAvailable ? '' : 'disabled'} aria-label="Adjuntar reportes a la bitácora">
              </label>
              <small class="muted">${attachmentsAvailable ? 'PDF, hojas de cálculo, documentos y videos MP4, WebM o MOV; comparte el límite de 5 archivos y 20 MB por archivo.' : 'Adjuntos no configurados en este proyecto.'}</small>
              <div class="selected-attachments" aria-live="polite"></div>
            </section>
            <button class="button secondary compact-button" type="submit">Guardar en bitácora</button>
          </form>` : ''}
          <section class="inventory-history"><h3>Bitácora del equipo</h3>${history.length ? `<ol>${history.map((entry) => `
            <li><span class="inventory-history-dot"></span><div><strong>${escapeHtml(entry.description)}</strong><small>${escapeHtml(entry.actorName)} · ${formatInventoryTimestamp(entry.createdAt)}</small>
              ${renderInventoryAttachmentButtons(entry.attachments ?? [], asset.id, 'history', entry.id)}
            </div></li>`).join('')}</ol>` : '<p class="muted">Aún no hay actividad registrada.</p>'}</section>
        </aside>
      </div>
    </section>`;
}

function renderInventoryAttachmentButtons(
  attachments: InventoryAttachment[],
  assetId: string,
  kind: 'reports' | 'history',
  recordId: string,
) {
  if (!attachments.length) return '';
  return `<ul class="inventory-attachment-list">${attachments.map((attachment) => `
    <li class="inventory-attachment-item">
      <div class="inventory-attachment-meta"><strong>${escapeHtml(attachment.name)}</strong><small>${formatAttachmentSize(attachment.size)}</small></div>
      <button class="inventory-attachment-open" type="button" data-action="inventory-open-attachment" data-asset-id="${escapeHtml(assetId)}" data-kind="${kind}" data-record-id="${escapeHtml(recordId)}" data-path="${escapeHtml(attachment.path)}" aria-label="Ver ${escapeHtml(attachment.name)}">
        <span aria-hidden="true">${kind === 'history' ? '▧' : '↗'}</span><span>Ver archivo</span>
      </button>
      <button class="inventory-attachment-download" type="button" data-action="inventory-download-attachment" data-asset-id="${escapeHtml(assetId)}" data-kind="${kind}" data-record-id="${escapeHtml(recordId)}" data-path="${escapeHtml(attachment.path)}" data-name="${escapeHtml(attachment.name)}" aria-label="Descargar ${escapeHtml(attachment.name)}">
        <span aria-hidden="true">↓</span><span>Descargar</span>
      </button>
    </li>`).join('')}</ul>`;
}

export function renderInventoryArchiveDialog(asset: InventoryAsset) {
  return `
    <form id="inventory-archive-form" class="dialog-content" data-id="${escapeHtml(asset.id)}">
      <div class="dialog-heading"><div><p class="eyebrow">RETIRAR EQUIPO</p><h2>${escapeHtml(asset.name)}</h2></div><button class="icon-button" type="button" data-action="close-modal" aria-label="Cerrar">×</button></div>
      <p>El equipo dejará de aparecer entre los activos, pero su ficha y bitácora se conservarán.</p>
      <label>Motivo<textarea name="reason" rows="4" maxlength="500" required placeholder="Explica por qué se retira este equipo."></textarea></label>
      <div class="dialog-actions"><button class="button secondary" type="button" data-action="close-modal">Cancelar</button><button class="button danger" type="submit">Retirar equipo</button></div>
    </form>`;
}

export function renderInventoryRestoreDialog(asset: InventoryAsset) {
  return `
    <form id="inventory-restore-form" class="dialog-content" data-id="${escapeHtml(asset.id)}">
      <div class="dialog-heading"><div><p class="eyebrow">REINTEGRAR EQUIPO</p><h2>${escapeHtml(asset.name)}</h2></div><button class="icon-button" type="button" data-action="close-modal" aria-label="Cerrar">×</button></div>
      <p>El equipo volverá a los activos disponibles. La bitácora conservará tanto su retiro como esta reintegración.</p>
      <div class="dialog-actions"><button class="button secondary" type="button" data-action="close-modal">Cancelar</button><button class="button primary" type="submit">Reintegrar equipo</button></div>
    </form>`;
}

export function renderInventoryCategoryHistoryDialog(category: InventoryCategory, history: InventoryHistoryEntry[]) {
  return `
    <section class="inventory-detail">
      <div class="dialog-heading"><div><p class="eyebrow">BITÁCORA DE CATEGORÍA</p><h2>${escapeHtml(category.name)}</h2></div><button class="icon-button" type="button" data-action="close-modal" aria-label="Cerrar">×</button></div>
      <section class="inventory-history">${history.length ? `<ol>${history.map((entry) => `
        <li><span class="inventory-history-dot"></span><div><strong>${escapeHtml(entry.description)}</strong><small>${escapeHtml(entry.actorName)} · ${formatInventoryTimestamp(entry.createdAt)}</small></div></li>`).join('')}</ol>` : '<p class="muted">Aún no hay cambios registrados.</p>'}</section>
    </section>`;
}

export function renderInventoryQrDialog(
  asset: Pick<InventoryAsset, 'id' | 'assetTag' | 'name'>,
  qrDataUrl: string,
  assetUrl: string,
) {
  return `
    <section class="inventory-qr-dialog">
      <div class="dialog-heading"><div><p class="eyebrow">${escapeHtml(asset.assetTag)}</p><h2>QR del equipo</h2><p class="muted">${escapeHtml(asset.name)}</p></div><button class="icon-button" type="button" data-action="close-modal" aria-label="Cerrar">×</button></div>
      <img src="${escapeHtml(qrDataUrl)}" alt="Código QR de ${escapeHtml(asset.name)}">
      <p class="muted">Al escanearlo, el usuario deberá iniciar sesión y solo verá el inventario autorizado para su cuenta.</p>
      <div class="dialog-actions"><a class="button secondary" href="${escapeHtml(qrDataUrl)}" download="${escapeHtml(asset.assetTag)}.png">Descargar QR</a><a class="button primary" href="${escapeHtml(assetUrl)}" target="_blank" rel="noreferrer">Abrir enlace</a></div>
    </section>`;
}

export function renderInventoryScannerDialog() {
  return `
    <section class="inventory-scanner-dialog">
      <div class="dialog-heading"><div><p class="eyebrow">INVENTARIO DE TI</p><h2>Escanear código QR</h2><p class="muted">Enfoca el QR del equipo con la cámara para abrir sus especificaciones y bitácora.</p></div><button class="icon-button" type="button" data-action="close-modal" aria-label="Cerrar">×</button></div>
      <div class="inventory-scanner-frame"><video id="inventory-scanner-video" playsinline muted></video></div>
      <p class="inventory-scanner-status" role="status">Solicitando acceso a la cámara…</p>
      <button class="button secondary" type="button" data-action="inventory-stop-scan">Detener escáner</button>
    </section>`;
}
