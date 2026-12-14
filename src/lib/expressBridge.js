import { IncomingMessage } from 'node:http';
import { Duplex } from 'node:stream';
import { EventEmitter } from 'node:events';
import serverModule from '../../server/index.js';

const globalKey = '__proaction_express_singleton__';

export async function getExpressApp() {
  if (!globalThis[globalKey]) {
    const createApp = serverModule.createApp || serverModule.default?.createApp;
    const app = createApp();
    globalThis[globalKey] = {
      app,
      readyPromise: app.ready().then(() => app).catch((err) => {
        globalThis[globalKey] = null;
        throw err;
      })
    };
  }
  return globalThis[globalKey].readyPromise;
}

export async function handleExpressRequest(request) {
  try {
    const app = await getExpressApp();
    const url = new URL(request.url);
    const reqUrl = `${url.pathname}${url.search}`;

    const hasBody = !['GET', 'HEAD'].includes(request.method.toUpperCase());
    const payloadBuffer = hasBody ? Buffer.from(await request.arrayBuffer()) : Buffer.alloc(0);

    return await new Promise((resolve, reject) => {
      const clientIp = (request.headers.get('x-forwarded-for') || '').split(',')[0].trim() || '127.0.0.1';
      const socket = new Duplex({
        read() {},
        write(_chunk, _enc, cb) { cb(); }
      });
      socket.remoteAddress = clientIp;
      socket.encrypted = url.protocol === 'https:';

      const req = new IncomingMessage(socket);
      req._read = () => {};
      req.url = reqUrl;
      req.originalUrl = reqUrl;
      req.method = request.method;
      req.headers = {};
      request.headers.forEach((value, key) => {
        req.headers[key.toLowerCase()] = value;
      });
      if (payloadBuffer.length > 0 && !req.headers['content-length']) {
        req.headers['content-length'] = String(payloadBuffer.length);
      }
      req.connection = socket;

      const res = new EventEmitter();
      res.statusCode = 200;
      res.headersSent = false;
      const rawHeaders = new Map();
      const chunks = [];

      res.setHeader = (name, value) => {
        rawHeaders.set(String(name).toLowerCase(), { name: String(name), value });
      };
      res.getHeader = (name) => rawHeaders.get(String(name).toLowerCase())?.value;
      res.getHeaders = () => {
        const out = {};
        for (const [k, entry] of rawHeaders.entries()) out[k] = entry.value;
        return out;
      };
      res.removeHeader = (name) => {
        rawHeaders.delete(String(name).toLowerCase());
      };
      res.hasHeader = (name) => rawHeaders.has(String(name).toLowerCase());
      res.writeHead = (code, reasonOrHeaders, maybeHeaders) => {
        res.statusCode = code;
        const hdrs = typeof reasonOrHeaders === 'object' ? reasonOrHeaders : maybeHeaders;
        if (hdrs) {
          for (const [k, v] of Object.entries(hdrs)) {
            res.setHeader(k, v);
          }
        }
        return res;
      };
      res.write = (chunk, encoding) => {
        if (chunk !== undefined && chunk !== null) {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, typeof encoding === 'string' ? encoding : 'utf8'));
        }
        return true;
      };
      res.end = async (chunk, encoding) => {
        if (chunk !== undefined && chunk !== null) {
          res.write(chunk, encoding);
        }
        res.headersSent = true;
        if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method.toUpperCase()) && typeof app.flushDb === 'function') {
          try {
            await app.flushDb();
          } catch (flushErr) {
            console.error('[Bridge DB Flush Error]', flushErr);
          }
        }
        const outHeaders = new Headers();
        for (const { name, value } of rawHeaders.values()) {
          if (Array.isArray(value)) {
            for (const item of value) outHeaders.append(name, String(item));
          } else if (value !== undefined && value !== null) {
            outHeaders.set(name, String(value));
          }
        }
        const status = res.statusCode || 200;
        const bodyBuffer = Buffer.concat(chunks);
        const emptyBody = status === 204 || status === 304 || request.method.toUpperCase() === 'HEAD';
        resolve(new Response(emptyBody ? null : bodyBuffer, { status, headers: outHeaders }));
        res.emit('finish');
      };
      res.on('error', reject);

      app(req, res);

      process.nextTick(() => {
        if (payloadBuffer.length > 0) req.push(payloadBuffer);
        req.push(null);
      });
    });
  } catch (err) {
    console.error('[Next API Bridge Error]', err);
    return Response.json(
      { error: err?.message || 'Backend API initialization failed' },
      { status: 500 }
    );
  }
}
