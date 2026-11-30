import { escapeHtml } from './escape-html';
import type {
  InventoryAsset,
  InventoryCategory,
  InventoryHistoryEntry,
  InventoryLocation,
  InventoryStatus,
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

const specificationValuesByForm = new WeakMap<HTMLFormElement, Record<string, string>>();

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
      <button class="inventory-qr-button" type="button" data-action="inventory-qr" data-id="${escapeHtml(asset.id)}" aria-label="Ver QR de ${escapeHtml(asset.name)}">QR</button>
    </article>`).join('')}</div>`;
}

function renderSpecificationRow(name: string, value: string, custom: boolean) {
  return `<div class="inventory-spec-row" data-inventory-spec-row>
    <input data-inventory-spec-name maxlength="60" aria-label="Nombre de especificación" value="${escapeHtml(name)}" ${custom ? 'placeholder="Ej. Color"' : 'readonly'}>
    <input data-inventory-spec-value maxlength="200" aria-label="Valor de especificación" value="${escapeHtml(value)}" placeholder="Ej. 16 GB">
    ${custom ? '<button class="button secondary compact-button" type="button" data-action="inventory-remove-spec" aria-label="Quitar especificación">×</button>' : ''}
  </div>`;
}

function renderSpecificationRows(category: InventoryCategory | undefined, values: Record<string, string>) {
  const categoryFields = (category?.specificationFields ?? [])
    .filter((field): field is string => typeof field === 'string' && Boolean(field.trim()));
  const categoryKeys = new Set(categoryFields.map((field) => field.toLocaleLowerCase()));
  const categoryRows = categoryFields.map((field) => renderSpecificationRow(
    field,
    Object.entries(values).find(([name]) => name.toLocaleLowerCase() === field.toLocaleLowerCase())?.[1] ?? '',
    false,
  ));
  const customRows = Object.entries(values)
    .filter(([name]) => !categoryKeys.has(name.toLocaleLowerCase()))
    .map(([name, value]) => renderSpecificationRow(name, value, true));
  return [...categoryRows, ...customRows].join('');
}

export function updateInventorySpecificationFields(form: HTMLFormElement, categories: InventoryCategory[]) {
  const values = specificationValuesByForm.get(form) ?? {};
  const categoryId = form.querySelector<HTMLSelectElement>('[data-inventory-category]')?.value;
  const category = categories.find((item) => item.id === categoryId);
  const currentCategoryNames = new Set((category?.specificationFields ?? [])
    .filter((field): field is string => typeof field === 'string')
    .map((field) => field.toLocaleLowerCase()));
  const allCategoryNames = new Set(categories.flatMap((item) => item.specificationFields ?? [])
    .filter((field): field is string => typeof field === 'string')
    .map((field) => field.toLocaleLowerCase()));
  const visibleNames = new Set<string>();
  form.querySelectorAll<HTMLElement>('[data-inventory-spec-row]').forEach((row) => {
    const name = row.querySelector<HTMLInputElement>('[data-inventory-spec-name]')?.value.trim();
    const value = row.querySelector<HTMLInputElement>('[data-inventory-spec-value]')?.value.trim() ?? '';
    if (name) {
      const normalizedName = name.toLocaleLowerCase();
      if (allCategoryNames.has(normalizedName) && !currentCategoryNames.has(normalizedName)) return;
      const existingName = Object.keys(values).find((key) => key.toLocaleLowerCase() === name.toLocaleLowerCase());
      if (existingName && existingName !== name) delete values[existingName];
      values[name] = value;
      visibleNames.add(normalizedName);
    }
  });
  Object.keys(values).forEach((name) => {
    if (!visibleNames.has(name.toLocaleLowerCase())) delete values[name];
  });
  specificationValuesByForm.set(form, values);
  const fields = form.querySelector<HTMLElement>('[data-inventory-spec-fields]');
  if (fields) fields.innerHTML = renderSpecificationRows(category, values);
}

