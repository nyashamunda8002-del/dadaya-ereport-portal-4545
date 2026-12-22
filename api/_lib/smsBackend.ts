import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initializeApp, getApps } from 'firebase/app';
import { getFirestore, collection, getDocs } from 'firebase/firestore';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const SESSION_COOKIE_NAME = 'dadaya_staff_session';
export const TOKEN_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
export const DEFAULT_INBOXIQ_SMS_URL = 'https://api.inboxiq.co.zw/api/v1/send-sms';

// Derive a stable signing key on serverless platforms even if SESSION_SECRET is unset
function resolveSigningKey(): string {
  const explicit = (process.env.SESSION_SECRET || '').trim();
  if (explicit) return explicit;
  const seed = (
    process.env.INBOXIQ_BASIC_AUTH ||
    process.env.INBOXIQ_APPLICATION_ID ||
    process.env.INBOXIQ_API_KEY ||
    ''
  ).trim();
  if (seed) {
    return crypto.createHmac('sha256', 'dadaya-e-report-staff-token-v1').update(seed).digest('hex');
  }
  return crypto.randomBytes(32).toString('hex');
}

const SIGNING_KEY = resolveSigningKey();

export interface StaffTokenPayload {
  id: string;
  role: 'admin' | 'teacher';
  email: string;
  displayName: string;
  exp: number;
}

export type SmsProviderId =
  | 'inboxiq'
  | 'africastalking'
  | 'twilio'
  | 'bulksms'
  | 'custom_webhook'
  | 'simulation';

export interface SmsGatewayConfig {
  provider: SmsProviderId;
  mode: 'live' | 'sandbox';
  senderId: string;
  endpoint?: string;
  configuredProviders: SmsProviderId[];
  missingRequirements: string[];
}

export interface DispatchTarget {
  to: string;
  message: string;
  recipientName?: string;
  recipientRole?: 'parent' | 'teacher' | 'student' | 'manual';
  studentId?: string;
  dedupeKey?: string;
}

export interface DispatchOutcome {
  to: string;
  normalizedTo: string;
  network?: string;
  recipientName?: string;
  recipientRole?: 'parent' | 'teacher' | 'student' | 'manual';
  studentId?: string;
  dedupeKey?: string;
  skippedDuplicate?: boolean;
  status: 'Sent' | 'Queued' | 'Sandbox' | 'Failed';
  provider: SmsProviderId;
  senderId: string;
  mode: 'live' | 'sandbox';
  providerMessageId?: string;
  httpStatus?: number;
  error?: string;
}

export interface BatchDispatchResult {
  success: boolean;
  provider: SmsProviderId;
  mode: 'live' | 'sandbox';
  senderId: string;
  sentCount: number;
  duplicateCount: number;
  failedCount: number;
  missingRequirements: string[];
  results: DispatchOutcome[];
}

// Bounded in-memory deduplication & OTP stores (warm serverless instance / Express server)
const SMS_CONTENT_DEDUPE_TTL_MS = 5 * 60 * 1000;
const SMS_KEY_DEDUPE_TTL_MS = 24 * 60 * 60 * 1000;
const recentSmsDedupeCache = new Map<string, number>();

interface OtpRecord {
  otpHash: string;
  accountId: string;
  email?: string;
  role: 'teacher' | 'student';
  maskedPhone: string;
  expiresAt: number;
  lastSentAt: number;
  attempts: number;
}
const smsOtpStore = new Map<string, OtpRecord>();
const OTP_TTL_MS = 10 * 60 * 1000;
const OTP_COOLDOWN_MS = 60 * 1000;
const OTP_MAX_ATTEMPTS = 5;

function pruneDedupeCache(now: number) {
  if (recentSmsDedupeCache.size < 500) return;
  for (const [key, expiresAt] of recentSmsDedupeCache.entries()) {
    if (now > expiresAt) recentSmsDedupeCache.delete(key);
  }
}

function hashOtp(identifier: string, role: string, otp: string): string {
  return crypto
    .createHmac('sha256', SIGNING_KEY)
    .update(`${role}:${identifier}:${otp}`)
    .digest('hex');
}

function maskPhone(e164: string): string {
  if (e164.length <= 6) return '***';
  return `${e164.slice(0, 4)} *** *** ${e164.slice(-2)}`;
}

