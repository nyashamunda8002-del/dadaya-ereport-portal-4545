import React, { useState, useEffect } from 'react';
import {
  X,
  Send,
  Phone,
  CheckCircle2,
  AlertCircle,
  MessageSquare,
  Lock,
  Sparkles,
} from 'lucide-react';
import dataService from '../services/dataService';
import smsService, { SmsGatewayStatus } from '../services/smsService';
import { useAuth } from '../context/AuthContext';

interface SendResultSmsModalProps {
  isOpen: boolean;
  studentId: string | null;
  term: 'Term 1' | 'Term 2' | 'Term 3';
  academicYear?: string;
  onClose: () => void;
}

export const SendResultSmsModal: React.FC<SendResultSmsModalProps> = ({
  isOpen,
  studentId,
  term,
  academicYear,
  onClose,
}) => {
  const { currentUser, role } = useAuth();
  const student = studentId ? dataService.getStudentById(studentId) : undefined;
  const resolvedYear = academicYear || dataService.getSettings().currentAcademicYear || '2026';

  const [phone, setPhone] = useState('');
  const [message, setMessage] = useState('');
  const [gatewayStatus, setGatewayStatus] = useState<SmsGatewayStatus | null>(null);
  const [isSending, setIsSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [needsReauth, setNeedsReauth] = useState(false);
  const [reauthPassword, setReauthPassword] = useState('');

  useEffect(() => {
    if (!isOpen || !student) return;
    setPhone(student.guardianPhone || '');
    setMessage(dataService.buildStudentResultSmsText(student.id, term, resolvedYear));
    setErrorMsg(null);
    setSuccessMsg(null);
    setNeedsReauth(false);
    setReauthPassword('');
    smsService.getSmsGatewayStatus().then(setGatewayStatus);
  }, [isOpen, student?.id, term, resolvedYear]);

  if (!isOpen || !student) return null;

  const phoneCheck = smsService.normalizeZimbabwePhone(phone);
  const segments = Math.max(1, Math.ceil(message.length / 160));
  const staffRole: 'admin' | 'teacher' = role === 'admin' ? 'admin' : 'teacher';

  const handleSavePhoneAndSend = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!phoneCheck.valid) {
      setErrorMsg('Enter a valid Zimbabwe or international mobile number (e.g. 0771234567 or +263771234567).');
      return;
    }

    if (!message.trim()) {
      setErrorMsg('SMS message text cannot be empty.');
      return;
    }

    // Save normalized guardian phone back to the student record if changed
    if (phoneCheck.normalized !== (student.guardianPhone || '').trim()) {
      dataService.updateStudent(
        student.id,
        { guardianPhone: phoneCheck.normalized },
        currentUser?.displayName || 'Staff'
      );
    }

    setIsSending(true);
    if (needsReauth && reauthPassword.trim()) {
      const authRes = await smsService.authenticateStaffSession({
        role: staffRole,
        email: currentUser?.email || (staffRole === 'admin' ? 'admin@dadaya.ac.zw' : ''),
        password: reauthPassword.trim(),
      });
      if (!authRes.success) {
        setIsSending(false);
        setErrorMsg(authRes.error || 'Incorrect staff password.');
        return;
      }
      setNeedsReauth(false);
    }

    const res = await smsService.sendSmsBatch(
      [
        {
          to: phoneCheck.normalized,
          message: message.trim(),
          recipientName: student.guardianName || `${student.name} ${student.surname} Guardian`,
          studentId: student.id,
          studentName: `${student.name} ${student.surname}`,
          classId: student.classId,
          className: student.className,
        },
      ],
      {
        category: 'results',
        sentBy: currentUser?.displayName || 'Staff',
        sentByRole: staffRole,
      }
    );

    setIsSending(false);

    if (res.requiresReauth) {
      setNeedsReauth(true);
      setErrorMsg('Please confirm your staff password below to authorize SMS dispatch.');
      return;
    }

    if (res.success && res.sentCount > 0) {
      const modeText =
        res.mode === 'sandbox'
          ? 'dispatched in Gateway Sandbox Preview mode and logged'
          : `sent live via ${res.provider}`;
      setSuccessMsg(`Result SMS to ${phoneCheck.normalized} ${modeText}.`);
    } else {
      setErrorMsg(res.results?.[0]?.error || res.error || 'Could not deliver SMS.');
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-slate-200 space-y-4">
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
          <div>
            <h3 className="text-base sm:text-lg font-extrabold text-[#082B63] flex items-center gap-2">
              <MessageSquare className="w-5 h-5 text-[#1557B0]" />
              <span>Send Results via SMS</span>
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {student.name} {student.surname} ({student.id}) • {student.className} • {term} {resolvedYear}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {gatewayStatus && (
          <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs">
            <div className="flex items-center gap-2">
              <span
                className={`w-2 h-2 rounded-full ${
                  gatewayStatus.mode === 'live' ? 'bg-emerald-500' : 'bg-amber-500'
                }`}
              />
              <span className="font-semibold text-slate-700">
                Gateway: <span className="uppercase font-mono">{gatewayStatus.provider}</span>
              </span>
            </div>
            <span className="text-[11px] font-semibold text-slate-500">
              {gatewayStatus.mode === 'live' ? 'Live Delivery' : 'Sandbox Preview'}
            </span>
          </div>
        )}

        {errorMsg && (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {successMsg && (
          <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{successMsg}</span>
          </div>
        )}

        <form onSubmit={handleSavePhoneAndSend} className="space-y-4">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              Parent / Guardian Mobile Number
            </label>
            <div className="relative">
              <Phone className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="tel"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="e.g. 0771234567 or +263771234567"
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-xs sm:text-sm font-mono focus:ring-2 focus:ring-[#1557B0] focus:outline-hidden"
              />
            </div>
            <div className="flex items-center justify-between mt-1 text-[11px]">
              <span className="text-slate-500">
                {student.guardianName ? `Guardian: ${student.guardianName}` : 'Updates saved automatically to student record'}
              </span>
              {phone && (
                <span className={phoneCheck.valid ? 'text-emerald-700 font-mono font-semibold' : 'text-amber-700'}>
                  {phoneCheck.valid ? `E.164: ${phoneCheck.normalized}` : 'Invalid format'}
                </span>
              )}
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-xs font-bold text-slate-700">SMS Message Content</label>
              <button
                type="button"
                onClick={() =>
                  setMessage(dataService.buildStudentResultSmsText(student.id, term, resolvedYear))
                }
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#1557B0] hover:underline cursor-pointer"
              >
                <Sparkles className="w-3 h-3" />
                <span>Reset to Result Template</span>
              </button>
            </div>
            <textarea
              rows={4}
              maxLength={640}
              required
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs sm:text-sm leading-relaxed focus:ring-2 focus:ring-[#1557B0] focus:outline-hidden"
            />
            <div className="flex items-center justify-between text-[11px] text-slate-500 mt-1 font-mono">
              <span>{message.length} / 640 chars</span>
              <span>
                {segments} SMS segment{segments === 1 ? '' : 's'}
              </span>
            </div>
          </div>

          {needsReauth && (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 space-y-2">
              <label className="text-xs font-bold text-amber-900 flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5" />
                <span>Confirm Staff Password ({currentUser?.email || staffRole})</span>
              </label>
              <input
                type="password"
                required
                value={reauthPassword}
                onChange={(e) => setReauthPassword(e.target.value)}
                placeholder="Enter your portal login password"
                className="w-full px-3 py-2 rounded-lg border border-amber-300 bg-white text-xs focus:ring-2 focus:ring-[#1557B0] focus:outline-hidden"
              />
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
            {phoneCheck.valid && message.trim() ? (
              <a
                href={`sms:${phoneCheck.normalized}?body=${encodeURIComponent(message.trim())}`}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold text-[#082B63] bg-slate-100 hover:bg-slate-200 border border-slate-200 transition-colors"
                title="Open your phone or device Messages app with this SMS pre-filled"
              >
                <Phone className="w-3.5 h-3.5 text-[#1557B0]" />
                <span>Open Phone SMS App</span>
              </a>
            ) : (
              <span />
            )}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 cursor-pointer"
              >
                Close
              </button>
              <button
                type="submit"
                disabled={isSending || !phoneCheck.valid || !message.trim()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold text-white bg-[#1557B0] hover:bg-[#082B63] disabled:opacity-50 disabled:cursor-not-allowed shadow-sm cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{isSending ? 'Sending SMS...' : 'Send via Gateway'}</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};

export default SendResultSmsModal;
