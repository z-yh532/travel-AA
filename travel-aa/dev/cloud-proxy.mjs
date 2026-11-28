// 仅开发测试用：把本地 /functions/v1/app 请求转发到线上站点，
// 让 localhost 与线上站点成为共享同一云端后端、但存储互相隔离的两台“设备”。
import http from 'node:http';

const TARGET = 'https://daily-aa-ledger-scgojwsy5y9.qoder.zone';

const server = http.createServer(async (req, res) => {
  if (!req.url.startsWith('/functions/v1/app')) {
    res.writeHead(404, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: 'not_found' }));
    return;
  }
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const body = Buffer.concat(chunks);
  try {
    const upstream = await fetch(TARGET + req.url, {
      method: req.method,
      headers: {
        'content-type': req.headers['content-type'] ?? 'application/json',
        origin: TARGET,
        referer: TARGET + '/',
      },
      body: body.length ? body : undefined,
    });
    const text = await upstream.text();
    res.writeHead(upstream.status, { 'content-type': upstream.headers.get('content-type') ?? 'application/json' });
    res.end(text);
  } catch {
    res.writeHead(502, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: 'upstream_unreachable' }));
  }
});

server.listen(8787, '127.0.0.1', () => console.log('cloud proxy on 127.0.0.1:8787 ->', TARGET));