import { escapeHtml } from './escape-html';
import type { UserNotification } from '../types';

export function renderNotifications(
  notifications: UserNotification[],
  loadError: string,
  formatDate: (notification: UserNotification) => string,
) {
  if (loadError) return `<div class="notice error" role="alert">${escapeHtml(loadError)}</div>`;
  if (!notifications.length) {
    return '<div class="empty-state"><h2>No tienes notificaciones</h2><p>Los avisos nuevos aparecerán aquí.</p></div>';
  }

  const unreadCount = notifications.filter((notification) => !notification.read).length;
  return `
    <section class="notification-list" aria-label="Notificaciones">
      <div class="notification-list-heading">
        <p class="muted">${unreadCount ? `${unreadCount} sin leer` : 'Estás al día'}</p>
        ${unreadCount ? '<button class="button secondary" type="button" data-action="mark-all-notifications-read">Marcar todas como leídas</button>' : ''}
      </div>
      ${notifications.map((notification) => `
        <article class="notification-card ${notification.read ? '' : 'notification-unread'}">
          <div class="notification-card-copy">
            <strong>${escapeHtml(notification.title)}</strong>
            <p>${escapeHtml(notification.message)}</p>
            <small>Referencia: ${escapeHtml(notification.relatedRecordId)}</small>
            <time>${escapeHtml(formatDate(notification))}</time>
          </div>
          <div class="notification-card-actions">
            <button class="button secondary compact-button" type="button" data-action="view-notification" data-id="${escapeHtml(notification.id)}">Ver</button>
            ${notification.read ? '<span class="badge status-resuelto">Leída</span>' : `<button class="button secondary compact-button" type="button" data-action="mark-notification-read" data-id="${escapeHtml(notification.id)}">Marcar leída</button>`}
          </div>
        </article>`).join('')}
    </section>`;
}
