const MAX_DEPARTMENTS = 50;
const MAX_DEPARTMENT_NAME_LENGTH = 80;

export function parseDepartments(value: unknown): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || !value.every((department) => typeof department === 'string')) {
    throw new Error('La configuración de departamentos no tiene un formato válido.');
  }
  return validateDepartments(value);
}

export function departmentsFromForm(form: HTMLFormElement): string[] {
  const value = new FormData(form).get('departments');
  const departments = String(value ?? '')
    .split(/\r?\n/)
    .map((department) => department.trim())
    .filter(Boolean);
  return validateDepartments(departments);
}

function validateDepartments(departments: string[]) {
  if (departments.length > MAX_DEPARTMENTS) {
    throw new Error(`Puedes configurar hasta ${MAX_DEPARTMENTS} departamentos.`);
  }
  if (departments.some((department) => !department || department.length > MAX_DEPARTMENT_NAME_LENGTH)) {
    throw new Error(`Cada departamento debe tener entre 1 y ${MAX_DEPARTMENT_NAME_LENGTH} caracteres.`);
  }
  const normalized = departments.map((department) => department.toLowerCase());
  if (new Set(normalized).size !== departments.length) {
    throw new Error('No repitas nombres de departamentos.');
  }
  return departments;
}