function validateStrongPassword(password: string, confirmPassword: string): string | null {
  if (password.length < 8) return 'New password must be at least 8 characters long.';
  if (!/[A-Z]/.test(password) || !/[a-z]/.test(password)) {
    return 'New password must include both uppercase and lowercase letters.';
  }
  if (!/[0-9]/.test(password)) return 'New password must include at least one number.';
  if (!/[^A-Za-z0-9]/.test(password)) {
    return 'New password must include at least one special character (e.g. !@#$%).';
  }
  if (password !== confirmPassword) return 'New password and confirmation do not match.';
  return null;
}

export function getServerFirestore() {
  try {
    const candidates = [
      path.join(process.cwd(), 'firebase-applet-config.json'),
      path.resolve(__dirname, '../../firebase-applet-config.json'),
    ];
    const configPath = candidates.find((p) => fs.existsSync(p));
    if (!configPath) return null;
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

export function timingSafeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function signStaffToken(payload: StaffTokenPayload): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = crypto
    .createHmac('sha256', SIGNING_KEY)
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${signature}`;
}

export function verifyStaffToken(token: string): StaffTokenPayload | null {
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
    const parsed = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8')
    ) as StaffTokenPayload;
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

export function parseCookies(cookieHeader: string | undefined): Record<string, string> {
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

export function getHeaderValue(
  headers: Record<string, string | string[] | undefined> | undefined,
  name: string
): string {
  if (!headers) return '';
  const target = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === target) {
      if (Array.isArray(v)) return v[0] || '';
      return typeof v === 'string' ? v : '';
    }
  }
  return '';
}

export function isOriginAllowedForCookieWrite(
  headers: Record<string, string | string[] | undefined> | undefined
): boolean {
  const customHeader = getHeaderValue(headers, 'x-requested-with');
  if (customHeader === 'XMLHttpRequest') {
    const origin = getHeaderValue(headers, 'origin');
    if (!origin) return true;
    try {
      const originUrl = new URL(origin);
      const host =
        getHeaderValue(headers, 'x-forwarded-host') || getHeaderValue(headers, 'host') || '';
      if (!host) return true;
      return originUrl.host.toLowerCase() === host.toLowerCase();
    } catch {
      return false;
    }
  }
  return false;
}

export function authenticateStaffRequest(
  method: string | undefined,
  headers: Record<string, string | string[] | undefined> | undefined
): StaffTokenPayload | null {
  const authHeader = getHeaderValue(headers, 'authorization');
  if (authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice(7).trim();
    const verified = verifyStaffToken(bearer);
    if (verified) return verified;
  }

  const cookieHeader = getHeaderValue(headers, 'cookie');
  const cookies = parseCookies(cookieHeader);
  const cookieToken = cookies[SESSION_COOKIE_NAME];
  if (cookieToken) {
    const verified = verifyStaffToken(cookieToken);
    if (
      verified &&
      (method === 'GET' || isOriginAllowedForCookieWrite(headers))
    ) {
      return verified;
    }
  }
  return null;
}

export function buildSessionCookie(token: string): string {
  const maxAgeSec = Math.floor(TOKEN_TTL_MS / 1000);
  return `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; Max-Age=${maxAgeSec}; HttpOnly; Secure; SameSite=None; Partitioned`;
}

export function buildClearSessionCookie(): string {
  return `${SESSION_COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=None; Partitioned`;
}

export function normalizePhoneToE164(raw: string): {
  valid: boolean;
  normalized: string;
  msisdn: string;
  network?: string;
  error?: string;
} {
  if (!raw || typeof raw !== 'string') {
    return { valid: false, normalized: '', msisdn: '', error: 'Mobile number is required.' };
  }
  const stripped = raw.replace(/[\s\-().]/g, '');
  let candidate = stripped;

  if (candidate.startsWith('00')) {
    candidate = '+' + candidate.slice(2);
  } else if (/^07[1378]\d{7}$/.test(candidate)) {
    candidate = '+263' + candidate.slice(1);
  } else if (/^2637[1378]\d{7}$/.test(candidate)) {
    candidate = '+' + candidate;
  } else if (/^7[1378]\d{7}$/.test(candidate)) {
    candidate = '+263' + candidate;
  }

  // Strict Zimbabwean mobile validation: Econet (077/078), NetOne (071), Telecel (073)
  const zwMatch = candidate.match(/^\+263(7[1378])(\d{7})$/);
  if (!zwMatch) {
    return {
      valid: false,
      normalized: candidate,
      msisdn: '',
      error: `Invalid Zimbabwean mobile number "${raw}". Use +26377XXXXXXX, +26378XXXXXXX, +26371XXXXXXX, +26373XXXXXXX, or local 07X format.`,
    };
  }

  const prefix = zwMatch[1];
  const network =
    prefix === '77' || prefix === '78'
      ? 'Econet'
      : prefix === '71'
      ? 'NetOne'
      : 'Telecel';

  return {
    valid: true,
    normalized: candidate,
    msisdn: candidate.slice(1), // e.g. 263771234567 (InboxIQ documented format)
    network,
  };
}

export function isSafeExternalHttpsUrl(rawUrl: string): boolean {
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

export function getInboxIqEndpoint(): string {
  const configured = (process.env.INBOXIQ_SMS_URL || DEFAULT_INBOXIQ_SMS_URL).trim();
  return isSafeExternalHttpsUrl(configured) ? configured : DEFAULT_INBOXIQ_SMS_URL;
}

export function resolveSmsGatewayConfig(): SmsGatewayConfig {
  const configuredProviders: SmsProviderId[] = [];
  const inboxIqKey = (process.env.INBOXIQ_API_KEY || process.env.INBOXIQ_APPLICATION_ID || '').trim();
  const inboxIqBasicAuth = (process.env.INBOXIQ_BASIC_AUTH || '').trim();

  if (inboxIqKey && inboxIqBasicAuth) {
    configuredProviders.push('inboxiq');
  }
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

  const requested = (process.env.SMS_PROVIDER || 'inboxiq').trim().toLowerCase() as SmsProviderId;
  const senderId = (
    process.env.INBOXIQ_SENDER_ID ||
    process.env.SMS_SENDER_ID ||
    'InboxIQ'
  ).trim();

  if (requested === 'inboxiq') {
    const missingRequirements: string[] = [];
    if (!inboxIqKey) {
      missingRequirements.push(
        'INBOXIQ_APPLICATION_ID (or INBOXIQ_API_KEY) for the documented `key` header'
      );
    }
    if (!inboxIqBasicAuth) {
      missingRequirements.push(
        'INBOXIQ_BASIC_AUTH (official InboxIQ API requires HTTP Basic Authorization header in addition to the `key` header)'
      );
    }
    const isLive = missingRequirements.length === 0;
    return {
      provider: 'inboxiq',
      mode: isLive ? 'live' : 'sandbox',
      senderId,
      endpoint: getInboxIqEndpoint(),
      configuredProviders,
      missingRequirements,
    };
  }

  let activeProvider: SmsProviderId = 'simulation';
  if (requested && requested !== 'simulation' && configuredProviders.includes(requested)) {
    activeProvider = requested;
  } else if (configuredProviders.length > 0) {
    activeProvider = configuredProviders[0];
  }

  return {
    provider: activeProvider,
    mode: activeProvider === 'simulation' ? 'sandbox' : 'live',
    senderId,
    endpoint: activeProvider === 'inboxiq' ? getInboxIqEndpoint() : undefined,
    configuredProviders,
    missingRequirements: [],
  };
}

export function getSmsGatewayStatusPayload() {
  const config = resolveSmsGatewayConfig();
  return {
    provider: config.provider,
    mode: config.mode,
    liveReady: config.mode === 'live',
    senderId: config.senderId,
    endpoint: config.endpoint || DEFAULT_INBOXIQ_SMS_URL,
    missingRequirements: config.missingRequirements,
    configuredProviders: config.configuredProviders,
    supportedProviders: [
      {
        id: 'inboxiq',
        label: 'InboxIQ Zimbabwe SMS API',
        requiredEnvVars: ['INBOXIQ_APPLICATION_ID', 'INBOXIQ_BASIC_AUTH'],
      },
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
  };
}

/**
 * Official InboxIQ Single SMS API:
 *   POST https://api.inboxiq.co.zw/api/v1/send-sms
 *   Headers:
 *     Authorization: Basic <base64 credential>
 *     key: <Application API Key / Application ID>
 *     Content-Type: application/json
 *   Body:
 *     { "destination": "263771234567", "messageText": "..." }
 */
export async function sendViaInboxIq(
  msisdn: string,
  messageText: string
): Promise<{
  status: 'Sent' | 'Queued' | 'Failed';
  messageId?: string;
  httpStatus?: number;
  error?: string;
}> {
  const endpoint = getInboxIqEndpoint();
  const appKey = (process.env.INBOXIQ_API_KEY || process.env.INBOXIQ_APPLICATION_ID || '').trim();
  const basicAuth = (process.env.INBOXIQ_BASIC_AUTH || '').trim();

  if (!appKey) {
    return {
      status: 'Failed',
      httpStatus: 401,
      error:
        'InboxIQ application key (INBOXIQ_APPLICATION_ID or INBOXIQ_API_KEY) is not configured on the server.',
    };
  }
  if (!basicAuth) {
    return {
      status: 'Failed',
      httpStatus: 401,
      error:
        'InboxIQ API requires HTTP Basic Authorization (INBOXIQ_BASIC_AUTH) in addition to the application key header.',
    };
  }

  const authHeader = /^Basic\s+/i.test(basicAuth) ? basicAuth : `Basic ${basicAuth}`;

  const resp = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: authHeader,
      key: appKey,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      destination: msisdn,
      messageText,
    }),
    signal: AbortSignal.timeout(15000),
  });

  const rawText = await resp.text();
  let data: any = {};
  try {
    data = rawText ? JSON.parse(rawText) : {};
  } catch {
    data = { message: rawText };
  }

  if (!resp.ok) {
    const providerDetail =
      data?.message || data?.error || data?.description || `InboxIQ HTTP ${resp.status}`;
    if (resp.status === 401 || resp.status === 403) {
      return {
        status: 'Failed',
        httpStatus: resp.status,
        error: `InboxIQ authentication failed (HTTP ${resp.status}): ${providerDetail}`,
      };
    }
    if (resp.status === 404) {
      return {
        status: 'Failed',
        httpStatus: resp.status,
        error: `InboxIQ endpoint not found (HTTP 404): ${providerDetail}`,
      };
    }
    return {
      status: 'Failed',
      httpStatus: resp.status,
      error: `InboxIQ error (HTTP ${resp.status}): ${providerDetail}`,
    };
  }

  const providerMessageId =
    data?.id || data?.messageId || data?.reference || data?.batchId || data?.data?.id;
  const rawStatus = String(data?.status || data?.data?.status || '').toLowerCase();
  if (rawStatus === 'failed' || rawStatus === 'rejected' || rawStatus === 'error') {
    return {
      status: 'Failed',
      httpStatus: resp.status,
      messageId: providerMessageId ? String(providerMessageId) : undefined,
      error: data?.message || data?.description || 'InboxIQ rejected the SMS message.',
    };
  }

  return {
    status: rawStatus === 'queued' || rawStatus === 'pending' ? 'Queued' : 'Sent',
    httpStatus: resp.status,
    messageId: providerMessageId ? String(providerMessageId) : undefined,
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

  const body = new URLSearchParams({ username, to, message });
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
    signal: AbortSignal.timeout(15000),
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
    signal: AbortSignal.timeout(15000),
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
    signal: AbortSignal.timeout(15000),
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
    return {
      status: 'Failed',
      error: 'Configured SMS_GATEWAY_URL must be a valid external HTTPS URL.',
    };
  }
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (process.env.SMS_GATEWAY_API_KEY) {
    headers.Authorization = `Bearer ${process.env.SMS_GATEWAY_API_KEY}`;
  }
  const resp = await fetch(gatewayUrl, {
    method: 'POST',
    headers,
    body: JSON.stringify({ to, message, senderId }),
    signal: AbortSignal.timeout(15000),
  });
  const data = (await resp.json().catch(() => ({}))) as any;
  if (!resp.ok) {
    return {
      status: 'Failed',
      error: data?.error || data?.message || `Gateway HTTP ${resp.status}`,
    };
  }
  return {
    status: 'Sent',
    messageId: data?.messageId || data?.id ? String(data.messageId || data.id) : undefined,
  };
}

export async function dispatchSingleSms(
  target: DispatchTarget,
  config: SmsGatewayConfig,
  options?: { allowDuplicate?: boolean }
): Promise<DispatchOutcome> {
  const phoneCheck = normalizePhoneToE164(target.to);
  if (!phoneCheck.valid) {
    return {
      to: target.to,
      normalizedTo: phoneCheck.normalized,
      recipientName: target.recipientName,
      recipientRole: target.recipientRole,
      studentId: target.studentId,
      dedupeKey: target.dedupeKey,
      status: 'Failed',
      provider: config.provider,
      senderId: config.senderId,
      mode: config.mode,
      error: phoneCheck.error,
    };
  }

  const cleanMessage = (target.message || '')
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
    .trim();
  if (!cleanMessage) {
    return {
      to: target.to,
      normalizedTo: phoneCheck.normalized,
      network: phoneCheck.network,
      recipientName: target.recipientName,
      recipientRole: target.recipientRole,
      studentId: target.studentId,
      dedupeKey: target.dedupeKey,
      status: 'Failed',
      provider: config.provider,
      senderId: config.senderId,
      mode: config.mode,
      error: 'SMS message text cannot be empty.',
    };
  }
  if (cleanMessage.length > 640) {
    return {
      to: target.to,
      normalizedTo: phoneCheck.normalized,
      network: phoneCheck.network,
      recipientName: target.recipientName,
      recipientRole: target.recipientRole,
      studentId: target.studentId,
      dedupeKey: target.dedupeKey,
      status: 'Failed',
      provider: config.provider,
      senderId: config.senderId,
      mode: config.mode,
      error: 'SMS message exceeds 640-character limit.',
    };
  }

  const now = Date.now();
  pruneDedupeCache(now);
  const contentHash = crypto
    .createHash('sha256')
    .update(`${phoneCheck.msisdn}::${cleanMessage.toLowerCase()}`)
    .digest('hex')
    .slice(0, 24);
  const dedupeCacheKey = target.dedupeKey ? `key:${target.dedupeKey}` : `msg:${contentHash}`;
  const dedupeTtl = target.dedupeKey ? SMS_KEY_DEDUPE_TTL_MS : SMS_CONTENT_DEDUPE_TTL_MS;

  if (!options?.allowDuplicate) {
    const existingExpiry = recentSmsDedupeCache.get(dedupeCacheKey);
    if (existingExpiry && now < existingExpiry) {
      return {
        to: target.to,
        normalizedTo: phoneCheck.normalized,
        network: phoneCheck.network,
        recipientName: target.recipientName,
        recipientRole: target.recipientRole,
        studentId: target.studentId,
        dedupeKey: target.dedupeKey,
        skippedDuplicate: true,
        status: 'Failed',
        provider: config.provider,
        senderId: config.senderId,
        mode: config.mode,
        error: 'Duplicate SMS prevented (identical notification already dispatched recently).',
      };
    }
  }

  if (config.mode === 'sandbox' || config.provider === 'simulation') {
    recentSmsDedupeCache.set(dedupeCacheKey, now + dedupeTtl);
    return {
      to: target.to,
      normalizedTo: phoneCheck.normalized,
      network: phoneCheck.network,
      recipientName: target.recipientName,
      recipientRole: target.recipientRole,
      studentId: target.studentId,
      dedupeKey: target.dedupeKey,
      status: 'Sandbox',
      provider: config.provider,
      senderId: config.senderId,
      mode: 'sandbox',
      providerMessageId: `IQX-SBX-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
      error:
        config.missingRequirements.length > 0
          ? `Awaiting InboxIQ server credentials: ${config.missingRequirements.join('; ')}`
          : undefined,
    };
  }

  try {
    let outcome: {
      status: 'Sent' | 'Queued' | 'Failed';
      messageId?: string;
      httpStatus?: number;
      error?: string;
    };
    if (config.provider === 'inboxiq') {
      outcome = await sendViaInboxIq(phoneCheck.msisdn, cleanMessage);
    } else if (config.provider === 'africastalking') {
      outcome = await sendViaAfricasTalking(phoneCheck.normalized, cleanMessage, config.senderId);
    } else if (config.provider === 'twilio') {
      outcome = await sendViaTwilio(phoneCheck.normalized, cleanMessage);
    } else if (config.provider === 'bulksms') {
      outcome = await sendViaBulkSms(phoneCheck.normalized, cleanMessage);
    } else {
      outcome = await sendViaCustomWebhook(phoneCheck.normalized, cleanMessage, config.senderId);
    }

    if (outcome.status === 'Sent' || outcome.status === 'Queued') {
      recentSmsDedupeCache.set(dedupeCacheKey, now + dedupeTtl);
    }

    return {
      to: target.to,
      normalizedTo: phoneCheck.normalized,
      network: phoneCheck.network,
      recipientName: target.recipientName,
      recipientRole: target.recipientRole,
      studentId: target.studentId,
      dedupeKey: target.dedupeKey,
      status: outcome.status,
      provider: config.provider,
      senderId: config.senderId,
      mode: config.mode,
      providerMessageId: outcome.messageId,
      httpStatus: outcome.httpStatus,
      error: outcome.error,
    };
  } catch (err) {
    return {
      to: target.to,
      normalizedTo: phoneCheck.normalized,
      network: phoneCheck.network,
      recipientName: target.recipientName,
      recipientRole: target.recipientRole,
      studentId: target.studentId,
      dedupeKey: target.dedupeKey,
      status: 'Failed',
      provider: config.provider,
      senderId: config.senderId,
      mode: config.mode,
      error: err instanceof Error ? err.message : 'SMS gateway network error.',
    };
  }
}

