// 本地开发专用：内存数据库 + HTTP 服务，跑真实的 functions/routes.mjs。
// 不属于任何上传目录；数据重启即清空，不连接云端。
import { createServer } from 'node:http';

export class LocalError extends Error {
  constructor(code, status) { super(code); this.code = code; this.status = status; }
}

export function createMemoryDb() {
  const tables = { aa_rooms: [] };
  const db = {
    from(table) {
      if (!(table in tables)) throw new LocalError('invalid_table', 400);
      const filters = [];
      let mode = 'read';
      let values;
      let conflict;
      let columns;
      let count = 1000;
      const query = {
        select(value) { columns = value; return query; },
        eq(key, value) { filters.push([key, value]); return query; },
        limit(value) { count = value; return query; },
        insert(value) { mode = 'insert'; values = value; return query; },
        insertIfAbsent(value, options) { mode = 'insert'; values = value; conflict = options.onConflict.split(','); return query; },
        update(value) { mode = 'update'; values = value; return query; },
        then(fulfilled, rejected) {
          return Promise.resolve().then(() => {
            let result;
            if (mode === 'insert') {
              if (conflict && tables[table].some((row) => conflict.every((key) => row[key] === values[key]))) result = [];
              else { const row = { created_at: new Date().toISOString(), ...values }; tables[table].push(row); result = [row]; }
            } else {
              result = tables[table].filter((row) => filters.every(([key, value]) => row[key] === value));
              if (mode === 'update') result.forEach((row) => Object.assign(row, values));
            }
            result = result.slice(0, count).map((row) => (columns ? Object.fromEntries(columns.split(',').map((key) => [key, row[key]])) : { ...row }));
            return { data: result, error: null };
          }).then(fulfilled, rejected);
        },
      };
      return query;
    },
  };
  return { db, tables, BackendError: LocalError };
}

export async function startLocalBackend(application, { port = 8787 } = {}) {
  const runtime = createMemoryDb();
  const handle = application(runtime);
  const server = createServer(async (incoming, outgoing) => {
    try {
      const url = new URL(incoming.url, `http://${incoming.headers.host}`);
      const chunks = [];
      for await (const chunk of incoming) chunks.push(chunk);
      const request = new Request(url, {
        method: incoming.method,
        headers: incoming.headers,
        ...(['GET', 'HEAD'].includes(incoming.method) ? {} : { body: Buffer.concat(chunks) }),
      });
      const response = await handle({ request });
      outgoing.writeHead(response.status, { ...Object.fromEntries(response.headers), 'cache-control': 'no-store' });
      outgoing.end(Buffer.from(await response.arrayBuffer()));
    } catch (error) {
      outgoing.writeHead(error instanceof LocalError ? error.status : 500, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      outgoing.end(JSON.stringify({ error: error instanceof LocalError ? error.code : 'local_failure' }));
    }
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, '127.0.0.1', resolve); });
  return { runtime, server, origin: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((resolve) => server.close(resolve)) };
}

if (process.argv[1] && process.argv[1].endsWith('cloud-local.mjs')) {
  const { application } = await import('../functions/routes.mjs');
  const backend = await startLocalBackend(application);
  console.log(`Local AA backend (memory fixture): ${backend.origin}`);
  process.once('SIGINT', async () => { await backend.close(); process.exit(0); });
}