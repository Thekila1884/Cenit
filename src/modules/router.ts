export type AuthenticatedRoute = 'mine' | 'tickets' | 'users' | 'reports' | 'error-reports' | 'companies' | 'company-panel' | 'settings' | 'inventory' | 'contracts' | 'notifications' | 'payments' | 'payments-admin' | 'my-contracts' | 'contracts-admin';
export type AppRoute = AuthenticatedRoute | 'home' | 'login';
export type CompanyPanelModule = 'overview' | 'mine' | 'tickets' | 'users' | 'reports' | 'settings' | 'inventory' | 'contracts' | 'notifications';

const companyPanelModules: CompanyPanelModule[] = [
  'overview',
  'mine',
  'tickets',
  'users',
  'reports',
  'settings',
  'inventory',
  'contracts',
  'notifications',
];

const routePaths: Record<AppRoute, string> = {
  home: '/home',
  login: '/login',
  mine: '/tickets/mine',
  tickets: '/tickets/all',
  users: '/admin/users',
  reports: '/admin/reports',
  'error-reports': '/admin/error-reports',
  companies: '/platform/companies',
  'company-panel': '/platform/company-panel',
  settings: '/admin/settings',
  inventory: '/inventory',
  contracts: '/inventory/contracts',
  notifications: '/notifications',
  payments: '/payments',
  'payments-admin': '/platform/payments',
  'my-contracts': '/contracts',
  'contracts-admin': '/platform/contracts',
};

export function routeHref(route: AppRoute) {
  return `#${routePaths[route]}`;
}

export function routeFromHash(hash: string): AppRoute {
  const path = hash.replace(/^#/, '').split('?')[0];
  const route = Object.entries(routePaths).find(([, routePath]) => routePath === path)?.[0];
  return (route as AppRoute | undefined) ?? 'home';
}

export function inventoryAssetIdFromHash(hash: string) {
  const query = hash.includes('?') ? hash.slice(hash.indexOf('?') + 1) : '';
  return new URLSearchParams(query).get('asset') ?? '';
}

export function inventoryCompanyIdFromHash(hash: string) {
  const query = hash.includes('?') ? hash.slice(hash.indexOf('?') + 1) : '';
  return new URLSearchParams(query).get('company') ?? '';
}

export function companyIdFromHash(hash: string) {
  const query = hash.includes('?') ? hash.slice(hash.indexOf('?') + 1) : '';
  return new URLSearchParams(query).get('company') ?? '';
}

export function companyPanelModuleFromHash(hash: string): CompanyPanelModule {
  const query = hash.includes('?') ? hash.slice(hash.indexOf('?') + 1) : '';
  const module = new URLSearchParams(query).get('module');
  return companyPanelModules.find((item) => item === module) ?? 'overview';
}

export function companyPanelHref(companyId: string, module: CompanyPanelModule = 'overview') {
  return `${routeHref('company-panel')}?company=${encodeURIComponent(companyId)}&module=${module}`;
}
