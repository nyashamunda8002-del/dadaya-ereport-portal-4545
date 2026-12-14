import { initializeApp, getApps, FirebaseApp } from 'firebase/app';
import {
  getAuth,
  sendPasswordResetEmail,
  verifyPasswordResetCode,
  confirmPasswordReset,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
  Auth,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import { auth } from './firebase';
import dataService from './dataService';

// Secondary Firebase app instance used strictly for non-disruptive teacher email/password
// sync & verification so primary Google/Gmail auth state is never overwritten.
function getTeacherHelperAuth(): Auth {
  const existing = getApps().find((a: FirebaseApp) => a.name === 'teacherPasswordAuth');
  const helperApp = existing || initializeApp(firebaseConfig, 'teacherPasswordAuth');
  return getAuth(helperApp);
}

function generateEphemeralSecret(): string {
  const bytes = new Uint8Array(24);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `Dadaya#${hex}A1!`;
}

export interface PasswordStrengthResult {
  isValid: boolean;
  score: number; // 0 to 5
  label: 'Weak' | 'Fair' | 'Good' | 'Strong';
  checks: {
    minLength: boolean;
    hasUppercase: boolean;
    hasLowercase: boolean;
    hasNumber: boolean;
    hasSpecial: boolean;
    passwordsMatch: boolean;
  };
  errorMessage?: string;
}

export function validateTeacherPasswordStrength(
  password: string,
  confirmPassword: string
): PasswordStrengthResult {
  const checks = {
    minLength: password.length >= 8,
    hasUppercase: /[A-Z]/.test(password),
    hasLowercase: /[a-z]/.test(password),
    hasNumber: /[0-9]/.test(password),
    hasSpecial: /[^A-Za-z0-9]/.test(password),
    passwordsMatch: password.length > 0 && password === confirmPassword,
  };

  const ruleCount = [
    checks.minLength,
    checks.hasUppercase,
    checks.hasLowercase,
    checks.hasNumber,
    checks.hasSpecial,
  ].filter(Boolean).length;

  let label: PasswordStrengthResult['label'] = 'Weak';
  if (ruleCount >= 5) label = 'Strong';
  else if (ruleCount === 4) label = 'Good';
  else if (ruleCount === 3) label = 'Fair';

  let errorMessage: string | undefined;
  if (!checks.minLength) {
    errorMessage = 'New password must be at least 8 characters long.';
  } else if (!checks.hasUppercase || !checks.hasLowercase) {
    errorMessage = 'New password must include both uppercase and lowercase letters.';
  } else if (!checks.hasNumber) {
    errorMessage = 'New password must include at least one number.';
  } else if (!checks.hasSpecial) {
    errorMessage = 'New password must include at least one special character (e.g. !@#$%).';
  } else if (!checks.passwordsMatch) {
    errorMessage = 'New Password and Confirm New Password do not match.';
  }

  return {
    isValid: ruleCount === 5 && checks.passwordsMatch,
    score: ruleCount,
    label,
    checks,
    errorMessage,
  };
}

function mapFirebaseResetError(err: unknown): {
  message: string;
  code: string;
  expired?: boolean;
  invalidOrUsed?: boolean;
} {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';
  const rawMessage = err instanceof Error ? err.message : String(err || '');

  switch (code) {
    case 'auth/invalid-email':
      return { code, message: 'Please enter a valid registered email address.' };
    case 'auth/user-not-found':
      return {
        code,
        message: 'No registered Firebase teacher account was found for that email address.',
      };
    case 'auth/operation-not-allowed':
      return {
        code,
        message:
          'Email/Password sign-in is not yet enabled in Firebase Console (Authentication → Sign-in method → Email/Password). Please enable it to send reset verification emails.',
      };
    case 'auth/too-many-requests':
      return {
        code,
        message:
          'Too many password reset requests were made. Please wait a minute before trying again.',
      };
    case 'auth/expired-action-code':
      return {
        code,
        expired: true,
        message:
          'This password reset link has expired. For your security, please request a new reset verification email.',
      };
    case 'auth/invalid-action-code':
      return {
        code,
        invalidOrUsed: true,
        message:
          'This password reset link is invalid or has already been used. Each verification link can only be used once.',
      };
    case 'auth/weak-password':
      return {
        code,
        message:
          'The new password does not meet Firebase Authentication strength requirements.',
      };
    case 'auth/network-request-failed':
      return {
        code,
        message:
          'Network error while communicating with Firebase Authentication. Please check your connection and try again.',
      };
    default:
      return {
        code,
        message: rawMessage || 'Unable to process your password reset request right now.',
      };
  }
}

/**
 * Ensures a registered Dadaya teacher has a Firebase Auth user record so
 * sendPasswordResetEmail can issue a cryptographic single-use oobCode link.
 * Never alters the teacher's existing portal password until email verification succeeds.
 */
async function ensureFirebaseAuthUserForRegisteredTeacher(
  email: string,
  optionalInitialPassword?: string
): Promise<{ ok: boolean; error?: string }> {
  const helperAuth = getTeacherHelperAuth();
  const seedPassword =
    optionalInitialPassword && optionalInitialPassword.length >= 6
      ? optionalInitialPassword
      : generateEphemeralSecret();

  try {
    await createUserWithEmailAndPassword(helperAuth, email, seedPassword);
    await signOut(helperAuth).catch(() => {});
    return { ok: true };
  } catch (err) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code || '')
        : '';
    if (code === 'auth/email-already-in-use') {
      return { ok: true };
    }
    const mapped = mapFirebaseResetError(err);
    return { ok: false, error: mapped.message };
  }
}

