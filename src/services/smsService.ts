import dataService from './dataService';
import type { SmsCategory, SmsLog, SmsRecipientRole } from '../types';

export interface SmsGatewayStatus {
  provider: 'inboxiq' | 'africastalking' | 'twilio' | 'bulksms' | 'custom_webhook' | 'simulation';
  mode: 'live' | 'sandbox';
  liveReady: boolean;
  senderId: string;
  endpoint?: string;
  missingRequirements?: string[];
  configuredProviders: string[];
  supportedProviders: {
    id: string;
    label: string;
    requiredEnvVars: string[];
  }[];
}

export interface SmsRecipientInput {
  to: string;
  message: string;
  recipientName?: string;
  recipientRole?: SmsRecipientRole;
  studentId?: string;
  studentName?: string;
  classId?: string;
  className?: string;
  dedupeKey?: string;
}

export interface SmsDispatchResponse {
  success: boolean;
  requiresReauth?: boolean;
  provider?: string;
  mode?: 'live' | 'sandbox';
  senderId?: string;
  sentCount: number;
  duplicateCount?: number;
  failedCount: number;
  missingRequirements?: string[];
  error?: string;
  results: {
    to: string;
    normalizedTo: string;
    network?: string;
    recipientName?: string;
    recipientRole?: SmsRecipientRole;
    studentId?: string;
    dedupeKey?: string;
    skippedDuplicate?: boolean;
    status: 'Sent' | 'Queued' | 'Sandbox' | 'Failed';
    provider: string;
    senderId?: string;
    mode: 'live' | 'sandbox';
    providerMessageId?: string;
    error?: string;
  }[];
}

export interface OtpRequestResponse {
  success: boolean;
  provider?: string;
  senderId?: string;
  mode?: 'live' | 'sandbox';
  status?: 'Sent' | 'Queued' | 'Sandbox' | 'Failed';
  maskedPhone?: string;
  network?: string;
  missingRequirements?: string[];
  message?: string;
  error?: string;
}

export interface OtpVerifyResponse {
  success: boolean;
  role?: 'teacher' | 'student';
  accountId?: string;
  email?: string;
  message?: string;
  error?: string;
}

// Held exclusively in JS memory (never written to localStorage or sessionStorage)
let staffBearerToken: string | null = null;

export function hasStaffSmsToken(): boolean {
  return Boolean(staffBearerToken);
}

/**
 * Validates and normalizes Zimbabwean mobile numbers into E.164 (+2637...)
 * and InboxIQ format (2637...).
 * Supported networks: Econet (077, 078), NetOne (071), Telecel (073).
 */
export function normalizeZimbabwePhone(raw: string): {
  valid: boolean;
  normalized: string;
  msisdn: string;
  network?: 'Econet' | 'NetOne' | 'Telecel';
} {
  const stripped = (raw || '').replace(/[\s\-().]/g, '');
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

  const zwMatch = candidate.match(/^\+263(7[1378])(\d{7})$/);
  if (!zwMatch) {
    return {
      valid: false,
      normalized: candidate,
      msisdn: '',
    };
  }

  const prefix = zwMatch[1];
  const network: 'Econet' | 'NetOne' | 'Telecel' =
    prefix === '77' || prefix === '78'
      ? 'Econet'
      : prefix === '71'
      ? 'NetOne'
      : 'Telecel';

  return {
    valid: true,
    normalized: candidate,
    msisdn: candidate.slice(1),
    network,
  };
}

export async function authenticateStaffSession(params: {
  role: 'admin' | 'teacher';
  email: string;
  password: string;
}): Promise<{ success: boolean; error?: string }> {
  try {
    const resp = await fetch('/api/auth/staff-token', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      },
      credentials: 'include',
      body: JSON.stringify(params),
    });
    const data = (await resp.json().catch(() => ({}))) as {
      success?: boolean;
      token?: string;
      error?: string;
    };
    if (resp.ok && data.success && data.token) {
      staffBearerToken = data.token;
      return { success: true };
    }
    return { success: false, error: data.error || 'Staff verification failed.' };
  } catch {
    return { success: false, error: 'Unable to reach SMS gateway server.' };
  }
}

export async function clearStaffSession(): Promise<void> {
  staffBearerToken = null;
  try {
    await fetch('/api/auth/logout', {
      method: 'POST',
      headers: { 'X-Requested-With': 'XMLHttpRequest' },
      credentials: 'include',
    });
  } catch {
    // Non-fatal on offline sign-out
  }
}

