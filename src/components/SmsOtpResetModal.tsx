import React, { useState, useEffect } from 'react';
import {
  X,
  MessageSquare,
  ShieldCheck,
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import smsService from '../services/smsService';
import dataService from '../services/dataService';
import { syncTeacherAccountToFirebaseAuth } from '../services/teacherPasswordResetService';

interface SmsOtpResetModalProps {
  isOpen: boolean;
  role: 'teacher' | 'student';
  initialIdentifier?: string;
  onClose: () => void;
  onComplete?: (identifier: string) => void;
}

export const SmsOtpResetModal: React.FC<SmsOtpResetModalProps> = ({
  isOpen,
  role,
  initialIdentifier = '',
  onClose,
  onComplete,
}) => {
  const [step, setStep] = useState<'request' | 'verify' | 'done'>('request');
  const [identifier, setIdentifier] = useState(initialIdentifier);
  const [maskedPhone, setMaskedPhone] = useState('');
  const [otp, setOtp] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (!isOpen) return;
    setStep('request');
    setIdentifier(initialIdentifier || '');
    setMaskedPhone('');
    setOtp('');
    setNewPassword('');
    setConfirmPassword('');
    setErrorMsg(null);
    setStatusMsg(null);
    setCooldown(0);
  }, [isOpen, initialIdentifier]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setInterval(() => setCooldown((c) => (c > 0 ? c - 1 : 0)), 1000);
    return () => clearInterval(t);
  }, [cooldown]);

  if (!isOpen) return null;

  const formattedIdentifier =
    role === 'student'
      ? identifier.trim().toUpperCase().startsWith('DHS')
        ? identifier.trim().toUpperCase()
        : `DHS${identifier.trim().replace(/^DHS/i, '').toUpperCase()}`
      : identifier.trim().toLowerCase();

  const handleRequestOtp = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!identifier.trim()) {
      setErrorMsg(
        role === 'student'
          ? 'Please enter your Student School ID (e.g. DHS301).'
          : 'Please enter your registered teacher email address.'
      );
      return;
    }

    setErrorMsg(null);
    setStatusMsg(null);
    setIsSubmitting(true);

    const res = await smsService.requestPasswordResetOtpSms({
      identifier: formattedIdentifier,
      role,
    });
    setIsSubmitting(false);

    if (!res.success) {
      setErrorMsg(res.error || 'Could not send password reset OTP SMS.');
      return;
    }

    setMaskedPhone(res.maskedPhone || '');
    setCooldown(60);
    setStatusMsg(
      res.message ||
        `A 6-digit OTP has been dispatched via InboxIQ SMS to ${res.maskedPhone || 'your mobile'}.`
    );
    setStep('verify');
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);
    setIsSubmitting(true);

    const res = await smsService.verifyPasswordResetOtpSms({
      identifier: formattedIdentifier,
      role,
      otp: otp.trim(),
      newPassword,
      confirmPassword,
    });

    if (!res.success) {
      setIsSubmitting(false);
      setErrorMsg(res.error || 'OTP verification failed.');
      return;
    }

    if (role === 'teacher' && res.email) {
      await dataService.updateTeacherPasswordAfterVerification(res.email, newPassword);
      await syncTeacherAccountToFirebaseAuth(res.email, newPassword);
    } else if (role === 'student' && res.accountId) {
      await dataService.updateStudentPasswordAfterVerification(res.accountId, newPassword);
    }

    setIsSubmitting(false);
    setStatusMsg('OTP verified and password updated. You can now sign in with your new password.');
    setStep('done');
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/65 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-3xl max-w-md w-full p-6 sm:p-7 shadow-2xl border border-slate-200 space-y-4">
        <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-100">
          <div>
            <div className="text-[10px] font-bold uppercase tracking-wider text-[#1557B0]">
              INBOXIQ SMS OTP VERIFICATION
            </div>
            <h4 className="font-black text-lg text-[#082B63] flex items-center gap-2 mt-0.5">
              <MessageSquare className="w-4.5 h-4.5 text-[#1557B0]" />
              <span>
                {role === 'student' ? 'Student SMS OTP Reset' : 'Teacher SMS OTP Reset'}
              </span>
            </h4>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-400 hover:text-slate-700 cursor-pointer"
            aria-label="Close SMS OTP modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {errorMsg && (
          <div className="p-3 bg-rose-50 border border-rose-200 text-rose-900 text-xs rounded-xl flex items-start gap-2">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <span className="leading-relaxed font-medium">{errorMsg}</span>
          </div>
        )}

        {statusMsg && (
          <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-950 text-xs rounded-xl flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            <span className="leading-relaxed font-medium">{statusMsg}</span>
          </div>
        )}

        {step === 'request' && (
          <form onSubmit={handleRequestOtp} className="space-y-4">
            <p className="text-xs text-slate-600 leading-relaxed">
              {role === 'student'
                ? 'Enter your Student School ID to send a single-use 6-digit password reset OTP via InboxIQ SMS to the registered Zimbabwean mobile number.'
                : 'Enter your registered teacher email address to send a single-use 6-digit password reset OTP via InboxIQ SMS to your saved Zimbabwean mobile number.'}
            </p>
            <div>
              <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                {role === 'student' ? 'Student School ID' : 'Registered Teacher Email'}
              </label>
              <input
                type={role === 'student' ? 'text' : 'email'}
                required
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder={role === 'student' ? 'DHS301' : 'teacher@dadaya.ac.zw'}
                className="w-full px-4 py-3 text-sm rounded-2xl border border-slate-200 bg-white text-slate-900 focus:ring-2 focus:ring-[#1557B0] focus:outline-hidden"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2.5 rounded-xl text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmitting || !identifier.trim()}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-[#1557B0] hover:bg-[#082B63] disabled:opacity-50 text-white rounded-xl text-xs font-bold shadow-sm cursor-pointer"
              >
                {isSubmitting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <MessageSquare className="w-3.5 h-3.5" />
                )}
                <span>{isSubmitting ? 'Sending OTP...' : 'Send OTP via SMS'}</span>
              </button>
            </div>
          </form>
        )}

        {step === 'verify' && (
          <form onSubmit={handleVerifyOtp} className="space-y-3.5">
            <div className="p-3 bg-blue-50 border border-blue-200 rounded-xl text-xs text-[#082B63]">
              Enter the 6-digit OTP sent to{' '}
              <span className="font-mono font-bold">{maskedPhone || 'your mobile'}</span>. Codes expire in 10 minutes.
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                6-Digit SMS OTP
              </label>
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                required
                value={otp}
                onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="123456"
                className="w-full px-4 py-2.5 text-center tracking-[0.4em] font-mono text-base font-bold rounded-xl border border-slate-200 focus:ring-2 focus:ring-[#1557B0] focus:outline-hidden"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                New Password
              </label>
              <div className="relative">
                <input
                  type={showNewPassword ? 'text' : 'password'}
                  required
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="8+ chars, upper, lower, number, symbol"
                  className="w-full pl-3 pr-10 py-2.5 text-sm rounded-xl border border-slate-200 focus:ring-2 focus:ring-[#1557B0] focus:outline-hidden"
                />
                <button
                  type="button"
                  onClick={() => setShowNewPassword((v) => !v)}
                  className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  {showNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                Confirm New Password
              </label>
              <div className="relative">
                <input
                  type={showConfirmPassword ? 'text' : 'password'}
                  required
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter new password"
                  className="w-full pl-3 pr-10 py-2.5 text-sm rounded-xl border border-slate-200 focus:ring-2 focus:ring-[#1557B0] focus:outline-hidden"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPassword((v) => !v)}
                  className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                disabled={cooldown > 0 || isSubmitting}
                onClick={() => handleRequestOtp()}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#1557B0] hover:underline disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>{cooldown > 0 ? `Resend in ${cooldown}s` : 'Resend OTP'}</span>
              </button>

              <button
                type="submit"
                disabled={isSubmitting || otp.length !== 6}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-[#1557B0] hover:bg-[#082B63] disabled:opacity-50 text-white rounded-xl text-xs font-bold shadow-sm cursor-pointer"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>{isSubmitting ? 'Verifying...' : 'Verify OTP & Reset'}</span>
              </button>
            </div>
          </form>
        )}

        {step === 'done' && (
          <div className="flex justify-end pt-2">
            <button
              type="button"
              onClick={() => {
                if (onComplete) onComplete(formattedIdentifier);
                else onClose();
              }}
              className="px-4 py-2.5 bg-[#1557B0] hover:bg-[#082B63] text-white rounded-xl text-xs font-bold cursor-pointer"
            >
              Return to Login
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

export default SmsOtpResetModal;