export async function syncTeacherAccountToFirebaseAuth(
  email: string,
  password: string
): Promise<void> {
  if (!email || !password || password.length < 6) return;
  try {
    const helperAuth = getTeacherHelperAuth();
    await createUserWithEmailAndPassword(helperAuth, email.trim().toLowerCase(), password);
    await signOut(helperAuth).catch(() => {});
  } catch {
    // Ignore if already exists or provider disabled; never block existing login
  }
}

export async function verifyTeacherPasswordWithFirebaseAuth(
  email: string,
  password: string
): Promise<boolean> {
  if (!email || !password) return false;
  try {
    const helperAuth = getTeacherHelperAuth();
    await signInWithEmailAndPassword(helperAuth, email.trim().toLowerCase(), password);
    await signOut(helperAuth).catch(() => {});
    return true;
  } catch {
    return false;
  }
}

export async function sendTeacherPasswordResetVerificationEmail(
  rawEmail: string
): Promise<{ success: boolean; email?: string; error?: string }> {
  const cleanEmail = rawEmail.trim().toLowerCase();
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
    return {
      success: false,
      error: 'Please enter a valid teacher email address.',
    };
  }

  // Confirm email belongs to a registered teacher in Firestore / portal directory
  const teacher = await dataService.fetchTeacherByEmail(cleanEmail);
  if (!teacher) {
    return {
      success: false,
      error: `No registered teacher account matches "${cleanEmail}". Please verify your email or contact the school administrator.`,
    };
  }

  // Ensure Firebase Auth user exists without altering existing portal credentials
  const ensureRes = await ensureFirebaseAuthUserForRegisteredTeacher(
    cleanEmail,
    teacher.password
  );
  if (!ensureRes.ok) {
    return {
      success: false,
      error: ensureRes.error,
    };
  }

  const continueUrl = `${window.location.origin}/?portal=teacher&resetFlow=1`;

  try {
    await sendPasswordResetEmail(auth, cleanEmail, {
      url: continueUrl,
      handleCodeInApp: true,
    });
  } catch (err) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code || '')
        : '';

    // If preview domain isn't allowlisted in Firebase Authorized Domains yet, fallback cleanly
    if (code === 'auth/unauthorized-continue-uri' || code === 'auth/invalid-continue-uri') {
      try {
        await sendPasswordResetEmail(auth, cleanEmail);
      } catch (fallbackErr) {
        return {
          success: false,
          error: mapFirebaseResetError(fallbackErr).message,
        };
      }
    } else {
      return {
        success: false,
        error: mapFirebaseResetError(err).message,
      };
    }
  }

  dataService.logActivity({
    user: teacher.title || `${teacher.name} ${teacher.surname}`,
    role: 'teacher',
    action: 'Teacher password reset verification email requested',
    details: `Verification link dispatched via Firebase Auth to ${cleanEmail}`,
  });

  return {
    success: true,
    email: cleanEmail,
  };
}

export async function verifyTeacherPasswordResetLink(oobCode: string): Promise<{
  valid: boolean;
  email?: string;
  expired?: boolean;
  invalidOrUsed?: boolean;
  error?: string;
}> {
  const cleanCode = oobCode.trim();
  if (!cleanCode) {
    return {
      valid: false,
      invalidOrUsed: true,
      error: 'Missing password reset verification code.',
    };
  }

  try {
    const verifiedEmail = await verifyPasswordResetCode(auth, cleanCode);
    if (!verifiedEmail) {
      return {
        valid: false,
        invalidOrUsed: true,
        error: 'Unable to verify email ownership for this reset link.',
      };
    }

    return {
      valid: true,
      email: verifiedEmail.trim().toLowerCase(),
    };
  } catch (err) {
    const mapped = mapFirebaseResetError(err);
    return {
      valid: false,
      expired: mapped.expired,
      invalidOrUsed: mapped.invalidOrUsed,
      error: mapped.message,
    };
  }
}

