import React, { useState, useEffect } from 'react';
import {
  MessageSquare,
  Phone,
  Send,
  CheckCircle2,
  AlertCircle,
  Lock,
  ArrowRight,
  User,
} from 'lucide-react';
import smsService, { SmsGatewayStatus } from '../services/smsService';
import { useAuth } from '../context/AuthContext';
import { SmsCategory } from '../types';

interface TeacherQuickSmsCardProps {
  onOpenFullHub: () => void;
}

export const TeacherQuickSmsCard: React.FC<TeacherQuickSmsCardProps> = ({ onOpenFullHub }) => {
  const { currentUser, role } = useAuth();
  const staffRole: 'admin' | 'teacher' = role === 'admin' ? 'admin' : 'teacher';

  const [phoneInput, setPhoneInput] = useState('');
  const [recipientName, setRecipientName] = useState('');
  const [category, setCategory] = useState<SmsCategory>('announcement');
  const [message, setMessage] = useState('');
  const [gatewayStatus, setGatewayStatus] = useState<SmsGatewayStatus | null>(null);
  const [isSending, setIsSending] = useState(false);
  const [needsReauth, setNeedsReauth] = useState(false);
  const [reauthPassword, setReauthPassword] = useState('');
  const [notice, setNotice] = useState<{
    type: 'success' | 'warning' | 'error';
    text: string;
  } | null>(null);

  useEffect(() => {
    smsService.getSmsGatewayStatus().then(setGatewayStatus);
  }, []);

  const parsedNumbers = phoneInput
    .split(/[\n,;]+/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((raw) => ({ raw, ...smsService.normalizeZimbabwePhone(raw) }));

  const validTargets = parsedNumbers.filter((p) => p.valid);
  const invalidTargets = parsedNumbers.filter((p) => !p.valid);
  const segments = Math.max(1, Math.ceil(message.length / 160));

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);

    if (validTargets.length === 0) {
      setNotice({
        type: 'error',
        text: 'Please enter at least one valid Zimbabwean mobile number (e.g. 0711335609 or +263771234567).',
      });
      return;
    }

    if (invalidTargets.length > 0) {
      setNotice({
        type: 'error',
        text: `Invalid number(s): ${invalidTargets.map((i) => i.raw).join(', ')}. Use 071/073/077/078 or +263 format.`,
      });
      return;
    }

    if (!message.trim()) {
      setNotice({
        type: 'error',
        text: 'Please enter an SMS message to send.',
      });
      return;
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
        setNotice({
          type: 'error',
          text: authRes.error || 'Incorrect staff password.',
        });
        return;
      }
      setNeedsReauth(false);
      setReauthPassword('');
    }

    const res = await smsService.sendSmsBatch(
      validTargets.map((target) => ({
        to: target.normalized,
        message: message.trim(),
        recipientName:
          validTargets.length === 1 && recipientName.trim()
            ? recipientName.trim()
            : target.normalized,
        recipientRole: 'manual' as const,
      })),
      {
        category,
        sentBy: currentUser?.displayName || 'Teacher',
        sentByRole: staffRole,
      }
    );

    setIsSending(false);

    if (res.requiresReauth) {
      setNeedsReauth(true);
      setNotice({
        type: 'warning',
        text: 'Please confirm your login password below to authorize SMS sending.',
      });
      return;
    }

    if (res.duplicateCount && res.duplicateCount > 0 && res.sentCount === 0) {
      setNotice({
        type: 'warning',
        text: `Duplicate prevented: ${res.duplicateCount} identical message(s) were recently sent and skipped.`,
      });
      return;
    }

    if (res.success && res.sentCount > 0) {
      const isLive = res.mode === 'live';
      const dupSuffix =
        res.duplicateCount && res.duplicateCount > 0
          ? ` (${res.duplicateCount} duplicate skipped)`
          : '';
      setNotice({
        type: isLive ? 'success' : 'warning',
        text: isLive
          ? `Sent ${res.sentCount} SMS live via ${res.provider} (Sender: ${res.senderId || 'InboxIQ'})${dupSuffix}.`
          : `Processed ${res.sentCount} SMS in Sandbox Preview mode (live InboxIQ credentials not configured yet)${dupSuffix}. Logged to SMS History.`,
      });
      setMessage('');
      setPhoneInput('');
      setRecipientName('');
    } else {
      setNotice({
        type: 'error',
        text:
          res.results?.find((r) => r.error)?.error ||
          res.error ||
          'Failed to send SMS. Check recipient number and gateway status.',
      });
    }
  };

  return (
    <section
      id="teacher-quick-sms"
      className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden"
    >
      <div className="px-5 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3 bg-gradient-to-r from-slate-50 to-blue-50/50">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-[#1557B0] text-white flex items-center justify-center shrink-0">
            <MessageSquare className="w-4.5 h-4.5" />
          </div>
          <div>
            <h2 className="text-sm sm:text-base font-bold text-[#082B63] leading-tight">
              Quick Send SMS
            </h2>
            <p className="text-[11px] text-slate-500">
              Add any Zimbabwean mobile number to send an SMS right from your desktop.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          {gatewayStatus && (
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-600">
              <span
                className={`w-2 h-2 rounded-full ${
                  gatewayStatus.mode === 'live' ? 'bg-emerald-500' : 'bg-amber-500'
                }`}
              />
              <span>
                {gatewayStatus.senderId || 'InboxIQ'} •{' '}
                {gatewayStatus.mode === 'live' ? 'Live' : 'Sandbox'}
              </span>
            </span>
          )}
          <button
            type="button"
            onClick={onOpenFullHub}
            className="inline-flex items-center gap-1 text-xs font-bold text-[#1557B0] hover:text-[#082B63] cursor-pointer"
          >
            <span>Full SMS Hub</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <form onSubmit={handleSend} className="p-5 space-y-4">
        {notice && (
          <div
            className={`p-3 rounded-xl border text-xs flex items-start gap-2 ${
              notice.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : notice.type === 'warning'
                ? 'bg-amber-50 border-amber-200 text-amber-900'
                : 'bg-rose-50 border-rose-200 text-rose-800'
            }`}
          >
            {notice.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            )}
            <span>{notice.text}</span>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3.5">
          <div className="md:col-span-5">
            <label className="block text-[11px] font-bold text-slate-600 uppercase tracking-wider mb-1">
              Recipient Mobile Number(s) *
            </label>
            <div className="relative">
              <Phone className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                id="teacher-quick-sms-phone"
                required
                value={phoneInput}
                onChange={(e) => setPhoneInput(e.target.value)}
                placeholder="e.g. 0711335609 or +263771234567"
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-xs sm:text-sm font-mono focus:ring-2 focus:ring-[#1557B0] focus:outline-hidden"
              />
            </div>
            {parsedNumbers.length > 0 && (
              <div className="mt-1.5 flex flex-wrap gap-1.5 text-[11px]">
                {validTargets.map((item) => (
                  <span
                    key={item.normalized}
                    className="inline-flex items-center gap-1 text-emerald-700 font-mono font-semibold"
                  >
                    <CheckCircle2 className="w-3 h-3" />
                    {item.normalized}
                    {item.network ? ` (${item.network})` : ''}
                  </span>
                ))}
                {invalidTargets.map((item) => (
                  <span
                    key={item.raw}
                    className="inline-flex items-center gap-1 text-rose-600 font-mono"
                  >
                    <AlertCircle className="w-3 h-3" />
                    Invalid: {item.raw}
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="md:col-span-4">
            <label className="block text-[11px] font-bold text-slate-600 uppercase tracking-wider mb-1">
              Recipient Name (Optional)
            </label>
            <div className="relative">
              <User className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={recipientName}
                onChange={(e) => setRecipientName(e.target.value)}
                placeholder="e.g. Parent / Guardian"
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-xs sm:text-sm focus:ring-2 focus:ring-[#1557B0] focus:outline-hidden"
              />
            </div>
          </div>

          <div className="md:col-span-3">
            <label className="block text-[11px] font-bold text-slate-600 uppercase tracking-wider mb-1">
              Category
            </label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as SmsCategory)}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm font-medium focus:ring-2 focus:ring-[#1557B0] focus:outline-hidden"
            >
              <option value="announcement">Announcement</option>
              <option value="results">Results Update</option>
              <option value="fee_reminder">Fee Reminder</option>
              <option value="custom">Custom</option>
            </select>
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between mb-1">
            <label className="block text-[11px] font-bold text-slate-600 uppercase tracking-wider">
              Message *
            </label>
            <span className="text-[11px] font-mono text-slate-500">
              {message.length}/640 • {segments} segment{segments === 1 ? '' : 's'}
            </span>
          </div>
          <textarea
            rows={2}
            maxLength={640}
            required
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Type your SMS message here... (Separate multiple numbers with commas above)"
            className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs sm:text-sm focus:ring-2 focus:ring-[#1557B0] focus:outline-hidden"
          />
        </div>

        {needsReauth && (
          <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 space-y-1.5">
            <label className="text-xs font-bold text-amber-900 flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5" />
              <span>Confirm Password ({currentUser?.email || staffRole})</span>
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

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div>
            {validTargets.length === 1 && message.trim() && (
              <a
                href={`sms:${validTargets[0].normalized}?body=${encodeURIComponent(message.trim())}`}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold text-[#082B63] bg-slate-100 hover:bg-slate-200 border border-slate-200 transition-colors"
              >
                <Phone className="w-3.5 h-3.5 text-[#1557B0]" />
                <span>Open Phone SMS App</span>
              </a>
            )}
          </div>
          <button
            type="submit"
            disabled={isSending || validTargets.length === 0 || invalidTargets.length > 0 || !message.trim()}
            className="inline-flex items-center gap-1.5 px-5 py-2.5 bg-[#1557B0] hover:bg-[#082B63] disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-xl text-xs font-bold shadow-xs transition-all cursor-pointer active:scale-[0.98]"
          >
            <Send className="w-3.5 h-3.5" />
            <span>
              {isSending
                ? 'Sending...'
                : validTargets.length > 1
                ? `Send to ${validTargets.length} Numbers`
                : 'Send SMS'}
            </span>
          </button>
        </div>
      </form>
    </section>
  );
};

export default TeacherQuickSmsCard;
