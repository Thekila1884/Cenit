import type { Ticket, TicketCategoryOption, TicketRoutingMap, TicketTeam, UserProfile } from '../types';

const maxTeams = 30;
const maxTargetsPerRoute = 20;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function unique(values: string[]) {
  return [...new Set(values)];
}

export function isSupportUser(user: UserProfile) {
  return user.active && (user.role === 'admin' || user.role === 'agent');
}

export function parseTicketTeams(value: unknown): TicketTeam[] {
  if (value === undefined) return [];
  if (!isRecord(value) || Object.keys(value).length > maxTeams) {
    throw new Error('La configuración de equipos no tiene un formato válido.');
  }
  const teams = Object.entries(value).map(([id, rawTeam]) => {
    if (!/^[A-Za-z0-9_-]{1,80}$/.test(id) || !isRecord(rawTeam)
      || typeof rawTeam.name !== 'string' || !Array.isArray(rawTeam.memberIds)
      || !rawTeam.memberIds.every((memberId) => typeof memberId === 'string')) {
      throw new Error('Hay un equipo con datos inválidos.');
    }
    return {
      id,
      name: rawTeam.name,
      memberIds: unique(rawTeam.memberIds),
    };
  });
  const names = teams.map((team) => team.name.trim().toLocaleLowerCase());
  if (teams.some((team) => !team.name.trim() || team.name.length > 80)
    || new Set(names).size !== names.length) {
    throw new Error('Los equipos deben tener nombres válidos y únicos.');
  }
  return teams;
}

export function parseTicketRouting(value: unknown): TicketRoutingMap {
  if (value === undefined) return {};
  if (!isRecord(value)) throw new Error('El flujo de tickets no tiene un formato válido.');
  const routing: TicketRoutingMap = {};
  for (const [category, rawTypes] of Object.entries(value)) {
    if (!isRecord(rawTypes)) throw new Error('Hay una categoría con reglas de flujo inválidas.');
    routing[category] = {};
    for (const [type, rawIssues] of Object.entries(rawTypes)) {
      if (!isRecord(rawIssues)) throw new Error('Hay un tipo con reglas de flujo inválidas.');
      routing[category][type] = {};
      for (const [issue, rawRule] of Object.entries(rawIssues)) {
        if (!isRecord(rawRule) || !Array.isArray(rawRule.teamIds) || !Array.isArray(rawRule.userIds)
          || !rawRule.teamIds.every((id) => typeof id === 'string')
          || !rawRule.userIds.every((id) => typeof id === 'string')) {
          throw new Error('Hay una asignación de flujo con datos inválidos.');
        }
        const teamIds = unique(rawRule.teamIds);
        const userIds = unique(rawRule.userIds);
        if (teamIds.length > maxTargetsPerRoute || userIds.length > maxTargetsPerRoute) {
          throw new Error('Una regla de flujo supera el máximo de responsables.');
        }
        routing[category][type][issue] = { teamIds, userIds };
      }
    }
  }
  return routing;
}

export function ticketTeamsToMap(teams: TicketTeam[]) {
  return Object.fromEntries(teams.map(({ id, name, memberIds }) => [id, { name, memberIds }]));
}

export function ticketRoutingToMap(routing: TicketRoutingMap) {
  return Object.fromEntries(Object.entries(routing).map(([category, types]) => [
    category,
    Object.fromEntries(Object.entries(types).map(([type, issues]) => [
      type,
      Object.fromEntries(Object.entries(issues).map(([issue, rule]) => [issue, {
        teamIds: unique(rule.teamIds),
        userIds: unique(rule.userIds),
      }])),
    ])),
  ]));
}

export function ticketTeamsFromForm(form: HTMLFormElement, users: UserProfile[]): TicketTeam[] {
  const validUserIds = new Set(users.filter(isSupportUser).map((user) => user.uid));
  const teams = Array.from(form.querySelectorAll<HTMLElement>('[data-ticket-team-editor]')).map((editor) => {
    const id = editor.dataset.teamId ?? '';
    const name = editor.querySelector<HTMLInputElement>('[data-ticket-team-name]')?.value.trim() ?? '';
    const memberSelect = editor.querySelector<HTMLSelectElement>('[data-ticket-team-members]');
    const memberIds = unique(Array.from(memberSelect?.selectedOptions ?? [], (option) => option.value));
    if (!/^[A-Za-z0-9_-]{1,80}$/.test(id) || !name || name.length > 80
      || memberIds.length > 50 || memberIds.some((memberId) => !validUserIds.has(memberId))) {
      throw new Error('Revisa los nombres y miembros de los equipos.');
    }
    return { id, name, memberIds };
  });
  if (teams.length > maxTeams) throw new Error(`Puedes configurar hasta ${maxTeams} equipos.`);
  const names = teams.map((team) => team.name.toLocaleLowerCase());
  if (new Set(names).size !== names.length) throw new Error('No repitas nombres de equipos.');
  return teams;
}

