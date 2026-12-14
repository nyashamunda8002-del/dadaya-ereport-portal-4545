import 'dotenv/config';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initializeApp, getApps } from 'firebase/app';
import { getFirestore, collection, getDocs } from 'firebase/firestore';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const SESSION_COOKIE_NAME = 'dadaya_staff_session';
const TOKEN_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours

// In-memory fallback signing key if SESSION_SECRET is not set
const SIGNING_KEY = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

interface StaffTokenPayload {
  id: string;
  role: 'admin' | 'teacher';
  email: string;
  displayName: string;
  exp: number;
}

interface AuthenticatedRequest extends Request {
  staffUser?: StaffTokenPayload;
}

type SmsProviderId = 'africastalking' | 'twilio' | 'bulksms' | 'custom_webhook' | 'simulation';

interface SmsGatewayConfig {
  provider: SmsProviderId;
  mode: 'live' | 'sandbox';
  senderId: string;
  configuredProviders: SmsProviderId[];
}

interface DispatchTarget {
  to: string;
  message: string;
  recipientName?: string;
  studentId?: string;
}

interface DispatchOutcome {
  to: string;
  normalizedTo: string;
  recipientName?: string;
  studentId?: string;
  status: 'Sent' | 'Queued' | 'Sandbox' | 'Failed';
  provider: SmsProviderId;
  mode: 'live' | 'sandbox';
  providerMessageId?: string;
  error?: string;
}

// Initialize Firebase client SDK lazily on server for teacher credential verification
function getServerFirestore() {
  try {
    const configPath = path.join(__dirname, 'firebase-applet-config.json');
    if (!fs.existsSync(configPath)) return null;
    const raw = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    const fbApp = getApps().length ? getApps()[0] : initializeApp(raw);
    const dbId =
      raw.firestoreDatabaseId ||
      'ai-studio-dadayahighschool-fc9a791d-1c21-4ba8-8ebb-e831db4a52bb';
    return getFirestore(fbApp, dbId);
  } catch (err) {
    console.warn('Firestore init notice on server:', err instanceof Error ? err.message : err);
    return null;
  }
}

function timingSafeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function signStaffToken(payload: StaffTokenPayload): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = crypto
    .createHmac('sha256', SIGNING_KEY)
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${signature}`;
}

function verifyStaffToken(token: string): StaffTokenPayload | null {
  if (!token || typeof token !== 'string') return null;
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0) return null;
  const encoded = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  if (!encoded || !sig) return null;

  const expectedSig = crypto
    .createHmac('sha256', SIGNING_KEY)
    .update(encoded)
    .digest('base64url');

  if (!timingSafeStringEqual(sig, expectedSig)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as StaffTokenPayload;
    if (!parsed || typeof parsed.exp !== 'number' || Date.now() > parsed.exp) {
      return null;
    }
    if (parsed.role !== 'admin' && parsed.role !== 'teacher') {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) continue;
    const key = part.slice(0, eqIdx).trim();
    const val = part.slice(eqIdx + 1).trim();
    if (key) {
      try {
        result[key] = decodeURIComponent(val);
      } catch {
        result[key] = val;
      }
    }
  }
  return result;
}

function isOriginAllowedForCookieWrite(req: Request): boolean {
  const customHeader = req.get('X-Requested-With');
  if (customHeader === 'XMLHttpRequest') {
    const origin = req.get('Origin');
    if (!origin) return true;
    try {
      const originUrl = new URL(origin);
      const host = req.get('X-Forwarded-Host') || req.get('Host') || '';
      if (!host) return true;
      return originUrl.host.toLowerCase() === host.toLowerCase();
    } catch {
      return false;
    }
  }
  return false;
}

function requireStaffAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const authHeader = req.get('Authorization') || '';
  if (authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice(7).trim();
    const verified = verifyStaffToken(bearer);
    if (verified) {
      req.staffUser = verified;
      return next();
    }
  }

  const cookies = parseCookies(req.headers.cookie);
  const cookieToken = cookies[SESSION_COOKIE_NAME];
  if (cookieToken) {
    const verified = verifyStaffToken(cookieToken);
    if (verified && (req.method === 'GET' || isOriginAllowedForCookieWrite(req))) {
      req.staffUser = verified;
      return next();
    }
  }

  return res.status(401).json({
    success: false,
    code: 'STAFF_AUTH_REQUIRED',
    error: 'Staff authentication required. Please sign in or re-verify your staff password to send SMS messages.',
  });
}

function normalizePhoneToE164(raw: string): { valid: boolean; normalized: string; error?: string } {
  if (!raw || typeof raw !== 'string') {
    return { valid: false, normalized: '', error: 'Phone number is required.' };
  }
  const stripped = raw.replace(/[\s\-().]/g, '');
  let candidate = stripped;

  if (candidate.startsWith('00')) {
    candidate = '+' + candidate.slice(2);
  } else if (/^07[1378]\d{7}$/.test(candidate)) {
    // Zimbabwe mobile numbers: 077..., 078..., 071..., 073...
    candidate = '+263' + candidate.slice(1);
  } else if (/^0\d{8,9}$/.test(candidate)) {
    // Zimbabwe landline/general national number starting with 0
    candidate = '+263' + candidate.slice(1);
  } else if (/^263\d{9}$/.test(candidate)) {
    candidate = '+' + candidate;
  } else if (/^7[1378]\d{7}$/.test(candidate)) {
    candidate = '+263' + candidate;
  } else if (!candidate.startsWith('+') && /^\d{10,15}$/.test(candidate)) {
    candidate = '+' + candidate;
  }

  if (!/^\+[1-9]\d{7,14}$/.test(candidate)) {
    return {
      valid: false,
      normalized: candidate,
      error: `Invalid mobile number "${raw}". Use Zimbabwe format (e.g. 0771234567 or +263771234567).`,
    };
  }

  return { valid: true, normalized: candidate };
}

function isSafeExternalHttpsUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '0.0.0.0' ||
      host.endsWith('.local') ||
      host.endsWith('.internal')
    ) {
      return false;
    }
    if (net.isIP(host)) {
      // Block private, loopback, and link-local IPv4 ranges
      if (
        host.startsWith('10.') ||
        host.startsWith('127.') ||
        host.startsWith('169.254.') ||
        host.startsWith('192.168.') ||
        /^172\.(1[6-9]|2\d|3[01])\./.test(host)
      ) {
        return false;
      }
    }
    return true;
  } catch {
    return false;
  }
}

function resolveSmsGatewayConfig(): SmsGatewayConfig {
  const configuredProviders: SmsProviderId[] = [];
  if (process.env.AFRICASTALKING_API_KEY && process.env.AFRICASTALKING_USERNAME) {
    configuredProviders.push('africastalking');
  }
  if (
    process.env.TWILIO_ACCOUNT_SID &&
    process.env.TWILIO_AUTH_TOKEN &&
    process.env.TWILIO_FROM_NUMBER
  ) {
    configuredProviders.push('twilio');
  }
  if (process.env.BULKSMS_TOKEN_ID && process.env.BULKSMS_TOKEN_SECRET) {
    configuredProviders.push('bulksms');
  }
  if (process.env.SMS_GATEWAY_URL && isSafeExternalHttpsUrl(process.env.SMS_GATEWAY_URL)) {
    configuredProviders.push('custom_webhook');
  }

  const requested = (process.env.SMS_PROVIDER || '').trim().toLowerCase() as SmsProviderId;
  let activeProvider: SmsProviderId = 'simulation';

  if (requested && requested !== 'simulation' && configuredProviders.includes(requested)) {
    activeProvider = requested;
  } else if (requested === 'simulation') {
    activeProvider = 'simulation';
  } else if (configuredProviders.length > 0) {
    activeProvider = configuredProviders[0];
  }

  const senderId =
    process.env.AFRICASTALKING_SENDER_ID ||
    process.env.TWILIO_FROM_NUMBER ||
    process.env.BULKSMS_FROM ||
    process.env.SMS_SENDER_ID ||
    'DADAYA';

  return {
    provider: activeProvider,
    mode: activeProvider === 'simulation' ? 'sandbox' : 'live',
    senderId,
    configuredProviders,
  };
}

async function sendViaAfricasTalking(
  to: string,
  message: string,
  senderId: string
): Promise<{ status: 'Sent' | 'Queued' | 'Failed'; messageId?: string; error?: string }> {
  const username = process.env.AFRICASTALKING_USERNAME || '';
  const apiKey = process.env.AFRICASTALKING_API_KEY || '';
  const isSandbox = username.toLowerCase() === 'sandbox';
  const endpoint = isSandbox
    ? 'https://api.sandbox.africastalking.com/version1/messaging'
    : 'https://api.africastalking.com/version1/messaging';

  const body = new URLSearchParams({
    username,
    to,
    message,
  });
  if (process.env.AFRICASTALKING_SENDER_ID || process.env.SMS_SENDER_ID) {
    body.set('from', process.env.AFRICASTALKING_SENDER_ID || senderId);
  }

  const resp = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/x-www-form-urlencoded',
      apiKey,
    },
    body: body.toString(),
  });

  const data = (await resp.json().catch(() => ({}))) as any;
  if (!resp.ok) {
    return {
      status: 'Failed',
      error: data?.SMSMessageData?.Message || `Africa's Talking HTTP ${resp.status}`,
    };
  }

  const recipient = data?.SMSMessageData?.Recipients?.[0];
  if (recipient && (recipient.statusCode === 101 || recipient.status === 'Success')) {
    return { status: 'Sent', messageId: recipient.messageId };
  }
  return {
    status: 'Failed',
    error: recipient?.status || data?.SMSMessageData?.Message || 'Gateway rejected message.',
  };
}

