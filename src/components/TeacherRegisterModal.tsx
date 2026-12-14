import React, { useState, useEffect, useMemo } from 'react';
import {
  X,
  UserPlus,
  Mail,
  User,
  Briefcase,
  Phone,
  Eye,
  EyeOff,
  AlertCircle,
  CheckCircle2,
  Check,
  ShieldCheck,
} from 'lucide-react';
import {
  registerTeacherAccount,
  validateTeacherPasswordStrength,
} from '../services/teacherPasswordResetService';

interface TeacherRegisterModalProps {
  isOpen: boolean;
  initialEmail?: string;
  onClose: () => void;
  onRegistered?: (registeredEmail: string) => void;
}

export const TeacherRegisterModal: React.FC<TeacherRegisterModalProps> = ({
  isOpen,
  initialEmail = '',
  onClose,
  onRegistered,
}) => {
  const [title, setTitle] = useState('');
  const [name, setName] = useState('');
  const [surname, setSurname] = useState('');
  const [email, setEmail] = useState(initialEmail);
  const [ecNumber, setEcNumber] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [registeredEmail, setRegisteredEmail] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg(null);
    setRegisteredEmail(null);
    setTitle('');
    setName('');
    setSurname('');
    setEmail(initialEmail || '');
    setEcNumber('');
    setPhone('');
    setPassword('');
    setConfirmPassword('');
    setShowPassword(false);
    setShowConfirmPassword(false);
  }, [isOpen, initialEmail]);

  const strength = useMemo(
    () => validateTeacherPasswordStrength(password, confirmPassword),
    [password, confirmPassword]
  );

  if (!isOpen) return null;

  const strengthColor =
    strength.label === 'Strong'
      ? 'bg-emerald-500'
      : strength.label === 'Good'
      ? 'bg-blue-500'
      : strength.label === 'Fair'
      ? 'bg-amber-500'
      : 'bg-rose-500';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!strength.isValid) {
      setErrorMsg(strength.errorMessage || 'Please satisfy all password strength requirements.');
      return;
    }

    setIsSubmitting(true);
    const res = await registerTeacherAccount({
      title,
      name,
      surname,
      email,
      ecNumber,
      phone,
      password,
      confirmPassword,
    });
    setIsSubmitting(false);

    if (res.success && res.email) {
      setRegisteredEmail(res.email);
    } else {
      setErrorMsg(res.error || 'Unable to register teacher account.');
    }
  };

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/65 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-3xl max-w-lg w-full p-6 sm:p-7 shadow-2xl border border-slate-200 animate-in fade-in zoom-in-95 space-y-4 my-auto">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-100">
          <div>
            <div className="text-[10px] font-bold uppercase tracking-wider text-[#1557B0]">
              FACULTY PORTAL ENROLLMENT
            </div>
            <h4 className="font-black text-lg text-[#082B63] flex items-center gap-2 mt-0.5">
              <UserPlus className="w-4.5 h-4.5 text-[#1557B0]" />
              <span>{registeredEmail ? 'Teacher Account Ready' : 'Register as Teacher'}</span>
            </h4>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-400 hover:text-slate-700 cursor-pointer"
            aria-label="Close teacher registration modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Error Alert */}
        {errorMsg && (
          <div className="p-3 bg-rose-50 border border-rose-200 text-rose-900 text-xs rounded-xl flex items-start gap-2">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <span className="leading-relaxed font-medium">{errorMsg}</span>
          </div>
        )}

        {registeredEmail ? (
          <div className="space-y-4">
            <div className="p-4 bg-emerald-50 border border-emerald-200 text-emerald-950 text-xs rounded-2xl flex items-start gap-2.5">
              <CheckCircle2 className="w-4.5 h-4.5 text-emerald-600 shrink-0 mt-0.5" />
              <div className="space-y-1 leading-relaxed">
                <p className="font-bold">Registration Complete</p>
                <p>
                  Your teacher portal account for{' '}
                  <span className="font-mono font-bold text-[#082B63]">{registeredEmail}</span> has
                  been saved to Cloud Firestore.
                </p>
              </div>
            </div>
            <div className="flex justify-end pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => {
                  if (onRegistered) {
                    onRegistered(registeredEmail);
                  } else {
                    onClose();
                  }
                }}
                className="px-4 py-2.5 bg-[#1557B0] hover:bg-[#082B63] text-white rounded-xl text-xs font-bold shadow-sm cursor-pointer"
              >
                Continue to Teacher Login
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-3.5">
            <p className="text-xs text-slate-600 leading-relaxed">
              Create your Dadaya High School faculty portal account or activate a pre-listed staff
              profile with your password.
            </p>

            {/* Name & Title Row */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label
                  htmlFor="reg-teacher-title"
                  className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1"
                >
                  Title
                </label>
                <input
                  id="reg-teacher-title"
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Mr. Nyasha Munda"
                  className="w-full px-3 py-2.5 text-sm rounded-xl border border-slate-200 bg-white text-slate-900 focus:ring-2 focus:ring-[#1557B0] focus:outline-hidden"
                />
              </div>
              <div>
                <label
                  htmlFor="reg-teacher-name"
                  className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1"
                >
                  First Name *
                </label>
                <div className="relative">
                  <User className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-3" />
                  <input
                    id="reg-teacher-name"
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Nyasha"
                    className="w-full pl-8 pr-3 py-2.5 text-sm rounded-xl border border-slate-200 bg-white text-slate-900 focus:ring-2 focus:ring-[#1557B0] focus:outline-hidden"
                  />
                </div>
              </div>
              <div>
                <label
                  htmlFor="reg-teacher-surname"
                  className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1"
                >
                  Surname *
                </label>
                <input
                  id="reg-teacher-surname"
                  type="text"
                  required
                  value={surname}
                  onChange={(e) => setSurname(e.target.value)}
                  placeholder="Munda"
                  className="w-full px-3 py-2.5 text-sm rounded-xl border border-slate-200 bg-white text-slate-900 focus:ring-2 focus:ring-[#1557B0] focus:outline-hidden"
                />
              </div>
            </div>

            {/* Email */}
            <div>
              <label
                htmlFor="reg-teacher-email"
                className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1"
              >
                Teacher Email Address *
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                <input
                  id="reg-teacher-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="teacher@dadaya.ac.zw"
                  className="w-full pl-10 pr-4 py-2.5 text-sm rounded-xl border border-slate-200 bg-white text-slate-900 focus:ring-2 focus:ring-[#1557B0] focus:outline-hidden"
                />
              </div>
            </div>

            {/* EC Number & Phone */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="reg-teacher-ec"
                  className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1"
                >
                  EC Number
                </label>
                <div className="relative">
                  <Briefcase className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-3" />
                  <input
                    id="reg-teacher-ec"
                    type="text"
                    value={ecNumber}
                    onChange={(e) => setEcNumber(e.target.value)}
                    placeholder="e.g. EC-MUNDA-02"
                    className="w-full pl-8 pr-3 py-2.5 text-sm rounded-xl border border-slate-200 bg-white font-mono text-slate-900 focus:ring-2 focus:ring-[#1557B0] focus:outline-hidden"
                  />
                </div>
              </div>
              <div>
                <label
                  htmlFor="reg-teacher-phone"
                  className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1"
                >
                  Phone Number
                </label>
                <div className="relative">
                  <Phone className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-3" />
                  <input
                    id="reg-teacher-phone"
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+263 77 ..."
                    className="w-full pl-8 pr-3 py-2.5 text-sm rounded-xl border border-slate-200 bg-white text-slate-900 focus:ring-2 focus:ring-[#1557B0] focus:outline-hidden"
                  />
                </div>
              </div>
            </div>

            {/* Password */}
            <div>
              <label
                htmlFor="reg-teacher-password"
                className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1"
              >
                Password *
              </label>
              <div className="relative">
                <input
                  id="reg-teacher-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Create a strong password"
                  className="w-full pl-4 pr-11 py-2.5 text-sm rounded-xl border border-slate-200 bg-white text-slate-900 focus:ring-2 focus:ring-[#1557B0] focus:outline-hidden"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3.5 top-3 text-slate-400 hover:text-slate-700 cursor-pointer"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>

              {password.length > 0 && (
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

            {/* Confirm Password */}
            <div>
              <label
                htmlFor="reg-teacher-confirm-password"
                className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1"
              >
                Confirm Password *
              </label>
              <div className="relative">
                <input
                  id="reg-teacher-confirm-password"
                  type={showConfirmPassword ? 'text' : 'password'}
                  required
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter your password"
                  className="w-full pl-4 pr-11 py-2.5 text-sm rounded-xl border border-slate-200 bg-white text-slate-900 focus:ring-2 focus:ring-[#1557B0] focus:outline-hidden"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                  className="absolute right-3.5 top-3 text-slate-400 hover:text-slate-700 cursor-pointer"
                  aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                >
                  {showConfirmPassword ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={onClose}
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
                <span>{isSubmitting ? 'Registering...' : 'Register Teacher Account'}</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};

export default TeacherRegisterModal;
