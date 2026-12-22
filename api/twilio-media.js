import { createServer } from 'node:http';
import { WebSocketServer } from 'ws';
import { telephoneConfig, verifyUpgrade } from '../src/twilio-security.js';
import { attachTelephoneBridge } from '../src/telephone-bridge.js';

export function createMediaServer({ env = process.env } = {}) {
  const server = createServer((_request, response) => { response.writeHead(426, { Upgrade: 'websocket' }); response.end(); });
  const wss = new WebSocketServer({ noServer: true, maxPayload: 64_000 });
  server.on('upgrade', (request, socket, head) => {
    const config = telephoneConfig(env);
    if (!config || request.url !== '/api/twilio-media' || !verifyUpgrade(config, request.headers['x-twilio-signature'])) { socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n'); return; }
    wss.handleUpgrade(request, socket, head, ws => attachTelephoneBridge(ws, config, { env }));
  });
  return server;
}

export default createMediaServer();