export function ticketRoutingFromForm(
  form: HTMLFormElement,
  categories: TicketCategoryOption[],
  teams: TicketTeam[],
  users: UserProfile[],
  existingRouting: TicketRoutingMap = {},
): TicketRoutingMap {
  const validTeamIds = new Set(teams.map((team) => team.id));
  const validUserIds = new Set(users.filter(isSupportUser).map((user) => user.uid));
  const routing: TicketRoutingMap = {};

  categories.forEach((category, categoryIndex) => {
    category.types.forEach((type, typeIndex) => {
      type.issues.forEach((issue, issueIndex) => {
        const key = `${categoryIndex}-${typeIndex}-${issueIndex}`;
        const teamSelect = form.querySelector<HTMLSelectElement>(`[name="route-teams-${key}"]`);
        const teamIds = unique(Array.from(teamSelect?.selectedOptions ?? [], (option) => option.value));
        const userIds = unique(existingRouting[category.name]?.[type.name]?.[issue]?.userIds
          .filter((id) => validUserIds.has(id)) ?? []);
        if (teamIds.length > maxTargetsPerRoute || userIds.length > maxTargetsPerRoute
          || teamIds.some((id) => !validTeamIds.has(id))
          || userIds.some((id) => !validUserIds.has(id))) {
          throw new Error('Una regla de flujo tiene responsables inválidos o demasiados seleccionados.');
        }
        if (!teamIds.length && !userIds.length) return;
        routing[category.name] ??= {};
        routing[category.name][type.name] ??= {};
        routing[category.name][type.name][issue] = { teamIds, userIds };
      });
    });
  });
  return routing;
}

export function ticketRoutingFromClassificationForm(
  form: HTMLFormElement,
  categories: TicketCategoryOption[],
  teams: TicketTeam[],
  users: UserProfile[],
  existingRouting: TicketRoutingMap,
): TicketRoutingMap {
  const validTeamIds = new Set(teams.map((team) => team.id));
  const validUserIds = new Set(users.filter(isSupportUser).map((user) => user.uid));
  const routing: TicketRoutingMap = {};

  categories.forEach((category, categoryIndex) => {
    category.types.forEach((type, typeIndex) => {
      type.issues.forEach((issue, issueIndex) => {
        const key = `category-${categoryIndex}-type-${typeIndex}-issue-${issueIndex}-assignee`;
        const assigneeSelect = form.querySelector<HTMLSelectElement>(`[name="${key}"]`);
        const userId = assigneeSelect?.value ?? '';
        const teamIds = existingRouting[category.name]?.[type.name]?.[issue]?.teamIds
          .filter((id) => validTeamIds.has(id)) ?? [];
        if (userId && !validUserIds.has(userId)) {
          throw new Error('Selecciona una persona de soporte activa para cada falla.');
        }
        const userIds = userId ? [userId] : [];
        if (teamIds.length || userIds.length) {
          routing[category.name] ??= {};
          routing[category.name][type.name] ??= {};
          routing[category.name][type.name][issue] = { teamIds, userIds };
        }
      });
    });
  });
  return routing;
}

export function ticketRoutingWithAssignee(
  routing: TicketRoutingMap,
  category: string,
  type: string,
  issue: string,
  userId: string,
): TicketRoutingMap {
  const nextRouting = { ...routing };
  const categoryRoutes = { ...(routing[category] ?? {}) };
  const typeRoutes = { ...(categoryRoutes[type] ?? {}) };
  const currentRule = typeRoutes[issue];
  const userIds = userId ? [userId] : [];

  if (currentRule?.teamIds.length || userIds.length) {
    typeRoutes[issue] = {
      teamIds: currentRule?.teamIds ?? [],
      userIds,
    };
  } else {
    delete typeRoutes[issue];
  }

  if (Object.keys(typeRoutes).length) categoryRoutes[type] = typeRoutes;
  else delete categoryRoutes[type];
  if (Object.keys(categoryRoutes).length) nextRouting[category] = categoryRoutes;
  else delete nextRouting[category];

  return nextRouting;
}

export function pruneTicketRouting(
  routing: TicketRoutingMap,
  categories: Array<{ name: string; types: Array<{ name: string; issues: string[] }> }>,
  teams: TicketTeam[],
  users: UserProfile[],
): TicketRoutingMap {
  const categoryNames = new Map(categories.map((category) => [
    category.name,
    new Map(category.types.map((type) => [type.name, new Set(type.issues)])),
  ]));
  const validTeamIds = new Set(teams.map((team) => team.id));
  const validUserIds = new Set(users.filter(isSupportUser).map((user) => user.uid));
  const pruned: TicketRoutingMap = {};
  for (const [category, types] of Object.entries(routing)) {
    const validTypes = categoryNames.get(category);
    if (!validTypes) continue;
    for (const [type, issues] of Object.entries(types)) {
      const validIssues = validTypes.get(type);
      if (!validIssues) continue;
      for (const [issue, rule] of Object.entries(issues)) {
        if (!validIssues.has(issue)) continue;
        const teamIds = rule.teamIds.filter((id) => validTeamIds.has(id));
        const userIds = rule.userIds.filter((id) => validUserIds.has(id));
        if (!teamIds.length && !userIds.length) continue;
        pruned[category] ??= {};
        pruned[category][type] ??= {};
        pruned[category][type][issue] = { teamIds, userIds };
      }
    }
  }
  return pruned;
}

export function routeForTicket(
  routing: TicketRoutingMap,
  category: string,
  type: string,
  issue: string,
) {
  return routing[category]?.[type]?.[issue];
}

export function ticketAssignedTeamIds(ticket: Ticket) {
  return Array.isArray(ticket.assignedTeamIds) ? ticket.assignedTeamIds : [];
}

export function ticketDirectAssigneeIds(ticket: Ticket) {
  if (Array.isArray(ticket.assignedToIds)) return ticket.assignedToIds;
  return ticket.assignedTo ? [ticket.assignedTo] : [];
}

export function ticketAssigneeIds(ticket: Ticket, teams: TicketTeam[] = []) {
  const memberIds = new Set(teams
    .filter((team) => ticketAssignedTeamIds(ticket).includes(team.id))
    .flatMap((team) => team.memberIds));
  return unique([...ticketDirectAssigneeIds(ticket), ...memberIds]);
}
