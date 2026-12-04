import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import handler from '../server/routes/contact-sales.js';

function createResponse() {
  return {
    headers: {},
    statusCode: 0,
    body: null,
    setHeader(name, value) {
      this.headers[name] = value;
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
}

function createRequest(ip) {
  return {
    method: 'POST',
    headers: {
      origin: 'https://cenit.example',
      host: 'cenit.example',
      'x-forwarded-for': ip,
    },
    body: {
      name: 'Ana Ejemplo',
      company: 'Empresa Ejemplo',
      email: 'ana@example.com',
      phone: '+1 555 0100',
      message: 'Necesitamos implementar la solución para el equipo.',
      plan: 'profesional',
      website: '',
    },
  };
}

test('sends sales requests to support and sets the customer as reply-to', async (t) => {
  const previousKey = process.env.RESEND_API_KEY;
  process.env.RESEND_API_KEY = 'test-api-key';
  t.after(() => {
    if (previousKey === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = previousKey;
  });

  const fetchMock = mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, 'https://api.resend.com/emails');
    assert.equal(options.headers.Authorization, 'Bearer test-api-key');
    const email = JSON.parse(options.body);
    assert.deepEqual(email.to, ['soporte@vendedores.site']);
    assert.equal(email.reply_to, 'ana@example.com');
    assert.match(email.subject, /Profesional/);
    assert.match(email.text, /Necesitamos implementar la solución para el equipo/);
    return new Response(null, { status: 200 });
  });
  t.after(() => fetchMock.mock.restore());

  const response = createResponse();
  await handler(createRequest('192.0.2.10'), response);

  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.body, { sent: true });
  assert.equal(response.headers['Cache-Control'], 'no-store');
});

test('reports mail delivery failures instead of confirming the request was sent', async (t) => {
  const previousKey = process.env.RESEND_API_KEY;
  process.env.RESEND_API_KEY = 'test-api-key';
  t.after(() => {
    if (previousKey === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = previousKey;
  });

  const fetchMock = mock.method(globalThis, 'fetch', async () => new Response(null, { status: 503 }));
  t.after(() => fetchMock.mock.restore());

  const response = createResponse();
  await handler(createRequest('192.0.2.11'), response);

  assert.equal(response.statusCode, 503);
  assert.deepEqual(response.body, { error: 'No se pudo enviar la solicitud ahora. Inténtalo más tarde.' });
});
