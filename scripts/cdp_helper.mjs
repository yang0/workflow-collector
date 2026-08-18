import http from 'node:http';
import WebSocket from 'ws';

export const CDP_HOST = '127.0.0.1';
export const CDP_PORT = 9221;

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
    const handler = (msg) => {
      try {
        const res = JSON.parse(msg);
        if (res.id === id) {
          ws.off('message', handler);
          if (res.error) reject(res.error);
          else resolve(res);
        }
      } catch (e) {
        // ignore JSON parse error for unrelated stream events
      }
    };
    ws.on('message', handler);
    ws.send(JSON.stringify({ id, method, params }));
  });
}

export async function createCdpClient(urlFilter = '') {
  const wsUrl = await getWsUrl(urlFilter);
  const ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => {
    ws.on('open', resolve);
    ws.on('error', reject);
  });

  return {
    ws,
    send: (method, params) => sendCommand(ws, method, params),
    close: () => ws.close()
  };
}
