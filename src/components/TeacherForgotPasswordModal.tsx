import React, { useState, useEffect, useMemo } from 'react';
import {
  X,
  Mail,
  ShieldCheck,
  AlertCircle,
  CheckCircle2,
  KeyRound,
  Eye,
  EyeOff,
  RefreshCw,
  ArrowLeft,
  Check,
  Loader2,
} from 'lucide-react';
import {
  sendTeacherPasswordResetVerificationEmail,
  verifyTeacherPasswordResetLink,
  completeTeacherPasswordReset,
  validateTeacherPasswordStrength,
} from '../services/teacherPasswordResetService';

interface TeacherForgotPasswordModalProps {
  isOpen: boolean;
  initialEmail?: string;
  initialOobCode?: string | null;
  onClose: () => void;
  onResetComplete?: (verifiedEmail: string) => void;
}

type ModalStep =
  | 'request'
  | 'email_sent'
  | 'verifying_link'
  | 'link_error'
  | 'create_password'
  | 'reset_success';

export const TeacherForgotPasswordModal: React.FC<TeacherForgotPasswordModalProps> = ({
  isOpen,
  initialEmail = '',
  initialOobCode = null,
  onClose,
  onResetComplete,
}) => {
  const [step, setStep] = useState<ModalStep>('request');
  const [email, setEmail] = useState(initialEmail);
  const [oobCode, setOobCode] = useState<string | null>(initialOobCode);
  const [verifiedEmail, setVerifiedEmail] = useState<string>('');

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [resendCooldown, setResendCooldown] = useState(0);

  // Sync state when modal opens or an oobCode arrives from URL
  useEffect(() => {
    if (!isOpen) return;

    setErrorMsg(null);
    setStatusMsg(null);
    setNewPassword('');
    setConfirmPassword('');

    if (initialOobCode) {
      setOobCode(initialOobCode);
      setStep('verifying_link');

      let cancelled = false;
      verifyTeacherPasswordResetLink(initialOobCode).then((res) => {
        if (cancelled) return;
        if (res.valid && res.email) {
          setVerifiedEmail(res.email);
          setEmail(res.email);
          setStep('create_password');
        } else {
          setErrorMsg(
            res.error ||
              'This password reset link is invalid, expired, or has already been used.'
          );
          setStep('link_error');
        }
      });

      return () => {
        cancelled = true;
      };
    }

    setOobCode(null);
    setVerifiedEmail('');
    setEmail(initialEmail || '');
    setStep('request');
  }, [isOpen, initialOobCode, initialEmail]);

  // Countdown timer for requesting another reset email
  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = setInterval(() => {
      setResendCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [resendCooldown]);

  const strength = useMemo(
    () => validateTeacherPasswordStrength(newPassword, confirmPassword),
    [newPassword, confirmPassword]
  );

  if (!isOpen) return null;

  const cleanUrlParams = () => {
    if (typeof window !== 'undefined' && window.location.search) {
      const url = new URL(window.location.href);
      url.searchParams.delete('mode');
      url.searchParams.delete('oobCode');
      url.searchParams.delete('apiKey');
      url.searchParams.delete('lang');
      url.searchParams.delete('continueUrl');
      url.searchParams.delete('resetFlow');
      window.history.replaceState({}, document.title, `${url.pathname}${url.search}${url.hash}`);
    }
  };

  const handleClose = () => {
    cleanUrlParams();
    onClose();
  };

  const handleRequestResetEmail = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);
    setIsSubmitting(true);

    const res = await sendTeacherPasswordResetVerificationEmail(email);
    setIsSubmitting(false);

    if (res.success && res.email) {
      setEmail(res.email);
      setStep('email_sent');
      setResendCooldown(60);
      setStatusMsg(
        `A secure Firebase verification email has been sent to ${res.email}. Open the link in your inbox to verify email ownership and set a new password.`
      );
    } else {
      setErrorMsg(res.error || 'Unable to send password reset verification email.');
    }
  };

  const handleResendEmail = async () => {
    if (resendCooldown > 0 || isSubmitting) return;
    setErrorMsg(null);
    setStatusMsg(null);
    setIsSubmitting(true);

    const targetEmail = email || verifiedEmail;
    const res = await sendTeacherPasswordResetVerificationEmail(targetEmail);
    setIsSubmitting(false);

    if (res.success && res.email) {
      setResendCooldown(60);
      setStatusMsg(
        `A new password reset verification email has been sent to ${res.email}. Previous links should not be reused.`
      );
    } else {
      setErrorMsg(res.error || 'Could not resend password reset email.');
    }
  };

  const handleSubmitNewPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);

    if (!oobCode || !verifiedEmail) {
      setErrorMsg('Email verification is required before changing your password.');
      setStep('link_error');
      return;
    }

    if (!strength.isValid) {
      setErrorMsg(strength.errorMessage || 'Please satisfy all password strength rules.');
      return;
    }

    setIsSubmitting(true);
    const res = await completeTeacherPasswordReset({
      oobCode,
      newPassword,
      confirmPassword,
    });
    setIsSubmitting(false);

    if (res.success && res.email) {
      cleanUrlParams();
      setOobCode(null);
      setStatusMsg(
        `Password updated successfully for ${res.email}. This reset link has expired and can no longer be reused.`
      );
      setStep('reset_success');
    } else if (res.expired || res.invalidOrUsed) {
      setErrorMsg(res.error || 'This reset link is no longer valid.');
      setStep('link_error');
    } else {
      setErrorMsg(res.error || 'Failed to update password.');
    }
  };

  const strengthColor =
    strength.label === 'Strong'
      ? 'bg-emerald-500'
      : strength.label === 'Good'
      ? 'bg-blue-500'
      : strength.label === 'Fair'
      ? 'bg-amber-500'
      : 'bg-rose-500';

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/65 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-3xl max-w-md w-full p-6 sm:p-7 shadow-2xl border border-slate-200 animate-in fade-in zoom-in-95 space-y-4">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-100">
          <div>
            <div className="text-[10px] font-bold uppercase tracking-wider text-[#1557B0]">
              TEACHER SECURITY & VERIFICATION
            </div>
            <h4 className="font-black text-lg text-[#082B63] flex items-center gap-2 mt-0.5">
              <KeyRound className="w-4.5 h-4.5 text-[#1557B0]" />
              <span>
                {step === 'create_password'
                  ? 'Create New Password'
                  : step === 'reset_success'
                  ? 'Password Reset Complete'
                  : step === 'verifying_link'
                  ? 'Verifying Reset Link'
                  : 'Teacher Password Reset'}
              </span>
            </h4>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-400 hover:text-slate-700 cursor-pointer"
            aria-label="Close password reset modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Feedback Alerts */}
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

        {/* STEP 1: Enter Registered Teacher Email */}
        {step === 'request' && (
          <form onSubmit={handleRequestResetEmail} className="space-y-4">
            <p className="text-xs text-slate-600 leading-relaxed">
              Enter your registered teacher email address. We will send a single-use Firebase Authentication verification link so you can verify ownership before creating a new password.
            </p>

            <div>
              <label
                htmlFor="teacher-reset-email"
                className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1.5"
              >
                Registered Teacher Email Address
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
                <input
                  id="teacher-reset-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="teacher@dadaya.ac.zw"
                  className="w-full pl-10 pr-4 py-3 text-sm rounded-2xl border border-slate-200 bg-white text-slate-900 focus:ring-2 focus:ring-[#1557B0] focus:outline-hidden"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={handleClose}
                className="px-4 py-2.5 rounded-xl text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmitting || !email.trim()}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-[#1557B0] hover:bg-[#082B63] disabled:opacity-50 text-white rounded-xl text-xs font-bold shadow-sm transition-all cursor-pointer"
              >
                <Mail className="w-3.5 h-3.5" />
                <span>{isSubmitting ? 'Sending Reset Email...' : 'Send Reset Email'}</span>
              </button>
            </div>
          </form>
        )}

        {/* STEP 2: Verification Email Sent (Supports Request Another Email) */}
        {step === 'email_sent' && (
          <div className="space-y-4">
            <div className="p-3.5 rounded-2xl bg-blue-50/80 border border-blue-200 text-xs text-[#082B63] space-y-1.5">
              <div className="font-bold flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-[#1557B0]" />
                <span>Verify Email Ownership First</span>
              </div>
              <p className="text-slate-600 leading-relaxed">
                Check the inbox (and spam folder) for <span className="font-mono font-bold text-[#082B63]">{email}</span> and open the reset link. Password creation is locked until that verification link is confirmed. Reset links expire automatically and can only be used once.
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => {
                  setErrorMsg(null);
                  setStatusMsg(null);
                  setStep('request');
                }}
                className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-[#082B63] cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Change Email</span>
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={isSubmitting || resendCooldown > 0}
                  onClick={handleResendEmail}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 text-[#082B63] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isSubmitting ? 'animate-spin' : ''}`} />
                  <span>
                    {resendCooldown > 0
                      ? `Resend in ${resendCooldown}s`
                      : 'Request Another Reset Email'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={handleClose}
                  className="px-4 py-2 bg-[#1557B0] hover:bg-[#082B63] text-white rounded-xl text-xs font-bold cursor-pointer"
                >
                  Done
                </button>
              </div>
            </div>
          </div>
        )}

        {/* STEP 3A: Verifying Reset Link in Progress (Password Form Strictly Locked) */}
        {step === 'verifying_link' && (
          <div className="py-8 flex flex-col items-center justify-center text-center space-y-3">
            <Loader2 className="w-8 h-8 text-[#1557B0] animate-spin" />
            <div className="text-sm font-bold text-[#082B63]">
              Verifying Your Email Ownership...
            </div>
            <p className="text-xs text-slate-500 max-w-xs">
              Checking Firebase Authentication verification code and link expiration.
            </p>
          </div>
        )}

        {/* STEP 3B: Link Expired / Invalid / Already Used */}
        {step === 'link_error' && (
          <div className="space-y-4">
            <p className="text-xs text-slate-600 leading-relaxed">
              Password updates are blocked because your verification link could not be verified. Request a fresh password reset email below.
            </p>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={handleClose}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 cursor-pointer"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => {
                  cleanUrlParams();
                  setOobCode(null);
                  setErrorMsg(null);
                  setStatusMsg(null);
                  setStep('request');
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#1557B0] hover:bg-[#082B63] text-white rounded-xl text-xs font-bold cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Request Another Reset Email</span>
              </button>
            </div>
          </div>
        )}

        {/* STEP 4: Create New Password (Unlocked ONLY after verifyPasswordResetCode succeeds) */}
        {step === 'create_password' && (
          <form onSubmit={handleSubmitNewPassword} className="space-y-4">
            <div className="px-3.5 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center gap-2 text-xs text-emerald-900">
              <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>
                Email verified: <span className="font-mono font-bold">{verifiedEmail}</span>
              </span>
            </div>

            <div>
              <label
                htmlFor="teacher-new-password"
                className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1.5"
              >
                New Password
              </label>
              <div className="relative">
                <input
                  id="teacher-new-password"
                  type={showNewPassword ? 'text' : 'password'}
                  required
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Create a strong password"
                  className="w-full pl-4 pr-11 py-2.5 text-sm rounded-2xl border border-slate-200 bg-white text-slate-900 focus:ring-2 focus:ring-[#1557B0] focus:outline-hidden"
                />
                <button
                  type="button"
                  onClick={() => setShowNewPassword(!showNewPassword)}
                  className="absolute right-3.5 top-3 text-slate-400 hover:text-slate-700 cursor-pointer"
                  aria-label={showNewPassword ? 'Hide new password' : 'Show new password'}
                >
                  {showNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>

              {/* Password Strength Meter */}
              {newPassword.length > 0 && (
                <div className="mt-2 space-y-2">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-slate-500 font-medium">Password Strength</span>
                    <span
                      className={`font-bold ${
                        strength.label === 'Strong'
                          ? 'text-emerald-700'
                          : strength.label === 'Good'
                          ? 'text-blue-700'
                          : strength.label === 'Fair'
                          ? 'text-amber-700'
                          : 'text-rose-700'
                      }`}
                    >
                      {strength.label}
                    </span>
                  </div>
                  <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className={`h-full transition-all duration-300 ${strengthColor} ${
                        strength.score >= 5
                          ? 'w-full'
                          : strength.score === 4
                          ? 'w-4/5'
                          : strength.score === 3
                          ? 'w-3/5'
                          : strength.score === 2
                          ? 'w-2/5'
                          : 'w-1/5'
                      }`}
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-1 text-[11px]">
                    {[
                      { ok: strength.checks.minLength, text: '8+ characters' },
                      { ok: strength.checks.hasUppercase, text: 'Uppercase (A-Z)' },
                      { ok: strength.checks.hasLowercase, text: 'Lowercase (a-z)' },
                      { ok: strength.checks.hasNumber, text: 'Number (0-9)' },
                      { ok: strength.checks.hasSpecial, text: 'Special (!@#$%)' },
                      { ok: strength.checks.passwordsMatch, text: 'Passwords match' },
                    ].map((rule) => (
                      <div
                        key={rule.text}
                        className={`flex items-center gap-1 ${
                          rule.ok ? 'text-emerald-700 font-semibold' : 'text-slate-400'
                        }`}
                      >
                        <Check className="w-3 h-3 shrink-0" />
                        <span>{rule.text}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div>
              <label
                htmlFor="teacher-confirm-password"
                className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1.5"
              >
                Confirm New Password
              </label>
              <div className="relative">
                <input
                  id="teacher-confirm-password"
                  type={showConfirmPassword ? 'text' : 'password'}
                  required
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter your new password"
                  className="w-full pl-4 pr-11 py-2.5 text-sm rounded-2xl border border-slate-200 bg-white text-slate-900 focus:ring-2 focus:ring-[#1557B0] focus:outline-hidden"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                  className="absolute right-3.5 top-3 text-slate-400 hover:text-slate-700 cursor-pointer"
                  aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                >
                  {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={handleClose}
                className="px-4 py-2.5 rounded-xl text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmitting || !strength.isValid}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-[#1557B0] hover:bg-[#082B63] disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-xl text-xs font-bold shadow-sm transition-all cursor-pointer"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>{isSubmitting ? 'Updating Password...' : 'Save New Password'}</span>
              </button>
            </div>
          </form>
        )}

        {/* STEP 5: Password Reset Completed */}
        {step === 'reset_success' && (
          <div className="space-y-4">
            <p className="text-xs text-slate-600 leading-relaxed">
              You can now sign in to the Teacher Faculty Portal using <span className="font-mono font-bold text-[#082B63]">{verifiedEmail}</span> and your new password.
            </p>
            <div className="flex justify-end pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => {
                  cleanUrlParams();
                  if (onResetComplete && verifiedEmail) {
                    onResetComplete(verifiedEmail);
                  } else {
                    onClose();
                  }
                }}
                className="px-4 py-2.5 bg-[#1557B0] hover:bg-[#082B63] text-white rounded-xl text-xs font-bold shadow-sm cursor-pointer"
              >
                Return to Teacher Login
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default TeacherForgotPasswordModal;
