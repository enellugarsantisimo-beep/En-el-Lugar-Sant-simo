import React, { useState, useEffect } from 'react';
import {
  UserCircle2,
  ShieldCheck,
  LogOut,
  Eye,
  EyeOff,
  Loader2,
  CheckCircle2,
  AlertCircle,
  CreditCard,
  Smartphone,
  Repeat,
  ChevronDown,
  ChevronUp,
  Save,
  KeyRound,
  Unlink2,
  RefreshCw,
  MessageCircle,
  Database,
  ArrowLeft,
  MailCheck,
  Lock,
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import type { AccountSnapshot } from '../../context/AuthContext';
import { CHURCH_INFO } from '../../data/churchData';

const WOMPI_API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');

export type DonorDocumentType = 'CC' | 'CE' | 'TI' | 'PA' | 'NIT' | 'PPT';

export interface DonorUser {
  id: number;
  firstNames: string;
  lastNames: string;
  fullName: string;
  documentType: DonorDocumentType;
  documentNumber: string;
  email: string;
  phone: string;
  status: 'ACTIVE' | 'UNLINKED';
  isStoreAdmin?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface DonorSubscriptionCharge {
  id: number;
  txId: string;
  reference: string;
  amountCOP: number;
  status: string;
  statusMessage: string | null;
  triggerSource: string;
  periodKey: string | null;
  createdAt: string;
}

export interface DonorSubscription {
  id: number;
  paymentSourceId: string;
  sourceType: 'CARD' | 'NEQUI';
  maskedLabel: string;
  customerName: string;
  customerEmail: string;
  donationType: string;
  amountCOP: number;
  frequency: string;
  installments: number;
  status: 'ACTIVE' | 'RETRYING' | 'NEEDS_UPDATE' | 'PAUSED' | 'CANCELLED';
  environment: 'sandbox' | 'production';
  nextChargeAt: string;
  lastChargedAt: string | null;
  lastTxId: string | null;
  lastTxStatus: string | null;
  lastTxReference: string | null;
  failedAttempts: number;
  failureCategory: string | null;
  retryDeadlineAt: string | null;
  lastError: string | null;
  createdAt: string;
  charges: DonorSubscriptionCharge[];
}

interface DonorProfileSectionProps {
  dbConfigured: boolean | null;
  sessionToken: string | null;
  user: DonorUser | null;
  subscriptions: DonorSubscription[];
  embedded?: boolean;
  accountMode?: boolean;
  initialResetToken?: string | null;
  onClearResetToken?: () => void;
  onAuthChange: (
    token: string | null,
    user: DonorUser | null,
    subscriptions: DonorSubscription[],
    snapshot?: AccountSnapshot
  ) => void;
  onSubscriptionsChange: (subscriptions: DonorSubscription[]) => void;
  onUseProfileInDonation?: (user: DonorUser) => void;
  onReplacePaymentMethod?: (sub: DonorSubscription) => void;
}

const DOCUMENT_TYPES: { value: DonorDocumentType; labelEs: string; labelEn: string }[] = [
  { value: 'CC', labelEs: 'Cédula de ciudadanía (CC)', labelEn: 'National ID (CC)' },
  { value: 'CE', labelEs: 'Cédula de extranjería (CE)', labelEn: 'Foreign ID (CE)' },
  { value: 'TI', labelEs: 'Tarjeta de identidad (TI)', labelEn: 'Youth ID (TI)' },
  { value: 'PA', labelEs: 'Pasaporte (PA)', labelEn: 'Passport (PA)' },
  { value: 'NIT', labelEs: 'NIT', labelEn: 'Tax ID (NIT)' },
  { value: 'PPT', labelEs: 'Permiso por Protección Temporal (PPT)', labelEn: 'Temporary Protection Permit (PPT)' },
];

const FREQ_LABELS: Record<string, { es: string; en: string }> = {
  '15_days': { es: 'Quincenal', en: 'Biweekly' },
  '1_month': { es: 'Mensual', en: 'Monthly' },
  '3_months': { es: 'Trimestral', en: 'Quarterly' },
  '6_months': { es: 'Semestral', en: 'Semiannual' },
};

const SUB_STATUS_META: Record<
  DonorSubscription['status'],
  { labelEs: string; labelEn: string; textClass: string; bgClass: string }
> = {
  ACTIVE: {
    labelEs: 'Activa',
    labelEn: 'Active',
    textClass: 'text-emerald-800',
    bgClass: 'bg-emerald-50 border-emerald-200',
  },
  RETRYING: {
    labelEs: 'En reintento',
    labelEn: 'Retrying',
    textClass: 'text-amber-800',
    bgClass: 'bg-amber-50 border-amber-200',
  },
  NEEDS_UPDATE: {
    labelEs: 'Requiere actualizar medio',
    labelEn: 'Update method required',
    textClass: 'text-rose-800',
    bgClass: 'bg-rose-50 border-rose-200',
  },
  PAUSED: {
    labelEs: 'Pausada',
    labelEn: 'Paused',
    textClass: 'text-slate-700',
    bgClass: 'bg-slate-100 border-slate-200',
  },
  CANCELLED: {
    labelEs: 'Desvinculada',
    labelEn: 'Unlinked',
    textClass: 'text-slate-600',
    bgClass: 'bg-slate-50 border-slate-200',
  },
};

function formatCOP(amount: number): string {
  return new Intl.NumberFormat('es-CO', {
    style: 'currency',
    currency: 'COP',
    maximumFractionDigits: 0,
  }).format(amount);
}

function formatDateTime(value: string | null | undefined, lang: 'es' | 'en'): string {
  if (!value) return '—';
  const parsed = new Date(value.includes('T') ? value : `${value.replace(' ', 'T')}Z`);
  if (Number.isNaN(parsed.getTime())) return value;
  return new Intl.DateTimeFormat(lang === 'es' ? 'es-CO' : 'en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  }).format(parsed);
}

type AuthView = 'register' | 'login' | 'forgot' | 'reset';

export const DonorProfileSection: React.FC<DonorProfileSectionProps> = ({
  dbConfigured,
  sessionToken,
  user,
  subscriptions,
  embedded = false,
  accountMode = false,
  initialResetToken = null,
  onClearResetToken,
  onAuthChange,
  onSubscriptionsChange,
  onUseProfileInDonation,
  onReplacePaymentMethod,
}) => {
  const { lang, t } = useLanguage();

  // Guest tabs & recovery views
  const [authTab, setAuthTab] = useState<AuthView>(initialResetToken ? 'reset' : 'register');
  const [showPassword, setShowPassword] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authSuccess, setAuthSuccess] = useState<string | null>(null);
  const [accountUnlinkedNotice, setAccountUnlinkedNotice] = useState(false);
  const [smtpUnavailableNotice, setSmtpUnavailableNotice] = useState(false);

  // Register form state
  const [regFirstNames, setRegFirstNames] = useState('');
  const [regLastNames, setRegLastNames] = useState('');
  const [regDocType, setRegDocType] = useState<DonorDocumentType>('CC');
  const [regDocNumber, setRegDocNumber] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regPasswordConfirm, setRegPasswordConfirm] = useState('');

  // Login form state
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  // Forgot / Reset password state
  const [resetEmail, setResetEmail] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [resetToken, setResetToken] = useState(initialResetToken || '');
  const [resetNewPassword, setResetNewPassword] = useState('');
  const [resetNewPasswordConfirm, setResetNewPasswordConfirm] = useState('');

  // Logged-in dashboard tabs
  const [profileTab, setProfileTab] = useState<'subscriptions' | 'details' | 'security'>('subscriptions');
  const [refreshing, setRefreshing] = useState(false);
  const [expandedSubId, setExpandedSubId] = useState<string | null>(null);
  const [confirmCancelSourceId, setConfirmCancelSourceId] = useState<string | null>(null);
  const [cancellingSourceId, setCancellingSourceId] = useState<string | null>(null);
  const [dashboardFeedback, setDashboardFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Edit profile form state (email, documentType, documentNumber are strictly read-only for security)
  const [editFirstNames, setEditFirstNames] = useState('');
  const [editLastNames, setEditLastNames] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);

  // Password change state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newPasswordConfirm, setNewPasswordConfirm] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);

  // Account unlink state
  const [unlinkPassword, setUnlinkPassword] = useState('');
  const [unlinkConfirmStep, setUnlinkConfirmStep] = useState(false);
  const [unlinkingAccount, setUnlinkingAccount] = useState(false);

  useEffect(() => {
    if (initialResetToken) {
      setResetToken(initialResetToken);
      setAuthTab('reset');
      setAuthError(null);
      setAuthSuccess(
        t(
          'Enlace detectado. Define y confirma tu nueva contraseña para recuperar el acceso.',
          'Recovery link detected. Enter and confirm your new password.'
        )
      );
    }
  }, [initialResetToken, t]);

  useEffect(() => {
    if (user) {
      setEditFirstNames(user.firstNames);
      setEditLastNames(user.lastNames);
      setEditPhone(user.phone);
    }
  }, [user]);

  const activeCount = subscriptions.filter(
    (s) => s.status === 'ACTIVE' || s.status === 'RETRYING' || s.status === 'NEEDS_UPDATE'
  ).length;

  const regPasswordsMismatch =
    regPasswordConfirm.length > 0 && regPassword !== regPasswordConfirm;
  const resetPasswordsMismatch =
    resetNewPasswordConfirm.length > 0 && resetNewPassword !== resetNewPasswordConfirm;
  const changePasswordsMismatch =
    newPasswordConfirm.length > 0 && newPassword !== newPasswordConfirm;

  const clearAuthNotices = () => {
    setAuthError(null);
    setAuthSuccess(null);
    setAccountUnlinkedNotice(false);
    setSmtpUnavailableNotice(false);
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    clearAuthNotices();

    if (regPassword.length < 8) {
      setAuthError(t('La contraseña debe tener al menos 8 caracteres.', 'Password must be at least 8 characters.'));
      return;
    }
    if (regPassword !== regPasswordConfirm) {
      setAuthError(t('Las contraseñas no coinciden.', 'Passwords do not match.'));
      return;
    }

    setAuthLoading(true);
    try {
      const res = await fetch(`${WOMPI_API_BASE}/api/donor-auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          firstNames: regFirstNames.trim(),
          lastNames: regLastNames.trim(),
          documentType: regDocType,
          documentNumber: regDocNumber.replace(/[^a-zA-Z0-9]/g, '').toUpperCase(),
          email: regEmail.trim(),
          phone: regPhone.trim(),
          password: regPassword,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.sessionToken || !data?.user) {
        setAuthError(
          data?.error ||
            t('No fue posible crear tu cuenta. Verifica tus datos.', 'Could not create your account. Check your details.')
        );
        return;
      }

      setRegPassword('');
      setRegPasswordConfirm('');
      onAuthChange(
        data.sessionToken,
        data.user as DonorUser,
        (data.subscriptions || []) as DonorSubscription[],
        {
          subscriptions: data.subscriptions || [],
          orders: data.orders || [],
          donations: data.donations || [],
          activities: data.activities || [],
        }
      );
      setProfileTab('subscriptions');
      setDashboardFeedback({
        type: 'success',
        text: accountMode
          ? t(
              'Tu cuenta quedó creada y activa. Aquí podrás ver tus compras, donaciones, peticiones de oración y grupos de vida.',
              'Your account is now active. You can view your purchases, donations, prayer requests, and life groups here.'
            )
          : t(
              'Tu perfil de donante quedó creado y vinculado. Ahora puedes completar tu pago recurrente abajo.',
              'Your donor profile is ready and linked. You can now complete your recurring donation below.'
            ),
      });
    } catch {
      setAuthError(
        t('No se pudo conectar con el servidor. Intenta de nuevo.', 'Could not connect to the server. Please try again.')
      );
    } finally {
      setAuthLoading(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    clearAuthNotices();
    setAuthLoading(true);
    try {
      const res = await fetch(`${WOMPI_API_BASE}/api/donor-auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: loginEmail.trim(),
          password: loginPassword,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.sessionToken || !data?.user) {
        if (data?.accountUnlinked) {
          setAccountUnlinkedNotice(true);
        }
        setAuthError(
          data?.error || t('Correo o contraseña incorrectos.', 'Incorrect email or password.')
        );
        return;
      }

      setLoginPassword('');
      setAccountUnlinkedNotice(false);
      onAuthChange(
        data.sessionToken,
        data.user as DonorUser,
        (data.subscriptions || []) as DonorSubscription[],
        {
          subscriptions: data.subscriptions || [],
          orders: data.orders || [],
          donations: data.donations || [],
          activities: data.activities || [],
        }
      );
      setProfileTab('subscriptions');
      setDashboardFeedback(null);
    } catch {
      setAuthError(t('Error de conexión al iniciar sesión.', 'Connection error signing in.'));
    } finally {
      setAuthLoading(false);
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    clearAuthNotices();
    setAuthLoading(true);
    try {
      const cleanEmail = resetEmail.trim().toLowerCase();
      const res = await fetch(`${WOMPI_API_BASE}/api/donor-auth/forgot-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setAuthError(
          data?.error || t('No fue posible procesar la solicitud.', 'Could not process the request.')
        );
        return;
      }

      if (data?.smtpConfigured === false) {
        setSmtpUnavailableNotice(true);
        setAuthSuccess(
          data.message ||
            t(
              'El envío automático de correos aún no está configurado en el servidor.',
              'Automated email delivery is not configured yet on the server.'
            )
        );
        return;
      }

      setResetEmail(cleanEmail);
      setResetToken('');
      setAuthSuccess(
        data?.message ||
          t(
            'Si este correo está registrado, enviamos un código de 6 dígitos y un enlace de recuperación.',
            'If this email is registered, we sent a 6-digit recovery code and link.'
          )
      );
      setAuthTab('reset');
    } catch {
      setAuthError(t('Error de conexión al solicitar recuperación.', 'Connection error requesting recovery.'));
    } finally {
      setAuthLoading(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    clearAuthNotices();
    if (resetNewPassword.length < 8) {
      setAuthError(
        t('La nueva contraseña debe tener al menos 8 caracteres.', 'New password must be at least 8 characters.')
      );
      return;
    }
    if (resetNewPassword !== resetNewPasswordConfirm) {
      setAuthError(t('Las contraseñas no coinciden.', 'Passwords do not match.'));
      return;
    }

    setAuthLoading(true);
    try {
      const payload = resetToken
        ? { token: resetToken, newPassword: resetNewPassword }
        : { email: resetEmail.trim().toLowerCase(), code: resetCode.replace(/\D/g, ''), newPassword: resetNewPassword };

      const res = await fetch(`${WOMPI_API_BASE}/api/donor-auth/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setAuthError(
          data?.error || t('No fue posible restablecer la contraseña.', 'Could not reset password.')
        );
        return;
      }

      setLoginEmail(resetEmail.trim().toLowerCase() || loginEmail);
      setResetCode('');
      setResetToken('');
      setResetNewPassword('');
      setResetNewPasswordConfirm('');
      onClearResetToken?.();
      setAuthTab('login');
      setAuthSuccess(
        t(
          'Tu contraseña se restableció correctamente. Ya puedes iniciar sesión con tu nueva clave.',
          'Your password was reset successfully. You can now sign in.'
        )
      );
    } catch {
      setAuthError(t('Error de conexión al restablecer la contraseña.', 'Connection error resetting password.'));
    } finally {
      setAuthLoading(false);
    }
  };

  const handleReactivate = async () => {
    clearAuthNotices();
    setAuthLoading(true);
    try {
      const res = await fetch(`${WOMPI_API_BASE}/api/donor-auth/reactivate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: loginEmail.trim(),
          password: loginPassword,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.sessionToken || !data?.user) {
        setAuthError(data?.error || t('No fue posible reactivar tu cuenta.', 'Could not reactivate your account.'));
        return;
      }
      setLoginPassword('');
      setAccountUnlinkedNotice(false);
      onAuthChange(
        data.sessionToken,
        data.user as DonorUser,
        (data.subscriptions || []) as DonorSubscription[],
        {
          subscriptions: data.subscriptions || [],
          orders: data.orders || [],
          donations: data.donations || [],
          activities: data.activities || [],
        }
      );
      setProfileTab('subscriptions');
      setDashboardFeedback({
        type: 'success',
        text: t(
          'Tu perfil fue reactivado. Tus suscripciones anteriores permanecen canceladas hasta que vincules un nuevo método.',
          'Your profile was reactivated. Previous subscriptions remain cancelled.'
        ),
      });
    } catch {
      setAuthError(t('Error de conexión al reactivar la cuenta.', 'Connection error reactivating account.'));
    } finally {
      setAuthLoading(false);
    }
  };

  const handleLogout = async () => {
    if (sessionToken) {
      await fetch(`${WOMPI_API_BASE}/api/donor-auth/logout`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${sessionToken}` },
      }).catch(() => {});
    }
    setDashboardFeedback(null);
    setUnlinkConfirmStep(false);
    setUnlinkPassword('');
    onAuthChange(null, null, []);
  };

  const handleRefresh = async () => {
    if (!sessionToken) return;
    setRefreshing(true);
    setDashboardFeedback(null);
    try {
      const res = await fetch(`${WOMPI_API_BASE}/api/donor-auth/me`, {
        headers: { Authorization: `Bearer ${sessionToken}` },
        cache: 'no-store',
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401) {
        onAuthChange(null, null, []);
        return;
      }
      if (res.ok && data?.user) {
        onAuthChange(
          sessionToken,
          data.user as DonorUser,
          (data.subscriptions || []) as DonorSubscription[],
          {
            subscriptions: data.subscriptions || [],
            orders: data.orders || [],
            donations: data.donations || [],
            activities: data.activities || [],
          }
        );
      }
    } catch {
      setDashboardFeedback({
        type: 'error',
        text: t('No se pudo actualizar la información.', 'Could not refresh your profile.'),
      });
    } finally {
      setRefreshing(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sessionToken) return;
    setSavingProfile(true);
    setDashboardFeedback(null);
    try {
      const res = await fetch(`${WOMPI_API_BASE}/api/donor-auth/profile`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify({
          firstNames: editFirstNames.trim(),
          lastNames: editLastNames.trim(),
          phone: editPhone.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.user) {
        setDashboardFeedback({
          type: 'error',
          text: data?.error || t('No fue posible actualizar tus datos.', 'Could not update your details.'),
        });
        return;
      }
      onAuthChange(
        sessionToken,
        data.user as DonorUser,
        (data.subscriptions || subscriptions) as DonorSubscription[],
        {
          subscriptions: data.subscriptions || subscriptions,
          orders: data.orders,
          donations: data.donations,
          activities: data.activities,
        }
      );
      setDashboardFeedback({
        type: 'success',
        text: t('Tus datos personales fueron actualizados correctamente.', 'Your profile details were updated.'),
      });
    } catch {
      setDashboardFeedback({
        type: 'error',
        text: t('Error de conexión al guardar los cambios.', 'Connection error saving changes.'),
      });
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSavePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sessionToken) return;
    setDashboardFeedback(null);
    if (newPassword.length < 8) {
      setDashboardFeedback({
        type: 'error',
        text: t('La nueva contraseña debe tener al menos 8 caracteres.', 'New password must be at least 8 characters.'),
      });
      return;
    }
    if (newPassword !== newPasswordConfirm) {
      setDashboardFeedback({
        type: 'error',
        text: t('La confirmación de la nueva contraseña no coincide.', 'New password confirmation does not match.'),
      });
      return;
    }
    setSavingPassword(true);
    try {
      const res = await fetch(`${WOMPI_API_BASE}/api/donor-auth/password`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setDashboardFeedback({
          type: 'error',
          text: data?.error || t('No se pudo cambiar la contraseña.', 'Could not change password.'),
        });
        return;
      }
      setCurrentPassword('');
      setNewPassword('');
      setNewPasswordConfirm('');
      setDashboardFeedback({
        type: 'success',
        text: t('Tu contraseña fue actualizada de forma segura.', 'Your password was updated securely.'),
      });
    } catch {
      setDashboardFeedback({
        type: 'error',
        text: t('Error de conexión al actualizar la contraseña.', 'Connection error updating password.'),
      });
    } finally {
      setSavingPassword(false);
    }
  };

  const handleCancelSubscription = async (paymentSourceId: string) => {
    if (!sessionToken) return;
    setCancellingSourceId(paymentSourceId);
    setDashboardFeedback(null);
    try {
      const res = await fetch(
        `${WOMPI_API_BASE}/api/donor-auth/subscriptions/${encodeURIComponent(paymentSourceId)}/cancel`,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${sessionToken}` },
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setDashboardFeedback({
          type: 'error',
          text: data?.error || t('No fue posible desvincular este método.', 'Could not unlink this payment method.'),
        });
        return;
      }
      onSubscriptionsChange((data.subscriptions || []) as DonorSubscription[]);
      setConfirmCancelSourceId(null);
      setDashboardFeedback({
        type: 'success',
        text: t(
          'El medio de pago recurrente fue desvinculado. No se realizarán más cobros automáticos sobre él.',
          'The recurring payment method was unlinked. No further automatic charges will occur.'
        ),
      });
    } catch {
      setDashboardFeedback({
        type: 'error',
        text: t('Error de conexión al desvincular el método.', 'Connection error unlinking payment method.'),
      });
    } finally {
      setCancellingSourceId(null);
    }
  };

  const handleUnlinkAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sessionToken) return;
    setDashboardFeedback(null);
    if (!unlinkPassword) {
      setDashboardFeedback({
        type: 'error',
        text: t('Ingresa tu contraseña actual para confirmar.', 'Enter your current password to confirm.'),
      });
      return;
    }
    setUnlinkingAccount(true);
    try {
      const res = await fetch(`${WOMPI_API_BASE}/api/donor-auth/unlink`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify({ password: unlinkPassword }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setDashboardFeedback({
          type: 'error',
          text: data?.error || t('No fue posible desvincular tu cuenta.', 'Could not unlink your account.'),
        });
        return;
      }
      setUnlinkPassword('');
      setUnlinkConfirmStep(false);
      onAuthChange(null, null, []);
      setAuthTab('login');
      clearAuthNotices();
      setAuthSuccess(
        t(
          `Tu cuenta quedó desvinculada y se cancelaron ${Number(data.cancelledSubscriptions || 0)} suscripción(es) recurrente(s). Gracias por tu generosidad.`,
          `Your account was unlinked and ${Number(data.cancelledSubscriptions || 0)} recurring subscription(s) were cancelled.`
        )
      );
    } catch {
      setDashboardFeedback({
        type: 'error',
        text: t('Error de conexión al desvincular tu cuenta.', 'Connection error unlinking your account.'),
      });
    } finally {
      setUnlinkingAccount(false);
    }
  };

  const cardContent = (
    <div
      id="perfil-donante"
      className={
        embedded
          ? 'rounded-2xl bg-white border border-[#306692]/25 overflow-hidden'
          : 'rounded-3xl bg-white border border-[#306692]/20 shadow-sm overflow-hidden'
      }
    >
      {/* Header */}
      <div
        className={
          embedded
            ? 'px-5 py-4 bg-[#f0f6fd] border-b border-[#306692]/15 flex flex-col sm:flex-row sm:items-center justify-between gap-3'
            : 'px-6 py-6 sm:px-8 sm:py-7 bg-[#f0f6fd] border-b border-[#306692]/15 flex flex-col sm:flex-row sm:items-center justify-between gap-4'
        }
      >
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#306692] text-white flex items-center justify-center shrink-0">
            <UserCircle2 className="w-5 h-5" />
          </div>
          <div className="space-y-0.5">
            <h3 className={embedded ? 'text-base sm:text-lg font-bold font-display text-slate-900' : 'text-xl sm:text-2xl font-bold font-display text-slate-900 tracking-tight'}>
              {user
                ? t(`Perfil activo: ${user.firstNames} ${user.lastNames}`, `Active profile: ${user.firstNames} ${user.lastNames}`)
                : accountMode
                ? t('Tu cuenta en En el Lugar Santísimo', 'Your account at En el Lugar Santísimo')
                : t('Paso 1 · Tu perfil de donante recurrente', 'Step 1 · Your recurring donor profile')}
            </h3>
            <p className="text-xs text-slate-600 max-w-2xl">
              {user
                ? t(
                    `${user.documentType} ${user.documentNumber} · ${user.email} · ${activeCount} suscripción(es) activa(s)`,
                    `${user.documentType} ${user.documentNumber} · ${user.email} · ${activeCount} active subscription(s)`
                  )
                : accountMode
                ? t(
                    'Regístrate o inicia sesión para seguir el estado de tus compras, donaciones únicas y recurrentes, peticiones de oración y grupos de vida.',
                    'Create an account or sign in to track your store orders, one-time and recurring donations, prayer requests, and life groups.'
                  )
                : t(
                    'Crea tu usuario o inicia sesión para vincular tus datos, actualizar tu información o desvincular tu método cuando lo desees.',
                    'Create your account or sign in to link your recurring donation, update your details, or unlink anytime.'
                  )}
            </p>
          </div>
        </div>

        {user ? (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleRefresh}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-[#306692]/25 text-xs font-semibold text-[#306692] hover:bg-[#e7f1fb] transition-colors cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span>{t('Actualizar', 'Refresh')}</span>
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>{t('Cerrar sesión', 'Sign out')}</span>
            </button>
          </div>
        ) : (
          <div className="inline-flex rounded-xl bg-white p-1 border border-[#306692]/20 shrink-0 self-start sm:self-center">
            <button
              type="button"
              onClick={() => {
                setAuthTab('register');
                clearAuthNotices();
              }}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                authTab === 'register'
                  ? 'bg-[#306692] text-white'
                  : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              {t('Crear cuenta', 'Create account')}
            </button>
            <button
              type="button"
              onClick={() => {
                setAuthTab('login');
                clearAuthNotices();
              }}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                authTab === 'login' || authTab === 'forgot' || authTab === 'reset'
                  ? 'bg-[#306692] text-white'
                  : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              {t('Iniciar sesión', 'Sign in')}
            </button>
          </div>
        )}
      </div>

      {/* Body */}
      <div className={embedded ? 'p-5 space-y-5' : 'p-6 sm:p-8 space-y-6'}>
        {dbConfigured === false && (
          <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2">
            <Database className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
            <p>
              {t(
                'En esta vista previa MySQL no está conectado. Al desplegar en Hostinger, el registro, recuperación al correo, actualización de datos y desvinculación se conectarán automáticamente a tu base de datos MySQL.',
                'MySQL is not connected in this preview. Once deployed to Hostinger, registration, password recovery, updates, and unlinking connect directly to MySQL.'
              )}
            </p>
          </div>
        )}

        {!user ? (
          <>
            {authSuccess && (
              <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex flex-col gap-2">
                <div className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
                  <span>{authSuccess}</span>
                </div>
                {smtpUnavailableNotice && (
                  <a
                    href={`https://wa.me/${CHURCH_INFO.phoneClean}?text=${encodeURIComponent(
                      t(
                        `Hola, necesito recuperar el acceso a mi perfil de donante (${resetEmail}).`,
                        `Hello, I need help recovering access to my donor profile (${resetEmail}).`
                      )
                    )}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-800 underline hover:text-emerald-950 self-start ml-6"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    <span>{t('Solicitar ayuda por WhatsApp con Tesorería', 'Request help via WhatsApp')}</span>
                  </a>
                )}
              </div>
            )}

            {authError && (
              <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{authError}</span>
                </div>
                {accountUnlinkedNotice && (
                  <button
                    type="button"
                    onClick={handleReactivate}
                    disabled={authLoading}
                    className="px-3.5 py-1.5 rounded-lg bg-[#306692] hover:bg-[#245075] text-white text-xs font-semibold shrink-0 cursor-pointer disabled:opacity-60"
                  >
                    {t('Reactivar perfil', 'Reactivate profile')}
                  </button>
                )}
              </div>
            )}

            {authTab === 'register' && (
              <form onSubmit={handleRegister} className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
                  <div>
                    <label htmlFor="donor-reg-firstnames" className="block text-xs font-semibold text-slate-700 mb-1">
                      {t('Nombres', 'First names')} *
                    </label>
                    <input
                      id="donor-reg-firstnames"
                      type="text"
                      required
                      autoComplete="given-name"
                      value={regFirstNames}
                      onChange={(e) => setRegFirstNames(e.target.value)}
                      placeholder={t('Ej. Juan Carlos', 'E.g. John')}
                      className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#306692]"
                    />
                  </div>
                  <div>
                    <label htmlFor="donor-reg-lastnames" className="block text-xs font-semibold text-slate-700 mb-1">
                      {t('Apellidos', 'Last names')} *
                    </label>
                    <input
                      id="donor-reg-lastnames"
                      type="text"
                      required
                      autoComplete="family-name"
                      value={regLastNames}
                      onChange={(e) => setRegLastNames(e.target.value)}
                      placeholder={t('Ej. Martínez Pérez', 'E.g. Smith')}
                      className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#306692]"
                    />
                  </div>
                  <div>
                    <label htmlFor="donor-reg-doctype" className="block text-xs font-semibold text-slate-700 mb-1">
                      {t('Tipo de documento', 'Document type')} *
                    </label>
                    <select
                      id="donor-reg-doctype"
                      value={regDocType}
                      onChange={(e) => setRegDocType(e.target.value as DonorDocumentType)}
                      className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-[#306692]"
                    >
                      {DOCUMENT_TYPES.map((dt) => (
                        <option key={dt.value} value={dt.value}>
                          {lang === 'es' ? dt.labelEs : dt.labelEn}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="donor-reg-docnum" className="block text-xs font-semibold text-slate-700 mb-1">
                      {t('Número de documento (sin puntos)', 'Document number')} *
                    </label>
                    <input
                      id="donor-reg-docnum"
                      type="text"
                      required
                      value={regDocNumber}
                      onChange={(e) => setRegDocNumber(e.target.value.replace(/[^a-zA-Z0-9]/g, '').toUpperCase())}
                      placeholder="1012345678"
                      className="w-full px-3.5 py-2 text-sm font-mono border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#306692]"
                    />
                  </div>
                  <div>
                    <label htmlFor="donor-reg-email" className="block text-xs font-semibold text-slate-700 mb-1">
                      {t('Correo electrónico (tu usuario)', 'Email address (your login)')} *
                    </label>
                    <input
                      id="donor-reg-email"
                      type="email"
                      required
                      autoComplete="email"
                      value={regEmail}
                      onChange={(e) => setRegEmail(e.target.value)}
                      placeholder="correo@ejemplo.com"
                      className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#306692]"
                    />
                  </div>
                  <div>
                    <label htmlFor="donor-reg-phone" className="block text-xs font-semibold text-slate-700 mb-1">
                      {t('Teléfono / WhatsApp', 'Phone / WhatsApp')} *
                    </label>
                    <input
                      id="donor-reg-phone"
                      type="tel"
                      required
                      autoComplete="tel"
                      value={regPhone}
                      onChange={(e) => setRegPhone(e.target.value)}
                      placeholder="+57 300 000 0000"
                      className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#306692]"
                    />
                  </div>
                  <div>
                    <label htmlFor="donor-reg-password" className="block text-xs font-semibold text-slate-700 mb-1">
                      {t('Contraseña (mín. 8 caracteres)', 'Password (min. 8 chars)')} *
                    </label>
                    <div className="relative">
                      <input
                        id="donor-reg-password"
                        type={showPassword ? 'text' : 'password'}
                        required
                        minLength={8}
                        autoComplete="new-password"
                        value={regPassword}
                        onChange={(e) => setRegPassword(e.target.value)}
                        placeholder="••••••••"
                        className="w-full px-3.5 py-2 pr-10 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#306692]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                        aria-label={showPassword ? t('Ocultar contraseña', 'Hide password') : t('Ver contraseña', 'Show password')}
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                  <div>
                    <label htmlFor="donor-reg-password-confirm" className="block text-xs font-semibold text-slate-700 mb-1">
                      {t('Confirmar contraseña', 'Confirm password')} *
                    </label>
                    <input
                      id="donor-reg-password-confirm"
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={8}
                      autoComplete="new-password"
                      value={regPasswordConfirm}
                      onChange={(e) => setRegPasswordConfirm(e.target.value)}
                      placeholder="••••••••"
                      className={`w-full px-3.5 py-2 text-sm border rounded-xl focus:outline-none focus:ring-2 ${
                        regPasswordsMismatch
                          ? 'border-rose-400 focus:ring-rose-500'
                          : 'border-slate-200 focus:ring-[#306692]'
                      }`}
                    />
                    {regPasswordsMismatch && (
                      <p className="text-[11px] text-rose-600 font-medium mt-1">
                        {t('Las contraseñas no coinciden.', 'Passwords do not match.')}
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-100">
                  <p className="text-[11px] text-slate-500 flex items-start gap-1.5 max-w-xl">
                    <ShieldCheck className="w-4 h-4 text-[#306692] shrink-0 mt-0.5" />
                    <span>
                      {t(
                        'No se permiten correos ni cédulas repetidas. Tu contraseña se guarda cifrada y puedes actualizar tus datos o desvincular tu cuenta cuando quieras.',
                        'Duplicate emails and ID numbers are not allowed. Your password is encrypted and you can update details or unlink anytime.'
                      )}
                    </span>
                  </p>
                  <button
                    type="submit"
                    disabled={authLoading || regPasswordsMismatch}
                    className="inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-[#306692] hover:bg-[#245075] disabled:opacity-60 text-white text-xs sm:text-sm font-bold rounded-xl transition-colors shrink-0 cursor-pointer"
                  >
                    {authLoading && <Loader2 className="w-4 h-4 animate-spin" />}
                    <span>{t('Crear y vincular perfil', 'Create & link profile')}</span>
                  </button>
                </div>
              </form>
            )}

            {authTab === 'login' && (
              <form onSubmit={handleLogin} className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 max-w-2xl">
                  <div>
                    <label htmlFor="donor-login-email" className="block text-xs font-semibold text-slate-700 mb-1">
                      {t('Correo electrónico', 'Email address')}
                    </label>
                    <input
                      id="donor-login-email"
                      type="email"
                      required
                      autoComplete="email"
                      value={loginEmail}
                      onChange={(e) => setLoginEmail(e.target.value)}
                      placeholder="correo@ejemplo.com"
                      className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#306692]"
                    />
                  </div>
                  <div>
                    <label htmlFor="donor-login-password" className="block text-xs font-semibold text-slate-700 mb-1">
                      {t('Contraseña', 'Password')}
                    </label>
                    <div className="relative">
                      <input
                        id="donor-login-password"
                        type={showPassword ? 'text' : 'password'}
                        required
                        autoComplete="current-password"
                        value={loginPassword}
                        onChange={(e) => setLoginPassword(e.target.value)}
                        placeholder="••••••••"
                        className="w-full px-3.5 py-2 pr-10 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#306692]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                        aria-label={showPassword ? t('Ocultar contraseña', 'Hide password') : t('Ver contraseña', 'Show password')}
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-4 pt-1">
                  <button
                    type="submit"
                    disabled={authLoading}
                    className="inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-[#306692] hover:bg-[#245075] disabled:opacity-60 text-white text-xs sm:text-sm font-bold rounded-xl transition-colors cursor-pointer"
                  >
                    {authLoading && <Loader2 className="w-4 h-4 animate-spin" />}
                    <span>{t('Ingresar a mi perfil', 'Sign in to my profile')}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setResetEmail(loginEmail.trim());
                      clearAuthNotices();
                      setAuthTab('forgot');
                    }}
                    className="text-xs font-semibold text-[#306692] hover:underline cursor-pointer"
                  >
                    {t('¿Olvidaste tu contraseña?', 'Forgot your password?')}
                  </button>
                </div>
              </form>
            )}

            {authTab === 'forgot' && (
              <form onSubmit={handleForgotPassword} className="space-y-4 max-w-lg">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                    <MailCheck className="w-4 h-4 text-[#306692]" />
                    <span>{t('Recuperar contraseña', 'Recover password')}</span>
                  </div>
                  <p className="text-xs text-slate-600">
                    {t(
                      'Ingresa el correo registrado en tu perfil. Te enviaremos un código de 6 dígitos y un enlace directo para crear una nueva contraseña.',
                      'Enter your registered email address. We will send a 6-digit recovery code and direct link to set a new password.'
                    )}
                  </p>
                </div>

                <div>
                  <label htmlFor="donor-forgot-email" className="block text-xs font-semibold text-slate-700 mb-1">
                    {t('Correo electrónico registrado', 'Registered email address')}
                  </label>
                  <input
                    id="donor-forgot-email"
                    type="email"
                    required
                    value={resetEmail}
                    onChange={(e) => setResetEmail(e.target.value)}
                    placeholder="correo@ejemplo.com"
                    className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#306692]"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="submit"
                    disabled={authLoading}
                    className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#306692] hover:bg-[#245075] disabled:opacity-60 text-white text-xs sm:text-sm font-bold rounded-xl transition-colors cursor-pointer"
                  >
                    {authLoading && <Loader2 className="w-4 h-4 animate-spin" />}
                    <span>{t('Enviar recuperación al correo', 'Send recovery email')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      clearAuthNotices();
                      setAuthTab('login');
                    }}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-[#306692] cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>{t('Volver a iniciar sesión', 'Back to sign in')}</span>
                  </button>
                </div>
              </form>
            )}

            {authTab === 'reset' && (
              <form onSubmit={handleResetPassword} className="space-y-4 max-w-xl">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                    <KeyRound className="w-4 h-4 text-[#306692]" />
                    <span>{t('Definir nueva contraseña', 'Set a new password')}</span>
                  </div>
                  <p className="text-xs text-slate-600">
                    {resetToken
                      ? t('Escribe y confirma tu nueva contraseña.', 'Enter and confirm your new password.')
                      : t(
                          'Ingresa el código de 6 dígitos que enviamos a tu correo y elige tu nueva contraseña.',
                          'Enter the 6-digit code sent to your email and choose a new password.'
                        )}
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  {!resetToken && (
                    <>
                      <div>
                        <label htmlFor="donor-reset-email" className="block text-xs font-semibold text-slate-700 mb-1">
                          {t('Correo registrado', 'Registered email')}
                        </label>
                        <input
                          id="donor-reset-email"
                          type="email"
                          required
                          value={resetEmail}
                          onChange={(e) => setResetEmail(e.target.value)}
                          className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#306692]"
                        />
                      </div>
                      <div>
                        <label htmlFor="donor-reset-code" className="block text-xs font-semibold text-slate-700 mb-1">
                          {t('Código de 6 dígitos', '6-digit code')}
                        </label>
                        <input
                          id="donor-reset-code"
                          type="text"
                          inputMode="numeric"
                          required
                          maxLength={6}
                          value={resetCode}
                          onChange={(e) => setResetCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                          placeholder="123456"
                          className="w-full px-3.5 py-2 text-sm font-mono tracking-widest border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#306692]"
                        />
                      </div>
                    </>
                  )}
                  <div>
                    <label htmlFor="donor-reset-newpw" className="block text-xs font-semibold text-slate-700 mb-1">
                      {t('Nueva contraseña (mín. 8)', 'New password (min. 8)')}
                    </label>
                    <input
                      id="donor-reset-newpw"
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={8}
                      value={resetNewPassword}
                      onChange={(e) => setResetNewPassword(e.target.value)}
                      placeholder="••••••••"
                      className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#306692]"
                    />
                  </div>
                  <div>
                    <label htmlFor="donor-reset-confirmpw" className="block text-xs font-semibold text-slate-700 mb-1">
                      {t('Confirmar nueva contraseña', 'Confirm new password')}
                    </label>
                    <input
                      id="donor-reset-confirmpw"
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={8}
                      value={resetNewPasswordConfirm}
                      onChange={(e) => setResetNewPasswordConfirm(e.target.value)}
                      placeholder="••••••••"
                      className={`w-full px-3.5 py-2 text-sm border rounded-xl focus:outline-none focus:ring-2 ${
                        resetPasswordsMismatch
                          ? 'border-rose-400 focus:ring-rose-500'
                          : 'border-slate-200 focus:ring-[#306692]'
                      }`}
                    />
                    {resetPasswordsMismatch && (
                      <p className="text-[11px] text-rose-600 font-medium mt-1">
                        {t('Las contraseñas no coinciden.', 'Passwords do not match.')}
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="submit"
                    disabled={authLoading || resetPasswordsMismatch}
                    className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#306692] hover:bg-[#245075] disabled:opacity-60 text-white text-xs sm:text-sm font-bold rounded-xl transition-colors cursor-pointer"
                  >
                    {authLoading && <Loader2 className="w-4 h-4 animate-spin" />}
                    <span>{t('Restablecer contraseña', 'Reset password')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      clearAuthNotices();
                      setResetToken('');
                      onClearResetToken?.();
                      setAuthTab('login');
                    }}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-[#306692] cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>{t('Cancelar', 'Cancel')}</span>
                  </button>
                </div>
              </form>
            )}
          </>
        ) : (
          <div className="space-y-5">
            {/* Sub-navigation */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
              <div className="flex flex-wrap gap-2">
                {[
                  { id: 'subscriptions' as const, label: t(`Mis suscripciones (${subscriptions.length})`, `Subscriptions (${subscriptions.length})`) },
                  { id: 'details' as const, label: t('Actualizar datos', 'Update details') },
                  { id: 'security' as const, label: t('Seguridad y desvinculación', 'Security & unlink') },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setProfileTab(tab.id);
                      setDashboardFeedback(null);
                    }}
                    className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                      profileTab === tab.id
                        ? 'bg-[#306692] text-white'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {onUseProfileInDonation && !embedded && (
                <button
                  type="button"
                  onClick={() => onUseProfileInDonation(user)}
                  className="text-xs font-semibold text-[#306692] hover:underline cursor-pointer"
                >
                  {t('Ir al formulario de donación ↓', 'Go to donation form ↓')}
                </button>
              )}
            </div>

            {dashboardFeedback && (
              <div
                className={`p-3.5 rounded-xl border text-xs flex items-start gap-2 ${
                  dashboardFeedback.type === 'success'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : 'bg-rose-50 border-rose-200 text-rose-800'
                }`}
              >
                {dashboardFeedback.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
                ) : (
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                )}
                <span>{dashboardFeedback.text}</span>
              </div>
            )}

            {/* Tab 1: Subscriptions */}
            {profileTab === 'subscriptions' && (
              <div className="space-y-4">
                {subscriptions.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-200 p-6 text-center space-y-1.5">
                    <Repeat className="w-6 h-6 text-slate-400 mx-auto" />
                    <p className="text-sm font-semibold text-slate-800">
                      {t('Aún no tienes donaciones recurrentes vinculadas', 'No recurring donations linked yet')}
                    </p>
                    <p className="text-xs text-slate-500 max-w-md mx-auto">
                      {t(
                        'Continúa abajo en el Paso 2 para registrar tu tarjeta o Nequi; quedará ligado automáticamente a este perfil.',
                        'Continue below in Step 2 to link your card or Nequi; it will appear here automatically.'
                      )}
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
                    {subscriptions.map((sub) => {
                      const statusMeta = SUB_STATUS_META[sub.status] || SUB_STATUS_META.ACTIVE;
                      const freqLabel = FREQ_LABELS[sub.frequency]
                        ? lang === 'es'
                          ? FREQ_LABELS[sub.frequency].es
                          : FREQ_LABELS[sub.frequency].en
                        : sub.frequency;
                      const canCancel = sub.status !== 'CANCELLED';
                      const isExpanded = expandedSubId === sub.paymentSourceId;

                      return (
                        <div
                          key={sub.paymentSourceId}
                          className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 space-y-3"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="space-y-0.5">
                              <div className="flex items-center gap-1.5 text-xs font-bold text-[#306692]">
                                {sub.sourceType === 'CARD' ? (
                                  <CreditCard className="w-3.5 h-3.5" />
                                ) : (
                                  <Smartphone className="w-3.5 h-3.5" />
                                )}
                                <span>{sub.maskedLabel}</span>
                              </div>
                              <p className="text-base font-bold text-slate-900 tabular-nums">
                                {formatCOP(sub.amountCOP)}
                                <span className="text-xs font-medium text-slate-500 ml-1.5">
                                  · {freqLabel} · {sub.donationType}
                                </span>
                              </p>
                            </div>
                            <span
                              className={`text-[11px] font-semibold px-2 py-0.5 rounded-lg border shrink-0 ${statusMeta.bgClass} ${statusMeta.textClass}`}
                            >
                              {lang === 'es' ? statusMeta.labelEs : statusMeta.labelEn}
                            </span>
                          </div>

                          <div className="grid grid-cols-2 gap-2 text-xs text-slate-600 pt-1 border-t border-slate-200/70">
                            <div>
                              <p className="text-slate-400">{t('Próximo cobro', 'Next charge')}</p>
                              <p className="font-semibold text-slate-800 tabular-nums">
                                {sub.status === 'CANCELLED' ? '—' : formatDateTime(sub.nextChargeAt, lang)}
                              </p>
                            </div>
                            <div>
                              <p className="text-slate-400">{t('Último estado', 'Last status')}</p>
                              <p className="font-semibold text-slate-800">{sub.lastTxStatus || '—'}</p>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/70">
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedSubId(isExpanded ? null : sub.paymentSourceId)
                              }
                              className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-[#306692] cursor-pointer"
                            >
                              {isExpanded ? (
                                <ChevronUp className="w-3.5 h-3.5" />
                              ) : (
                                <ChevronDown className="w-3.5 h-3.5" />
                              )}
                              <span>
                                {t(
                                  `Historial (${sub.charges.length})`,
                                  `History (${sub.charges.length})`
                                )}
                              </span>
                            </button>

                            {canCancel && (
                              <div className="flex flex-wrap items-center gap-2.5">
                                {onReplacePaymentMethod && (
                                  <button
                                    type="button"
                                    onClick={() => onReplacePaymentMethod(sub)}
                                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#306692] hover:text-[#245075] cursor-pointer"
                                  >
                                    <CreditCard className="w-3.5 h-3.5" />
                                    <span>{t('Cambiar método de pago', 'Change payment method')}</span>
                                  </button>
                                )}
                                {confirmCancelSourceId === sub.paymentSourceId ? (
                                  <div className="flex items-center gap-2">
                                    <button
                                      type="button"
                                      onClick={() => setConfirmCancelSourceId(null)}
                                      className="px-2.5 py-1 rounded-lg text-xs font-semibold text-slate-600 hover:bg-slate-200 cursor-pointer"
                                    >
                                      {t('Volver', 'Keep')}
                                    </button>
                                    <button
                                      type="button"
                                      disabled={cancellingSourceId === sub.paymentSourceId}
                                      onClick={() => handleCancelSubscription(sub.paymentSourceId)}
                                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer disabled:opacity-60"
                                    >
                                      {cancellingSourceId === sub.paymentSourceId && (
                                        <Loader2 className="w-3 h-3 animate-spin" />
                                      )}
                                      <span>{t('Confirmar baja', 'Confirm unlink')}</span>
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmCancelSourceId(sub.paymentSourceId)}
                                    className="inline-flex items-center gap-1 text-xs font-semibold text-rose-700 hover:text-rose-800 cursor-pointer"
                                  >
                                    <Unlink2 className="w-3.5 h-3.5" />
                                    <span>{t('Desvincular método', 'Unlink method')}</span>
                                  </button>
                                )}
                              </div>
                            )}
                          </div>

                          {isExpanded && (
                            <div className="pt-2 space-y-1.5">
                              {sub.charges.length === 0 ? (
                                <p className="text-xs text-slate-500">
                                  {t('Sin movimientos registrados aún.', 'No charges recorded yet.')}
                                </p>
                              ) : (
                                sub.charges.map((ch) => (
                                  <div
                                    key={ch.id}
                                    className="flex items-center justify-between gap-2 text-[11px] bg-white border border-slate-200/80 rounded-lg px-3 py-2"
                                  >
                                    <div className="space-y-0.5 min-w-0">
                                      <p className="font-semibold text-slate-800 truncate">
                                        {formatDateTime(ch.createdAt, lang)} · {ch.status}
                                      </p>
                                      <p className="text-slate-500 font-mono truncate">{ch.reference}</p>
                                    </div>
                                    <span className="font-bold text-slate-900 tabular-nums shrink-0">
                                      {formatCOP(ch.amountCOP)}
                                    </span>
                                  </div>
                                ))
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Tab 2: Update Details */}
            {profileTab === 'details' && (
              <form onSubmit={handleSaveProfile} className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
                  <div>
                    <label htmlFor="donor-edit-firstnames" className="block text-xs font-semibold text-slate-700 mb-1">
                      {t('Nombres', 'First names')}
                    </label>
                    <input
                      id="donor-edit-firstnames"
                      type="text"
                      required
                      value={editFirstNames}
                      onChange={(e) => setEditFirstNames(e.target.value)}
                      className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#306692]"
                    />
                  </div>
                  <div>
                    <label htmlFor="donor-edit-lastnames" className="block text-xs font-semibold text-slate-700 mb-1">
                      {t('Apellidos', 'Last names')}
                    </label>
                    <input
                      id="donor-edit-lastnames"
                      type="text"
                      required
                      value={editLastNames}
                      onChange={(e) => setEditLastNames(e.target.value)}
                      className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#306692]"
                    />
                  </div>
                  <div>
                    <label htmlFor="donor-edit-doctype" className="flex items-center gap-1 text-xs font-semibold text-slate-600 mb-1">
                      <Lock className="w-3 h-3 text-slate-400" />
                      <span>{t('Tipo de documento (bloqueado)', 'Document type (locked)')}</span>
                    </label>
                    <select
                      id="donor-edit-doctype"
                      disabled
                      value={user.documentType}
                      className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-xl bg-slate-100 text-slate-500 cursor-not-allowed"
                    >
                      {DOCUMENT_TYPES.map((dt) => (
                        <option key={dt.value} value={dt.value}>
                          {lang === 'es' ? dt.labelEs : dt.labelEn}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="donor-edit-docnum" className="flex items-center gap-1 text-xs font-semibold text-slate-600 mb-1">
                      <Lock className="w-3 h-3 text-slate-400" />
                      <span>{t('Número de documento (bloqueado)', 'Document number (locked)')}</span>
                    </label>
                    <input
                      id="donor-edit-docnum"
                      type="text"
                      readOnly
                      disabled
                      value={user.documentNumber}
                      className="w-full px-3.5 py-2 text-sm font-mono border border-slate-200 rounded-xl bg-slate-100 text-slate-500 cursor-not-allowed"
                    />
                  </div>
                  <div>
                    <label htmlFor="donor-edit-email" className="flex items-center gap-1 text-xs font-semibold text-slate-600 mb-1">
                      <Lock className="w-3 h-3 text-slate-400" />
                      <span>{t('Correo electrónico (bloqueado)', 'Email address (locked)')}</span>
                    </label>
                    <input
                      id="donor-edit-email"
                      type="email"
                      readOnly
                      disabled
                      value={user.email}
                      className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-xl bg-slate-100 text-slate-500 cursor-not-allowed"
                    />
                  </div>
                  <div>
                    <label htmlFor="donor-edit-phone" className="block text-xs font-semibold text-slate-700 mb-1">
                      {t('Teléfono / WhatsApp', 'Phone / WhatsApp')}
                    </label>
                    <input
                      id="donor-edit-phone"
                      type="tel"
                      required
                      value={editPhone}
                      onChange={(e) => setEditPhone(e.target.value)}
                      className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#306692]"
                    />
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="text-[11px] text-slate-500 flex items-start gap-1.5 max-w-lg">
                    <ShieldCheck className="w-4 h-4 text-[#306692] shrink-0 mt-0.5" />
                    <span>
                      {t(
                        'Por temas de seguridad, tu correo y cédula no se pueden editar.',
                        'For security reasons, your email and ID number cannot be edited.'
                      )}
                    </span>
                  </p>
                  <button
                    type="submit"
                    disabled={savingProfile}
                    className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#306692] hover:bg-[#245075] disabled:opacity-60 text-white text-xs sm:text-sm font-bold rounded-xl transition-colors cursor-pointer"
                  >
                    {savingProfile ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Save className="w-4 h-4" />
                    )}
                    <span>{t('Guardar cambios', 'Save changes')}</span>
                  </button>
                </div>
              </form>
            )}

            {/* Tab 3: Security & Unlink Account */}
            {profileTab === 'security' && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                <form
                  onSubmit={handleSavePassword}
                  className="rounded-xl border border-slate-200 p-4 space-y-3"
                >
                  <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                    <KeyRound className="w-4 h-4 text-[#306692]" />
                    <span>{t('Cambiar contraseña', 'Change password')}</span>
                  </div>
                  <div>
                    <label htmlFor="donor-pw-current" className="block text-xs font-semibold text-slate-700 mb-1">
                      {t('Contraseña actual', 'Current password')}
                    </label>
                    <input
                      id="donor-pw-current"
                      type="password"
                      required
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#306692]"
                    />
                  </div>
                  <div>
                    <label htmlFor="donor-pw-new" className="block text-xs font-semibold text-slate-700 mb-1">
                      {t('Nueva contraseña (mín. 8 caracteres)', 'New password (min. 8 chars)')}
                    </label>
                    <input
                      id="donor-pw-new"
                      type="password"
                      required
                      minLength={8}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#306692]"
                    />
                  </div>
                  <div>
                    <label htmlFor="donor-pw-confirm" className="block text-xs font-semibold text-slate-700 mb-1">
                      {t('Confirmar nueva contraseña', 'Confirm new password')}
                    </label>
                    <input
                      id="donor-pw-confirm"
                      type="password"
                      required
                      minLength={8}
                      value={newPasswordConfirm}
                      onChange={(e) => setNewPasswordConfirm(e.target.value)}
                      className={`w-full px-3.5 py-2 text-sm border rounded-xl focus:outline-none focus:ring-2 ${
                        changePasswordsMismatch
                          ? 'border-rose-400 focus:ring-rose-500'
                          : 'border-slate-200 focus:ring-[#306692]'
                      }`}
                    />
                    {changePasswordsMismatch && (
                      <p className="text-[11px] text-rose-600 font-medium mt-1">
                        {t('Las contraseñas no coinciden.', 'Passwords do not match.')}
                      </p>
                    )}
                  </div>
                  <button
                    type="submit"
                    disabled={savingPassword || changePasswordsMismatch}
                    className="inline-flex items-center gap-2 px-4 py-2 bg-[#306692] hover:bg-[#245075] disabled:opacity-60 text-white text-xs sm:text-sm font-bold rounded-xl transition-colors cursor-pointer"
                  >
                    {savingPassword && <Loader2 className="w-4 h-4 animate-spin" />}
                    <span>{t('Actualizar contraseña', 'Update password')}</span>
                  </button>
                </form>

                <div className="rounded-xl border border-rose-200 bg-rose-50/40 p-4 space-y-3">
                  <div className="flex items-center gap-2 text-sm font-bold text-rose-900">
                    <Unlink2 className="w-4 h-4 text-rose-700" />
                    <span>{t('Desvincular mi cuenta', 'Unlink my account')}</span>
                  </div>
                  <p className="text-xs text-rose-800 leading-relaxed">
                    {t(
                      'Al desvincular tu perfil se cancelarán automáticamente todas tus suscripciones recurrentes activas y no volveremos a generar ningún cobro.',
                      'Unlinking your profile cancels all active recurring subscriptions immediately and stops all future charges.'
                    )}
                  </p>

                  {!unlinkConfirmStep ? (
                    <button
                      type="button"
                      onClick={() => setUnlinkConfirmStep(true)}
                      className="inline-flex items-center gap-2 px-4 py-2 bg-white border border-rose-300 hover:bg-rose-50 text-rose-800 text-xs sm:text-sm font-bold rounded-xl transition-colors cursor-pointer"
                    >
                      <Unlink2 className="w-4 h-4" />
                      <span>{t('Deseo desvincularme', 'I want to unlink')}</span>
                    </button>
                  ) : (
                    <form onSubmit={handleUnlinkAccount} className="space-y-3 pt-1">
                      <div>
                        <label htmlFor="donor-unlink-pw" className="block text-xs font-semibold text-rose-900 mb-1">
                          {t('Confirma tu contraseña actual para desvincular:', 'Confirm your current password to unlink:')}
                        </label>
                        <input
                          id="donor-unlink-pw"
                          type="password"
                          required
                          value={unlinkPassword}
                          onChange={(e) => setUnlinkPassword(e.target.value)}
                          placeholder="••••••••"
                          className="w-full px-3.5 py-2 text-sm bg-white border border-rose-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-rose-500"
                        />
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setUnlinkConfirmStep(false);
                            setUnlinkPassword('');
                          }}
                          className="px-3.5 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                        >
                          {t('Cancelar', 'Cancel')}
                        </button>
                        <button
                          type="submit"
                          disabled={unlinkingAccount}
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white text-xs font-bold cursor-pointer"
                        >
                          {unlinkingAccount && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                          <span>{t('Confirmar desvinculación total', 'Confirm full unlink')}</span>
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );

  if (embedded) {
    return cardContent;
  }

  return (
    <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
      {cardContent}
    </section>
  );
};