export async function completeTeacherPasswordReset(params: {
  oobCode: string;
  newPassword: string;
  confirmPassword: string;
}): Promise<{
  success: boolean;
  email?: string;
  expired?: boolean;
  invalidOrUsed?: boolean;
  error?: string;
}> {
  const cleanCode = params.oobCode.trim();
  if (!cleanCode) {
    return {
      success: false,
      invalidOrUsed: true,
      error: 'Password reset verification code is missing.',
    };
  }

  const strength = validateTeacherPasswordStrength(
    params.newPassword,
    params.confirmPassword
  );
  if (!strength.isValid) {
    return {
      success: false,
      error: strength.errorMessage || 'Password does not meet security requirements.',
    };
  }

  try {
    // Re-verify code immediately before resetting so expired/consumed codes are rejected
    const verifiedEmail = (await verifyPasswordResetCode(auth, cleanCode)).trim().toLowerCase();

    // Confirm password reset in Firebase Auth (permanently invalidates oobCode after use)
    await confirmPasswordReset(auth, cleanCode, params.newPassword);

    // Sync the newly verified password into the teacher's Firestore record so existing
    // portal login and staff session verification recognize it immediately
    await dataService.updateTeacherPasswordAfterVerification(
      verifiedEmail,
      params.newPassword
    );

    return {
      success: true,
      email: verifiedEmail,
    };
  } catch (err) {
    const mapped = mapFirebaseResetError(err);
    return {
      success: false,
      expired: mapped.expired,
      invalidOrUsed: mapped.invalidOrUsed,
      error: mapped.message,
    };
  }
}

export interface TeacherRegistrationInput {
  title: string;
  name: string;
  surname: string;
  email: string;
  ecNumber?: string;
  phone?: string;
  password: string;
  confirmPassword: string;
  assignedClassIds?: string[];
  assignedSubjectIds?: string[];
}

export async function registerTeacherAccount(
  input: TeacherRegistrationInput
): Promise<{ success: boolean; email?: string; activatedExisting?: boolean; error?: string }> {
  const cleanEmail = input.email.trim().toLowerCase();
  const cleanName = input.name.trim();
  const cleanSurname = input.surname.trim();
  const cleanTitle = input.title.trim() || `${cleanName} ${cleanSurname}`.trim();
  const cleanPhone = (input.phone || '').trim();
  const cleanEcNumber =
    (input.ecNumber || '').trim() || `EC${Math.floor(10000 + Math.random() * 90000)}`;

  if (!cleanName || !cleanSurname) {
    return {
      success: false,
      error: 'Please enter both your first name and surname.',
    };
  }

  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
    return {
      success: false,
      error: 'Please enter a valid email address.',
    };
  }

  const strength = validateTeacherPasswordStrength(input.password, input.confirmPassword);
  if (!strength.isValid) {
    return {
      success: false,
      error: strength.errorMessage || 'Password does not meet security requirements.',
    };
  }

  const existing = await dataService.fetchTeacherByEmail(cleanEmail);
  if (existing && (!existing.requiresPasswordReset || Boolean(existing.password))) {
    return {
      success: false,
      error:
        'A teacher account with this email is already registered. Please sign in or use "Forgot password?".',
    };
  }

  const defaultClassIds =
    input.assignedClassIds && input.assignedClassIds.length > 0
      ? input.assignedClassIds
      : dataService.getClasses().map((c) => c.id);
  const defaultSubjectIds =
    input.assignedSubjectIds && input.assignedSubjectIds.length > 0
      ? input.assignedSubjectIds
      : dataService.getSubjects().map((s) => s.id);

  if (existing) {
    dataService.updateTeacher(
      existing.id,
      {
        title: cleanTitle,
        name: cleanName,
        surname: cleanSurname,
        ecNumber: cleanEcNumber,
        phone: cleanPhone || existing.phone,
        password: input.password,
        requiresPasswordReset: false,
        assignedClassIds:
          existing.assignedClassIds.length > 0 ? existing.assignedClassIds : defaultClassIds,
        assignedSubjectIds:
          existing.assignedSubjectIds.length > 0
            ? existing.assignedSubjectIds
            : defaultSubjectIds,
        status: 'Active',
      },
      cleanTitle
    );
  } else {
    dataService.addTeacher(
      {
        title: cleanTitle,
        name: cleanName,
        surname: cleanSurname,
        email: cleanEmail,
        ecNumber: cleanEcNumber,
        phone: cleanPhone,
        password: input.password,
        requiresPasswordReset: false,
        assignedClassIds: defaultClassIds,
        assignedSubjectIds: defaultSubjectIds,
        status: 'Active',
      },
      cleanTitle
    );
  }

  await syncTeacherAccountToFirebaseAuth(cleanEmail, input.password);

  return {
    success: true,
    email: cleanEmail,
    activatedExisting: Boolean(existing),
  };
}

export default {
  validateTeacherPasswordStrength,
  syncTeacherAccountToFirebaseAuth,
  verifyTeacherPasswordWithFirebaseAuth,
  sendTeacherPasswordResetVerificationEmail,
  verifyTeacherPasswordResetLink,
  completeTeacherPasswordReset,
  registerTeacherAccount,
};

