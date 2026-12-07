// Вигаданий банк для репетиції оплати: відповідає так, як описано в документації еквайрингу,
// і має службові адреси /control/*, якими репетиція «оплачує» рахунок чи «повертає» гроші.
import http from 'node:http';

export function startBank({ token = 'test-token' } = {}) {
  const invoices = new Map();
  const log = [];
  let created = 0;
  const server = http.createServer(async (request, response) => {
    const url = new URL(request.url, 'http://bank.local');
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const text = Buffer.concat(chunks).toString('utf8');
    const send = (status, json) => {
      response.writeHead(status, { 'content-type': 'application/json' });
      response.end(JSON.stringify(json));
    };
    if (url.pathname.startsWith('/control/')) {
      const invoice = invoices.get(url.searchParams.get('invoiceId'));
      if (url.pathname === '/control/log') return send(200, log);
      if (!invoice) return send(404, {});
      // /control/leave: людина пішла з банку, нічого не заплативши. Рахунок лишається таким, як був.
      if (url.pathname === '/control/pay') invoice.status = 'success';
      if (url.pathname === '/control/fail') invoice.status = 'failure';
      if (url.pathname === '/control/refund') invoice.finalAmount = Number(url.searchParams.get('left') || 0);
      if (url.pathname === '/control/age') invoice.modifiedDate = new Date(Date.now() - Number(url.searchParams.get('days')) * 86400000).toISOString();
      else invoice.modifiedDate = new Date().toISOString();
      return send(200, invoice);
    }
    log.push({ method: request.method, path: url.pathname + url.search, token: request.headers['x-token'] || null, body: text ? JSON.parse(text) : null });
    if (request.headers['x-token'] !== token) return send(403, { errCode: 'FORBIDDEN', errText: 'Токен невалідний' });
    if (request.method === 'POST' && url.pathname === '/api/merchant/invoice/create') {
      const body = JSON.parse(text);
      created += 1;
      const invoiceId = `p2_rehearsal${String(created).padStart(3, '0')}`;
      const now = new Date().toISOString();
      invoices.set(invoiceId, { invoiceId, status: 'created', amount: body.amount, ccy: body.ccy, reference: body.merchantPaymInfo.reference, destination: body.merchantPaymInfo.destination, redirectUrl: body.redirectUrl, createdDate: now, modifiedDate: now });
      return send(200, { invoiceId, pageUrl: `https://pay.example.test/${invoiceId}` });
    }
    if (request.method === 'GET' && url.pathname === '/api/merchant/invoice/status') {
      const invoice = invoices.get(url.searchParams.get('invoiceId'));
      if (!invoice) return send(404, { errCode: 'NOT_FOUND', errText: 'Рахунок не знайдено' });
      return send(200, { invoiceId: invoice.invoiceId, status: invoice.status, amount: invoice.amount, ccy: invoice.ccy, finalAmount: invoice.finalAmount === undefined ? invoice.amount : invoice.finalAmount, createdDate: invoice.createdDate, modifiedDate: invoice.modifiedDate, reference: invoice.reference, destination: invoice.destination });
    }
    return send(404, { errCode: 'NOT_FOUND' });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, invoices, log, base: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((done) => server.close(done)) })));
}
