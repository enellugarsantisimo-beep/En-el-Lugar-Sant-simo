import React, { useState, useEffect, useRef } from 'react';
import { PageId } from '../types';
import { CHURCH_INFO, DONATE_SECTION_DATA } from '../data/churchData';
import { useLanguage } from '../context/LanguageContext';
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
} from 'lucide-react';

interface DonatePageProps {
  onNavigate: (page: PageId) => void;
  onOpenPrayerModal?: () => void;
}

const WOMPI_PRESET_AMOUNTS = [25000, 50000, 120000, 250000];
const WOMPI_DONATION_TYPES = ['Ofrenda', 'Diezmo', 'Misiones', 'Apoyo Social'] as const;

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

export const DonatePage: React.FC<DonatePageProps> = ({
  onNavigate,
}) => {
  const { lang, t } = useLanguage();
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Wompi Checkout State
  const [selectedPreset, setSelectedPreset] = useState<number>(50000);
  const [customAmount, setCustomAmount] = useState<string>('');
  const [donationType, setDonationType] = useState<(typeof WOMPI_DONATION_TYPES)[number]>('Ofrenda');
  const [donorName, setDonorName] = useState('');
  const [donorEmail, setDonorEmail] = useState('');
  const [donorPhone, setDonorPhone] = useState('');
  const [wompiLoading, setWompiLoading] = useState(false);
  const [wompiError, setWompiError] = useState<string | null>(null);
  const [wompiResult, setWompiResult] = useState<WompiCheckoutResponse | null>(null);
  const [returningTx, setReturningTx] = useState<WompiTxStatus | null>(null);
  const wompiRedirectRef = useRef<HTMLAnchorElement>(null);

  useEffect(() => {
    const searchParams = new URLSearchParams(window.location.search);
    const hashQuery = window.location.hash.includes('?')
      ? window.location.hash.slice(window.location.hash.indexOf('?') + 1)
      : '';
    const hashParams = new URLSearchParams(hashQuery);
    const txId = searchParams.get('id') || hashParams.get('id');
    if (txId && /^[a-zA-Z0-9_-]{4,80}$/.test(txId)) {
      fetch(`/api/wompi/transaction/${encodeURIComponent(txId)}`)
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (data && data.id) setReturningTx(data);
        })
        .catch(() => {});
    }
  }, []);

  const effectiveAmountCOP = customAmount.trim()
    ? Number(customAmount.replace(/\D/g, ''))
    : selectedPreset;

  const formatCOP = (amount: number) =>
    new Intl.NumberFormat('es-CO', {
      style: 'currency',
      currency: 'COP',
      maximumFractionDigits: 0,
    }).format(amount);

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

    setWompiLoading(true);
    try {
      const response = await fetch('/api/wompi/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amountCOP: effectiveAmountCOP,
          donorName: donorName.trim(),
          donorEmail: donorEmail.trim(),
          donorPhone: donorPhone.trim(),
          donationType,
        }),
      });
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
      setWompiResult({
        configured: false,
        environment: 'unconfigured',
        amountInCents: effectiveAmountCOP * 100,
        currency: 'COP',
        donationType,
      });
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
    <div className="space-y-14 lg:space-y-20 pb-20">
      {/* 1. HERO & FULL DONATION PANEL (BACKGROUND IMAGE + EDITABLE TEXT OVERLAID) */}
      <section className="bg-[#f0f6fd] bg-gradient-to-b from-[#f0f6fd] to-white pt-8 pb-14 border-b border-[#306692]/15">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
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

          {/* Main Editable Banner Card with Background Image & All Donation Info Overlaid */}
          <div className="relative rounded-3xl overflow-hidden bg-slate-950 text-white border border-slate-800 shadow-2xl">
            {/* Independent Background Image (Swappable via DONATE_SECTION_DATA.backgroundImage) */}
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

            {/* Editable Content Overlaid on Top of the Background Image */}
            <div className="relative z-10 p-6 sm:p-10 lg:p-14 space-y-10">
              {/* Top Heading */}
              <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 border-b border-white/15 pb-8">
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

              {/* QR Image Card + 3 Editable Account Cards Overlaid on Background */}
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
        </div>
      </section>

      {/* 2. PASARELA DE PAGO EN LÍNEA · WOMPI COLOMBIA */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="rounded-3xl bg-white border border-[#306692]/20 shadow-lg overflow-hidden">
          <div className="bg-[#306692] text-white p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <h2 className="text-2xl sm:text-3xl font-bold font-display text-white tracking-tight">
                {t('Donar en línea con Wompi', 'Donate Online with Wompi')}
              </h2>
              <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-[#f0f6fd]">
                <CreditCard className="w-4 h-4" />
                <span>{t('Pasarela Segura · Bancolombia / PSE / Tarjetas / Nequi', 'Secure Gateway · Bancolombia / PSE / Cards / Nequi')}</span>
              </div>
            </div>
            <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white/10 border border-white/20 text-xs font-semibold text-white shrink-0">
              <ShieldCheck className="w-4 h-4 text-emerald-300" />
              <span>{t('Conexión verificada COP', 'Verified COP Checkout')}</span>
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

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
              {/* Left: Donation Form */}
              <form onSubmit={handleWompiSubmit} className="lg:col-span-7 space-y-5">
                {/* Donation Category */}
                <div className="space-y-2">
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-700">
                    {t('Concepto de tu siembra', 'Donation purpose')}
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {WOMPI_DONATION_TYPES.map((typeOption) => (
                      <button
                        key={typeOption}
                        type="button"
                        onClick={() => setDonationType(typeOption)}
                        className={`px-3 py-2 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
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
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
                </div>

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

                {wompiError && (
                  <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 font-medium">
                    {wompiError}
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
                      <span>{t('Preparando pasarela Wompi...', 'Preparing Wompi checkout...')}</span>
                    </>
                  ) : (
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
                  )}
                </button>

                {/* Safe Validated Checkout Anchor */}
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
                        'Para completar el enlace en vivo con Wompi se deben configurar las variables WOMPI_PUBLIC_KEY y WOMPI_INTEGRITY_SECRET en el entorno del servidor. Mientras tanto puedes realizar tu donación con QR, Nequi/Bancolombia, Banco de Bogotá o Zelle arriba y enviar tu comprobante al WhatsApp +57 3054351398.',
                        'To enable live Wompi transactions, configure WOMPI_PUBLIC_KEY and WOMPI_INTEGRITY_SECRET in the server environment. Meanwhile, you can use QR, Nequi/Bancolombia, Banco de Bogotá, or Zelle above and send your receipt to WhatsApp +57 3054351398.'
                      )}
                    </p>
                  </div>
                )}
              </form>

              {/* Right: Accepted Methods & Connection Requirements Guide */}
              <div className="lg:col-span-5 rounded-2xl bg-[#f0f6fd] border border-[#306692]/20 p-6 space-y-4">
                <h3 className="text-base sm:text-lg font-bold font-display text-slate-900">
                  {t('Medios aceptados & Conexión Wompi', 'Accepted Methods & Wompi Setup')}
                </h3>
                <div className="flex flex-wrap gap-2 text-[11px] font-bold text-[#306692]">
                  {['PSE', 'Bancolombia', 'Nequi', 'Visa / Mastercard', 'Daviplata', 'Efectivo'].map((method) => (
                    <span
                      key={method}
                      className="px-2.5 py-1 rounded-lg bg-white border border-[#306692]/20"
                    >
                      {method}
                    </span>
                  ))}
                </div>

                <div className="space-y-2.5 pt-2 border-t border-[#306692]/15 text-xs text-slate-700 leading-relaxed">
                  <p className="font-bold text-slate-900">
                    {t('Datos requeridos desde tu cuenta Wompi Comercios:', 'Required credentials from your Wompi Merchant account:')}
                  </p>
                  <ul className="space-y-1.5 list-disc pl-4">
                    <li>
                      <strong>{t('Llave Pública', 'Public Key')}</strong> (<code>pub_prod_...</code>)
                    </li>
                    <li>
                      <strong>{t('Secreto de Integridad', 'Integrity Secret')}</strong> ({t('para firmar cada transacción en el servidor', 'to sign every transaction server-side')})
                    </li>
                    <li>
                      <strong>{t('Llave Privada y Secreto de Eventos', 'Private Key & Events Secret')}</strong> ({t('opcional para confirmar pagos automáticos vía webhook', 'optional for automated webhook confirmation')})
                    </li>
                    <li>
                      <strong>{t('Cuenta bancaria inscrita en Wompi', 'Verified bank account in Wompi')}</strong> ({t('NIT 830046692-6', 'Tax ID 830046692-6')})
                    </li>
                  </ul>
                </div>

                <div className="pt-2">
                  <a
                    href={`https://wa.me/${CHURCH_INFO.phoneClean}?text=${encodeURIComponent(
                      t(
                        'Hola, deseo compartir el comprobante de mi donación / ofrenda.',
                        'Hello, I would like to share my donation / offering receipt.'
                      )
                    )}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs rounded-xl transition-colors"
                  >
                    <MessageCircle className="w-4 h-4" />
                    <span>{t('Enviar comprobante por WhatsApp (+57 3054351398)', 'Send receipt via WhatsApp (+57 3054351398)')}</span>
                  </a>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 3. APOYO SOCIAL */}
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