export async function getSmsGatewayStatus(): Promise<SmsGatewayStatus | null> {
  try {
    const resp = await fetch('/api/sms/status', {
      method: 'GET',
      credentials: 'include',
    });
    if (!resp.ok) return null;
    return (await resp.json()) as SmsGatewayStatus;
  } catch {
    return null;
  }
}

export async function sendSmsBatch(
  recipients: SmsRecipientInput[],
  meta: {
    category: SmsCategory;
    sentBy: string;
    sentByRole: 'admin' | 'teacher' | 'system';
    skipClientDedupe?: boolean;
  }
): Promise<SmsDispatchResponse> {
  if (!recipients || recipients.length === 0) {
    return {
      success: false,
      sentCount: 0,
      duplicateCount: 0,
      failedCount: 0,
      error: 'No valid Zimbabwean mobile recipients selected.',
      results: [],
    };
  }

  // Client-side duplicate filtering before sending to backend
  const seenKeys = new Set<string>();
  const filteredRecipients: SmsRecipientInput[] = [];
  let clientSkippedDuplicates = 0;

  for (const r of recipients) {
    const check = normalizeZimbabwePhone(r.to);
    const key = r.dedupeKey
      ? `key:${r.dedupeKey}`
      : check.valid
      ? `msg:${check.msisdn}::${r.message.trim().toLowerCase()}`
      : '';

    if (!meta.skipClientDedupe && key) {
      if (
        seenKeys.has(key) ||
        dataService.hasRecentSmsLog({
          phone: check.normalized,
          message: r.message,
          dedupeKey: r.dedupeKey,
        })
      ) {
        clientSkippedDuplicates++;
        continue;
      }
      seenKeys.add(key);
    }
    filteredRecipients.push({
      ...r,
      to: check.valid ? check.normalized : r.to,
    });
  }

  if (filteredRecipients.length === 0) {
    return {
      success: true,
      provider: 'inboxiq',
      senderId: 'InboxIQ',
      sentCount: 0,
      duplicateCount: clientSkippedDuplicates,
      failedCount: 0,
      error:
        clientSkippedDuplicates > 0
          ? `Prevented ${clientSkippedDuplicates} duplicate SMS notification(s) already dispatched.`
          : 'No recipients to send.',
      results: [],
    };
  }

  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
    };
    if (staffBearerToken) {
      headers.Authorization = `Bearer ${staffBearerToken}`;
    }

    const resp = await fetch('/api/sms/send', {
      method: 'POST',
      headers,
      credentials: 'include',
      body: JSON.stringify({
        recipients: filteredRecipients.map((r) => ({
          to: r.to,
          message: r.message,
          recipientName: r.recipientName,
          recipientRole: r.recipientRole,
          studentId: r.studentId,
          dedupeKey: r.dedupeKey,
        })),
      }),
    });

    const data = (await resp.json().catch(() => ({}))) as any;

    if (resp.status === 401) {
      return {
        success: false,
        requiresReauth: true,
        sentCount: 0,
        duplicateCount: clientSkippedDuplicates,
        failedCount: filteredRecipients.length,
        error: data?.error || 'Please verify your staff password to unlock SMS sending.',
        results: [],
      };
    }

    if (!resp.ok || !Array.isArray(data?.results)) {
      const fallbackError =
        resp.status === 404
          ? 'SMS backend endpoint (/api/sms/send) was not found (HTTP 404). Deploy the latest code (including the /api folder and vercel.json) so Vercel serves the serverless SMS endpoint.'
          : resp.status >= 500
          ? `SMS backend server error (HTTP ${resp.status}). Check Vercel Function Logs and confirm INBOXIQ_APPLICATION_ID and INBOXIQ_BASIC_AUTH are valid.`
          : `SMS dispatch failed (HTTP ${resp.status}).`;
      return {
        success: false,
        sentCount: 0,
        duplicateCount: clientSkippedDuplicates,
        failedCount: filteredRecipients.length,
        error: data?.error || fallbackError,
        results: [],
      };
    }

    const now = new Date().toISOString();
    const metaByPhoneAndStudent = new Map<string, SmsRecipientInput>();
    filteredRecipients.forEach((r) => {
      const k = `${r.to}::${r.studentId || ''}::${r.dedupeKey || ''}`;
      metaByPhoneAndStudent.set(k, r);
    });

    const logs: SmsLog[] = data.results
      .filter((res: any) => !res.skippedDuplicate)
      .map((res: any, index: number) => {
        const matchedInput =
          metaByPhoneAndStudent.get(
            `${res.normalizedTo || res.to}::${res.studentId || ''}::${res.dedupeKey || ''}`
          ) || filteredRecipients[index];
        return {
          id: `sms-${Date.now()}-${index}-${Math.floor(Math.random() * 1000)}`,
          recipientPhone: res.normalizedTo || res.to || matchedInput?.to || '',
          recipientName:
            res.recipientName ||
            matchedInput?.recipientName ||
            matchedInput?.studentName ||
            'Recipient',
          recipientRole: res.recipientRole || matchedInput?.recipientRole,
          studentId: res.studentId || matchedInput?.studentId,
          studentName: matchedInput?.studentName,
          classId: matchedInput?.classId,
          className: matchedInput?.className,
          message: matchedInput?.message || '',
          category: meta.category,
          provider: String(res.provider || data.provider || 'inboxiq'),
          senderId: String(res.senderId || data.senderId || 'InboxIQ'),
          dedupeKey: res.dedupeKey || matchedInput?.dedupeKey,
          mode: res.mode === 'live' ? 'live' : 'sandbox',
          status: res.status || 'Failed',
          providerMessageId: res.providerMessageId,
          errorMessage: res.error,
          sentBy: meta.sentBy,
          sentByRole: meta.sentByRole,
          createdAt: now,
        };
      });

    if (logs.length > 0) {
      dataService.addSmsLogs(logs);
      dataService.logActivity({
        user: meta.sentBy,
        role: meta.sentByRole === 'system' ? 'admin' : meta.sentByRole,
        action: `InboxIQ SMS dispatch (${meta.category})`,
        details: `${data.sentCount} sent/queued, ${
          (data.duplicateCount || 0) + clientSkippedDuplicates
        } duplicate(s) skipped, ${data.failedCount} failed via ${data.provider} (${data.mode})`,
      });
    }

    return {
      ...(data as SmsDispatchResponse),
      duplicateCount: (data.duplicateCount || 0) + clientSkippedDuplicates,
    };
  } catch (err) {
    return {
      success: false,
      sentCount: 0,
      duplicateCount: clientSkippedDuplicates,
      failedCount: filteredRecipients.length,
      error: err instanceof Error ? err.message : 'Network error connecting to SMS gateway.',
      results: [],
    };
  }
}

