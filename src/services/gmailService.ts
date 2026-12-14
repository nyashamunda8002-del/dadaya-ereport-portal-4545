import {
  GoogleAuthProvider,
  signInWithPopup,
  onAuthStateChanged,
  User as FirebaseUser,
} from 'firebase/auth';
import { auth } from './firebase';
import dataService from './dataService';

// Minimum required Google Workspace scope for sending email via Gmail
export const GMAIL_SCOPES = ['https://www.googleapis.com/auth/gmail.send'] as const;

const gmailProvider = new GoogleAuthProvider();
GMAIL_SCOPES.forEach((scope) => gmailProvider.addScope(scope));
gmailProvider.setCustomParameters({
  prompt: 'select_account',
});

// Strict in-memory token caching only (never persisted to localStorage/sessionStorage)
let cachedAccessToken: string | null = null;
let cachedFirebaseUser: FirebaseUser | null = null;
let isSigningIn = false;
let authListenerInitialized = false;

type GmailAuthListener = (state: {
  connected: boolean;
  email: string | null;
  displayName: string | null;
}) => void;

const listeners = new Set<GmailAuthListener>();

function notifyListeners() {
  const state = getGmailAuthState();
  listeners.forEach((cb) => {
    try {
      cb(state);
    } catch {
      // Ignore listener errors
    }
  });
}

export function getGmailAuthState() {
  return {
    connected: Boolean(cachedAccessToken && cachedFirebaseUser),
    email: cachedFirebaseUser?.email || null,
    displayName: cachedFirebaseUser?.displayName || null,
  };
}

export function subscribeGmailAuth(listener: GmailAuthListener): () => void {
  ensureAuthListener();
  listeners.add(listener);
  listener(getGmailAuthState());
  return () => {
    listeners.delete(listener);
  };
}

function ensureAuthListener() {
  if (authListenerInitialized) return;
  authListenerInitialized = true;

  onAuthStateChanged(auth, (user) => {
    if (user) {
      cachedFirebaseUser = user;
      if (!cachedAccessToken && !isSigningIn) {
        // User has a Firebase session across reload, but OAuth access token is in-memory only
        cachedAccessToken = null;
      }
    } else {
      cachedFirebaseUser = null;
      cachedAccessToken = null;
    }
    notifyListeners();
  });
}

export async function connectGmailAccount(): Promise<{
  email: string | null;
  displayName: string | null;
}> {
  ensureAuthListener();
  isSigningIn = true;
  try {
    const result = await signInWithPopup(auth, gmailProvider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Google did not return a Gmail access token. Please try signing in again.');
    }
    cachedAccessToken = credential.accessToken;
    cachedFirebaseUser = result.user;
    notifyListeners();
    return {
      email: result.user.email,
      displayName: result.user.displayName,
    };
  } finally {
    isSigningIn = false;
  }
}

export async function disconnectGmailAccount(): Promise<void> {
  cachedAccessToken = null;
  cachedFirebaseUser = null;
  try {
    await auth.signOut();
  } catch {
    // Even if signOut fails, clear memory state
  }
  notifyListeners();
}

export function isValidEmail(email: string): boolean {
  const clean = email.trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(clean);
}

function sanitizeHeaderValue(value: string): string {
  return value.replace(/[\r\n]+/g, ' ').trim();
}