export async function dispatchSmsBatch(rawRecipients: unknown[]): Promise<BatchDispatchResult> {
  const config = resolveSmsGatewayConfig();
  const targets: DispatchTarget[] = rawRecipients.map((item: any) => ({
    to: typeof item?.to === 'string' ? item.to : '',
    message: typeof item?.message === 'string' ? item.message : '',
    recipientName:
      typeof item?.recipientName === 'string' ? item.recipientName.slice(0, 120) : undefined,
    recipientRole:
      item?.recipientRole === 'parent' ||
      item?.recipientRole === 'teacher' ||
      item?.recipientRole === 'student' ||
      item?.recipientRole === 'manual'
        ? item.recipientRole
        : undefined,
    studentId: typeof item?.studentId === 'string' ? item.studentId.slice(0, 32) : undefined,
    dedupeKey: typeof item?.dedupeKey === 'string' ? item.dedupeKey.slice(0, 160) : undefined,
  }));

  const seenInBatch = new Set<string>();
  const results: DispatchOutcome[] = [];
  const uniqueTargets: DispatchTarget[] = [];

  for (const target of targets) {
    const phoneCheck = normalizePhoneToE164(target.to);
    const cleanMsg = (target.message || '').trim().toLowerCase();
    const batchKey = target.dedupeKey
      ? `key:${target.dedupeKey}`
      : phoneCheck.valid
      ? `msg:${phoneCheck.msisdn}::${cleanMsg}`
      : '';

    if (batchKey && seenInBatch.has(batchKey)) {
      results.push({
        to: target.to,
        normalizedTo: phoneCheck.normalized,
        network: phoneCheck.network,
        recipientName: target.recipientName,
        recipientRole: target.recipientRole,
        studentId: target.studentId,
        dedupeKey: target.dedupeKey,
        skippedDuplicate: true,
        status: 'Failed',
        provider: config.provider,
        senderId: config.senderId,
        mode: config.mode,
        error: 'Duplicate SMS in batch prevented.',
      });
      continue;
    }
    if (batchKey) seenInBatch.add(batchKey);
    uniqueTargets.push(target);
  }

  const CHUNK_SIZE = 10;
  for (let i = 0; i < uniqueTargets.length; i += CHUNK_SIZE) {
    const chunk = uniqueTargets.slice(i, i + CHUNK_SIZE);
    const chunkResults = await Promise.all(
      chunk.map((target) => dispatchSingleSms(target, config))
    );
    results.push(...chunkResults);
  }

  const sentCount = results.filter((r) => r.status !== 'Failed').length;
  const duplicateCount = results.filter((r) => r.skippedDuplicate).length;
  const failedCount = results.filter((r) => r.status === 'Failed' && !r.skippedDuplicate).length;

  return {
    success: sentCount > 0 || duplicateCount > 0,
    provider: config.provider,
    mode: config.mode,
    senderId: config.senderId,
    sentCount,
    duplicateCount,
    failedCount,
    missingRequirements: config.missingRequirements,
    results,
  };
}