export function inventorySpecificationsFromForm(form: HTMLFormElement) {
  const values: Record<string, string> = {};
  const names = new Set<string>();
  const rows = form.querySelectorAll<HTMLElement>('[data-inventory-spec-row]');
  if (rows.length > 30) throw new Error('Cada equipo puede tener hasta 30 especificaciones.');
  rows.forEach((row) => {
    const name = row.querySelector<HTMLInputElement>('[data-inventory-spec-name]')?.value.trim() ?? '';
    const value = row.querySelector<HTMLInputElement>('[data-inventory-spec-value]')?.value.trim() ?? '';
    if (!name && !value) return;
    if (!name || !value || name.length > 60 || value.length > 200
      || names.has(name.toLocaleLowerCase())) {
      throw new Error('Completa cada especificación con un nombre y un valor únicos.');
    }
    names.add(name.toLocaleLowerCase());
    values[name] = value;
  });
  return values;
}

export function renderInventoryCustomSpecificationRow() {
  return renderSpecificationRow('', '', true);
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
) {
  const visibleAssets = assets.filter((asset) => {
    const matchesSearch = !search || [
      asset.assetTag, asset.name, asset.categoryName, asset.serialNumber,
      categories.find((category) => category.id === asset.categoryId)?.name ?? '',
      asset.assignedToName ?? '',
      locations.find((location) => location.id === asset.locationId)?.name ?? asset.locationName,
    ].some((value) => value.toLocaleLowerCase().includes(search.toLocaleLowerCase()));
    return matchesSearch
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
) {
  const activeCategories = categories.filter((category) => category.active);
  const activeLocations = locations.filter((location) => location.active);
  const selectedCategory = activeCategories.find((category) => category.id === asset?.categoryId) ?? activeCategories[0];
  const initialSpecifications = asset?.specifications ?? {};
  return `
    <form id="inventory-asset-form" class="dialog-content" data-asset-id="${escapeHtml(asset?.id ?? '')}">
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
        <div class="inventory-spec-fields" data-inventory-spec-fields>${renderSpecificationRows(selectedCategory, initialSpecifications)}</div>
      </section>
      <label>Notas<textarea name="notes" rows="3" maxlength="1000" placeholder="Condición, accesorios u otra información">${escapeHtml(asset?.notes ?? '')}</textarea></label>
      <div class="dialog-actions"><button class="button secondary" type="button" data-action="close-modal">Cancelar</button><button class="button primary" type="submit" ${!activeCategories.length || !activeLocations.length ? 'disabled' : ''}>${asset ? 'Guardar equipo' : 'Registrar equipo'}</button></div>
    </form>`;
}

export function renderInventoryDefinitionForm(kind: 'category' | 'location', item?: InventoryCategory | InventoryLocation) {
  const label = kind === 'category' ? 'categoría' : 'ubicación';
  const specificationFields = item && 'specificationFields' in item ? item.specificationFields ?? [] : [];
  return `
    <form id="inventory-definition-form" class="dialog-content" data-kind="${kind}" data-id="${escapeHtml(item?.id ?? '')}">
      <div class="dialog-heading"><div><p class="eyebrow">INVENTARIO DE TI</p><h2>${item ? 'Editar' : 'Agregar'} ${label}</h2></div><button class="icon-button" type="button" data-action="close-modal" aria-label="Cerrar">×</button></div>
      <label>Nombre<input name="name" maxlength="80" required value="${escapeHtml(item?.name ?? '')}" placeholder="${kind === 'category' ? 'Ej. Computadoras' : 'Ej. Oficina principal'}"></label>
      <label>Descripción<textarea name="description" rows="3" maxlength="250" placeholder="Información opcional">${escapeHtml(item?.description ?? '')}</textarea></label>
      ${kind === 'category' ? `<label>Especificaciones de la categoría<textarea name="specificationFields" rows="4" maxlength="1200" placeholder="Una especificación por línea, por ejemplo:&#10;Procesador&#10;Memoria RAM&#10;Almacenamiento">${escapeHtml(specificationFields.join('\n'))}</textarea><small class="muted">Hasta 20 características; aparecerán para completar en cada equipo de esta categoría.</small></label>` : ''}
      <div class="dialog-actions"><button class="button secondary" type="button" data-action="close-modal">Cancelar</button><button class="button primary" type="submit">Guardar</button></div>
    </form>`;
}

export function renderInventoryDetailDialog(asset: InventoryAsset, history: InventoryHistoryEntry[], canManage: boolean) {
  const customSpecifications = Object.entries(asset.specifications ?? {})
    .filter((entry): entry is [string, string] => typeof entry[1] === 'string' && Boolean(entry[1].trim()));
  return `
    <section class="inventory-detail">
      <div class="dialog-heading"><div><p class="eyebrow">${escapeHtml(asset.assetTag)} · ${escapeHtml(asset.categoryName)}</p><h2>${escapeHtml(asset.name)}</h2></div><button class="icon-button" type="button" data-action="close-modal" aria-label="Cerrar">×</button></div>
      <div class="inventory-detail-actions"><button class="button secondary" type="button" data-action="inventory-qr" data-id="${escapeHtml(asset.id)}">Mostrar QR</button>${canManage ? `<button class="button secondary" type="button" data-action="inventory-edit" data-id="${escapeHtml(asset.id)}">Editar equipo</button>` : ''}</div>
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
      ${customSpecifications.length ? `<section class="inventory-detail-specs"><h3>Especificaciones del equipo</h3><div>${customSpecifications.map(([name, value]) => `<div><small>${escapeHtml(name)}</small><strong>${escapeHtml(value)}</strong></div>`).join('')}</div></section>` : ''}
      ${asset.notes ? `<p class="inventory-notes">${escapeHtml(asset.notes)}</p>` : ''}
      ${canManage ? `<form id="inventory-log-form" class="inventory-log-form" data-id="${escapeHtml(asset.id)}">
        <h3>Registrar mantenimiento o revisión</h3>
        <div class="form-grid">
          <label>Tipo<select name="type"><option value="maintenance">Mantenimiento</option><option value="inspection">Revisión</option></select></label>
          <label>Fecha<input name="date" type="date" required value="${localDateValue()}"></label>
        </div>
        <label>Detalle<textarea name="description" rows="2" maxlength="500" required placeholder="Trabajo realizado, observaciones o próximos pasos"></textarea></label>
        <button class="button secondary compact-button" type="submit">Guardar en bitácora</button>
      </form>` : ''}
      <section class="inventory-history"><h3>Bitácora del equipo</h3>${history.length ? `<ol>${history.map((entry) => `
        <li><span class="inventory-history-dot"></span><div><strong>${escapeHtml(entry.description)}</strong><small>${escapeHtml(entry.actorName)} · ${formatInventoryTimestamp(entry.createdAt)}</small></div></li>`).join('')}</ol>` : '<p class="muted">Aún no hay actividad registrada.</p>'}</section>
    </section>`;
}

export function renderInventoryCategoryHistoryDialog(category: InventoryCategory, history: InventoryHistoryEntry[]) {
  return `
    <section class="inventory-detail">
      <div class="dialog-heading"><div><p class="eyebrow">BITÁCORA DE CATEGORÍA</p><h2>${escapeHtml(category.name)}</h2></div><button class="icon-button" type="button" data-action="close-modal" aria-label="Cerrar">×</button></div>
      <section class="inventory-history">${history.length ? `<ol>${history.map((entry) => `
        <li><span class="inventory-history-dot"></span><div><strong>${escapeHtml(entry.description)}</strong><small>${escapeHtml(entry.actorName)} · ${formatInventoryTimestamp(entry.createdAt)}</small></div></li>`).join('')}</ol>` : '<p class="muted">Aún no hay cambios registrados.</p>'}</section>
    </section>`;
}

export function renderInventoryQrDialog(asset: InventoryAsset, qrDataUrl: string, assetUrl: string) {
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
