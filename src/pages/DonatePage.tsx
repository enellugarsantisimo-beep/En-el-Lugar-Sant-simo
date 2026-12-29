import React, { useState, useEffect, useRef } from 'react';
import { CompactEncrypt, importSPKI } from 'jose';
import { PageId } from '../types';
import { CHURCH_INFO, DONATE_SECTION_DATA } from '../data/churchData';
import { useLanguage } from '../context/LanguageContext';
import { useAuth } from '../context/AuthContext';
import { DonorProfileSection } from '../components/donate/DonorProfileSection';
import {
  Heart,
  Copy,
  Check,
  QrCode,
  Building2,
  Globe,
  MessageCircle,
  ExternalLink,
  HeartHandshake,
  CreditCard,
  ShieldCheck,
  ArrowRight,
  Info,
  Loader2,
  Repeat,
  Lock,
  Smartphone,
  Trash2,
  PlayCircle,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';

interface DonatePageProps {
  onNavigate: (page: PageId) => void;
  onOpenPrayerModal?: () => void;
}

const WOMPI_PRESET_AMOUNTS = [25000, 50000, 120000, 250000];
const WOMPI_DONATION_TYPES = ['Ofrenda', 'Diezmo', 'Misiones', 'Apoyo Social'] as const;
const WOMPI_API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');

type DonationFrequency = 'once' | '15_days' | '1_month' | '3_months' | '6_months';
type RecurringFrequency = Exclude<DonationFrequency, 'once'>;
type TokenizationMethod = 'CARD' | 'NEQUI';

const FREQUENCY_OPTIONS: { value: DonationFrequency; labelEs: string; labelEn: string }[] = [
  { value: 'once', labelEs: 'Pago único (una sola vez)', labelEn: 'One-time payment' },
  { value: '15_days', labelEs: 'Cada 15 días (Quincenal)', labelEn: 'Every 15 days (Biweekly)' },
  { value: '1_month', labelEs: 'Cada 1 mes (Mensual)', labelEn: 'Every 1 month (Monthly)' },
  { value: '3_months', labelEs: 'Cada 3 meses (Trimestral)', labelEn: 'Every 3 months (Quarterly)' },
  { value: '6_months', labelEs: 'Cada 6 meses (Semestral)', labelEn: 'Every 6 months (Semiannual)' },
];

const RECURRING_PLANS_STORAGE_KEY = 'eels_wompi_recurring_plans_v1';

interface WompiCheckoutResponse {
  configured: boolean;
  environment?: 'sandbox' | 'production' | 'unconfigured';
  reference?: string;
  currency?: string;
  amountInCents?: number;
  donationType?: string;
  checkoutUrl?: string;
  error?: string;
}

interface WompiTxStatus {
  id: string;
  status: string;
  reference?: string;
  amountInCents?: number;
  paymentMethodType?: string;
}

interface TokenizationInfo {
  publicKeyPem: string;
  acceptance: {
    acceptanceToken: string;
    acceptancePermalink: string;
    personalAuthToken: string;
    personalAuthPermalink: string;
  };
}

interface SavedRecurringPlan {
  paymentSourceId: string;
  type: TokenizationMethod;
  maskedLabel: string;
  customerName: string;
  customerEmail: string;
  donationType: string;
  amountCOP: number;
  frequency: RecurringFrequency;
  installments: number;
  nextChargeAt: string;
  subscriptionAuthToken: string;
  lastTxId: string;
  lastTxStatus: string;
  lastTxReference: string;
  createdAt: string;
}

function normalizeSpkiPem(rawPem: string): string {
  const body = rawPem
    .replace('-----BEGIN PUBLIC KEY-----', '')
    .replace('-----END PUBLIC KEY-----', '')
    .replace(/\s+/g, '');
  const lines = body.match(/.{1,64}/g)?.join('\n') || body;
  return `-----BEGIN PUBLIC KEY-----\n${lines}\n-----END PUBLIC KEY-----`;
}

function formatCardDigits(value: string): string {
  const digits = value.replace(/\D/g, '').slice(0, 19);
  return digits.replace(/(\d{4})(?=\d)/g, '$1 ');
}

export const DonatePage: React.FC<DonatePageProps> = ({
  onNavigate,
}) => {
  const { lang, t } = useLanguage();
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Wompi General State
  const [selectedPreset, setSelectedPreset] = useState<number>(50000);
  const [customAmount, setCustomAmount] = useState<string>('');
  const [donationType, setDonationType] = useState<(typeof WOMPI_DONATION_TYPES)[number]>('Ofrenda');
  const [frequency, setFrequency] = useState<DonationFrequency>('once');
  const [donorName, setDonorName] = useState('');
  const [donorEmail, setDonorEmail] = useState('');
  const [donorPhone, setDonorPhone] = useState('');

  // One-time Checkout State
  const [wompiLoading, setWompiLoading] = useState(false);
  const [wompiError, setWompiError] = useState<string | null>(null);
  const [wompiResult, setWompiResult] = useState<WompiCheckoutResponse | null>(null);
  const [wompiBackendStatus, setWompiBackendStatus] = useState<
    'checking' | 'sandbox' | 'production' | 'unconfigured' | 'no-backend'
  >('checking');
  const [canTokenize, setCanTokenize] = useState(false);
  const [autoBillingActive, setAutoBillingActive] = useState(false);
  const {
    sessionToken: donorSessionToken,
    user: donorUser,
    subscriptions: donorSubscriptions,
    dbConfigured: globalDbConfigured,
    setAuthSession,
    setSubscriptions: setDonorSubscriptions,
    refreshAccount,
    replacingSubscription,
    setReplacingSubscription,
  } = useAuth();
  const [dbConfigured, setDbConfigured] = useState<boolean | null>(globalDbConfigured);
  const [resetTokenFromUrl, setResetTokenFromUrl] = useState<string | null>(null);
  const [returningTx, setReturningTx] = useState<WompiTxStatus | null>(null);
  const wompiRedirectRef = useRef<HTMLAnchorElement>(null);

  useEffect(() => {
    if (globalDbConfigured !== null) setDbConfigured(globalDbConfigured);
  }, [globalDbConfigured]);

  useEffect(() => {
    if (donorUser) {
      setDonorName((prev) => prev || donorUser.fullName);
      setDonorEmail((prev) => prev || donorUser.email);
      setDonorPhone((prev) => prev || donorUser.phone);
    }
  }, [donorUser]);

  // Prefill recurring donation form when replacing an existing payment method
  useEffect(() => {
    if (!replacingSubscription) return;
    const validFreq = ['15_days', '1_month', '3_months', '6_months'].includes(
      replacingSubscription.frequency
    )
      ? (replacingSubscription.frequency as RecurringFrequency)
      : '1_month';
    setFrequency(validFreq);
    if ((WOMPI_DONATION_TYPES as readonly string[]).includes(replacingSubscription.donationType)) {
      setDonationType(
        replacingSubscription.donationType as (typeof WOMPI_DONATION_TYPES)[number]
      );
    }
    if (replacingSubscription.amountCOP >= 1500) {
      setCustomAmount(String(Math.round(replacingSubscription.amountCOP)));
    }
    setWompiError(null);
    setRecurringSuccess(null);
    setTimeout(() => {
      document.getElementById('pasarela-wompi')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 120);
  }, [replacingSubscription]);

  // Tokenization & Recurring State
  const [tokenMethod, setTokenMethod] = useState<TokenizationMethod>('CARD');
  const [tokenInfo, setTokenInfo] = useState<TokenizationInfo | null>(null);
  const [tokenInfoLoading, setTokenInfoLoading] = useState(false);
  const [cardHolder, setCardHolder] = useState('');
  const [cardNumber, setCardNumber] = useState('');
  const [cardExpMonth, setCardExpMonth] = useState('');
  const [cardExpYear, setCardExpYear] = useState('');
  const [cardCvc, setCardCvc] = useState('');
  const [cardInstallments, setCardInstallments] = useState<number>(1);
  const [nequiPhone, setNequiPhone] = useState('');
  const [nequiPollingStatus, setNequiPollingStatus] = useState<string | null>(null);
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [acceptPersonalData, setAcceptPersonalData] = useState(false);
  const [tokenStepLabel, setTokenStepLabel] = useState<string | null>(null);
  const [recurringSuccess, setRecurringSuccess] = useState<{
    txId: string;
    txStatus: string;
    reference: string;
    maskedLabel: string;
    frequency: RecurringFrequency;
    autoBillingSaved?: boolean;
  } | null>(null);
  const [chargingPlanId, setChargingPlanId] = useState<string | null>(null);
  const [savedPlans, setSavedPlans] = useState<SavedRecurringPlan[]>(() => {
    try {
      const raw = localStorage.getItem(RECURRING_PLANS_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(RECURRING_PLANS_STORAGE_KEY, JSON.stringify(savedPlans));
    } catch {
      // Ignore storage quota issues
    }
  }, [savedPlans]);

  useEffect(() => {
    fetch(`${WOMPI_API_BASE}/api/wompi/status`, { cache: 'no-store' })
      .then(async (res) => {
        const contentType = res.headers.get('content-type') || '';
        if (!res.ok || !contentType.includes('application/json')) {
          setWompiBackendStatus('no-backend');
          setCanTokenize(false);
          setDbConfigured(false);
          return;
        }
        const data = (await res.json()) as {
          configured?: boolean;
          canTokenize?: boolean;
          autoBillingConfigured?: boolean;
          dbConfigured?: boolean;
          environment?: 'sandbox' | 'production' | 'unconfigured';
        };
        setCanTokenize(Boolean(data.canTokenize));
        setAutoBillingActive(Boolean(data.autoBillingConfigured));
        setDbConfigured(typeof data.dbConfigured === 'boolean' ? data.dbConfigured : null);
        if (data.configured && (data.environment === 'sandbox' || data.environment === 'production')) {
          setWompiBackendStatus(data.environment);
        } else {
          setWompiBackendStatus('unconfigured');
        }
      })
      .catch(() => {
        setWompiBackendStatus('no-backend');
        setCanTokenize(false);
        setAutoBillingActive(false);
        setDbConfigured(false);
      });
  }, []);

  useEffect(() => {
    const searchParams = new URLSearchParams(window.location.search);
    const hashQuery = window.location.hash.includes('?')
      ? window.location.hash.slice(window.location.hash.indexOf('?') + 1)
      : '';
    const hashParams = new URLSearchParams(hashQuery);
    const txId = searchParams.get('id') || hashParams.get('id');
    if (txId && /^[a-zA-Z0-9_-]{4,80}$/.test(txId)) {
      fetch(`${WOMPI_API_BASE}/api/wompi/transaction/${encodeURIComponent(txId)}`)
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (data && data.id) setReturningTx(data);
        })
        .catch(() => {});
    }

    const resetTok = searchParams.get('resetToken') || hashParams.get('resetToken');
    if (resetTok && /^[a-f0-9]{64}$/.test(resetTok)) {
      setResetTokenFromUrl(resetTok);
      setTimeout(() => {
        document.getElementById('perfil-donante')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 150);
    }
  }, []);

  // Load tokenization info (RSA public key + legal acceptance links) when recurring mode is chosen
  useEffect(() => {
    if (frequency === 'once' || tokenInfo || !canTokenize) return;
    let cancelled = false;
    setTokenInfoLoading(true);
    fetch(`${WOMPI_API_BASE}/api/wompi/tokenization-info`, { cache: 'no-store' })
      .then(async (res) => {
        const contentType = res.headers.get('content-type') || '';
        if (!res.ok || !contentType.includes('application/json')) return null;
        return (await res.json()) as TokenizationInfo & { configured?: boolean };
      })
      .then((data) => {
        if (!cancelled && data && data.publicKeyPem && data.acceptance?.acceptanceToken) {
          setTokenInfo({
            publicKeyPem: data.publicKeyPem,
            acceptance: data.acceptance,
          });
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setTokenInfoLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [frequency, tokenInfo, canTokenize]);

  const effectiveAmountCOP = customAmount.trim()
    ? Number(customAmount.replace(/\D/g, ''))
    : selectedPreset;

  const formatCOP = (amount: number) =>
    new Intl.NumberFormat('es-CO', {
      style: 'currency',
      currency: 'COP',
      maximumFractionDigits: 0,
    }).format(amount);

  const getFrequencyLabel = (freq: DonationFrequency) => {
    const found = FREQUENCY_OPTIONS.find((f) => f.value === freq);
    if (!found) return freq;
    return lang === 'es' ? found.labelEs : found.labelEn;
  };

  const formatShortDate = (isoDate: string) => {
    try {
      return new Intl.DateTimeFormat(lang === 'es' ? 'es-CO' : 'en-US', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      }).format(new Date(isoDate));
    } catch {
      return isoDate;
    }
  };

  const fetchFreshTokenInfo = async (): Promise<TokenizationInfo> => {
    const res = await fetch(`${WOMPI_API_BASE}/api/wompi/tokenization-info`, { cache: 'no-store' });
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      throw new Error(
        t(
          'Esta página está corriendo sin servidor Node.js activo. Recarga o abre la vista previa con servidor Node.js.',
          'This page requires an active Node.js server.'
        )
      );
    }
    const data = await res.json();
    if (!res.ok || !data?.publicKeyPem || !data?.acceptance?.acceptanceToken) {
      throw new Error(
        data?.error ||
          t(
            'No se pudo inicializar la tokenización con Wompi en este momento.',
            'Could not initialize Wompi tokenization right now.'
          )
      );
    }
    const info: TokenizationInfo = {
      publicKeyPem: data.publicKeyPem,
      acceptance: data.acceptance,
    };
    setTokenInfo(info);
    return info;
  };

  const pollNequiTokenApproval = async (tokenId: string): Promise<void> => {
    const maxAttempts = 30;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      await new Promise((r) => setTimeout(r, 2000));
      const res = await fetch(`${WOMPI_API_BASE}/api/wompi/nequi-token/${encodeURIComponent(tokenId)}`, {
        cache: 'no-store',
      });
      const data = (await res.json().catch(() => ({}))) as { status?: string; error?: string };
      if (!res.ok) {
        throw new Error(data.error || t('Error verificando aprobación de Nequi.', 'Error verifying Nequi approval.'));
      }
      if (data.status === 'APPROVED') {
        return;
      }
      if (data.status === 'DECLINED' || data.status === 'ERROR' || data.status === 'VOIDED') {
        throw new Error(
          t(
            'La suscripción fue rechazada en Nequi. Intenta nuevamente o usa otro número.',
            'The subscription was declined in Nequi.'
          )
        );
      }
      setNequiPollingStatus(
        t(
          `Esperando aprobación en Nequi (${attempt + 1}/${maxAttempts})...`,
          `Waiting for Nequi approval (${attempt + 1}/${maxAttempts})...`
        )
      );
    }
    throw new Error(
      t(
        'Tiempo de espera agotado esperando la aprobación en tu app Nequi.',
        'Timed out waiting for Nequi app approval.'
      )
    );
  };

  const handleRecurringTokenizeSubmit = async () => {
    if (frequency === 'once') return;

    if (!canTokenize) {
      setWompiError(
        t(
          'Falta configurar las llaves Pública, Privada e Integridad de Wompi en el servidor para tokenizar.',
          'Wompi Public, Private, and Integrity keys are required on the server for tokenization.'
        )
      );
      return;
    }

    if (!acceptTerms || !acceptPersonalData) {
      setWompiError(
        t(
          'Debes aceptar los términos y condiciones y la autorización de datos personales de Wompi para continuar.',
          'Please accept Wompi terms and personal data authorization to continue.'
        )
      );
      return;
    }

    const cleanName = donorName.trim();
    const cleanEmail = donorEmail.trim();
    if (cleanName.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setWompiError(
        t(
          'Ingresa tu nombre completo y correo electrónico válido antes de tokenizar.',
          'Please enter your full name and valid email before tokenizing.'
        )
      );
      return;
    }

    setWompiLoading(true);
    setRecurringSuccess(null);
    setNequiPollingStatus(null);

    try {
      setTokenStepLabel(t('Preparando llaves seguras de Wompi...', 'Preparing secure Wompi keys...'));
      const info = await fetchFreshTokenInfo();

      let paymentMethodToken = '';
      let maskedLabel = '';

      if (tokenMethod === 'CARD') {
        const digits = cardNumber.replace(/\D/g, '');
        const cleanMonth = cardExpMonth.replace(/\D/g, '').padStart(2, '0').slice(0, 2);
        const cleanYear = cardExpYear.replace(/\D/g, '').slice(-2);
        const cleanCvc = cardCvc.replace(/\D/g, '');
        const cleanHolder = (cardHolder.trim() || cleanName).toUpperCase();

        if (digits.length < 13 || digits.length > 19) {
          throw new Error(t('Número de tarjeta inválido.', 'Invalid card number.'));
        }
        const monthNum = Number(cleanMonth);
        if (!Number.isInteger(monthNum) || monthNum < 1 || monthNum > 12) {
          throw new Error(t('Mes de vencimiento inválido (01 a 12).', 'Invalid expiration month (01-12).'));
        }
        if (cleanYear.length !== 2) {
          throw new Error(t('Año de vencimiento inválido (usa 2 dígitos, ej. 28).', 'Invalid expiration year (2 digits, e.g. 28).'));
        }
        if (cleanCvc.length < 3 || cleanCvc.length > 4) {
          throw new Error(t('Código CVC inválido (3 o 4 dígitos).', 'Invalid CVC code (3 or 4 digits).'));
        }

        setTokenStepLabel(t('Cifrando tarjeta localmente (JWE)...', 'Encrypting card locally (JWE)...'));
        const pem = normalizeSpkiPem(info.publicKeyPem);
        const rsaPublicKey = await importSPKI(pem, 'RSA-OAEP-256');
        const sensitiveCardJson = JSON.stringify({
          number: digits,
          cvc: cleanCvc,
          exp_month: cleanMonth,
          exp_year: cleanYear,
          card_holder: cleanHolder,
        });
        const jwePayload = await new CompactEncrypt(new TextEncoder().encode(sensitiveCardJson))
          .setProtectedHeader({ alg: 'RSA-OAEP-256', enc: 'A256GCM' })
          .encrypt(rsaPublicKey);

        setTokenStepLabel(t('Generando token con Wompi...', 'Generating card token with Wompi...'));
        const tokRes = await fetch(`${WOMPI_API_BASE}/api/wompi/tokenize-card`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ payload: jwePayload }),
        });
        const tokData = (await tokRes.json().catch(() => ({}))) as {
          tokenId?: string;
          brand?: string;
          lastFour?: string;
          error?: string;
        };
        if (!tokRes.ok || !tokData.tokenId) {
          throw new Error(tokData.error || t('No se pudo tokenizar la tarjeta.', 'Could not tokenize card.'));
        }

        paymentMethodToken = tokData.tokenId;
        maskedLabel = `${tokData.brand || 'CARD'} •••• ${tokData.lastFour || digits.slice(-4)}`;
      } else {
        const cleanPhone = nequiPhone.replace(/\D/g, '');
        if (!/^3\d{9}$/.test(cleanPhone)) {
          throw new Error(
            t(
              'Ingresa un número celular Nequi de 10 dígitos (ej. 3001234567; en Sandbox usa 3991111111).',
              'Enter a 10-digit Nequi mobile number (e.g. 3001234567; in Sandbox use 3991111111).'
            )
          );
        }

        setTokenStepLabel(t('Solicitando vinculación en Nequi...', 'Requesting Nequi subscription...'));
        const nequiRes = await fetch(`${WOMPI_API_BASE}/api/wompi/tokenize-nequi`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ phoneNumber: cleanPhone }),
        });
        const nequiData = (await nequiRes.json().catch(() => ({}))) as {
          tokenId?: string;
          status?: string;
          lastFour?: string;
          error?: string;
        };
        if (!nequiRes.ok || !nequiData.tokenId) {
          throw new Error(nequiData.error || t('No se pudo iniciar tokenización Nequi.', 'Could not start Nequi tokenization.'));
        }

        if (nequiData.status !== 'APPROVED') {
          setNequiPollingStatus(
            t(
              'Revisa tu app Nequi y acepta la notificación de suscripción...',
              'Check your Nequi app and approve the subscription prompt...'
            )
          );
          await pollNequiTokenApproval(nequiData.tokenId);
        }

        paymentMethodToken = nequiData.tokenId;
        maskedLabel = `Nequi •••• ${nequiData.lastFour || cleanPhone.slice(-4)}`;
      }

      setNequiPollingStatus(null);
      setTokenStepLabel(
        t('Registrando fuente de pago y procesando primera siembra...', 'Saving payment source and processing first donation...')
      );

      const psHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
      if (donorSessionToken) {
        psHeaders.Authorization = `Bearer ${donorSessionToken}`;
      }
      const psRes = await fetch(`${WOMPI_API_BASE}/api/wompi/payment-sources`, {
        method: 'POST',
        headers: psHeaders,
        body: JSON.stringify({
          type: tokenMethod,
          token: paymentMethodToken,
          customerEmail: cleanEmail,
          customerName: cleanName,
          donationType,
          amountCOP: effectiveAmountCOP,
          frequency,
          installments: tokenMethod === 'CARD' ? cardInstallments : 1,
          acceptanceToken: info.acceptance.acceptanceToken,
          personalAuthToken: info.acceptance.personalAuthToken,
          maskedLabel,
          ...(replacingSubscription
            ? { replacePaymentSourceId: replacingSubscription.paymentSourceId }
            : {}),
        }),
      });

      const psData = await psRes.json().catch(() => ({}));
      if (!psRes.ok || !psData?.paymentSourceId || !psData?.transaction?.id) {
        throw new Error(
          psData?.error ||
            t('No se pudo activar la donación recurrente en Wompi.', 'Could not activate recurring donation in Wompi.')
        );
      }

      const newPlan: SavedRecurringPlan = {
        paymentSourceId: String(psData.paymentSourceId),
        type: tokenMethod,
        maskedLabel: psData.maskedLabel || maskedLabel,
        customerName: psData.customerName || cleanName,
        customerEmail: psData.customerEmail || cleanEmail,
        donationType: psData.donationType || donationType,
        amountCOP: Number(psData.amountCOP || effectiveAmountCOP),
        frequency: psData.frequency as RecurringFrequency,
        installments: Number(psData.installments || 1),
        nextChargeAt: psData.nextChargeAt,
        subscriptionAuthToken: psData.subscriptionAuthToken,
        lastTxId: psData.transaction.id,
        lastTxStatus: psData.transaction.status || 'PENDING',
        lastTxReference: psData.transaction.reference,
        createdAt: new Date().toISOString(),
      };

      setSavedPlans((prev) => [
        newPlan,
        ...prev.filter((p) => p.paymentSourceId !== newPlan.paymentSourceId),
      ]);

      setRecurringSuccess({
        txId: newPlan.lastTxId,
        txStatus: newPlan.lastTxStatus,
        reference: newPlan.lastTxReference,
        maskedLabel: newPlan.maskedLabel,
        frequency: newPlan.frequency,
        autoBillingSaved: Boolean(psData.autoBillingSaved),
      });

      if (replacingSubscription) {
        setReplacingSubscription(null);
      }

      if (donorSessionToken) {
        void refreshAccount(donorSessionToken);
      }

      // Clear sensitive card inputs immediately after tokenization
      setCardNumber('');
      setCardCvc('');
      setCardExpMonth('');
      setCardExpYear('');

      if (newPlan.lastTxStatus === 'PENDING') {
        setTimeout(() => {
          fetch(`${WOMPI_API_BASE}/api/wompi/transaction/${encodeURIComponent(newPlan.lastTxId)}`, { cache: 'no-store' })
            .then((r) => (r.ok ? r.json() : null))
            .then((txData) => {
              if (txData?.status && txData.status !== 'PENDING') {
                setRecurringSuccess((prev) =>
                  prev && prev.txId === newPlan.lastTxId ? { ...prev, txStatus: txData.status } : prev
                );
                setSavedPlans((prev) =>
                  prev.map((item) =>
                    item.lastTxId === newPlan.lastTxId ? { ...item, lastTxStatus: txData.status } : item
                  )
                );
              }
            })
            .catch(() => {});
        }, 2500);
      }
    } catch (err) {
      setWompiError(
        err instanceof Error
          ? err.message
          : t('Ocurrió un error al tokenizar tu método de pago.', 'An error occurred tokenizing your payment method.')
      );
    } finally {
      setWompiLoading(false);
      setTokenStepLabel(null);
      setNequiPollingStatus(null);
    }
  };

  const handleChargeSavedPlan = async (plan: SavedRecurringPlan) => {
    setWompiError(null);
    setChargingPlanId(plan.paymentSourceId);
    try {
      const res = await fetch(`${WOMPI_API_BASE}/api/wompi/charge-source`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          paymentSourceId: plan.paymentSourceId,
          customerEmail: plan.customerEmail,
          amountCOP: plan.amountCOP,
          frequency: plan.frequency,
          type: plan.type,
          donationType: plan.donationType,
          installments: plan.installments,
          subscriptionAuthToken: plan.subscriptionAuthToken,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.transaction?.id) {
        setWompiError(
          data?.error || t('No fue posible ejecutar el cobro recurrente.', 'Could not process recurring charge.')
        );
        return;
      }

      setSavedPlans((prev) =>
        prev.map((item) =>
          item.paymentSourceId === plan.paymentSourceId
            ? {
                ...item,
                nextChargeAt: data.nextChargeAt || item.nextChargeAt,
                lastTxId: data.transaction.id,
                lastTxStatus: data.transaction.status || 'PENDING',
                lastTxReference: data.transaction.reference,
              }
            : item
        )
      );

      if ((data.transaction.status || 'PENDING') === 'PENDING') {
        const txId = data.transaction.id;
        setTimeout(() => {
          fetch(`${WOMPI_API_BASE}/api/wompi/transaction/${encodeURIComponent(txId)}`, { cache: 'no-store' })
            .then((r) => (r.ok ? r.json() : null))
            .then((txData) => {
              if (txData?.status && txData.status !== 'PENDING') {
                setSavedPlans((prev) =>
                  prev.map((item) =>
                    item.lastTxId === txId ? { ...item, lastTxStatus: txData.status } : item
                  )
                );
              }
            })
            .catch(() => {});
        }, 2500);
      }
    } catch {
      setWompiError(
        t('Error de conexión al intentar el cobro recurrente.', 'Connection error attempting recurring charge.')
      );
    } finally {
      setChargingPlanId(null);
    }
  };

  const handleRemovePlan = async (plan: SavedRecurringPlan) => {
    setWompiError(null);
    if (autoBillingActive) {
      try {
        const res = await fetch(`${WOMPI_API_BASE}/api/wompi/subscriptions/cancel`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            paymentSourceId: plan.paymentSourceId,
            customerEmail: plan.customerEmail,
            amountCOP: plan.amountCOP,
            frequency: plan.frequency,
            type: plan.type,
            subscriptionAuthToken: plan.subscriptionAuthToken,
          }),
        });
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          setWompiError(
            data?.error ||
              t(
                'No fue posible cancelar la suscripción en el servidor. Intenta de nuevo.',
                'Could not cancel the subscription on the server. Please try again.'
              )
          );
          return;
        }
      } catch {
        setWompiError(
          t(
            'Error de conexión al cancelar la suscripción automática.',
            'Connection error canceling the automatic subscription.'
          )
        );
        return;
      }
    }
    setSavedPlans((prev) => prev.filter((p) => p.paymentSourceId !== plan.paymentSourceId));
  };

  const handleWompiSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setWompiError(null);
    setWompiResult(null);

    if (!Number.isInteger(effectiveAmountCOP) || effectiveAmountCOP < 1500) {
      setWompiError(
        t(
          'Por favor ingresa un monto mínimo de $1.500 COP para procesar con Wompi.',
          'Please enter a minimum amount of $1,500 COP for Wompi.'
        )
      );
      return;
    }

    if (frequency !== 'once') {
      await handleRecurringTokenizeSubmit();
      return;
    }

    setWompiLoading(true);
    try {
      const checkoutHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
      if (donorSessionToken) {
        checkoutHeaders.Authorization = `Bearer ${donorSessionToken}`;
      }
      const response = await fetch(`${WOMPI_API_BASE}/api/wompi/checkout`, {
        method: 'POST',
        headers: checkoutHeaders,
        body: JSON.stringify({
          amountCOP: effectiveAmountCOP,
          donorName: donorName.trim(),
          donorEmail: donorEmail.trim(),
          donorPhone: donorPhone.trim(),
          donationType,
        }),
      });
      const contentType = response.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        setWompiError(
          t(
            'Esta página está corriendo sin servidor Node.js activo (por ejemplo en hosting estático o antes de publicar/recargar). Abre la vista previa de la app o despliega el servidor Node.js con las variables de Wompi.',
            'This page is running without an active Node.js backend (e.g. static hosting or before publishing/refreshing). Open the app preview or deploy the Node.js server with your Wompi environment variables.'
          )
        );
        return;
      }
      const data = (await response.json()) as WompiCheckoutResponse;
      if (!response.ok) {
        setWompiError(data.error || t('No fue posible iniciar el pago.', 'Unable to start payment.'));
        return;
      }

      setWompiResult(data);
      if (
        data.configured &&
        typeof data.checkoutUrl === 'string' &&
        data.checkoutUrl.startsWith('https://checkout.wompi.co/p/')
      ) {
        setTimeout(() => {
          wompiRedirectRef.current?.click();
        }, 120);
      }
    } catch {
      setWompiError(
        t(
          'No se pudo conectar con el servidor de pagos (/api/wompi/checkout). Recarga la página e inténtalo de nuevo.',
          'Could not reach the payment server (/api/wompi/checkout). Please reload the page and try again.'
        )
      );
    } finally {
      setWompiLoading(false);
    }
  };

  const handleCopy = (key: string, value: string) => {
    navigator.clipboard.writeText(value);
    setCopiedKey(key);
    setTimeout(() => {
      setCopiedKey((prev) => (prev === key ? null : prev));
    }, 2200);
  };

  return (
    <div className="space-y-12 lg:space-y-16 pb-20">
      {/* 1. TÍTULO PRINCIPAL: APOYA EL REINO CON TUS DONACIONES */}
      <section className="bg-[#f0f6fd] bg-gradient-to-b from-[#f0f6fd] to-white pt-8 pb-10 border-b border-[#306692]/15">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
          <nav className="flex items-center gap-2 text-xs text-slate-500">
            <button
              onClick={() => onNavigate('nosotros')}
              className="hover:text-[#eb1339] transition-colors cursor-pointer"
            >
              {t('Nosotros', 'About Us')}
            </button>
            <span>/</span>
            <span className="text-[#eb1339] font-semibold">{t('Dona', 'Donate')}</span>
          </nav>

          {/* Hero Title Banner */}
          <div className="relative rounded-3xl overflow-hidden bg-slate-950 text-white border border-slate-800 shadow-2xl">
            <img
              src={DONATE_SECTION_DATA.backgroundImage}
              alt={
                lang === 'es'
                  ? DONATE_SECTION_DATA.backgroundImageAltEs
                  : DONATE_SECTION_DATA.backgroundImageAltEn
              }
              referrerPolicy="no-referrer"
              className="absolute inset-0 w-full h-full object-cover opacity-35"
            />
            <div className="absolute inset-0 bg-gradient-to-br from-slate-950/90 via-slate-950/80 to-indigo-950/85" />

            <div className="relative z-10 p-6 sm:p-10 lg:p-12 flex flex-col lg:flex-row lg:items-end justify-between gap-6">
              <div className="space-y-3 max-w-2xl">
                <h1 className="text-3xl sm:text-4xl lg:text-5xl font-black font-display tracking-tight text-white">
                  {lang === 'es'
                    ? DONATE_SECTION_DATA.headlineEs
                    : DONATE_SECTION_DATA.headlineEn}
                </h1>

                <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-[#eb1339] text-white text-xs font-semibold shadow-sm">
                  <Heart className="w-3.5 h-3.5 fill-current" />
                  <span>
                    {lang === 'es'
                      ? DONATE_SECTION_DATA.eyebrowEs
                      : DONATE_SECTION_DATA.eyebrowEn}
                  </span>
                </div>

                <p className="text-sm sm:text-base text-stone-300 leading-relaxed">
                  {lang === 'es'
                    ? DONATE_SECTION_DATA.descriptionEs
                    : DONATE_SECTION_DATA.descriptionEn}
                </p>
              </div>

              <div className="flex flex-wrap gap-3 shrink-0">
                <a
                  href={`https://wa.me/${CHURCH_INFO.phoneClean}?text=${encodeURIComponent(
                    t(
                      'Hola, deseo compartir el comprobante de mi donación / ofrenda.',
                      'Hello, I would like to share my donation / offering receipt.'
                    )
                  )}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 px-5 py-3 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs sm:text-sm rounded-xl transition-colors shadow-lg"
                >
                  <MessageCircle className="w-4 h-4" />
                  <span>{t('Enviar comprobante por WhatsApp', 'Send receipt via WhatsApp')}</span>
                </a>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 2. PASARELA DE PAGO EN LÍNEA · WOMPI COLOMBIA (CON FRECUENCIA Y TOKENIZACIÓN) */}
      <section id="pasarela-wompi" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
        <div className="rounded-3xl bg-white border border-[#306692]/20 shadow-lg overflow-hidden">
          <div className="bg-[#306692] text-white p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <h2 className="text-2xl sm:text-3xl font-bold font-display text-white tracking-tight">
                {t('Donar en línea con Wompi', 'Donate Online with Wompi')}
              </h2>
              <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-[#f0f6fd]">
                <CreditCard className="w-4 h-4" />
                <span>
                  {t(
                    'Pago único o donación recurrente tokenizada · Tarjetas / Nequi / PSE',
                    'One-time or tokenized recurring donation · Cards / Nequi / PSE'
                  )}
                </span>
              </div>
            </div>
            <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white/10 border border-white/20 text-xs font-semibold text-white shrink-0">
              <ShieldCheck className="w-4 h-4 text-emerald-300" />
              <span>
                {wompiBackendStatus === 'sandbox'
                  ? t('Wompi Sandbox Activo (Pruebas)', 'Wompi Sandbox Active (Test)')
                  : wompiBackendStatus === 'production'
                  ? t('Wompi Producción Activa', 'Wompi Production Active')
                  : wompiBackendStatus === 'no-backend'
                  ? t('Requiere servidor Node.js activo', 'Requires active Node.js server')
                  : t('Conexión verificada COP', 'Verified COP Checkout')}
              </span>
            </div>
          </div>

          <div className="p-6 sm:p-8 lg:p-10 space-y-6">
            {returningTx && (
              <div className="p-4 rounded-2xl bg-[#f0f6fd] border border-[#306692]/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-0.5 text-xs sm:text-sm text-slate-800">
                  <p className="font-bold text-[#306692]">
                    {t('Estado de transacción Wompi:', 'Wompi transaction status:')} {returningTx.status}
                  </p>
                  {returningTx.reference && (
                    <p className="text-xs text-slate-600 font-mono">
                      {t('Referencia:', 'Reference:')} {returningTx.reference}
                    </p>
                  )}
                </div>
                <a
                  href={`https://wa.me/${CHURCH_INFO.phoneClean}?text=${encodeURIComponent(
                    `${t('Hola, realicé una donación por Wompi. Referencia:', 'Hello, I made a Wompi donation. Reference:')} ${returningTx.reference || returningTx.id} (${returningTx.status})`
                  )}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 px-4 py-2 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs rounded-xl transition-colors shrink-0"
                >
                  <MessageCircle className="w-4 h-4" />
                  <span>{t('Confirmar por WhatsApp', 'Confirm via WhatsApp')}</span>
                </a>
              </div>
            )}

            {/* Donation Category & Frequency Dropdown (outside payment <form> so embedded donor profile forms are never nested) */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-end">
              <div className="lg:col-span-7 space-y-2">
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-700">
                  {t('Concepto de tu siembra', 'Donation purpose')}
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {WOMPI_DONATION_TYPES.map((typeOption) => (
                    <button
                      key={typeOption}
                      type="button"
                      onClick={() => setDonationType(typeOption)}
                      className={`px-3 py-2.5 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                        donationType === typeOption
                          ? 'bg-[#306692] border-[#306692] text-white shadow-sm'
                          : 'bg-[#f0f6fd] border-[#306692]/20 text-[#306692] hover:bg-[#e3eef9]'
                      }`}
                    >
                      {typeOption}
                    </button>
                  ))}
                </div>
              </div>

              {/* Recurring Frequency Dropdown */}
              <div className="lg:col-span-5 space-y-2">
                <label
                  htmlFor="donation-frequency"
                  className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-700"
                >
                  <Repeat className="w-3.5 h-3.5 text-[#306692]" />
                  <span>{t('Frecuencia de donación', 'Donation frequency')}</span>
                </label>
                <select
                  id="donation-frequency"
                  value={frequency}
                  onChange={(e) => {
                    setFrequency(e.target.value as DonationFrequency);
                    setWompiError(null);
                    setWompiResult(null);
                    setRecurringSuccess(null);
                  }}
                  className="w-full px-3.5 py-2.5 text-xs sm:text-sm font-semibold text-slate-800 bg-[#f0f6fd] border border-[#306692]/30 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#306692] cursor-pointer"
                >
                  {FREQUENCY_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {lang === 'es' ? opt.labelEs : opt.labelEn}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Replacing payment method banner */}
            {replacingSubscription && (
              <div className="p-4 rounded-2xl bg-[#f0f6fd] border border-[#306692]/35 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-0.5 text-xs text-slate-800">
                  <p className="font-bold text-[#306692] flex items-center gap-1.5">
                    <CreditCard className="w-4 h-4 shrink-0" />
                    <span>
                      {t(
                        `Estás cambiando el método de pago de tu donación (${replacingSubscription.maskedLabel})`,
                        `Changing payment method for your donation (${replacingSubscription.maskedLabel})`
                      )}
                    </span>
                  </p>
                  <p className="text-slate-600">
                    {t(
                      'Tu medio anterior se desvinculará automáticamente cuando el nuevo quede aprobado, sin cobros duplicados.',
                      'Your previous payment method will automatically unlink once the new one is approved, with no duplicate charges.'
                    )}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setReplacingSubscription(null)}
                  className="text-xs font-semibold text-slate-700 hover:text-slate-900 underline shrink-0 self-start sm:self-center cursor-pointer"
                >
                  {t('Cancelar cambio', 'Cancel change')}
                </button>
              </div>
            )}

            {/* Donor Profile Ecosystem: ONLY shown when recurring frequency (15 days+) is chosen OR a password recovery link is opened */}
            {(frequency !== 'once' || Boolean(resetTokenFromUrl) || Boolean(replacingSubscription)) && (
              <DonorProfileSection
                embedded
                dbConfigured={dbConfigured}
                sessionToken={donorSessionToken}
                user={donorUser}
                subscriptions={donorSubscriptions}
                initialResetToken={resetTokenFromUrl}
                onClearResetToken={() => {
                  setResetTokenFromUrl(null);
                  if (window.location.search.includes('resetToken=')) {
                    const cleanUrl = `${window.location.pathname}${window.location.hash}`;
                    window.history.replaceState({}, '', cleanUrl);
                  } else if (window.location.hash.includes('resetToken=')) {
                    window.history.replaceState({}, '', `${window.location.pathname}${window.location.search}#/dona`);
                  }
                }}
                onAuthChange={(token, nextUser, nextSubs, snapshot) => {
                  setAuthSession(token, nextUser, snapshot || { subscriptions: nextSubs });
                  if (nextUser) {
                    setDonorName(nextUser.fullName);
                    setDonorEmail(nextUser.email);
                    setDonorPhone(nextUser.phone);
                  }
                }}
                onSubscriptionsChange={setDonorSubscriptions}
                onReplacePaymentMethod={(sub) => {
                  setReplacingSubscription({
                    paymentSourceId: sub.paymentSourceId,
                    donationType: sub.donationType,
                    amountCOP: sub.amountCOP,
                    frequency: sub.frequency,
                    maskedLabel: sub.maskedLabel,
                  });
                }}
              />
            )}

            <form onSubmit={handleWompiSubmit} className="space-y-5">

              {/* Amount Selection */}
              <div className="space-y-2">
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-700">
                  {t('Valor a donar (COP)', 'Donation amount (COP)')}
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {WOMPI_PRESET_AMOUNTS.map((amount) => {
                    const isSelected = !customAmount.trim() && selectedPreset === amount;
                    return (
                      <button
                        key={amount}
                        type="button"
                        onClick={() => {
                          setSelectedPreset(amount);
                          setCustomAmount('');
                        }}
                        className={`px-3 py-2.5 rounded-xl text-xs sm:text-sm font-bold border transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-[#306692] border-[#306692] text-white shadow-sm'
                            : 'bg-white border-slate-200 text-slate-800 hover:border-[#306692]'
                        }`}
                      >
                        {formatCOP(amount)}
                      </button>
                    );
                  })}
                </div>
                <div className="pt-1">
                  <input
                    type="text"
                    inputMode="numeric"
                    value={customAmount}
                    onChange={(e) => setCustomAmount(e.target.value.replace(/[^\d]/g, ''))}
                    placeholder={t('O escribe otro valor en pesos COP (mín. 1.500)', 'Or enter a custom COP amount (min. 1,500)')}
                    className="w-full px-3.5 py-2.5 text-xs sm:text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#306692]"
                  />
                </div>
              </div>

              {/* Donor Info */}
              <div className={`grid grid-cols-1 ${frequency === 'once' ? 'md:grid-cols-3' : 'md:grid-cols-2'} gap-3`}>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {t('Nombre completo', 'Full name')}
                  </label>
                  <input
                    type="text"
                    required
                    value={donorName}
                    onChange={(e) => setDonorName(e.target.value)}
                    placeholder={t('Ej. Laura Martínez', 'E.g. Laura Martínez')}
                    className="w-full px-3.5 py-2.5 text-xs border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#306692]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {t('Correo electrónico', 'Email address')}
                  </label>
                  <input
                    type="email"
                    required
                    value={donorEmail}
                    onChange={(e) => setDonorEmail(e.target.value)}
                    placeholder="correo@ejemplo.com"
                    className="w-full px-3.5 py-2.5 text-xs border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#306692]"
                  />
                </div>
                {frequency === 'once' && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {t('Celular / WhatsApp (Opcional)', 'Phone / WhatsApp (Optional)')}
                    </label>
                    <input
                      type="tel"
                      value={donorPhone}
                      onChange={(e) => setDonorPhone(e.target.value)}
                      placeholder="+57 300 000 0000"
                      className="w-full px-3.5 py-2.5 text-xs border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#306692]"
                    />
                  </div>
                )}
              </div>

              {/* Tokenization Panel when Recurring Frequency Selected */}
              {frequency !== 'once' && (
                <div className="rounded-2xl bg-[#f0f6fd] border border-[#306692]/25 p-5 sm:p-6 space-y-5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2 text-sm font-bold text-[#306692]">
                        <Lock className="w-4 h-4" />
                        <span>
                          {t(
                            'Tokenización segura de medio de pago Wompi',
                            'Secure Wompi payment method tokenization'
                          )}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600">
                        {t(
                          'Tu tarjeta se cifra en tu navegador antes de enviarse; nunca almacenamos el número completo ni el CVC.',
                          'Your card is encrypted in your browser before sending; full card numbers and CVC are never stored.'
                        )}
                      </p>
                      <p className="text-[11px] text-[#306692] font-medium pt-0.5">
                        {frequency === '15_days'
                          ? t(
                              'Evaluamos si ya aportaste en el ciclo (1–14: cobro el día 10 y reintentos 11–15 · 15–31: cobro el día 25 y reintentos 25–30). Nunca cobramos dos veces en el mismo periodo.',
                              'We check if this cycle is already paid (days 1–14: charged on the 10th, retried 11–15 · days 15–31: charged on the 25th, retried 25–30). Never charged twice.'
                            )
                          : t(
                              'Evaluamos el ciclo del 15 al 31 antes de cobrar (cobro el día 25 y reintentos del 25 al 30). Si un pago falla, te avisamos para actualizar tu método en los siguientes 15 días.',
                              'We evaluate the 15–31 cycle before charging (charged on the 25th, retried 25–30). If a charge fails, we notify you to update your method within 15 days.'
                            )}
                      </p>
                      <p className="text-[11px] text-slate-600 pt-1">
                        {donorUser ? (
                          <span className="font-semibold text-emerald-700">
                            {t(
                              `Paso 2 · Esta donación quedará vinculada a tu perfil (${donorUser.email}).`,
                              `Step 2 · This donation will be linked to your profile (${donorUser.email}).`
                            )}
                          </span>
                        ) : (
                          <span>
                            {t(
                              'Paso 2 · Si creas o abres tu perfil en el Paso 1 arriba, podrás actualizar tus datos o desvincular tu método desde cualquier dispositivo.',
                              'Step 2 · If you create or open your profile in Step 1 above, you can update details or unlink from any device.'
                            )}
                          </span>
                        )}
                      </p>
                    </div>

                    <div className="inline-flex rounded-xl bg-white p-1 border border-[#306692]/20 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setTokenMethod('CARD');
                          setWompiError(null);
                        }}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                          tokenMethod === 'CARD'
                            ? 'bg-[#306692] text-white'
                            : 'text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        <CreditCard className="w-3.5 h-3.5" />
                        <span>{t('Tarjeta', 'Card')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setTokenMethod('NEQUI');
                          setWompiError(null);
                        }}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                          tokenMethod === 'NEQUI'
                            ? 'bg-[#306692] text-white'
                            : 'text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        <Smartphone className="w-3.5 h-3.5" />
                        <span>Nequi</span>
                      </button>
                    </div>
                  </div>

                  {tokenMethod === 'CARD' ? (
                    <div className="space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            {t('Número de tarjeta', 'Card number')}
                          </label>
                          <input
                            type="text"
                            inputMode="numeric"
                            autoComplete="cc-number"
                            required
                            value={cardNumber}
                            onChange={(e) => setCardNumber(formatCardDigits(e.target.value))}
                            placeholder="4242 4242 4242 4242"
                            className="w-full px-3.5 py-2.5 text-xs font-mono bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#306692]"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            {t('Nombre en la tarjeta', 'Name on card')}
                          </label>
                          <input
                            type="text"
                            autoComplete="cc-name"
                            value={cardHolder}
                            onChange={(e) => setCardHolder(e.target.value)}
                            placeholder={donorName || t('Como aparece en la tarjeta', 'As shown on card')}
                            className="w-full px-3.5 py-2.5 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#306692]"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-3 sm:grid-cols-4 gap-3">
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            {t('Mes (MM)', 'Month (MM)')}
                          </label>
                          <input
                            type="text"
                            inputMode="numeric"
                            autoComplete="cc-exp-month"
                            required
                            maxLength={2}
                            value={cardExpMonth}
                            onChange={(e) => setCardExpMonth(e.target.value.replace(/\D/g, '').slice(0, 2))}
                            placeholder="08"
                            className="w-full px-3.5 py-2.5 text-xs font-mono bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#306692]"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            {t('Año (AA)', 'Year (YY)')}
                          </label>
                          <input
                            type="text"
                            inputMode="numeric"
                            autoComplete="cc-exp-year"
                            required
                            maxLength={2}
                            value={cardExpYear}
                            onChange={(e) => setCardExpYear(e.target.value.replace(/\D/g, '').slice(0, 2))}
                            placeholder="28"
                            className="w-full px-3.5 py-2.5 text-xs font-mono bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#306692]"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            CVC
                          </label>
                          <input
                            type="password"
                            inputMode="numeric"
                            autoComplete="cc-csc"
                            required
                            maxLength={4}
                            value={cardCvc}
                            onChange={(e) => setCardCvc(e.target.value.replace(/\D/g, '').slice(0, 4))}
                            placeholder="123"
                            className="w-full px-3.5 py-2.5 text-xs font-mono bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#306692]"
                          />
                        </div>
                        <div className="col-span-3 sm:col-span-1">
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            {t('Cuotas', 'Installments')}
                          </label>
                          <select
                            value={cardInstallments}
                            onChange={(e) => setCardInstallments(Number(e.target.value))}
                            className="w-full px-3 py-2.5 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#306692]"
                          >
                            {[1, 2, 3, 6, 12].map((n) => (
                              <option key={n} value={n}>
                                {n} {n === 1 ? t('cuota', 'installment') : t('cuotas', 'installments')}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      {wompiBackendStatus === 'sandbox' && (
                        <p className="text-[11px] text-[#306692] bg-white/80 px-3 py-2 rounded-lg border border-[#306692]/15">
                          <strong>{t('Pruebas Sandbox:', 'Sandbox test:')}</strong>{' '}
                          {t(
                            'Usa tarjeta 4242 4242 4242 4242 (aprobada) o 4111 1111 1111 1111 (rechazada), fecha futura (ej. 08/28) y CVC 123.',
                            'Use card 4242 4242 4242 4242 (approved) or 4111 1111 1111 1111 (declined), future date (e.g. 08/28), CVC 123.'
                          )}
                        </p>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          {t('Número celular registrado en Nequi', 'Nequi mobile number')}
                        </label>
                        <input
                          type="tel"
                          inputMode="numeric"
                          required
                          value={nequiPhone}
                          onChange={(e) => setNequiPhone(e.target.value.replace(/\D/g, '').slice(0, 10))}
                          placeholder="3001234567"
                          className="w-full px-3.5 py-2.5 text-xs font-mono bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#306692]"
                        />
                      </div>
                      {wompiBackendStatus === 'sandbox' && (
                        <p className="text-[11px] text-[#306692] bg-white/80 px-3 py-2 rounded-lg border border-[#306692]/15">
                          <strong>{t('Pruebas Sandbox Nequi:', 'Sandbox Nequi test:')}</strong>{' '}
                          {t(
                            'Usa 3991111111 (aprobación automática) o 3992222222 (declinada). En producción recibirás notificación push en tu app Nequi.',
                            'Use 3991111111 (auto-approved) or 3992222222 (declined). In production you will receive a push prompt in your Nequi app.'
                          )}
                        </p>
                      )}
                    </div>
                  )}

                  {/* Legal Acceptance Checkboxes Required by Wompi & Colombian Habeas Data */}
                  <div className="space-y-2 pt-1 border-t border-[#306692]/15">
                    {tokenInfoLoading && (
                      <div className="flex items-center gap-2 text-xs text-slate-500">
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>{t('Cargando autorizaciones legales de Wompi...', 'Loading Wompi legal authorizations...')}</span>
                      </div>
                    )}

                    <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={acceptTerms}
                        onChange={(e) => setAcceptTerms(e.target.checked)}
                        className="mt-0.5 w-4 h-4 rounded border-slate-300 text-[#306692] focus:ring-[#306692]"
                      />
                      <span>
                        {t('Acepto los ', 'I accept the ')}
                        {tokenInfo?.acceptance.acceptancePermalink ? (
                          <a
                            href={tokenInfo.acceptance.acceptancePermalink}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[#306692] font-semibold underline hover:text-[#245075]"
                          >
                            {t('Términos y Condiciones de Wompi', 'Wompi Terms and Conditions')}
                          </a>
                        ) : (
                          <strong>{t('Términos y Condiciones de Wompi', 'Wompi Terms and Conditions')}</strong>
                        )}
                      </span>
                    </label>

                    <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={acceptPersonalData}
                        onChange={(e) => setAcceptPersonalData(e.target.checked)}
                        className="mt-0.5 w-4 h-4 rounded border-slate-300 text-[#306692] focus:ring-[#306692]"
                      />
                      <span>
                        {t('Autorizo el ', 'I authorize ')}
                        {tokenInfo?.acceptance.personalAuthPermalink ? (
                          <a
                            href={tokenInfo.acceptance.personalAuthPermalink}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[#306692] font-semibold underline hover:text-[#245075]"
                          >
                            {t('tratamiento de mis datos personales (Hábeas Data)', 'personal data processing (Habeas Data)')}
                          </a>
                        ) : (
                          <strong>{t('tratamiento de mis datos personales (Hábeas Data)', 'personal data processing (Habeas Data)')}</strong>
                        )}
                      </span>
                    </label>
                  </div>
                </div>
              )}

              {nequiPollingStatus && (
                <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 font-medium flex items-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                  <span>{nequiPollingStatus}</span>
                </div>
              )}

              {wompiError && (
                <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 font-medium flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{wompiError}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={wompiLoading}
                className="w-full py-3.5 px-5 bg-[#306692] hover:bg-[#245075] disabled:opacity-60 text-white font-bold text-xs sm:text-sm rounded-xl shadow-md transition-colors flex items-center justify-center gap-2 cursor-pointer"
              >
                {wompiLoading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>
                      {tokenStepLabel || t('Preparando pasarela Wompi...', 'Preparing Wompi checkout...')}
                    </span>
                  </>
                ) : frequency === 'once' ? (
                  <>
                    <CreditCard className="w-4 h-4" />
                    <span>
                      {t(
                        `Pagar ${Number.isFinite(effectiveAmountCOP) && effectiveAmountCOP > 0 ? formatCOP(effectiveAmountCOP) : ''} con Wompi`,
                        `Pay ${Number.isFinite(effectiveAmountCOP) && effectiveAmountCOP > 0 ? formatCOP(effectiveAmountCOP) : ''} with Wompi`
                      )}
                    </span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                ) : (
                  <>
                    <Repeat className="w-4 h-4" />
                    <span>
                      {t(
                        `Tokenizar y donar ${Number.isFinite(effectiveAmountCOP) && effectiveAmountCOP > 0 ? formatCOP(effectiveAmountCOP) : ''} · ${getFrequencyLabel(frequency)}`,
                        `Tokenize & donate ${Number.isFinite(effectiveAmountCOP) && effectiveAmountCOP > 0 ? formatCOP(effectiveAmountCOP) : ''} · ${getFrequencyLabel(frequency)}`
                      )}
                    </span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>

              {/* Recurring Tokenization Success Banner */}
              {recurringSuccess && (
                <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 space-y-2">
                  <div className="flex items-center gap-2 text-xs sm:text-sm font-bold text-emerald-900">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>
                      {recurringSuccess.autoBillingSaved
                        ? t(
                            `Donación automática activada (${recurringSuccess.maskedLabel}) y primer cobro generado.`,
                            `Automatic recurring donation activated (${recurringSuccess.maskedLabel}) and first charge processed.`
                          )
                        : t(
                            `Medio de pago tokenizado (${recurringSuccess.maskedLabel}) y primer cobro generado.`,
                            `Payment method tokenized (${recurringSuccess.maskedLabel}) and first charge processed.`
                          )}
                    </span>
                  </div>
                  <div className="text-xs text-emerald-800 space-y-0.5 font-mono">
                    <p>
                      {t('Estado Wompi:', 'Wompi status:')} <strong>{recurringSuccess.txStatus}</strong> · ID: {recurringSuccess.txId}
                    </p>
                    <p>
                      {t('Referencia:', 'Reference:')} {recurringSuccess.reference}
                    </p>
                  </div>
                </div>
              )}

              {/* Safe Validated Checkout Anchor for One-Time Payment */}
              {wompiResult?.configured &&
                typeof wompiResult.checkoutUrl === 'string' &&
                wompiResult.checkoutUrl.startsWith('https://checkout.wompi.co/p/') && (
                  <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 space-y-2">
                    <p className="text-xs font-bold text-emerald-900">
                      {t(
                        'Orden generada correctamente. Si no se abrió automáticamente, haz clic abajo:',
                        'Order ready. If checkout did not open automatically, click below:'
                      )}
                    </p>
                    <a
                      ref={wompiRedirectRef}
                      href={wompiResult.checkoutUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-2 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl transition-colors"
                    >
                      <span>{t('Ir a Wompi Checkout', 'Proceed to Wompi Checkout')}</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  </div>
                )}

              {wompiResult && !wompiResult.configured && (
                <div className="p-4 rounded-2xl bg-[#f0f6fd] border border-[#306692]/25 space-y-2 text-xs text-slate-700">
                  <div className="flex items-center gap-2 font-bold text-[#306692]">
                    <Info className="w-4 h-4 shrink-0" />
                    <span>
                      {t(
                        'Pasarela Wompi lista para activar con las llaves del comercio',
                        'Wompi gateway ready to activate with merchant keys'
                      )}
                    </span>
                  </div>
                  <p className="leading-relaxed">
                    {t(
                      'Para completar el enlace en vivo con Wompi se deben configurar las variables WOMPI_PUBLIC_KEY y WOMPI_INTEGRITY_SECRET en el entorno del servidor. Mientras tanto puedes realizar tu donación con QR, Nequi/Bancolombia, Banco de Bogotá o Zelle abajo y enviar tu comprobante al WhatsApp +57 3054351398.',
                      'To enable live Wompi transactions, configure WOMPI_PUBLIC_KEY and WOMPI_INTEGRITY_SECRET in the server environment. Meanwhile, you can use QR, Nequi/Bancolombia, Banco de Bogotá, or Zelle below and send your receipt to WhatsApp +57 3054351398.'
                    )}
                  </p>
                </div>
              )}
            </form>

            {/* Saved Tokenized Recurring Plans (localStorage + server HMAC verification) */}
            {savedPlans.length > 0 && (
              <div className="pt-4 border-t border-slate-200 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm sm:text-base font-bold text-slate-900">
                      {autoBillingActive
                        ? t('Tus donaciones recurrentes activas', 'Your active recurring donations')
                        : t('Tus medios tokenizados guardados en este navegador', 'Your tokenized recurring methods saved in this browser')}
                    </h3>
                    <p className="text-xs text-slate-500">
                      {autoBillingActive
                        ? t(
                            'Tu plan quedó guardado de forma segura en el servidor y se cobrará automáticamente en cada fecha programada. Puedes cancelarlo cuando quieras con el ícono de papelera.',
                            'Your plan is saved securely on the server and charges automatically on each scheduled date. You can cancel anytime using the trash icon.'
                          )
                        : t(
                            'Puedes ejecutar un nuevo cobro con un clic usando el token de Wompi. Para cobros automáticos desatendidos en segundo plano se requiere conectar una base de datos en la nube.',
                            'You can trigger a recurring charge in one click using the Wompi token. Unattended background charges require a cloud database.'
                          )}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {savedPlans.map((plan) => (
                    <div
                      key={plan.paymentSourceId}
                      className="rounded-2xl border border-[#306692]/20 bg-[#f0f6fd]/60 p-4 space-y-3"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-extrabold uppercase tracking-wide text-[#306692]">
                              {plan.maskedLabel}
                            </span>
                            <span className="px-2 py-0.5 rounded-full bg-[#306692] text-white text-[10px] font-bold">
                              {getFrequencyLabel(plan.frequency)}
                            </span>
                          </div>
                          <p className="text-sm font-black text-slate-900">
                            {formatCOP(plan.amountCOP)} · {plan.donationType}
                          </p>
                          <p className="text-[11px] text-slate-600">
                            {plan.customerEmail} · {t('Próxima fecha sugerida:', 'Next suggested date:')} {formatShortDate(plan.nextChargeAt)}
                          </p>
                        </div>

                        <button
                          type="button"
                          onClick={() => handleRemovePlan(plan)}
                          title={
                            autoBillingActive
                              ? t('Cancelar suscripción automática', 'Cancel automatic subscription')
                              : t('Eliminar método guardado', 'Remove saved method')
                          }
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#306692]/15">
                        <span className="text-[11px] font-mono text-slate-600">
                          {t('Último estado:', 'Last status:')} <strong>{plan.lastTxStatus}</strong>
                        </span>
                        <button
                          type="button"
                          disabled={chargingPlanId === plan.paymentSourceId}
                          onClick={() => handleChargeSavedPlan(plan)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#306692] hover:bg-[#245075] disabled:opacity-60 text-white text-xs font-bold transition-colors cursor-pointer"
                        >
                          {chargingPlanId === plan.paymentSourceId ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <PlayCircle className="w-3.5 h-3.5" />
                          )}
                          <span>{t('Ejecutar cobro ahora', 'Charge now')}</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* 3. PAGO RÁPIDO CON QR + CUENTAS (NEQUI / BANCOLOMBIA, BANCO DE BOGOTÁ, ZELLE) */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="relative rounded-3xl overflow-hidden bg-slate-950 text-white border border-slate-800 shadow-2xl">
          <img
            src={DONATE_SECTION_DATA.backgroundImage}
            alt={
              lang === 'es'
                ? DONATE_SECTION_DATA.backgroundImageAltEs
                : DONATE_SECTION_DATA.backgroundImageAltEn
            }
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover opacity-25"
          />
          <div className="absolute inset-0 bg-gradient-to-br from-slate-950/90 via-slate-950/85 to-indigo-950/85" />

          <div className="relative z-10 p-6 sm:p-10 lg:p-12">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
              {/* Left: Independent QR Code Card */}
              <div className="lg:col-span-4 flex flex-col items-center justify-center p-6 rounded-2xl bg-white/10 backdrop-blur-md border border-white/20 text-center space-y-4">
                <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-amber-300">
                  <QrCode className="w-4 h-4" />
                  <span>{t('Pago Rápido con QR', 'Fast QR Payment')}</span>
                </div>

                <div className="w-full max-w-[260px] rounded-2xl overflow-hidden bg-white p-2 shadow-xl">
                  <img
                    src={DONATE_SECTION_DATA.qrImage}
                    alt={
                      lang === 'es'
                        ? DONATE_SECTION_DATA.qrImageAltEs
                        : DONATE_SECTION_DATA.qrImageAltEn
                    }
                    referrerPolicy="no-referrer"
                    className="w-full h-auto object-contain rounded-xl"
                  />
                </div>

                <div className="space-y-1">
                  <p className="text-xs font-bold text-white">
                    {DONATE_SECTION_DATA.qrAccountTag}
                  </p>
                  <p className="text-[11px] text-stone-300">
                    {lang === 'es'
                      ? DONATE_SECTION_DATA.qrCaptionEs
                      : DONATE_SECTION_DATA.qrCaptionEn}
                  </p>
                </div>
              </div>

              {/* Right: 3 Donation Accounts (Nequi/Bancolombia, Banco de Bogotá, Zelle USA) */}
              <div className="lg:col-span-8 grid grid-cols-1 md:grid-cols-3 gap-5">
                {DONATE_SECTION_DATA.channels.map((channel) => {
                  const isCopied = copiedKey === channel.id;
                  return (
                    <div
                      key={channel.id}
                      className={`rounded-2xl border backdrop-blur-md p-6 flex flex-col justify-between space-y-5 shadow-lg ${channel.cardAccentClass}`}
                    >
                      <div className="space-y-4 text-center">
                        <div className="flex items-center justify-center gap-2 text-white">
                          {channel.id === 'zelle-usa' ? (
                            <Globe className="w-4 h-4 text-sky-300 shrink-0" />
                          ) : (
                            <Building2 className="w-4 h-4 text-rose-300 shrink-0" />
                          )}
                          <h2 className="text-base sm:text-lg font-extrabold font-display tracking-wide">
                            {lang === 'es' ? channel.titleEs : channel.titleEn}
                          </h2>
                        </div>

                        {channel.methodBadge && (
                          <div>
                            <span className="inline-block px-3.5 py-1 rounded-full bg-purple-600/80 border border-purple-300/40 text-white text-sm font-black tracking-wide">
                              {channel.methodBadge}
                            </span>
                          </div>
                        )}

                        {/* Account Number Pill */}
                        <div
                          className={`py-3 px-4 rounded-2xl border text-lg sm:text-xl font-extrabold font-mono tracking-wider ${channel.numberColorClass}`}
                        >
                          {channel.accountNumber}
                        </div>

                        <div className="space-y-1.5">
                          <span className="inline-block text-[11px] font-extrabold uppercase tracking-widest text-amber-300">
                            {lang === 'es' ? channel.accountTypeEs : channel.accountTypeEn}
                          </span>

                          <p className="text-xs sm:text-sm font-semibold text-white leading-snug">
                            {lang === 'es' ? channel.holderEs : channel.holderEn}
                          </p>

                          {channel.taxId && (
                            <p className="text-xs font-mono text-stone-300 pt-0.5">
                              {channel.taxId}
                            </p>
                          )}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleCopy(channel.id, channel.accountNumber)}
                        className="w-full py-2.5 px-4 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-xs font-semibold text-white transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        {isCopied ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-400" />
                            <span className="text-emerald-300">
                              {t('Número copiado', 'Number copied')}
                            </span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            <span>{t('Copiar número', 'Copy number')}</span>
                          </>
                        )}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 4. APOYO SOCIAL */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="p-8 rounded-3xl bg-[#f0f6fd] border border-[#306692]/20 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-2 max-w-2xl">
            <h3 className="text-xl sm:text-2xl font-bold font-display text-slate-900">
              {lang === 'es'
                ? DONATE_SECTION_DATA.socialBannerTitleEs
                : DONATE_SECTION_DATA.socialBannerTitleEn}
            </h3>
            <div className="inline-flex items-center gap-2 text-xs font-bold text-[#eb1339] uppercase tracking-widest">
              <HeartHandshake className="w-4 h-4" />
              <span>{t('Apoyo Social · Lives Saved Project', 'Social Outreach · Lives Saved Project')}</span>
            </div>
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
              {t(
                'También puedes apadrinar y apoyar directamente nuestros proyectos sociales e infantiles en Bocachica a través de nuestra plataforma oficial.',
                'You can also sponsor and directly support our social and children’s projects in Bocachica through our official platform.'
              )}
            </p>
          </div>

          <div className="shrink-0">
            <a
              href={CHURCH_INFO.donateSponsorUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-6 py-3 bg-[#eb1339] hover:bg-[#c90f30] text-white text-xs sm:text-sm font-semibold rounded-xl transition-colors shadow-sm"
            >
              <span>
                {lang === 'es'
                  ? DONATE_SECTION_DATA.socialBannerCtaEs
                  : DONATE_SECTION_DATA.socialBannerCtaEn}
              </span>
              <ExternalLink className="w-4 h-4" />
            </a>
          </div>
        </div>
      </section>
    </div>
  );
};