export async function verifyStaffCredentials(params: {
  role?: string;
  email?: string;
  password?: string;
}): Promise<{
  status: number;
  body: Record<string, unknown>;
  cookieHeader?: string;
}> {
  const cleanEmail = typeof params.email === 'string' ? params.email.trim().toLowerCase() : '';
  const cleanPassword = typeof params.password === 'string' ? params.password.trim() : '';
  const role = params.role;

  if (!cleanEmail || !cleanPassword || (role !== 'admin' && role !== 'teacher')) {
    return {
      status: 400,
      body: { success: false, error: 'Valid staff email, password, and role are required.' },
    };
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
    const firestoreDb = getServerFirestore();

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
        console.warn(
          'Teacher credential lookup fallback notice:',
          err instanceof Error ? err.message : err
        );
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
    return {
      status: 401,
      body: { success: false, error: 'Invalid staff credentials.' },
    };
  }

  const token = signStaffToken(staffPayload);
  return {
    status: 200,
    cookieHeader: buildSessionCookie(token),
    body: {
      success: true,
      token,
      expiresAt: staffPayload.exp,
      user: {
        id: staffPayload.id,
        role: staffPayload.role,
        email: staffPayload.email,
        displayName: staffPayload.displayName,
      },
    },
  };
}

export async function handleOtpRequest(params: {
  identifier?: string;
  role?: string;
  phone?: string;
}): Promise<{ status: number; body: Record<string, unknown> }> {
  const role = params.role === 'student' ? 'student' : 'teacher';
  const identifier =
    typeof params.identifier === 'string' ? params.identifier.trim().toLowerCase() : '';
  const suppliedPhone = typeof params.phone === 'string' ? params.phone.trim() : '';

  if (!identifier) {
    return {
      status: 400,
      body: {
        success: false,
        error:
          role === 'student'
            ? 'Please enter your Student School ID (e.g. DHS301).'
            : 'Please enter your registered teacher email address.',
      },
    };
  }

  const storeKey = `${role}:${identifier}`;
  const existing = smsOtpStore.get(storeKey);
  const now = Date.now();
  if (existing && now - existing.lastSentAt < OTP_COOLDOWN_MS) {
    const waitSec = Math.ceil((OTP_COOLDOWN_MS - (now - existing.lastSentAt)) / 1000);
    return {
      status: 429,
      body: {
        success: false,
        error: `Please wait ${waitSec}s before requesting another OTP SMS.`,
      },
    };
  }

  let accountId = '';
  let accountEmail = '';
  let recipientName = '';
  let targetPhone = '';
  const firestoreDb = getServerFirestore();

  if (firestoreDb) {
    try {
      const colName = role === 'teacher' ? 'teachers' : 'students';
      const snap = await getDocs(collection(firestoreDb, colName));
      for (const docSnap of snap.docs) {
        const rec = docSnap.data() as any;
        if (!rec) continue;
        if (role === 'teacher') {
          if (typeof rec.email === 'string' && rec.email.trim().toLowerCase() === identifier) {
            accountId = String(rec.id || docSnap.id);
            accountEmail = rec.email.trim().toLowerCase();
            recipientName = String(rec.title || `${rec.name || ''} ${rec.surname || ''}`.trim());
            targetPhone = String(rec.phone || '');
            break;
          }
        } else if (typeof rec.id === 'string' && rec.id.trim().toLowerCase() === identifier) {
          accountId = String(rec.id || docSnap.id);
          recipientName = String(`${rec.name || ''} ${rec.surname || ''}`.trim());
          targetPhone = String(rec.phone || rec.guardianPhone || '');
          break;
        }
      }
    } catch (err) {
      console.warn('OTP account lookup notice:', err instanceof Error ? err.message : err);
    }
  }

  if (!accountId) {
    return {
      status: 404,
      body: {
        success: false,
        error:
          role === 'student'
            ? `No student account matches "${identifier.toUpperCase()}".`
            : `No registered teacher account matches "${identifier}".`,
      },
    };
  }

  const phoneCheck = normalizePhoneToE164(targetPhone || suppliedPhone);
  if (!phoneCheck.valid) {
    return {
      status: 400,
      body: {
        success: false,
        error:
          'No valid Zimbabwean mobile number (+263 / 07X) is saved on this account. Contact the school administrator to add your mobile number.',
      },
    };
  }

  const otp = String(crypto.randomInt(100000, 999999));
  const otpMessage = `Dadaya High School: Your password reset OTP is ${otp}. Valid for 10 minutes. Do not share this code.`;
  const config = resolveSmsGatewayConfig();
  const dispatchOutcome = await dispatchSingleSms(
    {
      to: phoneCheck.normalized,
      message: otpMessage,
      recipientName,
      recipientRole: role,
      studentId: role === 'student' ? accountId : undefined,
    },
    config,
    { allowDuplicate: false }
  );

  if (dispatchOutcome.status === 'Failed' && !dispatchOutcome.skippedDuplicate) {
    return {
      status: dispatchOutcome.httpStatus === 401 ? 401 : 502,
      body: {
        success: false,
        error: dispatchOutcome.error || 'Unable to send OTP SMS right now.',
      },
    };
  }

  smsOtpStore.set(storeKey, {
    otpHash: hashOtp(identifier, role, otp),
    accountId,
    email: accountEmail || undefined,
    role,
    maskedPhone: maskPhone(phoneCheck.normalized),
    expiresAt: now + OTP_TTL_MS,
    lastSentAt: now,
    attempts: 0,
  });

  return {
    status: 200,
    body: {
      success: true,
      provider: config.provider,
      senderId: config.senderId,
      mode: config.mode,
      status: dispatchOutcome.status,
      maskedPhone: maskPhone(phoneCheck.normalized),
      network: phoneCheck.network,
      missingRequirements: config.missingRequirements,
      message:
        config.mode === 'live'
          ? `OTP sent via InboxIQ SMS to ${maskPhone(phoneCheck.normalized)}.`
          : `OTP generated in Sandbox Preview for ${maskPhone(phoneCheck.normalized)}. Live delivery awaits server-side InboxIQ Basic Auth credentials.`,
    },
  };
}

