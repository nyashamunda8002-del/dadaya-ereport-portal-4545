import React, { useState, useEffect, useMemo } from 'react';
import {
  MessageSquare,
  Send,
  Phone,
  CheckCircle2,
  AlertCircle,
  Users,
  Clock,
  Search,
  CheckSquare,
  Square,
  Save,
  Lock,
  Radio,
  ShieldCheck,
  Sparkles,
  Mail,
  LogOut,
  FileText,
} from 'lucide-react';
import dataService from '../../services/dataService';
import smsService, { SmsGatewayStatus, SmsRecipientInput } from '../../services/smsService';
import gmailService from '../../services/gmailService';
import GoogleSignInButton from '../../components/GoogleSignInButton';
import GmailConfirmDialog from '../../components/GmailConfirmDialog';
import { useAuth } from '../../context/AuthContext';
import type { SmsCategory, SmsLog } from '../../types';

export const SmsGatewayView: React.FC = () => {
  const { currentUser, role } = useAuth();
  const staffRole: 'admin' | 'teacher' = role === 'admin' ? 'admin' : 'teacher';

  const [, setRefreshCount] = useState(0);
  const [gatewayStatus, setGatewayStatus] = useState<SmsGatewayStatus | null>(null);
  const [activeTab, setActiveTab] = useState<'results' | 'broadcast' | 'gmail' | 'logs'>('results');

  // Filters for Term Results SMS
  const classes = dataService.getClasses();
  const settings = dataService.getSettings();
  const [selectedClassId, setSelectedClassId] = useState<string>(classes[0]?.id || 'all');
  const [selectedTerm, setSelectedTerm] = useState<'Term 1' | 'Term 2' | 'Term 3'>(() =>
    dataService.getMostRecentTerm()
  );
  const [selectedYear, setSelectedYear] = useState<string>(settings.currentAcademicYear || '2026');
  const [searchQuery, setSearchQuery] = useState('');
  const [onlyWithResults, setOnlyWithResults] = useState(true);
  const [selectedStudentIds, setSelectedStudentIds] = useState<Set<string>>(new Set());

  // Inline phone editing
  const [phoneEdits, setPhoneEdits] = useState<Record<string, string>>({});
  const [savingPhoneId, setSavingPhoneId] = useState<string | null>(null);

  // Custom Broadcast SMS state
  const [broadcastTarget, setBroadcastTarget] = useState<
    'class' | 'teachers' | 'students' | 'manual'
  >('class');
  const [broadcastClassId, setBroadcastClassId] = useState<string>('all');
  const [broadcastTeacherId, setBroadcastTeacherId] = useState<string>('all');
  const [broadcastStudentId, setBroadcastStudentId] = useState<string>('all');
  const [broadcastCategory, setBroadcastCategory] = useState<SmsCategory>('announcement');
  const [manualPhonesText, setManualPhonesText] = useState('');
  const [broadcastMessage, setBroadcastMessage] = useState(
    'Dadaya High School Notice: Dear Parent/Guardian of {studentName} ({studentId}), please log in to the E-Report Portal to view the latest {className} updates.'
  );

  // Gmail Messaging state
  const [gmailAuth, setGmailAuth] = useState(gmailService.getGmailAuthState());
  const [gmailConnecting, setGmailConnecting] = useState(false);
  const [gmailToText, setGmailToText] = useState('');
  const [gmailSubject, setGmailSubject] = useState('Dadaya High School E-Report Notification');
  const [gmailBody, setGmailBody] = useState('');
  const [gmailStudentId, setGmailStudentId] = useState<string>('');
  const [gmailIncludeHtmlReport, setGmailIncludeHtmlReport] = useState(true);
  const [gmailSending, setGmailSending] = useState(false);
  const [showGmailConfirm, setShowGmailConfirm] = useState(false);

  // Logs filter
  const [logSearch, setLogSearch] = useState('');
  const [logStatusFilter, setLogStatusFilter] = useState<'all' | 'Sent' | 'Sandbox' | 'Failed'>('all');

  // Dispatch & re-auth state
  const [isSending, setIsSending] = useState(false);
  const [dispatchNotice, setDispatchNotice] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [needsReauth, setNeedsReauth] = useState(false);
  const [reauthPassword, setReauthPassword] = useState('');

  useEffect(() => {
    smsService.getSmsGatewayStatus().then(setGatewayStatus);
    const unsubData = dataService.subscribe(() => setRefreshCount((c) => c + 1));
    const unsubGmail = gmailService.subscribeGmailAuth(setGmailAuth);
    return () => {
      unsubData();
      unsubGmail();
    };
  }, []);

  const academicYearOptions = useMemo(() => {
    const years = new Set<string>([
      settings.currentAcademicYear || '2026',
      '2026',
      ...dataService.getMarks().map((m) => m.academicYear).filter(Boolean),
    ]);
    return Array.from(years);
  }, [settings.currentAcademicYear]);

  const activeStudents = useMemo(() => {
    let list = dataService.getStudents({ status: 'Active' });
    if (selectedClassId !== 'all') {
      list = list.filter((s) => s.classId === selectedClassId);
    }
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      list = list.filter(
        (s) =>
          s.name.toLowerCase().includes(q) ||
          s.surname.toLowerCase().includes(q) ||
          s.id.toLowerCase().includes(q)
      );
    }
    return list
      .map((student) => {
        const summary = dataService.getStudentPerformanceSummary(
          student.id,
          selectedTerm,
          selectedYear
        );
        const gradeInfo = dataService.calculateGrade(summary.average);
        const rawPhone = phoneEdits[student.id] ?? student.guardianPhone ?? '';
        const phoneCheck = smsService.normalizeZimbabwePhone(rawPhone);
        const previewText = dataService.buildStudentResultSmsText(
          student.id,
          selectedTerm,
          selectedYear
        );
        return {
          student,
          summary,
          gradeInfo,
          rawPhone,
          phoneCheck,
          previewText,
        };
      })
      .filter((row) => !onlyWithResults || row.summary.subjectCount > 0);
  }, [selectedClassId, selectedTerm, selectedYear, searchQuery, onlyWithResults, phoneEdits]);

  const smsLogs: SmsLog[] = useMemo(() => {
    return dataService.getSmsLogs(150).filter((log) => {
      if (logStatusFilter !== 'all' && log.status !== logStatusFilter) return false;
      if (!logSearch.trim()) return true;
      const q = logSearch.toLowerCase();
      return (
        log.recipientPhone.toLowerCase().includes(q) ||
        log.recipientName.toLowerCase().includes(q) ||
        (log.studentId || '').toLowerCase().includes(q) ||
        log.message.toLowerCase().includes(q)
      );
    });
  }, [logSearch, logStatusFilter, dispatchNotice]);

  const toggleSelectStudent = (studentId: string) => {
    setSelectedStudentIds((prev) => {
      const next = new Set(prev);
      if (next.has(studentId)) next.delete(studentId);
      else next.add(studentId);
      return next;
    });
  };

  const handleSelectAllValid = () => {
    const validIds = activeStudents
      .filter((row) => row.phoneCheck.valid)
      .map((row) => row.student.id);
    setSelectedStudentIds(new Set(validIds));
  };

  const handleClearSelection = () => {
    setSelectedStudentIds(new Set());
  };

  const handleSaveInlinePhone = (studentId: string) => {
    const raw = phoneEdits[studentId] ?? '';
    const check = smsService.normalizeZimbabwePhone(raw);
    if (!check.valid) {
      setDispatchNotice({
        type: 'error',
        text: `Invalid phone number for ${studentId}. Use format 0771234567 or +263771234567.`,
      });
      return;
    }
    setSavingPhoneId(studentId);
    dataService.updateStudent(
      studentId,
      { guardianPhone: check.normalized },
      currentUser?.displayName || 'Staff'
    );
    setPhoneEdits((prev) => ({ ...prev, [studentId]: check.normalized }));
    setTimeout(() => setSavingPhoneId(null), 500);
    setDispatchNotice({
      type: 'success',
      text: `Saved guardian phone ${check.normalized} for ${studentId}.`,
    });
  };

  const ensureStaffVerifiedIfNeeded = async (): Promise<boolean> => {
    if (!needsReauth) return true;
    if (!reauthPassword.trim()) {
      setDispatchNotice({
        type: 'error',
        text: 'Enter your staff portal password to authorize SMS dispatch.',
      });
      return false;
    }
    const authRes = await smsService.authenticateStaffSession({
      role: staffRole,
      email: currentUser?.email || (staffRole === 'admin' ? 'admin@dadaya.ac.zw' : ''),
      password: reauthPassword.trim(),
    });
    if (!authRes.success) {
      setDispatchNotice({ type: 'error', text: authRes.error || 'Incorrect staff password.' });
      return false;
    }
    setNeedsReauth(false);
    setReauthPassword('');
    return true;
  };

  const dispatchBatch = async (recipients: SmsRecipientInput[], category: SmsCategory) => {
    if (recipients.length === 0) {
      setDispatchNotice({
        type: 'error',
        text: 'Select at least one recipient with a valid mobile number.',
      });
      return;
    }
    if (!(await ensureStaffVerifiedIfNeeded())) return;

    setIsSending(true);
    setDispatchNotice(null);

    const res = await smsService.sendSmsBatch(recipients, {
      category,
      sentBy: currentUser?.displayName || 'Staff',
      sentByRole: staffRole,
    });
    setIsSending(false);

    if (res.requiresReauth) {
      setNeedsReauth(true);
      setDispatchNotice({
        type: 'error',
        text: 'Please enter your staff login password below to unlock SMS sending.',
      });
      return;
    }

    if (res.success) {
      const dupNote =
        res.duplicateCount && res.duplicateCount > 0
          ? ` • ${res.duplicateCount} duplicate(s) prevented`
          : '';
      const senderLabel = res.senderId || gatewayStatus?.senderId || 'InboxIQ';
      setDispatchNotice({
        type: 'success',
        text:
          res.sentCount === 0 && (res.duplicateCount || 0) > 0
            ? `Prevented ${res.duplicateCount} duplicate SMS message(s) — identical notification was already sent recently.`
            : res.mode === 'sandbox'
            ? `Processed ${res.sentCount} SMS message(s) via InboxIQ (Sender: ${senderLabel}) in Sandbox Preview (${res.failedCount} failed${dupNote}). Configure server-side InboxIQ Basic Auth credentials for live mobile delivery.`
            : `Sent/queued ${res.sentCount} SMS message(s) via ${res.provider} (Sender: ${senderLabel}, ${res.failedCount} failed${dupNote}).`,
      });
    } else {
      setDispatchNotice({
        type: 'error',
        text: res.error || 'SMS batch dispatch failed.',
      });
    }
  };

  const handleSendSelectedResults = async () => {
    const targets: SmsRecipientInput[] = activeStudents
      .filter((row) => selectedStudentIds.has(row.student.id) && row.phoneCheck.valid)
      .map((row) => ({
        to: row.phoneCheck.normalized,
        message: row.previewText,
        recipientName:
          row.student.guardianName || `${row.student.name} ${row.student.surname} Guardian`,
        studentId: row.student.id,
        studentName: `${row.student.name} ${row.student.surname}`,
        classId: row.student.classId,
        className: row.student.className,
      }));

    await dispatchBatch(targets, 'results');
  };

  const handleSendSingleResult = async (row: (typeof activeStudents)[number]) => {
    if (!row.phoneCheck.valid) {
      setDispatchNotice({
        type: 'error',
        text: `Please enter and save a valid guardian phone number for ${row.student.name} ${row.student.surname}.`,
      });
      return;
    }
    if (row.phoneCheck.normalized !== (row.student.guardianPhone || '').trim()) {
      dataService.updateStudent(
        row.student.id,
        { guardianPhone: row.phoneCheck.normalized },
        currentUser?.displayName || 'Staff'
      );
    }

    await dispatchBatch(
      [
        {
          to: row.phoneCheck.normalized,
          message: row.previewText,
          recipientName:
            row.student.guardianName || `${row.student.name} ${row.student.surname} Guardian`,
          studentId: row.student.id,
          studentName: `${row.student.name} ${row.student.surname}`,
          classId: row.student.classId,
          className: row.student.className,
        },
      ],
      'results'
    );
  };

  const handleSendBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    const template = broadcastMessage.trim();
    if (!template) {
      setDispatchNotice({ type: 'error', text: 'Please write an SMS message first.' });
      return;
    }

    const targets: SmsRecipientInput[] = [];

    if (broadcastTarget === 'class') {
      const students = dataService
        .getStudents({ status: 'Active' })
        .filter((s) => broadcastClassId === 'all' || s.classId === broadcastClassId);

      for (const s of students) {
        const check = smsService.normalizeZimbabwePhone(s.guardianPhone || '');
        if (!check.valid) continue;
        const summary = dataService.getStudentPerformanceSummary(s.id, selectedTerm, selectedYear);
        const gradeInfo = dataService.calculateGrade(summary.average);
        const msg = template
          .replace(/\{studentName\}/g, `${s.name} ${s.surname}`)
          .replace(/\{studentId\}/g, s.id)
          .replace(/\{className\}/g, s.className)
          .replace(/\{average\}/g, `${summary.average}%`)
          .replace(/\{grade\}/g, gradeInfo.grade);

        targets.push({
          to: check.normalized,
          message: msg.slice(0, 640),
          recipientName: s.guardianName || `${s.name} ${s.surname} Guardian`,
          recipientRole: 'parent',
          studentId: s.id,
          studentName: `${s.name} ${s.surname}`,
          classId: s.classId,
          className: s.className,
        });
      }
    } else if (broadcastTarget === 'students') {
      const students = dataService
        .getStudents({ status: 'Active' })
        .filter(
          (s) =>
            (broadcastClassId === 'all' || s.classId === broadcastClassId) &&
            (broadcastStudentId === 'all' || s.id === broadcastStudentId)
        );

      for (const s of students) {
        const rawPhone = s.phone || s.guardianPhone || '';
        const check = smsService.normalizeZimbabwePhone(rawPhone);
        if (!check.valid) continue;
        const summary = dataService.getStudentPerformanceSummary(s.id, selectedTerm, selectedYear);
        const gradeInfo = dataService.calculateGrade(summary.average);
        const msg = template
          .replace(/\{studentName\}/g, `${s.name} ${s.surname}`)
          .replace(/\{studentId\}/g, s.id)
          .replace(/\{className\}/g, s.className)
          .replace(/\{average\}/g, `${summary.average}%`)
          .replace(/\{grade\}/g, gradeInfo.grade);

        targets.push({
          to: check.normalized,
          message: msg.slice(0, 640),
          recipientName: `${s.name} ${s.surname}`,
          recipientRole: 'student',
          studentId: s.id,
          studentName: `${s.name} ${s.surname}`,
          classId: s.classId,
          className: s.className,
        });
      }
    } else if (broadcastTarget === 'teachers') {
      const teachers = dataService
        .getTeachers()
        .filter(
          (t) =>
            t.status === 'Active' &&
            (broadcastTeacherId === 'all' || t.id === broadcastTeacherId)
        );
      for (const t of teachers) {
        const check = smsService.normalizeZimbabwePhone(t.phone || '');
        if (!check.valid) continue;
        const msg = template
          .replace(/\{studentName\}/g, t.title)
          .replace(/\{studentId\}/g, t.ecNumber)
          .replace(/\{className\}/g, 'Dadaya Faculty')
          .replace(/\{average\}/g, '—')
          .replace(/\{grade\}/g, '—');

        targets.push({
          to: check.normalized,
          message: msg.slice(0, 640),
          recipientName: t.title,
          recipientRole: 'teacher',
        });
      }
    } else {
      const rawNumbers = manualPhonesText
        .split(/[\n,;]+/)
        .map((n) => n.trim())
        .filter(Boolean);
      for (const rawNum of rawNumbers) {
        const check = smsService.normalizeZimbabwePhone(rawNum);
        if (check.valid) {
          targets.push({
            to: check.normalized,
            message: template.slice(0, 640),
            recipientName: check.normalized,
            recipientRole: 'manual',
          });
        }
      }
    }

    await dispatchBatch(targets, broadcastCategory);
  };

  const validSelectedCount = activeStudents.filter(
    (r) => selectedStudentIds.has(r.student.id) && r.phoneCheck.valid
  ).length;
  const studentsWithPhonesCount = activeStudents.filter((r) => r.phoneCheck.valid).length;

  const allEnrolledStudents = dataService.getStudents({ status: 'Active' });

  const parsedGmailRecipients = useMemo(() => {
    return Array.from(
      new Set(
        gmailToText
          .split(/[\n,;]+/)
          .map((e) => e.trim())
          .filter((e) => gmailService.isValidEmail(e))
      )
    );
  }, [gmailToText]);

  const handleConnectGoogleGmail = async () => {
    setDispatchNotice(null);
    setGmailConnecting(true);
    try {
      const info = await gmailService.connectGmailAccount();
      setDispatchNotice({
        type: 'success',
        text: `Connected Gmail account (${info.email || 'Google Account'}). You can now send emails directly via Gmail.`,
      });
    } catch (err) {
      setDispatchNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Google Sign-In was cancelled or failed.',
      });
    } finally {
      setGmailConnecting(false);
    }
  };

  const handleLoadStudentTemplateIntoGmail = (studentId: string) => {
    setGmailStudentId(studentId);
    if (!studentId) return;
    const tpl = gmailService.buildStudentResultEmailContent(studentId, selectedTerm, selectedYear);
    setGmailSubject(tpl.subject);
    setGmailBody(tpl.textBody);
    const st = dataService.getStudentById(studentId);
    if (st?.email && !st.email.toLowerCase().endsWith('@student.dadaya.ac.zw') && !gmailToText.trim()) {
      setGmailToText(st.email);
    }
  };

  const handleRequestGmailSend = (e: React.FormEvent) => {
    e.preventDefault();
    setDispatchNotice(null);
    if (!gmailAuth.connected) {
      setDispatchNotice({
        type: 'error',
        text: 'Please Sign in with Google first to authorize sending via Gmail.',
      });
      return;
    }
    if (parsedGmailRecipients.length === 0) {
      setDispatchNotice({
        type: 'error',
        text: 'Enter at least one valid email address (for example nyashamunda8002@gmail.com).',
      });
      return;
    }
    if (!gmailSubject.trim() || !gmailBody.trim()) {
      setDispatchNotice({
        type: 'error',
        text: 'Both email subject and message body are required.',
      });
      return;
    }
    setShowGmailConfirm(true);
  };

  const handleConfirmedGmailSend = async () => {
    setGmailSending(true);
    setDispatchNotice(null);

    const htmlBody =
      gmailStudentId && gmailIncludeHtmlReport
        ? gmailService.buildStudentResultEmailContent(gmailStudentId, selectedTerm, selectedYear)
            .htmlBody
        : undefined;

    let sent = 0;
    let failed = 0;
    let lastError = '';

    for (const recipient of parsedGmailRecipients) {
      const res = await gmailService.sendGmailMessage({
        to: recipient,
        subject: gmailSubject.trim(),
        textBody: gmailBody.trim(),
        htmlBody,
      });
      if (res.success) {
        sent++;
        dataService.logActivity({
          user: currentUser?.displayName || 'Staff',
          role: staffRole,
          action: `Sent email via Gmail to ${recipient}`,
          details: `Subject: ${gmailSubject.trim()} • From ${gmailAuth.email || 'Gmail'}`,
        });
      } else {
        failed++;
        lastError = res.error || 'Unknown error';
      }
    }

    setGmailSending(false);
    setShowGmailConfirm(false);

    if (sent > 0 && failed === 0) {
      setDispatchNotice({
        type: 'success',
        text: `Sent ${sent} email(s) via Gmail (${gmailAuth.email || 'connected account'}) to ${parsedGmailRecipients.join(', ')}.`,
      });
    } else if (sent > 0) {
      setDispatchNotice({
        type: 'error',
        text: `Sent ${sent} email(s), but ${failed} failed: ${lastError}`,
      });
    } else {
      setDispatchNotice({
        type: 'error',
        text: lastError || 'Failed to send email via Gmail.',
      });
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-[#082B63] tracking-tight flex items-center gap-2.5">
            <MessageSquare className="w-7 h-7 text-[#1557B0]" />
            <span>SMS & Gmail Messaging Center</span>
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            Dispatch official term results, academic alerts, and school notices via SMS Gateway or directly from Gmail.
          </p>
        </div>

        {/* Gateway & Gmail Badges */}
        <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-auto">
          <div className="flex items-center gap-2.5 bg-white px-3.5 py-2 rounded-xl border border-slate-200 shadow-2xs">
            <Radio
              className={`w-4 h-4 ${
                gatewayStatus?.mode === 'live' ? 'text-emerald-600' : 'text-amber-600'
              }`}
            />
            <div className="text-xs">
              <div className="font-bold text-[#082B63]">
                SMS:{' '}
                <span className="font-mono uppercase">{gatewayStatus?.provider || 'checking...'}</span>
              </div>
              <div className="text-[11px] text-slate-500">
                {gatewayStatus?.mode === 'live'
                  ? `Live • ${gatewayStatus.senderId}`
                  : `Sandbox • ${gatewayStatus?.senderId || 'InboxIQ'}`}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2.5 bg-white px-3.5 py-2 rounded-xl border border-slate-200 shadow-2xs">
            <Mail
              className={`w-4 h-4 ${gmailAuth.connected ? 'text-emerald-600' : 'text-slate-400'}`}
            />
            <div className="text-xs">
              <div className="font-bold text-[#082B63]">
                Gmail: {gmailAuth.connected ? 'Connected' : 'Not Connected'}
              </div>
              <div className="text-[11px] text-slate-500 font-mono truncate max-w-[170px]">
                {gmailAuth.email || 'Sign in under Gmail tab'}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Live vs Sandbox / Auth Requirements Information Strip */}
      {activeTab !== 'gmail' && gatewayStatus && gatewayStatus.mode === 'sandbox' && (
        <div className="bg-amber-50/90 border border-amber-200 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-amber-950">
          <div className="space-y-1">
            <div className="font-bold flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-amber-700" />
              <span>
                InboxIQ SMS Gateway ({gatewayStatus.senderId || 'InboxIQ'}) — Awaiting Server Auth Credentials
              </span>
            </div>
            <p className="text-amber-900/90 leading-relaxed">
              Connected to endpoint{' '}
              <span className="font-mono font-semibold">
                {gatewayStatus.endpoint || 'https://api.inboxiq.co.zw/api/v1/send-sms'}
              </span>
              . Numbers are strictly validated for Zimbabwean mobile networks (<span className="font-mono">+263 71/73/77/78</span>), deduplicated, and logged to Firestore. Per official InboxIQ API documentation, live delivery requires both the application <span className="font-mono">key</span> header (<span className="font-mono">INBOXIQ_APPLICATION_ID</span>) and HTTP Basic <span className="font-mono">Authorization</span> (<span className="font-mono">INBOXIQ_BASIC_AUTH</span>) configured as server-side secrets.
            </p>
          </div>
        </div>
      )}

      {dispatchNotice && (
        <div
          className={`p-3.5 rounded-xl border text-xs sm:text-sm flex items-start gap-2 shadow-xs ${
            dispatchNotice.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          {dispatchNotice.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
          ) : (
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
          )}
          <span className="font-medium">{dispatchNotice.text}</span>
        </div>
      )}

      {needsReauth && (
        <div className="bg-amber-50 border border-amber-300 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-end gap-3">
          <div className="flex-1 space-y-1">
            <label className="text-xs font-bold text-amber-950 flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5" />
              <span>Re-verify Staff Password to Authorize SMS Dispatch</span>
            </label>
            <input
              type="password"
              value={reauthPassword}
              onChange={(e) => setReauthPassword(e.target.value)}
              placeholder="Enter your portal login password"
              className="w-full px-3 py-2 rounded-xl border border-amber-300 bg-white text-xs focus:ring-2 focus:ring-[#1557B0] focus:outline-hidden"
            />
          </div>
          <button
            type="button"
            onClick={ensureStaffVerifiedIfNeeded}
            className="px-4 py-2 bg-[#082B63] hover:bg-[#1557B0] text-white text-xs font-bold rounded-xl cursor-pointer"
          >
            Unlock SMS Sending
          </button>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3">
        <button
          type="button"
          onClick={() => setActiveTab('results')}
          className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition-all cursor-pointer flex items-center gap-2 ${
            activeTab === 'results'
              ? 'bg-[#1557B0] text-white shadow-sm'
              : 'bg-white text-slate-600 border border-slate-200 hover:text-[#082B63]'
          }`}
        >
          <Send className="w-3.5 h-3.5" />
          <span>Send Term Results SMS</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('broadcast')}
          className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition-all cursor-pointer flex items-center gap-2 ${
            activeTab === 'broadcast'
              ? 'bg-[#1557B0] text-white shadow-sm'
              : 'bg-white text-slate-600 border border-slate-200 hover:text-[#082B63]'
          }`}
        >
          <Users className="w-3.5 h-3.5" />
          <span>Custom Broadcast SMS</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('gmail')}
          className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition-all cursor-pointer flex items-center gap-2 ${
            activeTab === 'gmail'
              ? 'bg-[#1557B0] text-white shadow-sm'
              : 'bg-white text-slate-600 border border-slate-200 hover:text-[#082B63]'
          }`}
        >
          <Mail className="w-3.5 h-3.5" />
          <span>Send via Gmail</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('logs')}
          className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition-all cursor-pointer flex items-center gap-2 ${
            activeTab === 'logs'
              ? 'bg-[#1557B0] text-white shadow-sm'
              : 'bg-white text-slate-600 border border-slate-200 hover:text-[#082B63]'
          }`}
        >
          <Clock className="w-3.5 h-3.5" />
          <span>SMS History ({dataService.getSmsLogs(150).length})</span>
        </button>
      </div>

      {/* TAB 1: Send Term Results SMS */}
      {activeTab === 'results' && (
        <div className="space-y-4">
          {/* Filters Bar */}
          <div className="bg-white rounded-2xl p-4 border border-slate-200/80 shadow-2xs grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
            <div>
              <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">Class</label>
              <select
                value={selectedClassId}
                onChange={(e) => {
                  setSelectedClassId(e.target.value);
                  setSelectedStudentIds(new Set());
                }}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold focus:ring-2 focus:ring-[#1557B0] focus:outline-hidden"
              >
                <option value="all">All Active Classes</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">Term</label>
              <select
                value={selectedTerm}
                onChange={(e) => setSelectedTerm(e.target.value as 'Term 1' | 'Term 2' | 'Term 3')}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold focus:ring-2 focus:ring-[#1557B0] focus:outline-hidden"
              >
                <option value="Term 1">Term 1</option>
                <option value="Term 2">Term 2</option>
                <option value="Term 3">Term 3</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
                Academic Year
              </label>
              <select
                value={selectedYear}
                onChange={(e) => setSelectedYear(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold font-mono focus:ring-2 focus:ring-[#1557B0] focus:outline-hidden"
              >
                {academicYearOptions.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
                Search Student
              </label>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Name or DHS ID..."
                  className="w-full pl-8 pr-3 py-2 rounded-xl border border-slate-200 text-xs focus:ring-2 focus:ring-[#1557B0] focus:outline-hidden"
                />
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 pb-1">
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={onlyWithResults}
                  onChange={(e) => setOnlyWithResults(e.target.checked)}
                  className="rounded border-slate-300 text-[#1557B0] focus:ring-[#1557B0]"
                />
                <span>Only with marks</span>
              </label>
            </div>
          </div>

          {/* Bulk Action Bar */}
          <div className="bg-white rounded-2xl px-4 py-3 border border-slate-200/80 shadow-2xs flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-bold text-[#082B63]">
                {activeStudents.length} learner{activeStudents.length === 1 ? '' : 's'} shown
              </span>
              <span className="text-slate-300">•</span>
              <span className="text-slate-600">
                {studentsWithPhonesCount} with valid guardian phone
              </span>
              <span className="text-slate-300">•</span>
              <button
                type="button"
                onClick={handleSelectAllValid}
                className="text-[#1557B0] hover:underline font-semibold cursor-pointer"
              >
                Select all with phone ({studentsWithPhonesCount})
              </button>
              {selectedStudentIds.size > 0 && (
                <button
                  type="button"
                  onClick={handleClearSelection}
                  className="text-slate-500 hover:underline font-semibold cursor-pointer"
                >
                  Clear ({selectedStudentIds.size})
                </button>
              )}
            </div>

            <button
              type="button"
              disabled={isSending || validSelectedCount === 0}
              onClick={handleSendSelectedResults}
              className="inline-flex items-center gap-2 px-4 py-2 bg-[#1557B0] hover:bg-[#082B63] disabled:bg-slate-300 text-white rounded-xl text-xs font-bold shadow-xs transition-all cursor-pointer disabled:cursor-not-allowed"
            >
              <Send className="w-3.5 h-3.5" />
              <span>
                {isSending
                  ? 'Sending Batch...'
                  : `Send Results SMS (${validSelectedCount} Selected)`}
              </span>
            </button>
          </div>

          {/* Student Result SMS Table */}
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[#082B63] uppercase text-[11px] font-bold">
                    <th className="py-3 px-3 w-10 text-center">Sel</th>
                    <th className="py-3 px-3">Candidate</th>
                    <th className="py-3 px-3 text-center">Subjects / Avg</th>
                    <th className="py-3 px-3 min-w-[230px]">Guardian Mobile (+263)</th>
                    <th className="py-3 px-3 min-w-[280px]">SMS Preview</th>
                    <th className="py-3 px-3 text-center">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {activeStudents.length > 0 ? (
                    activeStudents.map((row) => {
                      const { student, summary, gradeInfo, rawPhone, phoneCheck, previewText } = row;
                      const isChecked = selectedStudentIds.has(student.id);
                      const phoneChanged = rawPhone.trim() !== (student.guardianPhone || '').trim();
                      return (
                        <tr key={student.id} className="hover:bg-blue-50/25 align-top">
                          <td className="py-3 px-3 text-center">
                            <button
                              type="button"
                              onClick={() => toggleSelectStudent(student.id)}
                              className="p-1 text-[#1557B0] cursor-pointer"
                              aria-label={`Select ${student.name} ${student.surname}`}
                            >
                              {isChecked ? (
                                <CheckSquare className="w-4 h-4" />
                              ) : (
                                <Square className="w-4 h-4 text-slate-400" />
                              )}
                            </button>
                          </td>
                          <td className="py-3 px-3">
                            <div className="font-bold text-[#082B63]">
                              {student.name} {student.surname}
                            </div>
                            <div className="text-[11px] text-slate-500 font-mono">
                              {student.id} • {student.className}
                            </div>
                          </td>
                          <td className="py-3 px-3 text-center">
                            <div className="font-bold text-slate-800">
                              {summary.subjectCount} subj •{' '}
                              {summary.subjectCount > 0 ? `${summary.average}% (${gradeInfo.grade})` : '—'}
                            </div>
                            <div className="text-[10px] text-slate-500">
                              {summary.subjectCount >= 3 ? 'Ready & Verified' : 'Provisional'}
                            </div>
                          </td>
                          <td className="py-3 px-3">
                            <div className="flex items-center gap-1.5">
                              <div className="relative flex-1">
                                <Phone className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
                                <input
                                  type="tel"
                                  value={rawPhone}
                                  onChange={(e) =>
                                    setPhoneEdits((prev) => ({
                                      ...prev,
                                      [student.id]: e.target.value,
                                    }))
                                  }
                                  placeholder="077... or +263..."
                                  className="w-full pl-8 pr-2 py-1.5 rounded-lg border border-slate-200 font-mono text-xs focus:ring-2 focus:ring-[#1557B0] focus:outline-hidden"
                                />
                              </div>
                              {phoneChanged && (
                                <button
                                  type="button"
                                  onClick={() => handleSaveInlinePhone(student.id)}
                                  className="p-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer"
                                  title="Save phone number"
                                >
                                  <Save className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                            <div className="mt-1 text-[10px]">
                              {savingPhoneId === student.id ? (
                                <span className="text-emerald-700 font-semibold">Saved!</span>
                              ) : rawPhone ? (
                                phoneCheck.valid ? (
                                  <span className="text-emerald-700 font-mono">
                                    Ready: {phoneCheck.normalized}
                                  </span>
                                ) : (
                                  <span className="text-rose-600">Enter valid mobile number</span>
                                )
                              ) : (
                                <span className="text-amber-700">No guardian phone saved</span>
                              )}
                            </div>
                          </td>
                          <td className="py-3 px-3">
                            <div className="text-[11px] text-slate-700 bg-slate-50 border border-slate-200/80 rounded-lg p-2 leading-relaxed max-w-md">
                              {previewText}
                            </div>
                            <div className="text-[10px] text-slate-400 font-mono mt-0.5">
                              {previewText.length} chars ({Math.max(1, Math.ceil(previewText.length / 160))} SMS)
                            </div>
                          </td>
                          <td className="py-3 px-3 text-center">
                            <button
                              type="button"
                              disabled={isSending || !phoneCheck.valid}
                              onClick={() => handleSendSingleResult(row)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 bg-[#1557B0] hover:bg-[#082B63] disabled:bg-slate-200 disabled:text-slate-400 text-white rounded-lg text-xs font-bold transition-colors cursor-pointer disabled:cursor-not-allowed"
                            >
                              <Send className="w-3 h-3" />
                              <span>Send</span>
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  ) : (
                    <tr>
                      <td colSpan={6} className="py-10 text-center text-slate-400 italic">
                        No students match the selected class/term filters.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: Custom Broadcast SMS */}
      {activeTab === 'broadcast' && (
        <form
          onSubmit={handleSendBroadcast}
          className="bg-white rounded-2xl p-6 border border-slate-200/80 shadow-xs space-y-5 max-w-3xl"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Recipient Group</label>
              <select
                value={broadcastTarget}
                onChange={(e) =>
                  setBroadcastTarget(
                    e.target.value as 'class' | 'teachers' | 'students' | 'manual'
                  )
                }
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm font-semibold focus:ring-2 focus:ring-[#1557B0] focus:outline-hidden"
              >
                <option value="class">Parents / Guardians (Bulk or Class)</option>
                <option value="students">Students (Individual, Class, or All)</option>
                <option value="teachers">Teachers (Individual or All Faculty)</option>
                <option value="manual">Manual / Individual Mobile Number(s)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Message Category</label>
              <select
                value={broadcastCategory}
                onChange={(e) => setBroadcastCategory(e.target.value as SmsCategory)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm font-semibold focus:ring-2 focus:ring-[#1557B0] focus:outline-hidden"
              >
                <option value="announcement">School Announcement</option>
                <option value="results">Academic / Results Alert</option>
                <option value="fee_reminder">Fees / Admin Notice</option>
                <option value="custom">Custom Notice</option>
              </select>
            </div>
          </div>

          {(broadcastTarget === 'class' || broadcastTarget === 'students') && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Target Class Stream</label>
                <select
                  value={broadcastClassId}
                  onChange={(e) => {
                    setBroadcastClassId(e.target.value);
                    setBroadcastStudentId('all');
                  }}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm font-semibold focus:ring-2 focus:ring-[#1557B0] focus:outline-hidden"
                >
                  <option value="all">
                    {broadcastTarget === 'students'
                      ? 'All Enrolled Students'
                      : 'All Enrolled Students with Guardian Phone'}
                  </option>
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              {broadcastTarget === 'students' && (
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Specific Student (optional)
                  </label>
                  <select
                    value={broadcastStudentId}
                    onChange={(e) => setBroadcastStudentId(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm font-semibold focus:ring-2 focus:ring-[#1557B0] focus:outline-hidden"
                  >
                    <option value="all">All students in selected class</option>
                    {allEnrolledStudents
                      .filter((s) => broadcastClassId === 'all' || s.classId === broadcastClassId)
                      .map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} {s.surname} ({s.id})
                        </option>
                      ))}
                  </select>
                </div>
              )}
            </div>
          )}

          {broadcastTarget === 'teachers' && (
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Target Teacher(s)
              </label>
              <select
                value={broadcastTeacherId}
                onChange={(e) => setBroadcastTeacherId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm font-semibold focus:ring-2 focus:ring-[#1557B0] focus:outline-hidden"
              >
                <option value="all">All Active Teachers with Mobile Number</option>
                {dataService
                  .getTeachers()
                  .filter((t) => t.status === 'Active')
                  .map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.title} ({t.phone || 'No mobile saved'})
                    </option>
                  ))}
              </select>
            </div>
          )}

          {broadcastTarget === 'manual' && (
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Recipient Zimbabwean Mobile Number(s) (comma or newline separated)
              </label>
              <textarea
                rows={3}
                value={manualPhonesText}
                onChange={(e) => setManualPhonesText(e.target.value)}
                placeholder={'+263771234567\n0782345678\n0713456789'}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono text-xs focus:ring-2 focus:ring-[#1557B0] focus:outline-hidden"
              />
              {manualPhonesText.trim() && (() => {
                const parts = manualPhonesText
                  .split(/[\n,;]+/)
                  .map((n) => n.trim())
                  .filter(Boolean);
                const checked = parts.map((p) => ({ raw: p, ...smsService.normalizeZimbabwePhone(p) }));
                const validCount = checked.filter((c) => c.valid).length;
                const invalidCount = checked.length - validCount;
                const networks = Array.from(
                  new Set(checked.map((c) => c.network).filter(Boolean))
                );
                return (
                  <div className="mt-1.5 text-[11px] flex flex-wrap items-center gap-2">
                    <span className="text-emerald-700 font-semibold">
                      {validCount} valid +263 mobile{validCount === 1 ? '' : 's'}
                      {networks.length > 0 ? ` (${networks.join(', ')})` : ''}
                    </span>
                    {invalidCount > 0 && (
                      <span className="text-rose-600 font-semibold">
                        • {invalidCount} invalid (use +2637X or 07X)
                      </span>
                    )}
                  </div>
                );
              })()}
            </div>
          )}

          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
              <label className="block text-xs font-bold text-slate-700">Broadcast Message</label>
              {broadcastTarget === 'class' && (
                <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                  <Sparkles className="w-3 h-3 text-[#1557B0]" />
                  <span className="text-slate-500">Placeholders:</span>
                  {['{studentName}', '{studentId}', '{className}', '{average}', '{grade}'].map(
                    (tag) => (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => setBroadcastMessage((prev) => `${prev} ${tag}`)}
                        className="px-1.5 py-0.5 bg-blue-50 text-[#1557B0] rounded font-mono hover:bg-blue-100 cursor-pointer"
                      >
                        {tag}
                      </button>
                    )
                  )}
                </div>
              )}
            </div>
            <textarea
              rows={4}
              maxLength={640}
              required
              value={broadcastMessage}
              onChange={(e) => setBroadcastMessage(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs sm:text-sm leading-relaxed focus:ring-2 focus:ring-[#1557B0] focus:outline-hidden"
            />
            <div className="flex items-center justify-between text-[11px] text-slate-500 mt-1 font-mono">
              <span>{broadcastMessage.length} / 640 chars</span>
              <span>
                {Math.max(1, Math.ceil(broadcastMessage.length / 160))} SMS segment
                {Math.ceil(broadcastMessage.length / 160) === 1 ? '' : 's'}
              </span>
            </div>
          </div>

          {(() => {
            const singleManualTarget =
              broadcastTarget === 'manual'
                ? manualPhonesText
                    .split(/[\n,;]+/)
                    .map((n) => smsService.normalizeZimbabwePhone(n.trim()))
                    .filter((c) => c.valid)
                : [];
            const showPhoneFallback =
              broadcastTarget === 'manual' &&
              singleManualTarget.length === 1 &&
              broadcastMessage.trim().length > 0;

            return (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                {showPhoneFallback ? (
                  <a
                    href={`sms:${singleManualTarget[0].normalized}?body=${encodeURIComponent(
                      broadcastMessage.trim()
                    )}`}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-slate-100 hover:bg-slate-200 border border-slate-200 text-[#082B63] rounded-xl text-xs sm:text-sm font-semibold transition-colors"
                    title="Open your phone or device Messages app with this SMS pre-filled"
                  >
                    <Phone className="w-4 h-4 text-[#1557B0]" />
                    <span>Open Phone SMS App</span>
                  </a>
                ) : (
                  <span />
                )}
                <button
                  type="submit"
                  disabled={isSending}
                  className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#1557B0] hover:bg-[#082B63] disabled:opacity-50 text-white rounded-xl text-xs sm:text-sm font-bold shadow-sm transition-all cursor-pointer"
                >
                  <Send className="w-4 h-4" />
                  <span>{isSending ? 'Dispatching SMS...' : 'Send Broadcast SMS'}</span>
                </button>
              </div>
            );
          })()}
        </form>
      )}

      {/* TAB 3: Send via Gmail */}
      {activeTab === 'gmail' && (
        <div className="space-y-4 max-w-3xl">
          {/* Google Sign-In Connection Card */}
          <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="text-sm font-extrabold text-[#082B63] flex items-center gap-2">
                <Mail className="w-4.5 h-4.5 text-[#1557B0]" />
                <span>
                  {gmailAuth.connected
                    ? `Connected to Gmail (${gmailAuth.email})`
                    : 'Connect Your Google Gmail Account'}
                </span>
              </div>
              <p className="text-xs text-slate-500">
                {gmailAuth.connected
                  ? 'Emails are delivered directly through your authorized Gmail inbox with confirmation before sending.'
                  : 'Sign in with Google to authorize sending official reports and messages via Gmail.'}
              </p>
            </div>

            {gmailAuth.connected ? (
              <button
                type="button"
                onClick={() => gmailService.disconnectGmailAccount()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-200 cursor-pointer self-start sm:self-auto"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Disconnect Google</span>
              </button>
            ) : (
              <GoogleSignInButton
                onClick={handleConnectGoogleGmail}
                disabled={gmailConnecting}
                label={gmailConnecting ? 'Connecting...' : 'Sign in with Google'}
              />
            )}
          </div>

          {/* Gmail Compose Form */}
          <form
            onSubmit={handleRequestGmailSend}
            className="bg-white rounded-2xl p-6 border border-slate-200/80 shadow-xs space-y-4"
          >
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Optional: Load Student Term Result Report ({selectedTerm} {selectedYear})
              </label>
              <select
                value={gmailStudentId}
                onChange={(e) => handleLoadStudentTemplateIntoGmail(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm font-semibold focus:ring-2 focus:ring-[#1557B0] focus:outline-hidden"
              >
                <option value="">-- Write a custom email message --</option>
                {allEnrolledStudents.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} {s.surname} ({s.id}) • {s.className}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Recipient Email Address(es) (comma or newline separated)
              </label>
              <textarea
                rows={2}
                required
                value={gmailToText}
                onChange={(e) => setGmailToText(e.target.value)}
                placeholder="nyashamunda8002@gmail.com"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono text-xs sm:text-sm focus:ring-2 focus:ring-[#1557B0] focus:outline-hidden"
              />
              <div className="text-[11px] text-slate-500 mt-1">
                {parsedGmailRecipients.length > 0
                  ? `${parsedGmailRecipients.length} valid email recipient(s) ready`
                  : 'Enter a valid email address such as nyashamunda8002@gmail.com'}
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Email Subject</label>
              <input
                type="text"
                required
                value={gmailSubject}
                onChange={(e) => setGmailSubject(e.target.value)}
                placeholder="Subject line..."
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs sm:text-sm focus:ring-2 focus:ring-[#1557B0] focus:outline-hidden"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Message Body</label>
              <textarea
                rows={6}
                required
                value={gmailBody}
                onChange={(e) => setGmailBody(e.target.value)}
                placeholder="Write your email message here or select a student above to auto-fill their Term Report..."
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs sm:text-sm leading-relaxed focus:ring-2 focus:ring-[#1557B0] focus:outline-hidden"
              />
            </div>

            {gmailStudentId && (
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={gmailIncludeHtmlReport}
                  onChange={(e) => setGmailIncludeHtmlReport(e.target.checked)}
                  className="rounded border-slate-300 text-[#1557B0] focus:ring-[#1557B0]"
                />
                <FileText className="w-3.5 h-3.5 text-[#1557B0]" />
                <span>Include formatted Dadaya High School HTML report table</span>
              </label>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
              {parsedGmailRecipients.length > 0 && gmailSubject.trim() && gmailBody.trim() ? (
                <a
                  href={`mailto:${parsedGmailRecipients.join(',')}?subject=${encodeURIComponent(
                    gmailSubject.trim()
                  )}&body=${encodeURIComponent(gmailBody.trim())}`}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-slate-100 hover:bg-slate-200 border border-slate-200 text-[#082B63] rounded-xl text-xs sm:text-sm font-semibold transition-colors"
                  title="Open your device email app with this message pre-filled"
                >
                  <Mail className="w-4 h-4 text-[#1557B0]" />
                  <span>Open Email App</span>
                </a>
              ) : (
                <span />
              )}
              <button
                type="submit"
                disabled={
                  !gmailAuth.connected ||
                  parsedGmailRecipients.length === 0 ||
                  !gmailSubject.trim() ||
                  !gmailBody.trim()
                }
                className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#1557B0] hover:bg-[#082B63] disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-xl text-xs sm:text-sm font-bold shadow-sm transition-all cursor-pointer"
              >
                <Send className="w-4 h-4" />
                <span>Send via Gmail</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* TAB 4: SMS Dispatch Logs */}
      {activeTab === 'logs' && (
        <div className="space-y-4">
          <div className="bg-white rounded-2xl p-4 border border-slate-200/80 shadow-2xs flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={logSearch}
                onChange={(e) => setLogSearch(e.target.value)}
                placeholder="Search phone, student ID, recipient, or text..."
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-xs focus:ring-2 focus:ring-[#1557B0] focus:outline-hidden"
              />
            </div>
            <select
              value={logStatusFilter}
              onChange={(e) => setLogStatusFilter(e.target.value as any)}
              className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold focus:ring-2 focus:ring-[#1557B0] focus:outline-hidden"
            >
              <option value="all">All Statuses</option>
              <option value="Sent">Sent (Live)</option>
              <option value="Sandbox">Sandbox Preview</option>
              <option value="Failed">Failed</option>
            </select>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[#082B63] uppercase text-[11px] font-bold">
                    <th className="py-3 px-4">Time</th>
                    <th className="py-3 px-4">Recipient & Phone</th>
                    <th className="py-3 px-4">Student</th>
                    <th className="py-3 px-4">Category / Provider</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4">Message</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {smsLogs.length > 0 ? (
                    smsLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-slate-50/60 align-top">
                        <td className="py-3 px-4 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                          {new Date(log.createdAt).toLocaleString('en-GB', {
                            day: '2-digit',
                            month: 'short',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-bold text-slate-900">{log.recipientName}</div>
                          <div className="font-mono text-[11px] text-[#1557B0]">{log.recipientPhone}</div>
                          {log.recipientRole && (
                            <div className="text-[10px] capitalize font-semibold text-slate-500">
                              {log.recipientRole}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          {log.studentName ? (
                            <div>
                              <div className="font-semibold text-slate-800">{log.studentName}</div>
                              <div className="text-[11px] text-slate-500 font-mono">
                                {log.studentId} {log.className ? `• ${log.className}` : ''}
                              </div>
                            </div>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          <div className="capitalize font-semibold text-slate-700">
                            {log.category === 'otp' ? 'Password Reset OTP' : log.category.replace('_', ' ')}
                          </div>
                          <div className="text-[10px] font-mono text-slate-500 uppercase">
                            {log.provider} • {log.senderId || 'InboxIQ'} • {log.sentBy}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold border ${
                              log.status === 'Sent' || log.status === 'Queued'
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                : log.status === 'Sandbox'
                                ? 'bg-amber-50 text-amber-800 border-amber-200'
                                : 'bg-rose-50 text-rose-800 border-rose-200'
                            }`}
                          >
                            {log.status}
                          </span>
                          {log.errorMessage && (
                            <div className="text-[10px] text-rose-600 mt-1 max-w-[160px]">
                              {log.errorMessage}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 max-w-sm text-[11px] text-slate-600 leading-relaxed">
                          {log.message}
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={6} className="py-12 text-center text-slate-400 italic">
                        No SMS notifications dispatched yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
      <GmailConfirmDialog
        isOpen={showGmailConfirm}
        senderEmail={gmailAuth.email}
        recipients={parsedGmailRecipients}
        subject={gmailSubject.trim()}
        bodyPreview={gmailBody.trim()}
        isSending={gmailSending}
        onCancel={() => setShowGmailConfirm(false)}
        onConfirm={handleConfirmedGmailSend}
      />
    </div>
  );
};

export default SmsGatewayView;
