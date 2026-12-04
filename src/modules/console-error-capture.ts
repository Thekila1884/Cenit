const maxConsoleErrorEntries = 8;
const maxConsoleErrorLength = 1000;
const capturedConsoleErrors: string[] = [];
let captureInstalled = false;

function scrubSensitiveValues(value: string) {
  return value
    .replace(/\bBearer\s+\S+/gi, 'Bearer [redactado]')
    .replace(/\b(password|passwd|secret|token|api[_-]?key)\b(\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s,;]+)/gi, '$1$2[redactado]')
    .replace(/\beyJ[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+\b/g, '[token redactado]');
}

function describeConsoleValue(value: unknown): string {
  if (value instanceof Error) return `${value.name}: ${value.message}`;
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (typeof value === 'object' && value !== null) {
    const record = value as Record<string, unknown>;
    const details = ['name', 'code', 'message']
      .filter((key) => typeof record[key] === 'string')
      .map((key) => `${key}: ${record[key] as string}`);
    return details.join(', ') || '[objeto de consola]';
  }
  return '';
}

export function formatConsoleError(args: unknown[]) {
  return scrubSensitiveValues(args.map(describeConsoleValue).filter(Boolean).join(' '))
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 400);
}

function captureConsoleError(message: string) {
  if (!message || capturedConsoleErrors.at(-1) === message) return;
  capturedConsoleErrors.push(message);
  while (capturedConsoleErrors.length > maxConsoleErrorEntries
    || capturedConsoleErrors.join('\n').length > maxConsoleErrorLength) {
    capturedConsoleErrors.shift();
  }
}

export function installConsoleErrorCapture(targetWindow: Window = window, targetConsole: Console = console) {
  if (captureInstalled) return;
  captureInstalled = true;
  const originalError = targetConsole.error.bind(targetConsole);
  targetConsole.error = (...args: unknown[]) => {
    captureConsoleError(formatConsoleError(args));
    originalError(...args);
  };
  targetWindow.addEventListener('error', (event) => {
    const errorEvent = event as ErrorEvent;
    captureConsoleError(formatConsoleError([errorEvent.error ?? errorEvent.message]));
  });
  targetWindow.addEventListener('unhandledrejection', (event) => {
    captureConsoleError(formatConsoleError([(event as PromiseRejectionEvent).reason]));
  });
}

export function getConsoleErrorSnapshot() {
  return [...capturedConsoleErrors];
}
