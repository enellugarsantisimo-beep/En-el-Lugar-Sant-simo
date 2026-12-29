import React, { useMemo, useState } from 'react';
import {
  UserCircle2,
  ShoppingBag,
  Heart,
  Repeat,
  Users,
  MessageCircleHeart,
  LayoutList,
  RefreshCw,
  LogOut,
  Save,
  KeyRound,
  Unlink2,
  Loader2,
  CheckCircle2,
  AlertCircle,
  CreditCard,
  Smartphone,
  ChevronDown,
  ChevronUp,
  Lock,
  ArrowRight,
  ShieldCheck,
  Truck,
  ExternalLink,
} from 'lucide-react';
import type {
  FulfillmentStatus,
  PageId,
  UserActivity,
  UserOrder,
  UserOneTimeDonation,
} from '../types';
import { INTERRAPIDISIMO_TRACKING_URL } from '../data/storeData';
import { useLanguage } from '../context/LanguageContext';
import { useAuth } from '../context/AuthContext';
import {
  DonorProfileSection,
  type DonorDocumentType,
  type DonorSubscription,
  type DonorUser,
} from '../components/donate/DonorProfileSection';

const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');

interface AccountPageProps {
  onNavigate: (page: PageId) => void;
  onOpenPrayerModal: () => void;
}

type AccountTab =
  | 'overview'
  | 'orders'
  | 'donations'
  | 'community'
  | 'details'
  | 'security';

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

const DELIVERY_LABELS: Record<UserOrder['deliveryMethod'], { es: string; en: string }> = {
  pickup: { es: 'Recoger en el Templo', en: 'Church Pickup' },
  bogota: { es: 'Domicilio Bogotá', en: 'Bogotá Delivery' },
  nacional: { es: 'Envío Nacional', en: 'National Shipping' },
};

function formatCOP(amount: number): string {
  return new Intl.NumberFormat('es-CO', {
    style: 'currency',
    currency: 'COP',
    maximumFractionDigits: 0,
  }).format(amount);
}

