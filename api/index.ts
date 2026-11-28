import type { Request, Response } from 'express';
import { createSafeRouteApp } from '../server/createApp.ts';

const app = createSafeRouteApp({ attachFallbacks: true });

export default function handler(req: Request, res: Response): void {
  try {
    const rawUrl = req.url || '/';
    const parsed = new URL(rawUrl, 'http://localhost');
    if (parsed.pathname === '/api/index' || parsed.pathname === '/api') {
      const vPath = parsed.searchParams.get('__vercel_path');
      parsed.searchParams.delete('__vercel_path');
      const qs = parsed.searchParams.toString();
      const target = vPath ? `/api/${vPath.replace(/^\/+/, '')}` : '/api/health';
      req.url = target + (qs ? `?${qs}` : '');
    }

    app(req, res);
  } catch (err) {
    console.error('[SafeRoute Vercel Handler Error]', err);
    if (!res.headersSent) {
      res.status(500).json({ error: 'Internal server error handling API request.' });
    }
  }
}
