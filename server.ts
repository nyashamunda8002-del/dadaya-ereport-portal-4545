import 'dotenv/config';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  authenticateStaffRequest,
  buildClearSessionCookie,
  dispatchSmsBatch,
  getSmsGatewayStatusPayload,
  handleOtpRequest,
  handleOtpVerify,
  resolveSmsGatewayConfig,
  verifyStaffCredentials,
} from './api/_lib/smsBackend.ts';
import type { StaffTokenPayload } from './api/_lib/smsBackend.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

interface AuthenticatedRequest extends Request {
  staffUser?: StaffTokenPayload;
}

function requireStaffAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const verified = authenticateStaffRequest(req.method, req.headers);
  if (verified) {
    req.staffUser = verified;
    return next();
  }
  return res.status(401).json({
    success: false,
    code: 'STAFF_AUTH_REQUIRED',
    error:
      'Staff authentication required. Please sign in or re-verify your staff password to send SMS messages.',
  });
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, timestamp: new Date().toISOString() });
  });

  app.get('/api/sms/status', (_req: Request, res: Response) => {
    res.json(getSmsGatewayStatusPayload());
  });

  app.post('/api/auth/staff-token', async (req: Request, res: Response) => {
    try {
      const result = await verifyStaffCredentials(req.body || {});
      if (result.cookieHeader) {
        res.setHeader('Set-Cookie', result.cookieHeader);
      }
      return res.status(result.status).json(result.body);
    } catch (err) {
      return res.status(500).json({
        success: false,
        error: err instanceof Error ? err.message : 'Could not create staff session.',
      });
    }
  });

  app.post('/api/auth/logout', (_req: Request, res: Response) => {
    res.setHeader('Set-Cookie', buildClearSessionCookie());
    res.json({ success: true });
  });

  app.post('/api/sms/send', requireStaffAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const body = req.body as { recipients?: unknown };
      if (!body || !Array.isArray(body.recipients) || body.recipients.length === 0) {
        return res.status(400).json({
          success: false,
          error: 'At least one SMS recipient is required.',
        });
      }

      if (body.recipients.length > 200) {
        return res.status(400).json({
          success: false,
          error: 'Maximum batch size is 200 recipients per request.',
        });
      }

      const result = await dispatchSmsBatch(body.recipients);
      return res.json(result);
    } catch (err) {
      return res.status(500).json({
        success: false,
        error: err instanceof Error ? err.message : 'Failed to dispatch SMS batch.',
      });
    }
  });

  app.post('/api/sms/otp/request', async (req: Request, res: Response) => {
    try {
      const result = await handleOtpRequest(req.body || {});
      return res.status(result.status).json(result.body);
    } catch (err) {
      return res.status(500).json({
        success: false,
        error: err instanceof Error ? err.message : 'Could not process OTP request.',
      });
    }
  });

  app.post('/api/sms/otp/verify', async (req: Request, res: Response) => {
    try {
      const result = await handleOtpVerify(req.body || {});
      return res.status(result.status).json(result.body);
    } catch (err) {
      return res.status(500).json({
        success: false,
        error: err instanceof Error ? err.message : 'Unable to verify OTP.',
      });
    }
  });

  app.all('/api/*', (req: Request, res: Response) => {
    res.status(404).json({
      success: false,
      error: `API route not found: ${req.method} ${req.path}`,
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    const cfg = resolveSmsGatewayConfig();
    console.log(
      `Dadaya E-Report Server listening on http://0.0.0.0:${PORT} (SMS Gateway: ${cfg.provider} [${cfg.mode}])`
    );
  });
}

startServer().catch((err) => {
  console.error('Failed to start Dadaya E-Report server:', err);
  process.exit(1);
});