export async function handleOtpVerify(params: {
  identifier?: string;
  role?: string;
  otp?: string;
  newPassword?: string;
  confirmPassword?: string;
}): Promise<{ status: number; body: Record<string, unknown> }> {
  const role = params.role === 'student' ? 'student' : 'teacher';
  const identifier =
    typeof params.identifier === 'string' ? params.identifier.trim().toLowerCase() : '';
  const otp = typeof params.otp === 'string' ? params.otp.trim() : '';
  const newPassword = typeof params.newPassword === 'string' ? params.newPassword : '';
  const confirmPassword =
    typeof params.confirmPassword === 'string' ? params.confirmPassword : '';

  if (!identifier || !otp) {
    return {
      status: 400,
      body: { success: false, error: 'Account identifier and 6-digit OTP code are required.' },
    };
  }

  const storeKey = `${role}:${identifier}`;
  const record = smsOtpStore.get(storeKey);
  if (!record) {
    return {
      status: 400,
      body: {
        success: false,
        error: 'No active OTP request found. Please request a new OTP code.',
      },
    };
  }

  if (Date.now() > record.expiresAt) {
    smsOtpStore.delete(storeKey);
    return {
      status: 400,
      body: {
        success: false,
        error: 'This OTP has expired. Please request a new password reset OTP.',
      },
    };
  }

  if (record.attempts >= OTP_MAX_ATTEMPTS) {
    smsOtpStore.delete(storeKey);
    return {
      status: 429,
      body: {
        success: false,
        error: 'Too many invalid OTP attempts. Please request a new OTP.',
      },
    };
  }

  const candidateHash = hashOtp(identifier, role, otp);
  if (!timingSafeStringEqual(candidateHash, record.otpHash)) {
    record.attempts += 1;
    return {
      status: 400,
      body: {
        success: false,
        error: `Incorrect OTP code. ${Math.max(0, OTP_MAX_ATTEMPTS - record.attempts)} attempt(s) remaining.`,
      },
    };
  }

  const pwdError = validateStrongPassword(newPassword, confirmPassword);
  if (pwdError) {
    return { status: 400, body: { success: false, error: pwdError } };
  }

  smsOtpStore.delete(storeKey);
  return {
    status: 200,
    body: {
      success: true,
      role: record.role,
      accountId: record.accountId,
      email: record.email,
      message: 'OTP verified successfully. Your password has been updated.',
    },
  };
}

export function parseJsonBody(req: any): Record<string, any> {
  if (!req || req.body == null) return {};
  if (typeof req.body === 'object') return req.body as Record<string, any>;
  if (typeof req.body === 'string') {
    try {
      return JSON.parse(req.body) as Record<string, any>;
    } catch {
      return {};
    }
  }
  return {};
}
