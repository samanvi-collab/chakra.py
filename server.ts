import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import { WebSocketServer, WebSocket } from 'ws';
import { createServer as createViteServer } from 'vite';
import {
  attachApiFallbacks,
  createSafeRouteApp,
  ensureStoreLoaded,
  getSnapshot,
  processWebSocketTelemetry,
  reconcileTimersFromClock,
  type BroadcastEventType,
} from './server/createApp.ts';

const PORT = Number(process.env.PORT || 3000);

async function startServer(): Promise<void> {
  await ensureStoreLoaded(true);

  const server = http.createServer();
  const wss = new WebSocketServer({ server, path: '/ws' });

  function broadcast(type: BroadcastEventType): void {
    const message = JSON.stringify({
      type,
      payload: getSnapshot(),
    });
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(message);
      }
    }
  }

  const app = createSafeRouteApp({
    onBroadcast: broadcast,
    attachFallbacks: false,
  });

  server.on('request', app);

  wss.on('connection', (socket) => {
    socket.send(
      JSON.stringify({
        type: 'state:sync',
        payload: getSnapshot(),
      })
    );

    socket.on('message', (rawData) => {
      const result = processWebSocketTelemetry(rawData.toString(), broadcast);
      if (result.error) {
        socket.send(JSON.stringify({ error: result.error }));
      } else if (result.ok) {
        socket.send(
          JSON.stringify({
            type: 'esp32:ack',
            alertState: result.alertState,
            buzzerCommand: result.buzzerCommand,
          })
        );
      }
    });
  });

  // Authoritative 1-second server loop for hardware heartbeat expiry and countdown
  setInterval(() => {
    const { countdownTicked, alertChanged, stateChanged } = reconcileTimersFromClock();
    if (alertChanged) {
      broadcast('alert:changed');
    } else if (countdownTicked) {
      broadcast('countdown:tick');
    } else if (stateChanged) {
      broadcast('state:sync');
    }
  }, 1000);

  attachApiFallbacks(app);

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`SafeRoute server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start SafeRoute server:', err);
  process.exit(1);
});