function encodeBase64Utf8(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function encodeBase64UrlUtf8(input: string): string {
  return encodeBase64Utf8(input)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function encodeSubjectRfc2047(subject: string): string {
  const clean = sanitizeHeaderValue(subject);
  // Encode with UTF-8 Base64 so accents/special characters render cleanly in Gmail
  return `=?UTF-8?B?${encodeBase64Utf8(clean)}?=`;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildRawMimeMessage(params: {
  to: string;
  fromEmail?: string | null;
  subject: string;
  textBody: string;
  htmlBody?: string;
}): string {
  const cleanTo = sanitizeHeaderValue(params.to);
  const cleanSubject = encodeSubjectRfc2047(params.subject);
  const headers: string[] = [
    `To: ${cleanTo}`,
    ...(params.fromEmail ? [`From: ${sanitizeHeaderValue(params.fromEmail)}`] : []),
    `Subject: ${cleanSubject}`,
    'MIME-Version: 1.0',
  ];

  if (params.htmlBody) {
    const boundary = `dadaya_boundary_${Date.now().toString(36)}_${Math.random()
      .toString(36)
      .slice(2, 8)}`;
    headers.push(`Content-Type: multipart/alternative; boundary="${boundary}"`);
    const parts = [
      ...headers,
      '',
      `--${boundary}`,
      'Content-Type: text/plain; charset="UTF-8"',
      'Content-Transfer-Encoding: base64',
      '',
      encodeBase64Utf8(params.textBody),
      '',
      `--${boundary}`,
      'Content-Type: text/html; charset="UTF-8"',
      'Content-Transfer-Encoding: base64',
      '',
      encodeBase64Utf8(params.htmlBody),
      '',
      `--${boundary}--`,
    ];
    return encodeBase64UrlUtf8(parts.join('\r\n'));
  }

  headers.push('Content-Type: text/plain; charset="UTF-8"');
  headers.push('Content-Transfer-Encoding: base64');

  const rawText = [...headers, '', encodeBase64Utf8(params.textBody)].join('\r\n');
  return encodeBase64UrlUtf8(rawText);
}

export interface SendGmailResult {
  success: boolean;
  messageId?: string;
  threadId?: string;
  needsAuth?: boolean;
  error?: string;
}

export async function sendGmailMessage(params: {
  to: string;
  subject: string;
  textBody: string;
  htmlBody?: string;
}): Promise<SendGmailResult> {
  if (!isValidEmail(params.to)) {
    return { success: false, error: `Invalid email address: "${params.to}".` };
  }
  if (!params.subject.trim()) {
    return { success: false, error: 'Email subject cannot be empty.' };
  }
  if (!params.textBody.trim()) {
    return { success: false, error: 'Email message body cannot be empty.' };
  }
  if (!cachedAccessToken) {
    return {
      success: false,
      needsAuth: true,
      error: 'Please sign in with Google to connect Gmail before sending.',
    };
  }

  const raw = buildRawMimeMessage({
    to: params.to,
    fromEmail: cachedFirebaseUser?.email,
    subject: params.subject,
    textBody: params.textBody,
    htmlBody: params.htmlBody,
  });

  try {
    const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cachedAccessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ raw }),
    });

    const data = await res.json().catch(() => ({}));

    if (res.status === 401 || res.status === 403) {
      cachedAccessToken = null;
      notifyListeners();
      return {
        success: false,
        needsAuth: true,
        error:
          data?.error?.message ||
          'Gmail authorization expired or missing permission. Please Sign in with Google again.',
      };
    }

    if (!res.ok) {
      return {
        success: false,
        error: data?.error?.message || `Gmail send failed (HTTP ${res.status}).`,
      };
    }

    return {
      success: true,
      messageId: data.id,
      threadId: data.threadId,
    };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Network error communicating with Gmail.',
    };
  }
}