function formatDate(value: string | null | undefined, lang: 'es' | 'en'): string {
  if (!value) return '—';
  const parsed = new Date(value.includes('T') ? value : `${value.replace(' ', 'T')}Z`);
  if (Number.isNaN(parsed.getTime())) return value;
  return new Intl.DateTimeFormat(lang === 'es' ? 'es-CO' : 'en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  }).format(parsed);
}

const FULFILLMENT_STATUS_META: Record<
  FulfillmentStatus,
  { labelEs: string; labelEn: string; cls: string }
> = {
  PREPARANDO: {
    labelEs: 'Preparando',
    labelEn: 'Preparing',
    cls: 'text-slate-700 bg-slate-100 border-slate-200',
  },
  PRODUCTO_DISPONIBLE: {
    labelEs: 'Producto disponible',
    labelEn: 'Available',
    cls: 'text-emerald-800 bg-emerald-50 border-emerald-200',
  },
  AGOTADO: {
    labelEs: 'Agotado',
    labelEn: 'Out of stock',
    cls: 'text-rose-800 bg-rose-50 border-rose-200',
  },
  YA_ENVIADO: {
    labelEs: 'Ya enviado',
    labelEn: 'Dispatched',
    cls: 'text-[#306692] bg-[#f0f6fd] border-[#306692]/25',
  },
  EN_ENVIO: {
    labelEs: 'En envío',
    labelEn: 'In transit',
    cls: 'text-sky-800 bg-sky-50 border-sky-200',
  },
  POR_ENTREGAR: {
    labelEs: 'Por entregar',
    labelEn: 'Out for delivery',
    cls: 'text-amber-800 bg-amber-50 border-amber-200',
  },
  ENTREGADO: {
    labelEs: 'Entregado',
    labelEn: 'Delivered',
    cls: 'text-emerald-800 bg-emerald-50 border-emerald-300',
  },
};

function getOrderStatusMeta(status: UserOrder['status'], lang: 'es' | 'en') {
  switch (status) {
    case 'APPROVED':
      return {
        label: lang === 'es' ? 'Pagado y aprobado' : 'Approved',
        cls: 'text-emerald-800 bg-emerald-50 border-emerald-200',
      };
    case 'PENDING':
      return {
        label: lang === 'es' ? 'Pago en proceso' : 'Pending payment',
        cls: 'text-amber-800 bg-amber-50 border-amber-200',
      };
    case 'REQUESTED':
      return {
        label: lang === 'es' ? 'Solicitado por WhatsApp' : 'Requested via WhatsApp',
        cls: 'text-[#306692] bg-[#f0f6fd] border-[#306692]/25',
      };
    case 'DECLINED':
    case 'VOIDED':
    case 'ERROR':
      return {
        label: lang === 'es' ? 'No aprobado' : 'Not approved',
        cls: 'text-rose-800 bg-rose-50 border-rose-200',
      };
  }
}

function getDonationStatusMeta(status: UserOneTimeDonation['status'], lang: 'es' | 'en') {
  switch (status) {
    case 'APPROVED':
      return {
        label: lang === 'es' ? 'Aprobada' : 'Approved',
        cls: 'text-emerald-800 bg-emerald-50 border-emerald-200',
      };
    case 'PENDING':
      return {
        label: lang === 'es' ? 'Pendiente' : 'Pending',
        cls: 'text-amber-800 bg-amber-50 border-amber-200',
      };
    case 'DECLINED':
    case 'VOIDED':
    case 'ERROR':
      return {
        label: lang === 'es' ? 'No aprobada' : 'Not approved',
        cls: 'text-rose-800 bg-rose-50 border-rose-200',
      };
  }
}

function getSubStatusMeta(status: DonorSubscription['status'], lang: 'es' | 'en') {
  switch (status) {
    case 'ACTIVE':
      return {
        label: lang === 'es' ? 'Activa' : 'Active',
        cls: 'text-emerald-800 bg-emerald-50 border-emerald-200',
      };
    case 'RETRYING':
      return {
        label: lang === 'es' ? 'En reintento' : 'Retrying',
        cls: 'text-amber-800 bg-amber-50 border-amber-200',
      };
    case 'NEEDS_UPDATE':
      return {
        label: lang === 'es' ? 'Actualizar medio' : 'Update method',
        cls: 'text-rose-800 bg-rose-50 border-rose-200',
      };
    case 'PAUSED':
      return {
        label: lang === 'es' ? 'Pausada' : 'Paused',
        cls: 'text-slate-700 bg-slate-100 border-slate-200',
      };
    case 'CANCELLED':
      return {
        label: lang === 'es' ? 'Desvinculada' : 'Unlinked',
        cls: 'text-slate-600 bg-slate-50 border-slate-200',
      };
  }
}

function getActivityMeta(activity: UserActivity, lang: 'es' | 'en') {
  const typeLabel =
    activity.activityType === 'PRAYER_REQUEST'
      ? lang === 'es'
        ? 'Petición de oración'
        : 'Prayer request'
      : activity.activityType === 'PASTORAL_CARE'
      ? lang === 'es'
        ? 'Acompañamiento S.O.S'
        : 'Pastoral care S.O.S'
      : activity.activityType === 'LIFE_GROUP'
      ? lang === 'es'
        ? 'Grupo de vida'
        : 'Life group'
      : activity.activityType === 'SERVING'
      ? lang === 'es'
        ? 'Servicio'
        : 'Serving'
      : lang === 'es'
      ? 'Actividad'
      : 'Activity';

  const statusMeta =
    activity.status === 'CONNECTED'
      ? {
          label: lang === 'es' ? 'Conectado' : 'Connected',
          cls: 'text-emerald-800 bg-emerald-50 border-emerald-200',
        }
      : activity.status === 'IN_REVIEW'
      ? {
          label: lang === 'es' ? 'En seguimiento' : 'In follow-up',
          cls: 'text-amber-800 bg-amber-50 border-amber-200',
        }
      : activity.status === 'CLOSED'
      ? {
          label: lang === 'es' ? 'Cerrada' : 'Closed',
          cls: 'text-slate-600 bg-slate-50 border-slate-200',
        }
      : {
          label: lang === 'es' ? 'Recibida' : 'Received',
          cls: 'text-[#306692] bg-[#f0f6fd] border-[#306692]/25',
        };

  return { typeLabel, statusMeta };
}

export const AccountPage: React.FC<AccountPageProps> = ({
  onNavigate,
  onOpenPrayerModal,
}) => {
  const { lang, t } = useLanguage();
  const {
    sessionToken,
    user,
    subscriptions,
    orders,
    donations,
    activities,
    dbConfigured,
    pendingResetToken,
    clearPendingResetToken,
    setAuthSession,
    clearAuthSession,
    setSubscriptions,
    refreshAccount,
    setReplacingSubscription,
  } = useAuth();

  const [activeTab, setActiveTab] = useState<AccountTab>('overview');
  const [refreshing, setRefreshing] = useState(false);
  const [expandedSubId, setExpandedSubId] = useState<string | null>(null);
  const [confirmCancelSourceId, setConfirmCancelSourceId] = useState<string | null>(null);
  const [cancellingSourceId, setCancellingSourceId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Edit profile state (email, documentType, documentNumber are strictly read-only for security)
  const [editFirstNames, setEditFirstNames] = useState(user?.firstNames || '');
  const [editLastNames, setEditLastNames] = useState(user?.lastNames || '');
  const [editPhone, setEditPhone] = useState(user?.phone || '');
  const [savingProfile, setSavingProfile] = useState(false);

  // Security state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newPasswordConfirm, setNewPasswordConfirm] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);
  const [unlinkPassword, setUnlinkPassword] = useState('');
  const [unlinkConfirmStep, setUnlinkConfirmStep] = useState(false);
  const [unlinking, setUnlinking] = useState(false);

  React.useEffect(() => {
    if (user) {
      setEditFirstNames(user.firstNames);
      setEditLastNames(user.lastNames);
      setEditPhone(user.phone);
    }
  }, [user]);

  const activeSubsCount = useMemo(
    () =>
      subscriptions.filter(
        (s) => s.status === 'ACTIVE' || s.status === 'RETRYING' || s.status === 'NEEDS_UPDATE'
      ).length,
    [subscriptions]
  );

  // Unified chronological timeline for Overview tab
  const timelineItems = useMemo(() => {
    type TimelineItem = {
      id: string;
      date: string;
      ts: number;
      kind: 'order' | 'donation' | 'subscription' | 'activity';
      title: string;
      subtitle: string;
      statusLabel: string;
      statusCls: string;
      amountLabel?: string;
    };

    const parseTs = (val: string) => {
      const d = new Date(val.includes('T') ? val : `${val.replace(' ', 'T')}Z`);
      return Number.isNaN(d.getTime()) ? 0 : d.getTime();
    };

    const list: TimelineItem[] = [];

    for (const o of orders) {
      const meta = getOrderStatusMeta(o.status, lang);
      list.push({
        id: `ord-${o.id}`,
        date: o.createdAt,
        ts: parseTs(o.createdAt),
        kind: 'order',
        title: `${t('Pedido', 'Order')} ${o.orderCode}`,
        subtitle: `${o.items.map((i) => `${i.qty}x ${i.name}`).join(', ') || t('Productos de Tienda', 'Store items')}`,
        statusLabel: meta.label,
        statusCls: meta.cls,
        amountLabel: `${formatCOP(o.totalCOP)} COP`,
      });
    }

    for (const d of donations) {
      const meta = getDonationStatusMeta(d.status, lang);
      list.push({
        id: `don-${d.id}`,
        date: d.createdAt,
        ts: parseTs(d.createdAt),
        kind: 'donation',
        title: `${t('Donación única', 'One-time donation')} · ${d.donationType}`,
        subtitle: d.reference,
        statusLabel: meta.label,
        statusCls: meta.cls,
        amountLabel: `${formatCOP(d.amountCOP)} COP`,
      });
    }

    for (const s of subscriptions) {
      const meta = getSubStatusMeta(s.status, lang);
      const freqLabel = FREQ_LABELS[s.frequency]?.[lang] || s.frequency;
      list.push({
        id: `sub-${s.id}`,
        date: s.createdAt,
        ts: parseTs(s.createdAt),
        kind: 'subscription',
        title: `${t('Donación recurrente', 'Recurring donation')} · ${s.donationType}`,
        subtitle: `${s.maskedLabel} · ${freqLabel}`,
        statusLabel: meta.label,
        statusCls: meta.cls,
        amountLabel: `${formatCOP(s.amountCOP)} COP`,
      });
    }

    for (const a of activities) {
      const { typeLabel, statusMeta } = getActivityMeta(a, lang);
      list.push({
        id: `act-${a.id}`,
        date: a.createdAt,
        ts: parseTs(a.createdAt),
        kind: 'activity',
        title: a.title,
        subtitle: `${typeLabel}${a.category ? ` · ${a.category}` : ''}`,
        statusLabel: statusMeta.label,
        statusCls: statusMeta.cls,
      });
    }

    return list.sort((a, b) => b.ts - a.ts);
  }, [orders, donations, subscriptions, activities, lang, t]);

  const handleRefresh = async () => {
    setRefreshing(true);
    setFeedback(null);
    await refreshAccount();
    setRefreshing(false);
  };

  const handleLogout = async () => {
    if (sessionToken) {
      await fetch(`${API_BASE}/api/donor-auth/logout`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${sessionToken}` },
      }).catch(() => {});
    }
    setFeedback(null);
    clearAuthSession();
  };

  const handleCancelSubscription = async (paymentSourceId: string) => {
    if (!sessionToken) return;
    setCancellingSourceId(paymentSourceId);
    setFeedback(null);
    try {
      const res = await fetch(
        `${API_BASE}/api/donor-auth/subscriptions/${encodeURIComponent(paymentSourceId)}/cancel`,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${sessionToken}` },
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedback({
          type: 'error',
          text: data?.error || t('No fue posible desvincular este método.', 'Could not unlink this payment method.'),
        });
        return;
      }
      setSubscriptions((data.subscriptions || []) as DonorSubscription[]);
      setConfirmCancelSourceId(null);
      setFeedback({
        type: 'success',
        text: t(
          'El medio de pago recurrente fue desvinculado. No se realizarán más cobros automáticos sobre él.',
          'The recurring payment method was unlinked. No further automatic charges will occur.'
        ),
      });
    } catch {
      setFeedback({
        type: 'error',
        text: t('Error de conexión al desvincular el método.', 'Connection error unlinking payment method.'),
      });
    } finally {
      setCancellingSourceId(null);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sessionToken) return;
    setSavingProfile(true);
    setFeedback(null);
    try {
      const res = await fetch(`${API_BASE}/api/donor-auth/profile`, {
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
        setFeedback({
          type: 'error',
          text: data?.error || t('No fue posible actualizar tus datos.', 'Could not update your details.'),
        });
        return;
      }
      setAuthSession(sessionToken, data.user as DonorUser, {
        subscriptions: data.subscriptions || subscriptions,
        orders: data.orders || orders,
        donations: data.donations || donations,
        activities: data.activities || activities,
      });
      setFeedback({
        type: 'success',
        text: t(
          'Tus datos personales fueron actualizados correctamente.',
          'Your profile details were updated successfully.'
        ),
      });
    } catch {
      setFeedback({
        type: 'error',
        text: t('Error de conexión al guardar tus cambios.', 'Connection error saving changes.'),
      });
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSavePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sessionToken) return;
    setFeedback(null);
    if (newPassword.length < 8) {
      setFeedback({
        type: 'error',
        text: t('La nueva contraseña debe tener al menos 8 caracteres.', 'New password must be at least 8 characters.'),
      });
      return;
    }
    if (newPassword !== newPasswordConfirm) {
      setFeedback({
        type: 'error',
        text: t('La confirmación de la nueva contraseña no coincide.', 'New password confirmation does not match.'),
      });
      return;
    }
    setSavingPassword(true);
    try {
      const res = await fetch(`${API_BASE}/api/donor-auth/password`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedback({
          type: 'error',
          text: data?.error || t('No fue posible actualizar la contraseña.', 'Could not update password.'),
        });
        return;
      }
      setCurrentPassword('');
      setNewPassword('');
      setNewPasswordConfirm('');
      setFeedback({
        type: 'success',
        text: t('Tu contraseña fue actualizada de forma segura.', 'Your password was updated securely.'),
      });
    } catch {
      setFeedback({
        type: 'error',
        text: t('Error de conexión al actualizar la contraseña.', 'Connection error updating password.'),
      });
    } finally {
      setSavingPassword(false);
    }
  };

  const handleUnlinkAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sessionToken) return;
    setFeedback(null);
    if (!unlinkPassword) {
      setFeedback({
        type: 'error',
        text: t('Ingresa tu contraseña actual para confirmar.', 'Enter your current password to confirm.'),
      });
      return;
    }
    setUnlinking(true);
    try {
      const res = await fetch(`${API_BASE}/api/donor-auth/unlink`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify({ password: unlinkPassword }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedback({
          type: 'error',
          text: data?.error || t('No fue posible desvincular tu cuenta.', 'Could not unlink your account.'),
        });
        return;
      }
      setUnlinkPassword('');
      setUnlinkConfirmStep(false);
      clearAuthSession();
    } catch {
      setFeedback({
        type: 'error',
        text: t('Error de conexión al desvincular tu cuenta.', 'Connection error unlinking your account.'),
      });
    } finally {
      setUnlinking(false);
    }
  };

  // Logged-out view: reuse DonorProfileSection in full site-wide account mode
  if (!user || !sessionToken) {
    return (
      <div className="pb-20">
        <section className="bg-[#f0f6fd] bg-gradient-to-b from-[#f0f6fd] to-white pt-8 pb-10 border-b border-[#306692]/15">
          <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 space-y-3">
            <nav className="flex items-center gap-2 text-xs text-slate-500">
              <button
                type="button"
                onClick={() => onNavigate('nosotros')}
                className="hover:text-[#eb1339] transition-colors cursor-pointer"
              >
                {t('Nosotros', 'About Us')}
              </button>
              <span>/</span>
              <span className="text-[#306692] font-semibold">{t('Mi Cuenta', 'My Account')}</span>
            </nav>
            <h1 className="text-3xl sm:text-4xl font-bold font-display text-slate-900 tracking-tight">
              {t('Usuarios Registrados · Mi Cuenta', 'Registered Members · My Account')}
            </h1>
            <p className="text-sm sm:text-base text-slate-600 max-w-2xl leading-relaxed">
              {t(
                'Tu espacio personal en En el Lugar Santísimo. Consulta el histórico y estado de tus compras en la Tienda, donaciones únicas y recurrentes, peticiones de oración y grupos de vida.',
                'Your personal space at En el Lugar Santísimo. View your store orders, one-time and recurring donations, prayer requests, and life group registrations.'
              )}
            </p>
          </div>
        </section>

        <section className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 pt-8">
          <DonorProfileSection
            dbConfigured={dbConfigured}
            sessionToken={sessionToken}
            user={user}
            subscriptions={subscriptions}
            accountMode
            initialResetToken={pendingResetToken}
            onClearResetToken={clearPendingResetToken}
            onAuthChange={(token, nextUser, subs, snapshot) =>
              setAuthSession(token, nextUser, snapshot || { subscriptions: subs })
            }
            onSubscriptionsChange={setSubscriptions}
          />
        </section>
      </div>
    );
  }

  return (
    <div className="pb-20">
      {/* Header Hero */}
      <section className="bg-[#f0f6fd] bg-gradient-to-b from-[#f0f6fd] to-white pt-8 pb-10 border-b border-[#306692]/15">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
          <nav className="flex items-center gap-2 text-xs text-slate-500">
            <button
              type="button"
              onClick={() => onNavigate('nosotros')}
              className="hover:text-[#eb1339] transition-colors cursor-pointer"
            >
              {t('Nosotros', 'About Us')}
            </button>
            <span>/</span>
            <span className="text-[#306692] font-semibold">{t('Mi Cuenta', 'My Account')}</span>
          </nav>

          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex items-start gap-3.5">
              <div className="w-12 h-12 rounded-2xl bg-[#306692] text-white flex items-center justify-center shrink-0">
                <UserCircle2 className="w-6 h-6" />
              </div>
              <div className="space-y-1">
                <h1 className="text-2xl sm:text-3xl font-bold font-display text-slate-900 tracking-tight">
                  {user.firstNames} {user.lastNames}
                </h1>
                <p className="text-xs sm:text-sm text-slate-600">
                  {user.documentType} {user.documentNumber} · {user.email} · {user.phone}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleRefresh}
                disabled={refreshing}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-[#306692]/25 text-xs font-semibold text-[#306692] hover:bg-[#e7f1fb] transition-colors cursor-pointer disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                <span>{t('Actualizar', 'Refresh')}</span>
              </button>
              <button
                type="button"
                onClick={handleLogout}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>{t('Cerrar sesión', 'Sign out')}</span>
              </button>
            </div>
          </div>

          {/* Summary KPI Row */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div className="bg-white rounded-2xl border border-[#306692]/15 p-4">
              <p className="text-xs font-medium text-slate-500">{t('Compras en Tienda', 'Store Orders')}</p>
              <p className="text-2xl font-bold font-display text-slate-900 tabular-nums mt-1">
                {orders.length}
              </p>
            </div>
            <div className="bg-white rounded-2xl border border-[#306692]/15 p-4">
              <p className="text-xs font-medium text-slate-500">{t('Donaciones únicas', 'One-time Donations')}</p>
              <p className="text-2xl font-bold font-display text-slate-900 tabular-nums mt-1">
                {donations.length}
              </p>
            </div>
            <div className="bg-white rounded-2xl border border-[#306692]/15 p-4">
              <p className="text-xs font-medium text-slate-500">{t('Suscripciones activas', 'Active Subscriptions')}</p>
              <p className="text-2xl font-bold font-display text-[#306692] tabular-nums mt-1">
                {activeSubsCount}
              </p>
            </div>
            <div className="bg-white rounded-2xl border border-[#306692]/15 p-4">
              <p className="text-xs font-medium text-slate-500">{t('Oración y Grupos', 'Prayer & Groups')}</p>
              <p className="text-2xl font-bold font-display text-slate-900 tabular-nums mt-1">
                {activities.length}
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Main Content Tabs */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 space-y-6">
        <div className="flex flex-wrap gap-1.5 border-b border-slate-200 pb-3">
          {(
            [
              { id: 'overview', icon: LayoutList, labelEs: 'Resumen', labelEn: 'Overview' },
              { id: 'orders', icon: ShoppingBag, labelEs: `Compras (${orders.length})`, labelEn: `Orders (${orders.length})` },
              {
                id: 'donations',
                icon: Heart,
                labelEs: `Donaciones (${donations.length + subscriptions.length})`,
                labelEn: `Donations (${donations.length + subscriptions.length})`,
              },
              {
                id: 'community',
                icon: Users,
                labelEs: `Oración y Grupos (${activities.length})`,
                labelEn: `Prayer & Groups (${activities.length})`,
              },
              { id: 'details', icon: Save, labelEs: 'Mis datos', labelEn: 'My details' },
              { id: 'security', icon: KeyRound, labelEs: 'Seguridad', labelEn: 'Security' },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setActiveTab(tab.id);
                  setFeedback(null);
                }}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#306692] text-white'
                    : 'bg-white border border-slate-200 text-slate-700 hover:bg-[#f0f6fd]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{lang === 'es' ? tab.labelEs : tab.labelEn}</span>
              </button>
            );
          })}
        </div>

        {feedback && (
          <div
            className={`p-3.5 rounded-xl border text-xs flex items-start gap-2 ${
              feedback.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-rose-50 border-rose-200 text-rose-800'
            }`}
          >
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
            )}
            <span>{feedback.text}</span>
          </div>
        )}

        {/* TAB 1: OVERVIEW / TIMELINE */}
        {activeTab === 'overview' && (
          <div className="space-y-6">
            <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
                <h2 className="text-base font-bold font-display text-slate-900">
                  {t('Histórico de actividad y estados', 'Activity & status history')}
                </h2>
                <span className="text-xs text-slate-500 tabular-nums">
                  {timelineItems.length} {t('registros', 'records')}
                </span>
              </div>

              {timelineItems.length === 0 ? (
                <div className="p-8 text-center space-y-4">
                  <p className="text-sm text-slate-600">
                    {t(
                      'Aún no tienes movimientos registrados en tu cuenta. Todo lo que realices desde ahora quedará ligado a tu perfil.',
                      'No records yet. Future purchases, donations, prayer requests, and life group joins will appear here.'
                    )}
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => onNavigate('tienda')}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#f0f6fd] text-[#306692] text-xs font-semibold hover:bg-[#e1edf9] cursor-pointer"
                    >
                      <ShoppingBag className="w-3.5 h-3.5" />
                      <span>{t('Ir a la Tienda', 'Visit Store')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigate('dona')}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#eb1339] text-white text-xs font-semibold hover:bg-[#c90f30] cursor-pointer"
                    >
                      <Heart className="w-3.5 h-3.5" />
                      <span>{t('Donar', 'Donate')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={onOpenPrayerModal}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white border border-slate-200 text-slate-700 text-xs font-semibold hover:bg-slate-50 cursor-pointer"
                    >
                      <MessageCircleHeart className="w-3.5 h-3.5" />
                      <span>{t('Pedir oración', 'Request prayer')}</span>
                    </button>
                  </div>
                </div>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {timelineItems.map((item) => (
                    <li
                      key={item.id}
                      className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 hover:bg-slate-50/70 transition-colors"
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <div className="w-9 h-9 rounded-xl bg-[#f0f6fd] text-[#306692] flex items-center justify-center shrink-0 mt-0.5">
                          {item.kind === 'order' ? (
                            <ShoppingBag className="w-4 h-4" />
                          ) : item.kind === 'donation' ? (
                            <Heart className="w-4 h-4" />
                          ) : item.kind === 'subscription' ? (
                            <Repeat className="w-4 h-4" />
                          ) : (
                            <MessageCircleHeart className="w-4 h-4" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-slate-900 truncate">{item.title}</p>
                          <p className="text-xs text-slate-500 truncate">{item.subtitle}</p>
                          <p className="text-[11px] text-slate-400 mt-0.5">{formatDate(item.date, lang)}</p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2.5 sm:shrink-0 ml-12 sm:ml-0">
                        {item.amountLabel && (
                          <span className="text-xs font-bold text-slate-800 tabular-nums">
                            {item.amountLabel}
                          </span>
                        )}
                        <span
                          className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold ${item.statusCls}`}
                        >
                          {item.statusLabel}
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Quick Action Strip */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              <button
                type="button"
                onClick={() => onNavigate('tienda')}
                className="text-left p-4 rounded-2xl bg-white border border-slate-200 hover:border-[#306692]/40 transition-colors group cursor-pointer"
              >
                <div className="flex items-center justify-between text-[#306692]">
                  <ShoppingBag className="w-4 h-4" />
                  <ArrowRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
                </div>
                <p className="text-sm font-bold text-slate-900 mt-2">{t('Tienda Salvavidas', 'Salvavidas Store')}</p>
                <p className="text-xs text-slate-500 mt-0.5">{t('Libro, mugs y recursos', 'Book, mugs & resources')}</p>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('dona')}
                className="text-left p-4 rounded-2xl bg-white border border-slate-200 hover:border-[#306692]/40 transition-colors group cursor-pointer"
              >
                <div className="flex items-center justify-between text-[#eb1339]">
                  <Heart className="w-4 h-4" />
                  <ArrowRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
                </div>
                <p className="text-sm font-bold text-slate-900 mt-2">{t('Ofrendas y Diezmos', 'Offerings & Tithes')}</p>
                <p className="text-xs text-slate-500 mt-0.5">{t('Pago único o recurrente', 'One-time or recurring')}</p>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('grupos-de-vida')}
                className="text-left p-4 rounded-2xl bg-white border border-slate-200 hover:border-[#306692]/40 transition-colors group cursor-pointer"
              >
                <div className="flex items-center justify-between text-[#306692]">
                  <Users className="w-4 h-4" />
                  <ArrowRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
                </div>
                <p className="text-sm font-bold text-slate-900 mt-2">{t('Grupos de Vida', 'Life Groups')}</p>
                <p className="text-xs text-slate-500 mt-0.5">{t('Únete a una comunidad', 'Join a community')}</p>
              </button>
              <button
                type="button"
                onClick={onOpenPrayerModal}
                className="text-left p-4 rounded-2xl bg-white border border-slate-200 hover:border-[#306692]/40 transition-colors group cursor-pointer"
              >
                <div className="flex items-center justify-between text-[#306692]">
                  <MessageCircleHeart className="w-4 h-4" />
                  <ArrowRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
                </div>
                <p className="text-sm font-bold text-slate-900 mt-2">{t('Pedir Oración', 'Prayer Request')}</p>
                <p className="text-xs text-slate-500 mt-0.5">{t('Confidencial y pastoral', 'Confidential & pastoral')}</p>
              </button>
            </div>
          </div>
        )}

        {/* TAB 2: STORE ORDERS */}
        {activeTab === 'orders' && (
          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
              <h2 className="text-base font-bold font-display text-slate-900">
                {t('Histórico de compras en Tienda', 'Store purchase history')}
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('tienda')}
                className="text-xs font-semibold text-[#306692] hover:underline cursor-pointer"
              >
                {t('Ir a la Tienda', 'Go to Store')}
              </button>
            </div>
            {orders.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-600">
                {t('Aún no has realizado pedidos en la Tienda.', 'You have no store orders yet.')}
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {orders.map((order) => {
                  const meta = getOrderStatusMeta(order.status, lang);
                  return (
                    <div key={order.id} className="p-5 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="text-sm font-bold text-slate-900 font-mono">
                            {order.orderCode}
                          </p>
                          <p className="text-xs text-slate-500">
                            {formatDate(order.createdAt, lang)} ·{' '}
                            {DELIVERY_LABELS[order.deliveryMethod][lang]} ·{' '}
                            {order.paymentMethod === 'WOMPI' ? 'Wompi' : 'WhatsApp'}
                          </p>
                        </div>
                        <div className="flex items-center gap-2.5">
                          <span className="text-sm font-bold text-slate-900 tabular-nums">
                            {formatCOP(order.totalCOP)} COP
                          </span>
                          <span className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold ${meta.cls}`}>
                            {meta.label}
                          </span>
                        </div>
                      </div>
                      {order.items.length > 0 && (
                        <ul className="bg-slate-50 rounded-xl p-3 space-y-1 text-xs text-slate-700">
                          {order.items.map((it, idx) => (
                            <li key={idx} className="flex items-center justify-between gap-2">
                              <span>
                                {it.qty}x {it.name} <span className="text-slate-500">({it.variant})</span>
                              </span>
                              {it.unitPriceCOP > 0 && (
                                <span className="tabular-nums font-medium">
                                  {formatCOP(it.unitPriceCOP * it.qty)}
                                </span>
                              )}
                            </li>
                          ))}
                        </ul>
                      )}
                      {order.shippingAddress && (
                        <p className="text-xs text-slate-500">
                          {t('Entrega:', 'Delivery:')} {order.shippingAddress}
                          {order.shippingCity ? ` · ${order.shippingCity}` : ''}
                        </p>
                      )}
                      {(() => {
                        const fMeta =
                          FULFILLMENT_STATUS_META[order.fulfillmentStatus || 'PREPARANDO'] ||
                          FULFILLMENT_STATUS_META.PREPARANDO;
                        return (
                          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-xs">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="inline-flex items-center gap-1.5 text-slate-600 font-medium">
                                <Truck className="w-3.5 h-3.5 text-[#306692]" />
                                <span>
                                  {order.deliveryMethod === 'pickup'
                                    ? t('Retiro en sede Bogotá', 'Church pickup Bogotá')
                                    : order.carrier || 'Interrapidísimo'}
                                </span>
                              </span>
                              <span className={`px-2 py-0.5 rounded-lg border text-[11px] font-semibold ${fMeta.cls}`}>
                                {lang === 'es' ? fMeta.labelEs : fMeta.labelEn}
                              </span>
                            </div>
                            {order.trackingNumber ? (
                              <a
                                href={INTERRAPIDISIMO_TRACKING_URL}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#f0f6fd] border border-[#306692]/25 text-[#306692] hover:bg-[#e1edf9] text-[11px] font-semibold transition-colors"
                              >
                                <span className="font-mono">
                                  {t('Guía:', 'Tracking:')} {order.trackingNumber}
                                </span>
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            ) : order.deliveryMethod !== 'pickup' ? (
                              <span className="text-[11px] text-slate-400">
                                {t('Guía pendiente de asignar', 'Tracking pending')}
                              </span>
                            ) : null}
                          </div>
                        );
                      })()}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* TAB 3: DONATIONS (ONE-TIME + RECURRING) */}
        {activeTab === 'donations' && (
          <div className="space-y-6">
            {/* Recurring subscriptions */}
            <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
                <h2 className="text-base font-bold font-display text-slate-900">
                  {t('Donaciones recurrentes vinculadas', 'Linked recurring donations')}
                </h2>
                <button
                  type="button"
                  onClick={() => onNavigate('dona')}
                  className="text-xs font-semibold text-[#306692] hover:underline cursor-pointer"
                >
                  {t('Nueva donación', 'New donation')}
                </button>
              </div>
              {subscriptions.length === 0 ? (
                <div className="p-6 text-center text-sm text-slate-600">
                  {t('No tienes métodos de pago recurrentes vinculados.', 'No linked recurring payment methods.')}
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {subscriptions.map((sub) => {
                    const meta = getSubStatusMeta(sub.status, lang);
                    const freqLabel = FREQ_LABELS[sub.frequency]?.[lang] || sub.frequency;
                    const canCancel = sub.status !== 'CANCELLED';
                    const isExpanded = expandedSubId === sub.paymentSourceId;
                    return (
                      <div key={sub.paymentSourceId} className="p-5 space-y-3">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div className="flex items-start gap-3">
                            <div className="w-9 h-9 rounded-xl bg-[#f0f6fd] text-[#306692] flex items-center justify-center shrink-0">
                              {sub.sourceType === 'NEQUI' ? (
                                <Smartphone className="w-4 h-4" />
                              ) : (
                                <CreditCard className="w-4 h-4" />
                              )}
                            </div>
                            <div>
                              <p className="text-sm font-bold text-slate-900">
                                {sub.donationType} · {formatCOP(sub.amountCOP)} COP ({freqLabel})
                              </p>
                              <p className="text-xs text-slate-500">
                                {sub.maskedLabel} · {t('Próximo cobro:', 'Next charge:')}{' '}
                                {canCancel ? formatDate(sub.nextChargeAt, lang) : '—'}
                              </p>
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold ${meta.cls}`}>
                              {meta.label}
                            </span>
                            {sub.charges.length > 0 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedSubId(isExpanded ? null : sub.paymentSourceId)
                                }
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                              >
                                <span>{t('Cobros', 'Charges')} ({sub.charges.length})</span>
                                {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                              </button>
                            )}
                            {canCancel && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setReplacingSubscription({
                                      paymentSourceId: sub.paymentSourceId,
                                      donationType: sub.donationType,
                                      amountCOP: sub.amountCOP,
                                      frequency: sub.frequency,
                                      maskedLabel: sub.maskedLabel,
                                    });
                                    onNavigate('dona');
                                  }}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#306692]/30 text-[#306692] hover:bg-[#f0f6fd] text-[11px] font-semibold cursor-pointer"
                                >
                                  <CreditCard className="w-3 h-3" />
                                  <span>{t('Cambiar método de pago', 'Change payment method')}</span>
                                </button>
                                {confirmCancelSourceId === sub.paymentSourceId ? (
                                  <div className="flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      disabled={cancellingSourceId === sub.paymentSourceId}
                                      onClick={() => handleCancelSubscription(sub.paymentSourceId)}
                                      className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-semibold cursor-pointer disabled:opacity-60"
                                    >
                                      {cancellingSourceId === sub.paymentSourceId
                                        ? t('Desvinculando...', 'Unlinking...')
                                        : t('Confirmar', 'Confirm')}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmCancelSourceId(null)}
                                      className="px-2 py-1 rounded-lg border border-slate-200 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                                    >
                                      {t('No', 'No')}
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmCancelSourceId(sub.paymentSourceId)}
                                    className="px-2.5 py-1 rounded-lg border border-rose-200 text-rose-700 hover:bg-rose-50 text-[11px] font-semibold cursor-pointer"
                                  >
                                    {t('Desvincular', 'Unlink')}
                                  </button>
                                )}
                              </>
                            )}
                          </div>
                        </div>

                        {isExpanded && sub.charges.length > 0 && (
                          <div className="bg-slate-50 rounded-xl p-3 space-y-1.5 text-xs">
                            {sub.charges.map((ch) => (
                              <div key={ch.id} className="flex items-center justify-between gap-2 text-slate-700">
                                <span>
                                  {formatDate(ch.createdAt, lang)} ·{' '}
                                  <span className="font-mono text-[11px]">{ch.reference}</span>
                                </span>
                                <span className="font-semibold tabular-nums">
                                  {formatCOP(ch.amountCOP)} · {ch.status}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* One-time donations */}
            <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-100">
                <h2 className="text-base font-bold font-display text-slate-900">
                  {t('Histórico de donaciones únicas', 'One-time donation history')}
                </h2>
              </div>
              {donations.length === 0 ? (
                <div className="p-6 text-center text-sm text-slate-600">
                  {t('Aún no tienes donaciones de pago único registradas.', 'No one-time donations recorded yet.')}
                </div>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {donations.map((d) => {
                    const meta = getDonationStatusMeta(d.status, lang);
                    return (
                      <li key={d.id} className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div>
                          <p className="text-sm font-semibold text-slate-900">
                            {d.donationType}
                            {d.paymentMethodType ? ` · ${d.paymentMethodType}` : ''}
                          </p>
                          <p className="text-xs text-slate-500">
                            {formatDate(d.createdAt, lang)} · <span className="font-mono">{d.reference}</span>
                          </p>
                        </div>
                        <div className="flex items-center gap-2.5">
                          <span className="text-sm font-bold text-slate-900 tabular-nums">
                            {formatCOP(d.amountCOP)} COP
                          </span>
                          <span className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold ${meta.cls}`}>
                            {meta.label}
                          </span>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>
        )}

        {/* TAB 4: PRAYER REQUESTS & LIFE GROUPS */}
        {activeTab === 'community' && (
          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-base font-bold font-display text-slate-900">
                {t('Peticiones de oración, S.O.S y Grupos de vida', 'Prayer requests, S.O.S & Life groups')}
              </h2>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onOpenPrayerModal}
                  className="px-3 py-1.5 rounded-lg bg-[#f0f6fd] text-[#306692] text-xs font-semibold hover:bg-[#e1edf9] cursor-pointer"
                >
                  {t('Pedir oración', 'Request prayer')}
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('grupos-de-vida')}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 text-slate-700 text-xs font-semibold hover:bg-slate-50 cursor-pointer"
                >
                  {t('Ver grupos', 'Explore groups')}
                </button>
              </div>
            </div>
            {activities.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-600">
                {t(
                  'Aún no has enviado peticiones de oración ni solicitudes de grupos de vida desde tu cuenta.',
                  'No prayer requests or life group registrations recorded yet.'
                )}
              </div>
            ) : (
              <ul className="divide-y divide-slate-100">
                {activities.map((a) => {
                  const { typeLabel, statusMeta } = getActivityMeta(a, lang);
                  return (
                    <li key={a.id} className="p-5 space-y-2">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <p className="text-xs font-semibold text-[#306692]">{typeLabel}</p>
                          <p className="text-sm font-bold text-slate-900">{a.title}</p>
                          <p className="text-[11px] text-slate-400">
                            {formatDate(a.createdAt, lang)}
                            {a.category ? ` · ${a.category}` : ''}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          {a.isConfidential && (
                            <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                              <Lock className="w-3 h-3" />
                              {t('Confidencial', 'Confidential')}
                            </span>
                          )}
                          <span className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold ${statusMeta.cls}`}>
                            {statusMeta.label}
                          </span>
                        </div>
                      </div>
                      {a.detail && (
                        <p className="text-xs text-slate-600 bg-slate-50 rounded-xl p-3 whitespace-pre-line leading-relaxed">
                          {a.detail}
                        </p>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}

        {/* TAB 5: EDIT PROFILE */}
        {activeTab === 'details' && (
          <form onSubmit={handleSaveProfile} className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
            <h2 className="text-base font-bold font-display text-slate-900">
              {t('Actualizar mis datos personales', 'Update personal details')}
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {t('Nombres', 'First names')} *
                </label>
                <input
                  type="text"
                  required
                  value={editFirstNames}
                  onChange={(e) => setEditFirstNames(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#306692]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {t('Apellidos', 'Last names')} *
                </label>
                <input
                  type="text"
                  required
                  value={editLastNames}
                  onChange={(e) => setEditLastNames(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#306692]"
                />
              </div>
              <div>
                <label className="flex items-center gap-1 text-xs font-semibold text-slate-600 mb-1">
                  <Lock className="w-3 h-3 text-slate-400" />
                  <span>{t('Tipo de documento (bloqueado)', 'Document type (locked)')}</span>
                </label>
                <select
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
                <label className="flex items-center gap-1 text-xs font-semibold text-slate-600 mb-1">
                  <Lock className="w-3 h-3 text-slate-400" />
                  <span>{t('Número de documento (bloqueado)', 'Document number (locked)')}</span>
                </label>
                <input
                  type="text"
                  readOnly
                  disabled
                  value={user.documentNumber}
                  className="w-full px-3.5 py-2 text-sm font-mono border border-slate-200 rounded-xl bg-slate-100 text-slate-500 cursor-not-allowed"
                />
              </div>
              <div>
                <label className="flex items-center gap-1 text-xs font-semibold text-slate-600 mb-1">
                  <Lock className="w-3 h-3 text-slate-400" />
                  <span>{t('Correo electrónico (bloqueado)', 'Email address (locked)')}</span>
                </label>
                <input
                  type="email"
                  readOnly
                  disabled
                  value={user.email}
                  className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-xl bg-slate-100 text-slate-500 cursor-not-allowed"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {t('Teléfono / WhatsApp', 'Phone / WhatsApp')} *
                </label>
                <input
                  type="tel"
                  required
                  value={editPhone}
                  onChange={(e) => setEditPhone(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#306692]"
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
              <p className="text-[11px] text-slate-500 flex items-start gap-1.5 max-w-xl">
                <ShieldCheck className="w-4 h-4 text-[#306692] shrink-0 mt-0.5" />
                <span>
                  {t(
                    'Por temas de seguridad, tu correo y número de documento no se pueden editar. Si requieres un cambio excepcional, comunícate con Tesorería.',
                    'For security reasons, your email and ID number cannot be edited. Contact church treasury if an exceptional change is needed.'
                  )}
                </span>
              </p>
              <button
                type="submit"
                disabled={savingProfile}
                className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#306692] hover:bg-[#245075] disabled:opacity-60 text-white text-xs sm:text-sm font-bold rounded-xl cursor-pointer"
              >
                {savingProfile && <Loader2 className="w-4 h-4 animate-spin" />}
                <Save className="w-4 h-4" />
                <span>{t('Guardar cambios', 'Save changes')}</span>
              </button>
            </div>
          </form>
        )}

        {/* TAB 6: SECURITY & UNLINK */}
        {activeTab === 'security' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <form onSubmit={handleSavePassword} className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
              <div className="flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-[#306692]" />
                <h2 className="text-base font-bold font-display text-slate-900">
                  {t('Cambiar contraseña', 'Change password')}
                </h2>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {t('Contraseña actual', 'Current password')}
                </label>
                <input
                  type="password"
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#306692]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {t('Nueva contraseña (mín. 8 caracteres)', 'New password (min. 8 chars)')}
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#306692]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {t('Confirmar nueva contraseña', 'Confirm new password')}
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={newPasswordConfirm}
                  onChange={(e) => setNewPasswordConfirm(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#306692]"
                />
              </div>
              <button
                type="submit"
                disabled={savingPassword}
                className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#306692] hover:bg-[#245075] disabled:opacity-60 text-white text-xs sm:text-sm font-bold rounded-xl cursor-pointer"
              >
                {savingPassword && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{t('Actualizar contraseña', 'Update password')}</span>
              </button>
            </form>

            <form onSubmit={handleUnlinkAccount} className="bg-white rounded-2xl border border-rose-200 p-6 space-y-4">
              <div className="flex items-center gap-2">
                <Unlink2 className="w-4 h-4 text-rose-600" />
                <h2 className="text-base font-bold font-display text-slate-900">
                  {t('Desvincular mi cuenta', 'Unlink my account')}
                </h2>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                {t(
                  'Por seguridad y transparencia, puedes desvincular tu perfil en cualquier momento. Esto cancelará de inmediato cualquier donación recurrente activa y cerrará tu sesión.',
                  'For security and transparency, you can unlink your profile anytime. This immediately cancels any active recurring donation and signs you out.'
                )}
              </p>
              {!unlinkConfirmStep ? (
                <button
                  type="button"
                  onClick={() => setUnlinkConfirmStep(true)}
                  className="px-4 py-2 rounded-xl border border-rose-300 text-rose-700 hover:bg-rose-50 text-xs font-semibold cursor-pointer"
                >
                  {t('Quiero desvincular mi cuenta', 'I want to unlink my account')}
                </button>
              ) : (
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {t('Confirma tu contraseña actual', 'Confirm your current password')}
                    </label>
                    <input
                      type="password"
                      required
                      value={unlinkPassword}
                      onChange={(e) => setUnlinkPassword(e.target.value)}
                      className="w-full px-3.5 py-2 text-sm border border-rose-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-rose-500"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="submit"
                      disabled={unlinking}
                      className="inline-flex items-center gap-2 px-4 py-2 bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white text-xs font-bold rounded-xl cursor-pointer"
                    >
                      {unlinking && <Loader2 className="w-4 h-4 animate-spin" />}
                      <span>{t('Confirmar desvinculación', 'Confirm unlink')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setUnlinkConfirmStep(false);
                        setUnlinkPassword('');
                      }}
                      className="px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      {t('Cancelar', 'Cancel')}
                    </button>
                  </div>
                </div>
              )}
            </form>
          </div>
        )}
      </section>
    </div>
  );
};