export async function requestPasswordResetOtpSms(params: {
  identifier: string;
  role: 'teacher' | 'student';
}): Promise<OtpRequestResponse> {
  try {
    const resp = await fetch('/api/sms/otp/request', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: JSON.stringify(params),
    });
    const data = (await resp.json().catch(() => ({}))) as OtpRequestResponse;
    if (data.success) {
      // Log non-secret OTP dispatch record to SMS History (never store actual OTP code)
      dataService.addSmsLogs([
        {
          id: `sms-otp-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          recipientPhone: data.maskedPhone || 'Protected',
          recipientName: `${params.role === 'teacher' ? 'Teacher' : 'Student'}: ${params.identifier}`,
          recipientRole: params.role,
          message: 'Password reset OTP sent via InboxIQ SMS (6-digit code hidden for security).',
          category: 'otp',
          provider: data.provider || 'inboxiq',
          senderId: data.senderId || 'InboxIQ',
          mode: data.mode === 'live' ? 'live' : 'sandbox',
          status: data.status || 'Sandbox',
          sentBy: 'System Security',
          sentByRole: 'system',
          createdAt: new Date().toISOString(),
        },
      ]);
    }
    return data;
  } catch {
    return {
      success: false,
      error: 'Unable to reach SMS OTP service right now.',
    };
  }
}

export async function verifyPasswordResetOtpSms(params: {
  identifier: string;
  role: 'teacher' | 'student';
  otp: string;
  newPassword: string;
  confirmPassword: string;
}): Promise<OtpVerifyResponse> {
  try {
    const resp = await fetch('/api/sms/otp/verify', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: JSON.stringify(params),
    });
    return (await resp.json().catch(() => ({
      success: false,
      error: 'Invalid server response while verifying OTP.',
    }))) as OtpVerifyResponse;
  } catch {
    return {
      success: false,
      error: 'Unable to reach SMS OTP verification service.',
    };
  }
}

export default {
  hasStaffSmsToken,
  normalizeZimbabwePhone,
  authenticateStaffSession,
  clearStaffSession,
  getSmsGatewayStatus,
  sendSmsBatch,
  requestPasswordResetOtpSms,
  verifyPasswordResetOtpSms,
};