export function buildStudentResultEmailContent(
  studentId: string,
  term: 'Term 1' | 'Term 2' | 'Term 3',
  academicYear?: string
): {
  subject: string;
  textBody: string;
  htmlBody: string;
} {
  const settings = dataService.getSettings();
  const year = academicYear || settings.currentAcademicYear || '2026';
  const rc = dataService.generateReportCard(studentId, term, year);
  const student = dataService.getStudentById(studentId);

  if (!rc || !student) {
    return {
      subject: `${settings.schoolName} — ${term} ${year} Academic Report`,
      textBody: `Dear Parent/Guardian,\n\nPlease log in to the ${settings.schoolName} E-Report Portal to view the ${term} ${year} academic report.`,
      htmlBody: `<p>Dear Parent/Guardian,</p><p>Please log in to the ${escapeHtml(settings.schoolName)} E-Report Portal to view the ${escapeHtml(term)} ${escapeHtml(year)} academic report.</p>`,
    };
  }

  const subject = `${settings.schoolName}: ${rc.studentName} ${rc.surname} (${rc.studentId}) — ${rc.term} ${rc.academicYear} Report`;

  const subjectLines =
    rc.subjectRecords.length > 0
      ? rc.subjectRecords
          .map(
            (s) =>
              `- ${s.subjectName}: ${s.percentage}% (Grade ${s.grade} — ${s.remark})`
          )
          .join('\n')
      : '- No verified subject marks recorded yet for this term.';

  const textBody = [
    `${settings.schoolName.toUpperCase()}`,
    `${settings.motto}`,
    `Official ${rc.term} ${rc.academicYear} Academic E-Report Summary`,
    '',
    `Student: ${rc.studentName} ${rc.surname} (${rc.studentId})`,
    `Class: ${rc.className}`,
    `Overall Average: ${rc.subjectRecords.length > 0 ? `${rc.averagePercentage}% (Grade ${rc.overallGrade})` : 'Pending'}`,
    `Class Position: ${rc.classPosition || '—'}`,
    '',
    'Subject Breakdown:',
    subjectLines,
    '',
    `Class Teacher Remarks: ${rc.teacherRemarks}`,
    '',
    `Regards,`,
    `${settings.schoolName} Administration`,
    settings.email ? `Email: ${settings.email}` : '',
    settings.phone ? `Tel: ${settings.phone}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const rowsHtml =
    rc.subjectRecords.length > 0
      ? rc.subjectRecords
          .map(
            (s) => `
          <tr>
            <td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;color:#0f172a;font-weight:600;">${escapeHtml(s.subjectName)}</td>
            <td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;text-align:center;font-family:monospace;font-weight:700;color:#082b63;">${s.percentage}%</td>
            <td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;text-align:center;font-family:monospace;font-weight:700;">${escapeHtml(s.grade)}</td>
            <td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;color:#475569;">${escapeHtml(s.remark)}</td>
          </tr>`
          )
          .join('')
      : `<tr><td colspan="4" style="padding:12px;text-align:center;color:#64748b;">No subject marks recorded yet for this term.</td></tr>`;

  const htmlBody = `
  <div style="font-family:Arial,Helvetica,sans-serif;max-width:640px;margin:0 auto;border:1px solid #cbd5e1;border-radius:12px;overflow:hidden;background:#ffffff;">
    <div style="background:#082B63;color:#ffffff;padding:20px 24px;">
      <div style="font-size:18px;font-weight:800;letter-spacing:0.4px;">${escapeHtml(settings.schoolName)}</div>
      <div style="font-size:12px;color:#bfdbfe;margin-top:2px;">${escapeHtml(settings.motto)} • Official ${escapeHtml(rc.term)} ${escapeHtml(rc.academicYear)} Academic Report</div>
    </div>
    <div style="padding:20px 24px;color:#1e293b;font-size:14px;line-height:1.5;">
      <p style="margin:0 0 12px;">Dear Parent / Guardian,</p>
      <p style="margin:0 0 16px;">Please find the official <strong>${escapeHtml(rc.term)} ${escapeHtml(rc.academicYear)}</strong> academic summary for:</p>
      <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:12px 16px;margin-bottom:16px;">
        <div><strong>Student:</strong> ${escapeHtml(rc.studentName)} ${escapeHtml(rc.surname)} (${escapeHtml(rc.studentId)})</div>
        <div><strong>Class:</strong> ${escapeHtml(rc.className)}</div>
        <div><strong>Overall Average:</strong> ${rc.subjectRecords.length > 0 ? `${rc.averagePercentage}% (Grade ${escapeHtml(rc.overallGrade)})` : 'Pending'} &nbsp;|&nbsp; <strong>Class Position:</strong> ${escapeHtml(rc.classPosition || '—')}</div>
      </div>
      <table style="width:100%;border-collapse:collapse;font-size:13px;margin-bottom:16px;">
        <thead>
          <tr style="background:#f1f5f9;color:#082b63;text-align:left;">
            <th style="padding:8px 12px;border-bottom:2px solid #cbd5e1;">Subject</th>
            <th style="padding:8px 12px;border-bottom:2px solid #cbd5e1;text-align:center;">Mark</th>
            <th style="padding:8px 12px;border-bottom:2px solid #cbd5e1;text-align:center;">Grade</th>
            <th style="padding:8px 12px;border-bottom:2px solid #cbd5e1;">Remark</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml}
        </tbody>
      </table>
      <div style="background:#eff6ff;border-left:4px solid #1557b0;padding:10px 14px;border-radius:4px;font-size:13px;margin-bottom:16px;">
        <strong>Class Teacher Remarks:</strong> ${escapeHtml(rc.teacherRemarks)}
      </div>
      <p style="margin:0;font-size:12px;color:#64748b;">
        Issued by ${escapeHtml(settings.schoolName)} E-Report Portal${settings.phone ? ` • Tel: ${escapeHtml(settings.phone)}` : ''}
      </p>
    </div>
  </div>`;

  return { subject, textBody, htmlBody };
}

export default {
  GMAIL_SCOPES,
  getGmailAuthState,
  subscribeGmailAuth,
  connectGmailAccount,
  disconnectGmailAccount,
  isValidEmail,
  sendGmailMessage,
  buildStudentResultEmailContent,
};
