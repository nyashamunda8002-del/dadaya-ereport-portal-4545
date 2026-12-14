import React, { useState, useEffect } from 'react';
import {
  X,
  Mail,
  Send,
  CheckCircle2,
  AlertCircle,
  Sparkles,
  LogOut,
  FileText,
} from 'lucide-react';
import dataService from '../services/dataService';
import gmailService from '../services/gmailService';
import { useAuth } from '../context/AuthContext';
import GoogleSignInButton from './GoogleSignInButton';
import GmailConfirmDialog from './GmailConfirmDialog';

interface SendResultEmailModalProps {
  isOpen: boolean;
  studentId: string | null;
  term: 'Term 1' | 'Term 2' | 'Term 3';
  academicYear?: string;
  onClose: () => void;
}

export const SendResultEmailModal: React.FC<SendResultEmailModalProps> = ({
  isOpen,
  studentId,
  term,
  academicYear,
  onClose,
}) => {
  const { currentUser, role } = useAuth();
  const student = studentId ? dataService.getStudentById(studentId) : undefined;
  const resolvedYear = academicYear || dataService.getSettings().currentAcademicYear || '2026';

  const [gmailAuth, setGmailAuth] = useState(gmailService.getGmailAuthState());
  const [recipientEmail, setRecipientEmail] = useState('');
  const [subject, setSubject] = useState('');
  const [textBody, setTextBody] = useState('');
  const [includeHtmlReport, setIncludeHtmlReport] = useState(true);
  const [isConnecting, setIsConnecting] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    return gmailService.subscribeGmailAuth(setGmailAuth);
  }, []);

  useEffect(() => {
    if (!isOpen || !student) return;
    const isInternalAddress = (student.email || '').toLowerCase().endsWith('@student.dadaya.ac.zw');
    setRecipientEmail(isInternalAddress ? '' : student.email || '');
    const template = gmailService.buildStudentResultEmailContent(student.id, term, resolvedYear);
    setSubject(template.subject);
    setTextBody(template.textBody);
    setIncludeHtmlReport(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    setShowConfirm(false);
  }, [isOpen, student?.id, term, resolvedYear]);

  if (!isOpen || !student) return null;

  const emailValid = gmailService.isValidEmail(recipientEmail);

  const handleGoogleConnect = async () => {
    setErrorMsg(null);
    setIsConnecting(true);
    try {
      await gmailService.connectGmailAccount();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Google Sign-In was cancelled or failed.');
    } finally {
      setIsConnecting(false);
    }
  };

  const handleRequestSend = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!gmailAuth.connected) {
      setErrorMsg('Please Sign in with Google first to authorize sending via Gmail.');
      return;
    }
    if (!emailValid) {
      setErrorMsg('Please enter a valid recipient email address (e.g. nyashamunda8002@gmail.com).');
      return;
    }
    if (!subject.trim() || !textBody.trim()) {
      setErrorMsg('Subject and message body are required.');
      return;
    }
    setShowConfirm(true);
  };

  const handleConfirmedSend = async () => {
    setIsSending(true);
    setErrorMsg(null);

    const template = gmailService.buildStudentResultEmailContent(student.id, term, resolvedYear);
    const res = await gmailService.sendGmailMessage({
      to: recipientEmail.trim(),
      subject: subject.trim(),
      textBody: textBody.trim(),
      htmlBody: includeHtmlReport ? template.htmlBody : undefined,
    });

    setIsSending(false);
    setShowConfirm(false);

    if (res.success) {
      dataService.logActivity({
        user: currentUser?.displayName || 'Staff',
        role: role === 'admin' ? 'admin' : 'teacher',
        action: `Sent term report via Gmail to ${recipientEmail.trim()}`,
        details: `${student.name} ${student.surname} (${student.id}) • ${term} ${resolvedYear} • From ${
          gmailAuth.email || 'Gmail'
        }`,
      });
      setSuccessMsg(
        `Email sent successfully via Gmail (${gmailAuth.email || 'connected account'}) to ${recipientEmail.trim()}.`
      );
    } else {
      setErrorMsg(res.error || 'Could not send email via Gmail.');
    }
  };

  return (
    <>
      <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
        <div className="bg-white rounded-2xl max-w-xl w-full p-6 shadow-2xl border border-slate-200 space-y-4 max-h-[92vh] overflow-y-auto">
          <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
            <div>
              <h3 className="text-base sm:text-lg font-extrabold text-[#082B63] flex items-center gap-2">
                <Mail className="w-5 h-5 text-[#1557B0]" />
                <span>Send Term Results via Gmail</span>
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                {student.name} {student.surname} ({student.id}) • {student.className} • {term}{' '}
                {resolvedYear}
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

          {/* Google Gmail Auth Status */}
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-3">
            {gmailAuth.connected ? (
              <>
                <div className="text-xs">
                  <div className="font-bold text-emerald-800 flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-emerald-500" />
                    <span>Gmail Connected</span>
                  </div>
                  <div className="text-slate-600 font-mono text-[11px] mt-0.5">
                    Sending as: {gmailAuth.email}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => gmailService.disconnectGmailAccount()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-700 bg-white hover:bg-slate-100 border border-slate-200 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Disconnect</span>
                </button>
              </>
            ) : (
              <>
                <div className="text-xs text-slate-700">
                  <div className="font-bold text-[#082B63]">Connect Your Gmail Account</div>
                  <div className="text-[11px] text-slate-500">
                    Sign in with Google to send this report directly from Gmail.
                  </div>
                </div>
                <GoogleSignInButton
                  onClick={handleGoogleConnect}
                  disabled={isConnecting}
                  label={isConnecting ? 'Connecting...' : 'Sign in with Google'}
                />
              </>
            )}
          </div>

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

          <form onSubmit={handleRequestSend} className="space-y-3.5">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Recipient Email Address
              </label>
              <input
                type="email"
                required
                value={recipientEmail}
                onChange={(e) => setRecipientEmail(e.target.value)}
                placeholder="e.g. nyashamunda8002@gmail.com"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs sm:text-sm font-mono focus:ring-2 focus:ring-[#1557B0] focus:outline-hidden"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Email Subject</label>
              <input
                type="text"
                required
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs sm:text-sm focus:ring-2 focus:ring-[#1557B0] focus:outline-hidden"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-bold text-slate-700">Email Body</label>
                <button
                  type="button"
                  onClick={() => {
                    const tpl = gmailService.buildStudentResultEmailContent(
                      student.id,
                      term,
                      resolvedYear
                    );
                    setSubject(tpl.subject);
                    setTextBody(tpl.textBody);
                  }}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#1557B0] hover:underline cursor-pointer"
                >
                  <Sparkles className="w-3 h-3" />
                  <span>Reset Report Template</span>
                </button>
              </div>
              <textarea
                rows={7}
                required
                value={textBody}
                onChange={(e) => setTextBody(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs leading-relaxed font-mono focus:ring-2 focus:ring-[#1557B0] focus:outline-hidden"
              />
            </div>

            <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={includeHtmlReport}
                onChange={(e) => setIncludeHtmlReport(e.target.checked)}
                className="rounded border-slate-300 text-[#1557B0] focus:ring-[#1557B0]"
              />
              <FileText className="w-3.5 h-3.5 text-[#1557B0]" />
              <span>Include formatted Dadaya High School HTML report table</span>
            </label>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
              {emailValid && subject.trim() && textBody.trim() ? (
                <a
                  href={`mailto:${recipientEmail.trim()}?subject=${encodeURIComponent(
                    subject.trim()
                  )}&body=${encodeURIComponent(textBody.trim())}`}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold text-[#082B63] bg-slate-100 hover:bg-slate-200 border border-slate-200 transition-colors"
                  title="Open your device email app with this report pre-filled"
                >
                  <Mail className="w-3.5 h-3.5 text-[#1557B0]" />
                  <span>Open Email App</span>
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
                  disabled={!gmailAuth.connected || !emailValid || !subject.trim() || !textBody.trim()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold text-white bg-[#1557B0] hover:bg-[#082B63] disabled:opacity-50 disabled:cursor-not-allowed shadow-sm cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Send via Gmail</span>
                </button>
              </div>
            </div>
          </form>
        </div>
      </div>

      <GmailConfirmDialog
        isOpen={showConfirm}
        senderEmail={gmailAuth.email}
        recipients={recipientEmail.trim() ? [recipientEmail.trim()] : []}
        subject={subject.trim()}
        bodyPreview={textBody.trim()}
        isSending={isSending}
        onCancel={() => setShowConfirm(false)}
        onConfirm={handleConfirmedSend}
      />
    </>
  );
};

export default SendResultEmailModal;
