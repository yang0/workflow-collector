import http from 'node:http';

export const CDP_HOST = '127.0.0.1';
export const CDP_PORT = 9221;

async function getWebSocketClass() {
  if (typeof globalThis.WebSocket !== 'undefined') {
    return globalThis.WebSocket;
  }
  try {
    const wsModule = await import('ws');
    return wsModule.default || wsModule;
  } catch (e) {
    throw new Error('No WebSocket implementation found. Please run with Bun or install ws via npm install.');
  }
}

export async function getWsUrl(urlFilter = '') {
  return new Promise((resolve, reject) => {
    http.get(`http://${CDP_HOST}:${CDP_PORT}/json`, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        try {
          const list = JSON.parse(data);
          let target = null;
          if (urlFilter) {
            target = list.find(t => t.type === 'page' && t.url.includes(urlFilter));
          }
          if (!target) {
            target = list.find(t => t.type === 'page' && (t.url.includes('x.com') || t.url.includes('grok')));
          }
          if (!target) {
            target = list.find(t => t.type === 'page');
          }
          if (!target) throw new Error('No page target found on Chrome CDP');
          resolve(target.webSocketDebuggerUrl);
        } catch (e) { reject(e); }
      });
    }).on('error', reject);
  });
}

export function sendCommand(ws, method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = Math.floor(Math.random() * 1000000);
    const handler = (event) => {
      try {
        const raw = typeof event.data !== 'undefined' ? event.data : event;
        const res = JSON.parse(raw);
        if (res.id === id) {
          if (typeof ws.removeEventListener === 'function') {
            ws.removeEventListener('message', handler);
          } else if (typeof ws.off === 'function') {
            ws.off('message', handler);
          }
          if (res.error) reject(res.error);
          else resolve(res);
        }
      } catch (e) {}
    };

    if (typeof ws.addEventListener === 'function') {
      ws.addEventListener('message', handler);
    } else if (typeof ws.on === 'function') {
      ws.on('message', handler);
    }

    ws.send(JSON.stringify({ id, method, params }));
  });
}

export async function createCdpClient(urlFilter = '') {
  const WebSocketClass = await getWebSocketClass();
  const wsUrl = await getWsUrl(urlFilter);
  const ws = new WebSocketClass(wsUrl);

  await new Promise((resolve, reject) => {
    if (typeof ws.addEventListener === 'function') {
      ws.addEventListener('open', resolve);
      ws.addEventListener('error', reject);
    } else {
      ws.on('open', resolve);
      ws.on('error', reject);
    }
  });

  return {
    ws,
    send: (method, params) => sendCommand(ws, method, params),
    close: () => ws.close()
  };
}