async function sendViaTwilio(
  to: string,
  message: string
): Promise<{ status: 'Sent' | 'Queued' | 'Failed'; messageId?: string; error?: string }> {
  const sid = process.env.TWILIO_ACCOUNT_SID || '';
  const token = process.env.TWILIO_AUTH_TOKEN || '';
  const from = process.env.TWILIO_FROM_NUMBER || '';

  const endpoint = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`;
  const basicAuth = Buffer.from(`${sid}:${token}`, 'utf8').toString('base64');
  const body = new URLSearchParams({ To: to, From: from, Body: message });

  const resp = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${basicAuth}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: body.toString(),
  });

  const data = (await resp.json().catch(() => ({}))) as any;
  if (!resp.ok) {
    return { status: 'Failed', error: data?.message || `Twilio HTTP ${resp.status}` };
  }
  return { status: data?.status === 'queued' ? 'Queued' : 'Sent', messageId: data?.sid };
}

async function sendViaBulkSms(
  to: string,
  message: string
): Promise<{ status: 'Sent' | 'Queued' | 'Failed'; messageId?: string; error?: string }> {
  const tokenId = process.env.BULKSMS_TOKEN_ID || '';
  const tokenSecret = process.env.BULKSMS_TOKEN_SECRET || '';
  const from = process.env.BULKSMS_FROM;
  const basicAuth = Buffer.from(`${tokenId}:${tokenSecret}`, 'utf8').toString('base64');

  const payload: Record<string, unknown> = { to, body: message };
  if (from) payload.from = from;

  const resp = await fetch('https://api.bulksms.com/v1/messages', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${basicAuth}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });

  const data = (await resp.json().catch(() => ({}))) as any;
  if (!resp.ok) {
    return { status: 'Failed', error: data?.detail || data?.title || `BulkSMS HTTP ${resp.status}` };
  }
  const msg = Array.isArray(data) ? data[0] : data;
  return { status: 'Sent', messageId: msg?.id ? String(msg.id) : undefined };
}

async function sendViaCustomWebhook(
  to: string,
  message: string,
  senderId: string
): Promise<{ status: 'Sent' | 'Queued' | 'Failed'; messageId?: string; error?: string }> {
  const gatewayUrl = process.env.SMS_GATEWAY_URL || '';
  if (!isSafeExternalHttpsUrl(gatewayUrl)) {
    return { status: 'Failed', error: 'Configured SMS_GATEWAY_URL must be a valid external HTTPS URL.' };
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (process.env.SMS_GATEWAY_API_KEY) {
    headers.Authorization = `Bearer ${process.env.SMS_GATEWAY_API_KEY}`;
  }

  const resp = await fetch(gatewayUrl, {
    method: 'POST',
    headers,
    body: JSON.stringify({ to, message, senderId }),
  });

  const data = (await resp.json().catch(() => ({}))) as any;
  if (!resp.ok) {
    return { status: 'Failed', error: data?.error || data?.message || `Gateway HTTP ${resp.status}` };
  }
  return {
    status: 'Sent',
    messageId: data?.messageId || data?.id ? String(data.messageId || data.id) : undefined,
  };
}

async function dispatchSingleSms(
  target: DispatchTarget,
  config: SmsGatewayConfig
): Promise<DispatchOutcome> {
  const phoneCheck = normalizePhoneToE164(target.to);
  if (!phoneCheck.valid) {
    return {
      to: target.to,
      normalizedTo: phoneCheck.normalized,
      recipientName: target.recipientName,
      studentId: target.studentId,
      status: 'Failed',
      provider: config.provider,
      mode: config.mode,
      error: phoneCheck.error,
    };
  }

  const cleanMessage = (target.message || '').replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '').trim();
  if (!cleanMessage) {
    return {
      to: target.to,
      normalizedTo: phoneCheck.normalized,
      recipientName: target.recipientName,
      studentId: target.studentId,
      status: 'Failed',
      provider: config.provider,
      mode: config.mode,
      error: 'SMS message text cannot be empty.',
    };
  }
  if (cleanMessage.length > 640) {
    return {
      to: target.to,
      normalizedTo: phoneCheck.normalized,
      recipientName: target.recipientName,
      studentId: target.studentId,
      status: 'Failed',
      provider: config.provider,
      mode: config.mode,
      error: 'SMS message exceeds 640-character limit.',
    };
  }

  if (config.provider === 'simulation') {
    return {
      to: target.to,
      normalizedTo: phoneCheck.normalized,
      recipientName: target.recipientName,
      studentId: target.studentId,
      status: 'Sandbox',
      provider: 'simulation',
      mode: 'sandbox',
      providerMessageId: `SIM-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
    };
  }

  try {
    let outcome: { status: 'Sent' | 'Queued' | 'Failed'; messageId?: string; error?: string };
    if (config.provider === 'africastalking') {
      outcome = await sendViaAfricasTalking(phoneCheck.normalized, cleanMessage, config.senderId);
    } else if (config.provider === 'twilio') {
      outcome = await sendViaTwilio(phoneCheck.normalized, cleanMessage);
    } else if (config.provider === 'bulksms') {
      outcome = await sendViaBulkSms(phoneCheck.normalized, cleanMessage);
    } else {
      outcome = await sendViaCustomWebhook(phoneCheck.normalized, cleanMessage, config.senderId);
    }

    return {
      to: target.to,
      normalizedTo: phoneCheck.normalized,
      recipientName: target.recipientName,
      studentId: target.studentId,
      status: outcome.status,
      provider: config.provider,
      mode: config.mode,
      providerMessageId: outcome.messageId,
      error: outcome.error,
    };
  } catch (err) {
    return {
      to: target.to,
      normalizedTo: phoneCheck.normalized,
      recipientName: target.recipientName,
      studentId: target.studentId,
      status: 'Failed',
      provider: config.provider,
      mode: config.mode,
      error: err instanceof Error ? err.message : 'SMS gateway network error.',
    };
  }
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));

  const firestoreDb = getServerFirestore();

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, timestamp: new Date().toISOString() });
  });

  // Non-secret SMS gateway status endpoint
  app.get('/api/sms/status', (_req: Request, res: Response) => {
    const config = resolveSmsGatewayConfig();
    res.json({
      provider: config.provider,
      mode: config.mode,
      liveReady: config.mode === 'live',
      senderId: config.senderId,
      configuredProviders: config.configuredProviders,
      supportedProviders: [
        {
          id: 'africastalking',
          label: "Africa's Talking (Zimbabwe & Africa)",
          requiredEnvVars: ['AFRICASTALKING_USERNAME', 'AFRICASTALKING_API_KEY'],
        },
        {
          id: 'twilio',
          label: 'Twilio Programmable SMS',
          requiredEnvVars: ['TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'TWILIO_FROM_NUMBER'],
        },
        {
          id: 'bulksms',
          label: 'BulkSMS',
          requiredEnvVars: ['BULKSMS_TOKEN_ID', 'BULKSMS_TOKEN_SECRET'],
        },
        {
          id: 'custom_webhook',
          label: 'Custom HTTPS SMS Aggregator',
          requiredEnvVars: ['SMS_GATEWAY_URL', 'SMS_GATEWAY_API_KEY'],
        },
      ],
    });
  });

  // Issue signed staff session token after verifying admin/teacher credentials
  app.post('/api/auth/staff-token', async (req: Request, res: Response) => {
    try {
      const { role, email, password } = (req.body || {}) as {
        role?: string;
        email?: string;
        password?: string;
      };

      const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
      const cleanPassword = typeof password === 'string' ? password.trim() : '';

      if (!cleanEmail || !cleanPassword || (role !== 'admin' && role !== 'teacher')) {
        return res.status(400).json({ success: false, error: 'Valid staff email, password, and role are required.' });
      }

      let staffPayload: StaffTokenPayload | null = null;

      if (role === 'admin') {
        const expectedPasscode = (process.env.ADMIN_PASSCODE || 'password123').trim();
        if (
          cleanEmail === 'admin@dadaya.ac.zw' &&
          timingSafeStringEqual(cleanPassword, expectedPasscode)
        ) {
          staffPayload = {
            id: 'admin-001',
            role: 'admin',
            email: 'admin@dadaya.ac.zw',
            displayName: 'School Administrator',
            exp: Date.now() + TOKEN_TTL_MS,
          };
        }
      } else if (role === 'teacher') {
        interface MatchedTeacherRecord {
          id: string;
          title: string;
          email: string;
          password?: string;
          status?: string;
        }
        let matchedTeacher: MatchedTeacherRecord | null = null;

        if (firestoreDb) {
          try {
            const snap = await getDocs(collection(firestoreDb, 'teachers'));
            for (const docSnap of snap.docs) {
              const t = docSnap.data() as any;
              if (t && typeof t.email === 'string' && t.email.trim().toLowerCase() === cleanEmail) {
                matchedTeacher = {
                  id: String(t.id || docSnap.id),
                  title: String(t.title || `${t.name || ''} ${t.surname || ''}`.trim() || 'Teacher'),
                  email: t.email.trim().toLowerCase(),
                  password: typeof t.password === 'string' ? t.password : undefined,
                  status: t.status,
                };
                break;
              }
            }
          } catch (err) {
            console.warn('Teacher credential lookup fallback notice:', err instanceof Error ? err.message : err);
          }
        }

        if (matchedTeacher) {
          const expectedTeacherPass = (matchedTeacher.password || '').trim();
          const isValidPass =
            expectedTeacherPass.length > 0 && timingSafeStringEqual(cleanPassword, expectedTeacherPass);
          if (isValidPass && matchedTeacher.status !== 'On Leave') {
            staffPayload = {
              id: matchedTeacher.id,
              role: 'teacher',
              email: matchedTeacher.email,
              displayName: matchedTeacher.title,
              exp: Date.now() + TOKEN_TTL_MS,
            };
          }
        } else if (
          cleanEmail === 'gunda@gmail.com' &&
          timingSafeStringEqual(cleanPassword, 'gunda')
        ) {
          staffPayload = {
            id: 'tch-gunda',
            role: 'teacher',
            email: 'gunda@gmail.com',
            displayName: 'Mr. Gunda',
            exp: Date.now() + TOKEN_TTL_MS,
          };
        }
      }

      if (!staffPayload) {
        return res.status(401).json({ success: false, error: 'Invalid staff credentials.' });
      }

      const token = signStaffToken(staffPayload);
      res.cookie(SESSION_COOKIE_NAME, token, {
        httpOnly: true,
        secure: true,
        sameSite: 'none',
        partitioned: true,
        path: '/',
        maxAge: TOKEN_TTL_MS,
      });

      return res.json({
        success: true,
        token,
        expiresAt: staffPayload.exp,
        user: {
          id: staffPayload.id,
          role: staffPayload.role,
          email: staffPayload.email,
          displayName: staffPayload.displayName,
        },
      });
    } catch (err) {
      return res.status(500).json({
        success: false,
        error: err instanceof Error ? err.message : 'Could not create staff session.',
      });
    }
  });

  app.post('/api/auth/logout', (_req: Request, res: Response) => {
    res.clearCookie(SESSION_COOKIE_NAME, {
      httpOnly: true,
      secure: true,
      sameSite: 'none',
      partitioned: true,
      path: '/',
    });
    res.json({ success: true });
  });

  // Protected SMS batch dispatch route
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

      const config = resolveSmsGatewayConfig();
      const targets: DispatchTarget[] = body.recipients.map((item: any) => ({
        to: typeof item?.to === 'string' ? item.to : '',
        message: typeof item?.message === 'string' ? item.message : '',
        recipientName: typeof item?.recipientName === 'string' ? item.recipientName.slice(0, 120) : undefined,
        studentId: typeof item?.studentId === 'string' ? item.studentId.slice(0, 32) : undefined,
      }));

      // Send in small concurrent chunks so provider rate limits aren't exceeded
      const results: DispatchOutcome[] = [];
      const CHUNK_SIZE = 10;
      for (let i = 0; i < targets.length; i += CHUNK_SIZE) {
        const chunk = targets.slice(i, i + CHUNK_SIZE);
        const chunkResults = await Promise.all(
          chunk.map((target) => dispatchSingleSms(target, config))
        );
        results.push(...chunkResults);
      }

      const sentCount = results.filter((r) => r.status !== 'Failed').length;
      const failedCount = results.length - sentCount;

      return res.json({
        success: sentCount > 0,
        provider: config.provider,
        mode: config.mode,
        senderId: config.senderId,
        sentCount,
        failedCount,
        results,
      });
    } catch (err) {
      return res.status(500).json({
        success: false,
        error: err instanceof Error ? err.message : 'Failed to dispatch SMS batch.',
      });
    }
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
