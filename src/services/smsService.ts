import dataService from './dataService';
import type { SmsCategory, SmsLog } from '../types';

export interface SmsGatewayStatus {
  provider: 'africastalking' | 'twilio' | 'bulksms' | 'custom_webhook' | 'simulation';
  mode: 'live' | 'sandbox';
  liveReady: boolean;
  senderId: string;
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
  studentId?: string;
  studentName?: string;
  classId?: string;
  className?: string;
}

export interface SmsDispatchResponse {
  success: boolean;
  requiresReauth?: boolean;
  provider?: string;
  mode?: 'live' | 'sandbox';
  senderId?: string;
  sentCount: number;
  failedCount: number;
  error?: string;
  results: {
    to: string;
    normalizedTo: string;
    recipientName?: string;
    studentId?: string;
    status: 'Sent' | 'Queued' | 'Sandbox' | 'Failed';
    provider: string;
    mode: 'live' | 'sandbox';
    providerMessageId?: string;
    error?: string;
  }[];
}

// Held exclusively in JS memory (never written to localStorage or sessionStorage)
let staffBearerToken: string | null = null;

export function hasStaffSmsToken(): boolean {
  return Boolean(staffBearerToken);
}

export function normalizeZimbabwePhone(raw: string): { valid: boolean; normalized: string } {
  const stripped = (raw || '').replace(/[\s\-().]/g, '');
  let candidate = stripped;

  if (candidate.startsWith('00')) {
    candidate = '+' + candidate.slice(2);
  } else if (/^07[1378]\d{7}$/.test(candidate)) {
    candidate = '+263' + candidate.slice(1);
  } else if (/^0\d{8,9}$/.test(candidate)) {
    candidate = '+263' + candidate.slice(1);
  } else if (/^263\d{9}$/.test(candidate)) {
    candidate = '+' + candidate;
  } else if (/^7[1378]\d{7}$/.test(candidate)) {
    candidate = '+263' + candidate;
  } else if (!candidate.startsWith('+') && /^\d{10,15}$/.test(candidate)) {
    candidate = '+' + candidate;
  }

  return {
    valid: /^\+[1-9]\d{7,14}$/.test(candidate),
    normalized: candidate,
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
    sentByRole: 'admin' | 'teacher';
  }
): Promise<SmsDispatchResponse> {
  if (!recipients || recipients.length === 0) {
    return {
      success: false,
      sentCount: 0,
      failedCount: 0,
      error: 'No valid recipients selected.',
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
        recipients: recipients.map((r) => ({
          to: r.to,
          message: r.message,
          recipientName: r.recipientName,
          studentId: r.studentId,
        })),
      }),
    });

    const data = (await resp.json().catch(() => ({}))) as any;

    if (resp.status === 401) {
      return {
        success: false,
        requiresReauth: true,
        sentCount: 0,
        failedCount: recipients.length,
        error: data?.error || 'Please verify your staff password to unlock SMS sending.',
        results: [],
      };
    }

    if (!resp.ok || !Array.isArray(data?.results)) {
      return {
        success: false,
        sentCount: 0,
        failedCount: recipients.length,
        error: data?.error || `SMS dispatch failed (HTTP ${resp.status}).`,
        results: [],
      };
    }

    const now = new Date().toISOString();
    const metaByPhoneAndStudent = new Map<string, SmsRecipientInput>();
    recipients.forEach((r) => {
      const k = `${r.to}::${r.studentId || ''}`;
      metaByPhoneAndStudent.set(k, r);
    });

    const logs: SmsLog[] = data.results.map((res: any, index: number) => {
      const matchedInput =
        metaByPhoneAndStudent.get(`${res.to}::${res.studentId || ''}`) || recipients[index];
      return {
        id: `sms-${Date.now()}-${index}-${Math.floor(Math.random() * 1000)}`,
        recipientPhone: res.normalizedTo || res.to || matchedInput?.to || '',
        recipientName:
          res.recipientName || matchedInput?.recipientName || matchedInput?.studentName || 'Parent / Guardian',
        studentId: res.studentId || matchedInput?.studentId,
        studentName: matchedInput?.studentName,
        classId: matchedInput?.classId,
        className: matchedInput?.className,
        message: matchedInput?.message || '',
        category: meta.category,
        provider: String(res.provider || data.provider || 'simulation'),
        mode: res.mode === 'live' ? 'live' : 'sandbox',
        status: res.status || 'Failed',
        providerMessageId: res.providerMessageId,
        errorMessage: res.error,
        sentBy: meta.sentBy,
        sentByRole: meta.sentByRole,
        createdAt: now,
      };
    });

    dataService.addSmsLogs(logs);
    dataService.logActivity({
      user: meta.sentBy,
      role: meta.sentByRole,
      action: `SMS Gateway dispatch (${meta.category})`,
      details: `${data.sentCount} delivered/queued, ${data.failedCount} failed via ${data.provider} (${data.mode})`,
    });

    return data as SmsDispatchResponse;
  } catch (err) {
    return {
      success: false,
      sentCount: 0,
      failedCount: recipients.length,
      error: err instanceof Error ? err.message : 'Network error connecting to SMS gateway.',
      results: [],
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
};
