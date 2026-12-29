import React, { useEffect, useRef, useState } from 'react';
import {
  X,
  Check,
  MessageCircle,
  Send,
  Users,
  HeartHandshake,
  Shield,
  Smile,
  Sparkles,
  Mail,
} from 'lucide-react';
import { CHURCH_INFO } from '../../data/churchData';
import { useLanguage } from '../../context/LanguageContext';
import { useAuth } from '../../context/AuthContext';

export type LifeGroupId = 'jovenes' | 'parejas' | 'mujeres' | 'hombres' | 'holy-kids';

const CONSOLIDATION_EMAIL = 'consolidacion.eels@gmail.com';

interface LifeGroupFormModalProps {
  groupId: LifeGroupId | null;
  onClose: () => void;
}

interface GroupFormConfig {
  id: LifeGroupId;
  titleEs: string;
  titleEn: string;
  subtitleEs: string;
  subtitleEn: string;
  descriptionEs: string;
  descriptionEn: string;
  headerBgClass: string;
  accentTextClass: string;
  buttonBgClass: string;
  ringClass: string;
  icon: React.ElementType;
}

const GROUP_CONFIGS: Record<LifeGroupId, GroupFormConfig> = {
  jovenes: {
    id: 'jovenes',
    titleEs: 'Formulario · Grupo de Jóvenes',
    titleEn: 'Form · Youth Group',
    subtitleEs: 'Viviendo para Cristo, Impactando al Mundo',
    subtitleEn: 'Living for Christ, Impacting the World',
    descriptionEs:
      'Déjanos tus datos para invitarte a nuestros encuentros de jóvenes y conectarte con la comunidad.',
    descriptionEn:
      'Leave your information so we can invite you to our youth gatherings and connect you with the community.',
    headerBgClass: 'bg-[#306692]',
    accentTextClass: 'text-[#306692]',
    buttonBgClass: 'bg-[#306692] hover:bg-[#245075]',
    ringClass: 'focus:ring-[#306692]',
    icon: Sparkles,
  },
  parejas: {
    id: 'parejas',
    titleEs: 'Formulario · Grupo de Parejas',
    titleEn: 'Form · Couples Group',
    subtitleEs: 'Fortaleciendo matrimonios bajo el diseño de Dios',
    subtitleEn: 'Strengthening marriages under God’s design',
    descriptionEs:
      'Compártenos los datos de tu pareja para recibir la programación de encuentros y caminar juntos en la fe.',
    descriptionEn:
      'Share your couple information to receive our gathering schedule and grow together in faith.',
    headerBgClass: 'bg-[#306692]',
    accentTextClass: 'text-[#306692]',
    buttonBgClass: 'bg-[#306692] hover:bg-[#245075]',
    ringClass: 'focus:ring-[#306692]',
    icon: HeartHandshake,
  },
  mujeres: {
    id: 'mujeres',
    titleEs: 'Formulario · Grupo de Damas',
    titleEn: 'Form · Women’s Group',
    subtitleEs: 'Mujeres de Poder',
    subtitleEn: 'Women of Power',
    descriptionEs:
      'Regístrate para conectarte con nuestras reuniones de mujeres en hogares o de manera virtual.',
    descriptionEn:
      'Register to connect with our women’s gatherings in homes or online.',
    headerBgClass: 'bg-[#306692]',
    accentTextClass: 'text-[#306692]',
    buttonBgClass: 'bg-[#306692] hover:bg-[#245075]',
    ringClass: 'focus:ring-[#306692]',
    icon: Users,
  },
  hombres: {
    id: 'hombres',
    titleEs: 'Formulario · Grupo de Hombres',
    titleEn: 'Form · Men’s Group',
    subtitleEs: 'Hombres de Valor',
    subtitleEn: 'Men of Valor',
    descriptionEs:
      'Inscríbete para recibir información de nuestros encuentros, compañerismo y formación para hombres.',
    descriptionEn:
      'Sign up to receive information about our men’s gatherings, fellowship, and growth.',
    headerBgClass: 'bg-[#306692]',
    accentTextClass: 'text-[#306692]',
    buttonBgClass: 'bg-[#306692] hover:bg-[#245075]',
    ringClass: 'focus:ring-[#306692]',
    icon: Shield,
  },
  'holy-kids': {
    id: 'holy-kids',
    titleEs: 'Formulario · Holy Kids',
    titleEn: 'Form · Holy Kids',
    subtitleEs: 'Escuela Infantil',
    subtitleEn: 'Children’s Ministry',
    descriptionEs:
      'Registra los datos del acudiente y del niño o niña para acompañarlos en nuestra Escuela Infantil.',
    descriptionEn:
      'Register the parent/guardian and child details so we can welcome them to Children’s Ministry.',
    headerBgClass: 'bg-[#306692]',
    accentTextClass: 'text-[#306692]',
    buttonBgClass: 'bg-[#306692] hover:bg-[#245075]',
    ringClass: 'focus:ring-[#306692]',
    icon: Smile,
  },
};

const SECTOR_OPTIONS: Record<
  LifeGroupId,
  Array<{ value: string; labelEs: string; labelEn: string }>
> = {
  jovenes: [
    {
      value: 'Barrio La Felicidad (Cra 79 # 19A-87)',
      labelEs: 'Barrio La Felicidad (Cra 79 # 19A-87)',
      labelEn: 'La Felicidad Neighborhood (Cra 79 # 19A-87)',
    },
    {
      value: 'Modelia / Salitre (Av. Calle 24 #72b-30)',
      labelEs: 'Modelia / Salitre (Av. Calle 24 #72b-30)',
      labelEn: 'Modelia / Salitre (Av. Calle 24 #72b-30)',
    },
    { value: 'Urb. Carlos Lleras', labelEs: 'Urb. Carlos Lleras', labelEn: 'Urb. Carlos Lleras' },
    { value: 'Virtual', labelEs: 'Virtual', labelEn: 'Online' },
    {
      value: 'Otro sector de Bogotá',
      labelEs: 'Otro sector de Bogotá',
      labelEn: 'Another area in Bogotá',
    },
  ],
  parejas: [
    {
      value: 'Modelia / Salitre (Cra 72C # 22A-77)',
      labelEs: 'Modelia / Salitre (Cra 72C # 22A-77)',
      labelEn: 'Modelia / Salitre (Cra 72C # 22A-77)',
    },
    {
      value: 'Templo Central (Av. Calle 24 #72b-30)',
      labelEs: 'Templo Central (Av. Calle 24 #72b-30)',
      labelEn: 'Main Campus (Av. Calle 24 #72b-30)',
    },
    { value: 'Urb. Carlos Lleras', labelEs: 'Urb. Carlos Lleras', labelEn: 'Urb. Carlos Lleras' },
    { value: 'Virtual', labelEs: 'Virtual', labelEn: 'Online' },
    {
      value: 'Otro sector de Bogotá',
      labelEs: 'Otro sector de Bogotá',
      labelEn: 'Another area in Bogotá',
    },
  ],
  mujeres: [
    { value: 'Modelia / Salitre', labelEs: 'Modelia / Salitre', labelEn: 'Modelia / Salitre' },
    { value: 'Urb. Carlos Lleras', labelEs: 'Urb. Carlos Lleras', labelEn: 'Urb. Carlos Lleras' },
    { value: 'Conjunto Intisuyu', labelEs: 'Conjunto Intisuyu', labelEn: 'Conjunto Intisuyu' },
    {
      value: 'Virtual (Jueves 7:00 p. m.)',
      labelEs: 'Virtual (Jueves 7:00 p. m.)',
      labelEn: 'Online (Thursdays 7:00 PM)',
    },
    {
      value: 'Otro sector de Bogotá',
      labelEs: 'Otro sector de Bogotá',
      labelEn: 'Another area in Bogotá',
    },
  ],
  hombres: [
    {
      value: 'Urb. Carlos Lleras (Cll 23C # 69F-65)',
      labelEs: 'Urb. Carlos Lleras (Cll 23C # 69F-65)',
      labelEn: 'Urb. Carlos Lleras (Cll 23C # 69F-65)',
    },
    {
      value: 'Modelia / Salitre (Av. Calle 24 #72b-30)',
      labelEs: 'Modelia / Salitre (Av. Calle 24 #72b-30)',
      labelEn: 'Modelia / Salitre (Av. Calle 24 #72b-30)',
    },
    {
      value: 'Virtual (Jueves 7:00 p. m.)',
      labelEs: 'Virtual (Jueves 7:00 p. m.)',
      labelEn: 'Online (Thursdays 7:00 PM)',
    },
    {
      value: 'Otro sector de Bogotá',
      labelEs: 'Otro sector de Bogotá',
      labelEn: 'Another area in Bogotá',
    },
  ],
  'holy-kids': [
    {
      value: 'Templo Central · Modelia / Salitre (Av. Calle 24 #72b-30)',
      labelEs: 'Templo Central · Modelia / Salitre (Av. Calle 24 #72b-30)',
      labelEn: 'Main Campus · Modelia / Salitre (Av. Calle 24 #72b-30)',
    },
    { value: 'Urb. Carlos Lleras', labelEs: 'Urb. Carlos Lleras', labelEn: 'Urb. Carlos Lleras' },
    { value: 'Barrio La Felicidad', labelEs: 'Barrio La Felicidad', labelEn: 'La Felicidad' },
    {
      value: 'Otro sector de Bogotá',
      labelEs: 'Otro sector de Bogotá',
      labelEn: 'Another area in Bogotá',
    },
  ],
};

export const LifeGroupFormModal: React.FC<LifeGroupFormModalProps> = ({
  groupId,
  onClose,
}) => {
  const { lang, t } = useLanguage();
  const { user, logActivity } = useAuth();

  // Shared fields (all 5 forms include Sector / Sede cercana + Barrio/Ubicación)
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [locationSector, setLocationSector] = useState('Modelia / Salitre');
  const [neighborhood, setNeighborhood] = useState('');
  const [modality, setModality] = useState('Presencial');
  const [message, setMessage] = useState('');

  // Group-specific tailored fields
  const [youthAgeRange, setYouthAgeRange] = useState('Jóvenes (16 a 26 años)');
  const [partnerName, setPartnerName] = useState('');
  const [coupleStage, setCoupleStage] = useState('Matrimonio');
  const [yearsTogether, setYearsTogether] = useState('');
  const [womenFocus, setWomenFocus] = useState('Crecimiento espiritual y Palabra');
  const [menRole, setMenRole] = useState('Esposo / Padre de familia');
  const [childName, setChildName] = useState('');
  const [childAgeRange, setChildAgeRange] = useState('6 a 8 años');
  const [childAllergies, setChildAllergies] = useState('');

  const [deliveryMethod, setDeliveryMethod] = useState<'whatsapp' | 'email'>('whatsapp');
  const [submitted, setSubmitted] = useState(false);
  const whatsappLinkRef = useRef<HTMLAnchorElement>(null);
  const emailLinkRef = useRef<HTMLAnchorElement>(null);

  // Reset fields cleanly whenever opening a different group form (prefill from logged-in user)
  useEffect(() => {
    setFullName(user?.fullName || '');
    setPhone(user?.phone || '');
    setEmail(user?.email || '');
    setLocationSector(groupId ? SECTOR_OPTIONS[groupId][0].value : 'Modelia / Salitre');
    setNeighborhood('');
    setModality('Presencial');
    setMessage('');
    setYouthAgeRange('Jóvenes (16 a 26 años)');
    setPartnerName('');
    setCoupleStage('Matrimonio');
    setYearsTogether('');
    setWomenFocus('Crecimiento espiritual y Palabra');
    setMenRole('Esposo / Padre de familia');
    setChildName('');
    setChildAgeRange('6 a 8 años');
    setChildAllergies('');
    setDeliveryMethod('whatsapp');
    setSubmitted(false);
  }, [groupId, user]);

  useEffect(() => {
    if (!groupId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [groupId, onClose]);

  if (!groupId) return null;

  const config = GROUP_CONFIGS[groupId];
  const GroupIcon = config.icon;

  const isCouple = groupId === 'parejas';
  const isKids = groupId === 'holy-kids';

  const buildWhatsappMessage = (): string => {
    const lines: string[] = [];

    if (groupId === 'jovenes') {
      lines.push(`✨ *${t('Inscripción · Grupo de Jóvenes', 'Registration · Youth Group')}*`);
      lines.push(`• ${t('Nombre', 'Name')}: ${fullName.trim()}`);
      lines.push(`• ${t('WhatsApp / Teléfono', 'WhatsApp / Phone')}: ${phone.trim()}`);
      if (email.trim()) lines.push(`• ${t('Correo', 'Email')}: ${email.trim()}`);
      lines.push(`• ${t('Edad', 'Age group')}: ${youthAgeRange}`);
      lines.push(`• ${t('Modalidad preferida', 'Preferred modality')}: ${modality}`);
    } else if (groupId === 'parejas') {
      lines.push(`💍 *${t('Inscripción · Grupo de Parejas', 'Registration · Couples Group')}*`);
      lines.push(
        `• ${t('Pareja', 'Couple')}: ${fullName.trim()} y ${partnerName.trim()}`
      );
      lines.push(`• ${t('WhatsApp / Teléfono', 'WhatsApp / Phone')}: ${phone.trim()}`);
      if (email.trim()) lines.push(`• ${t('Correo', 'Email')}: ${email.trim()}`);
      lines.push(`• ${t('Etapa', 'Stage')}: ${coupleStage}`);
      if (yearsTogether.trim()) {
        lines.push(`• ${t('Tiempo juntos', 'Years together')}: ${yearsTogether.trim()}`);
      }
    } else if (groupId === 'mujeres') {
      lines.push(`🌸 *${t('Inscripción · Grupo de Damas', 'Registration · Women’s Group')}*`);
      lines.push(`• ${t('Nombre', 'Name')}: ${fullName.trim()}`);
      lines.push(`• ${t('WhatsApp / Teléfono', 'WhatsApp / Phone')}: ${phone.trim()}`);
      if (email.trim()) lines.push(`• ${t('Correo', 'Email')}: ${email.trim()}`);
      lines.push(`• ${t('Área de interés', 'Area of interest')}: ${womenFocus}`);
    } else if (groupId === 'hombres') {
      lines.push(`🛡️ *${t('Inscripción · Grupo de Hombres', 'Registration · Men’s Group')}*`);
      lines.push(`• ${t('Nombre', 'Name')}: ${fullName.trim()}`);
      lines.push(`• ${t('WhatsApp / Teléfono', 'WhatsApp / Phone')}: ${phone.trim()}`);
      if (email.trim()) lines.push(`• ${t('Correo', 'Email')}: ${email.trim()}`);
      lines.push(`• ${t('Etapa', 'Stage')}: ${menRole}`);
      lines.push(`• ${t('Modalidad preferida', 'Preferred modality')}: ${modality}`);
    } else {
      lines.push(`🎈 *${t('Inscripción · Holy Kids', 'Registration · Holy Kids')}*`);
      lines.push(`• ${t('Acudiente', 'Parent / Guardian')}: ${fullName.trim()}`);
      lines.push(`• ${t('WhatsApp / Teléfono', 'WhatsApp / Phone')}: ${phone.trim()}`);
      if (email.trim()) lines.push(`• ${t('Correo', 'Email')}: ${email.trim()}`);
      lines.push(`• ${t('Nombre del niño/a', 'Child’s name')}: ${childName.trim()}`);
      lines.push(`• ${t('Edad del niño/a', 'Child’s age')}: ${childAgeRange}`);
      if (childAllergies.trim()) {
        lines.push(`• ${t('Observaciones / Alergias', 'Notes / Allergies')}: ${childAllergies.trim()}`);
      }
    }

    lines.push(`• ${t('Sector o sede cercana', 'Nearest sector or group')}: ${locationSector}`);
    if (neighborhood.trim()) {
      lines.push(`• ${t('Barrio / Ubicación', 'Neighborhood / Location')}: ${neighborhood.trim()}`);
    }

    if (message.trim()) {
      lines.push(`• ${t('Mensaje', 'Message')}: ${message.trim()}`);
    }

    return lines.join('\n');
  };

  const formattedMessage = buildWhatsappMessage();
  const whatsappUrl = `https://wa.me/${CHURCH_INFO.phoneClean}?text=${encodeURIComponent(
    formattedMessage
  )}`;
  const emailSubject = `${lang === 'es' ? config.titleEs : config.titleEn} - ${fullName.trim() || t('Nueva inscripción', 'New registration')}`;
  const emailBody = formattedMessage.replace(/\*/g, '');
  const mailtoUrl = `mailto:${CONSOLIDATION_EMAIL}?subject=${encodeURIComponent(
    emailSubject
  )}&body=${encodeURIComponent(emailBody)}`;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void logActivity({
      activityType: 'LIFE_GROUP',
      title: lang === 'es' ? config.titleEs : config.titleEn,
      detail: formattedMessage.replace(/\*/g, ''),
      category: lang === 'es' ? config.subtitleEs : config.subtitleEn,
      contactName: fullName.trim() || user?.fullName,
      contactEmail: email.trim() || user?.email,
      contactPhone: phone.trim() || user?.phone,
      isConfidential: false,
    });
    setSubmitted(true);
    if (deliveryMethod === 'email') {
      emailLinkRef.current?.click();
    } else {
      whatsappLinkRef.current?.click();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-sm overflow-y-auto"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="life-group-modal-title"
    >
      <a
        ref={whatsappLinkRef}
        href={whatsappUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="hidden"
        aria-hidden="true"
      />
      <a
        ref={emailLinkRef}
        href={mailtoUrl}
        className="hidden"
        aria-hidden="true"
      />
      <div
        className="bg-white rounded-2xl max-w-lg w-full my-8 shadow-2xl overflow-hidden border border-slate-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className={`${config.headerBgClass} text-white p-6 relative`}>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('Cerrar formulario', 'Close form')}
            className="absolute top-4 right-4 p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/15 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>

          <div className="space-y-1 pr-8">
            <h3
              id="life-group-modal-title"
              className="text-xl font-bold font-display text-white leading-snug"
            >
              {lang === 'es' ? config.titleEs : config.titleEn}
            </h3>
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-white/95">
              <GroupIcon className="w-3.5 h-3.5" />
              <span>{lang === 'es' ? config.subtitleEs : config.subtitleEn}</span>
            </div>
          </div>

          <p className="text-xs text-white/90 mt-2 leading-relaxed">
            {lang === 'es' ? config.descriptionEs : config.descriptionEn}
          </p>
        </div>

        {submitted ? (
          <div className="p-7 text-center space-y-4">
            <div
              className={`w-14 h-14 rounded-full ${config.headerBgClass} text-white flex items-center justify-center mx-auto shadow-md`}
            >
              <Check className="w-7 h-7" />
            </div>
            <h4 className="text-xl font-bold font-display text-slate-900">
              {t('¡Registro listo para enviar!', 'Registration ready to send!')}
            </h4>
            <div className="bg-[#f0f6fd] border border-[#306692]/20 rounded-xl p-4 text-xs text-slate-700 space-y-1.5 text-left">
              <p className="font-semibold text-[#306692]">
                {t('Resumen de tu inscripción:', 'Summary of your registration:')}
              </p>
              <p className="whitespace-pre-line text-slate-700 leading-relaxed">
                {buildWhatsappMessage()}
              </p>
            </div>
            <div className="flex flex-col gap-2.5 pt-2">
              <a
                href={whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full px-5 py-2.5 bg-[#306692] hover:bg-[#245075] text-white rounded-xl text-xs font-semibold transition-colors flex items-center justify-center gap-1.5"
              >
                <MessageCircle className="w-4 h-4" />
                <span>{t('Enviar por WhatsApp (+57 305 4351398)', 'Send via WhatsApp (+57 305 4351398)')}</span>
              </a>
              <a
                href={mailtoUrl}
                className="w-full px-5 py-2.5 bg-[#f0f6fd] hover:bg-[#e1edf9] text-[#306692] border border-[#306692]/25 rounded-xl text-xs font-semibold transition-colors flex items-center justify-center gap-1.5"
              >
                <Mail className="w-4 h-4" />
                <span>{t(`Enviar al correo (${CONSOLIDATION_EMAIL})`, `Send via Email (${CONSOLIDATION_EMAIL})`)}</span>
              </a>
              <button
                type="button"
                onClick={onClose}
                className="w-full px-5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-semibold transition-colors cursor-pointer"
              >
                {t('Cerrar', 'Close')}
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="p-6 space-y-4 max-h-[75vh] overflow-y-auto">
            {/* Primary Name Field(s) */}
            {isCouple ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {t('Tu nombre completo', 'Your full name')}
                  </label>
                  <input
                    type="text"
                    required
                    placeholder={t('Ej. Miguel Rodríguez', 'E.g. Michael Smith')}
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className={`w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 ${config.ringClass}`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {t('Nombre de tu pareja', 'Partner’s full name')}
                  </label>
                  <input
                    type="text"
                    required
                    placeholder={t('Ej. Tatiana Gómez', 'E.g. Sarah Smith')}
                    value={partnerName}
                    onChange={(e) => setPartnerName(e.target.value)}
                    className={`w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 ${config.ringClass}`}
                  />
                </div>
              </div>
            ) : (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {isKids
                    ? t('Nombre completo del padre o acudiente', 'Parent or guardian full name')
                    : t('Nombre completo', 'Full name')}
                </label>
                <input
                  type="text"
                  required
                  placeholder={t('Nombre y apellido', 'First and last name')}
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className={`w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 ${config.ringClass}`}
                />
              </div>
            )}

            {/* Phone & Email */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {t('Teléfono / WhatsApp', 'Phone / WhatsApp')}
                </label>
                <input
                  type="tel"
                  required
                  placeholder="+57 300 000 0000"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className={`w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 ${config.ringClass}`}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {t('Correo electrónico (Opcional)', 'Email (Optional)')}
                </label>
                <input
                  type="email"
                  placeholder="correo@ejemplo.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className={`w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 ${config.ringClass}`}
                />
              </div>
            </div>

            {/* Shared Location Fields across ALL 5 forms (matching Grupo de Damas) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {t('Sector o sede cercana', 'Nearest sector or group')}
                </label>
                <select
                  value={locationSector}
                  onChange={(e) => setLocationSector(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[#306692]"
                >
                  {SECTOR_OPTIONS[groupId].map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {lang === 'es' ? opt.labelEs : opt.labelEn}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {locationSector === 'Otro sector de Bogotá'
                    ? t('¿En qué barrio o sector vives?', 'What neighborhood or area?')
                    : t('Barrio / Ubicación (Opcional)', 'Neighborhood / Location (Optional)')}
                </label>
                <input
                  type="text"
                  required={locationSector === 'Otro sector de Bogotá'}
                  placeholder={t('Ej. Modelia, Hayuelos, Salitre...', 'E.g. Modelia, Salitre, Fontibón...')}
                  value={neighborhood}
                  onChange={(e) => setNeighborhood(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#306692]"
                />
              </div>
            </div>

            {/* Specific Fields for JÓVENES */}
            {groupId === 'jovenes' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {t('Rango de edad', 'Age group')}
                  </label>
                  <select
                    value={youthAgeRange}
                    onChange={(e) => setYouthAgeRange(e.target.value)}
                    className={`w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 ${config.ringClass}`}
                  >
                    <option value="Prejuveniles (12 a 15 años)">
                      {t('Prejuveniles (12 a 15 años)', 'Teens (Ages 12–15)')}
                    </option>
                    <option value="Jóvenes (16 a 26 años)">
                      {t('Jóvenes (16 a 26 años)', 'Youth (Ages 16–26)')}
                    </option>
                    <option value="Adultos Jóvenes (26 a 36 años)">
                      {t('Adultos Jóvenes (26 a 36 años)', 'Young Adults (Ages 26–36)')}
                    </option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {t('Modalidad preferida', 'Preferred modality')}
                  </label>
                  <select
                    value={modality}
                    onChange={(e) => setModality(e.target.value)}
                    className={`w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 ${config.ringClass}`}
                  >
                    <option value="Presencial">{t('Presencial', 'In-Person')}</option>
                    <option value="Virtual">{t('Virtual', 'Online')}</option>
                    <option value="Ambas">{t('Ambas', 'Both')}</option>
                  </select>
                </div>
              </div>
            )}

            {/* Specific Fields for PAREJAS */}
            {groupId === 'parejas' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {t('Estado / Etapa', 'Relationship stage')}
                  </label>
                  <select
                    value={coupleStage}
                    onChange={(e) => setCoupleStage(e.target.value)}
                    className={`w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 ${config.ringClass}`}
                  >
                    <option value="Matrimonio">{t('Matrimonio', 'Married')}</option>
                    <option value="Comprometidos">{t('Comprometidos', 'Engaged')}</option>
                    <option value="Noviazgo con propósito">
                      {t('Noviazgo con propósito', 'Dating with purpose')}
                    </option>
                    <option value="Unión libre">{t('Pareja / Hogar', 'Couple / Household')}</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {t('Tiempo juntos (Opcional)', 'Years together (Optional)')}
                  </label>
                  <input
                    type="text"
                    placeholder={t('Ej. 5 años', 'E.g. 5 years')}
                    value={yearsTogether}
                    onChange={(e) => setYearsTogether(e.target.value)}
                    className={`w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 ${config.ringClass}`}
                  />
                </div>
              </div>
            )}

            {/* Specific Fields for DAMAS */}
            {groupId === 'mujeres' && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {t('¿Qué buscas fortalecer?', 'Main focus')}
                </label>
                <select
                  value={womenFocus}
                  onChange={(e) => setWomenFocus(e.target.value)}
                  className={`w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 ${config.ringClass}`}
                >
                  <option value="Crecimiento espiritual y Palabra">
                    {t('Crecimiento espiritual y Palabra', 'Spiritual growth & the Word')}
                  </option>
                  <option value="Oración e intercesión">
                    {t('Oración e intercesión', 'Prayer & intercession')}
                  </option>
                  <option value="Comunidad y compañerismo">
                    {t('Comunidad y compañerismo', 'Community & fellowship')}
                  </option>
                  <option value="Apoyo familiar">
                    {t('Apoyo familiar', 'Family support')}
                  </option>
                </select>
              </div>
            )}

            {/* Specific Fields for HOMBRES */}
            {groupId === 'hombres' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {t('Etapa actual', 'Current stage')}
                  </label>
                  <select
                    value={menRole}
                    onChange={(e) => setMenRole(e.target.value)}
                    className={`w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 ${config.ringClass}`}
                  >
                    <option value="Esposo / Padre de familia">
                      {t('Esposo / Padre de familia', 'Husband / Father')}
                    </option>
                    <option value="Joven adulto / Soltero">
                      {t('Joven adulto / Soltero', 'Young adult / Single')}
                    </option>
                    <option value="Líder / Servidor">
                      {t('Líder / Servidor', 'Leader / Servant')}
                    </option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {t('Modalidad preferida', 'Preferred modality')}
                  </label>
                  <select
                    value={modality}
                    onChange={(e) => setModality(e.target.value)}
                    className={`w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 ${config.ringClass}`}
                  >
                    <option value="Presencial">{t('Presencial', 'In-Person')}</option>
                    <option value="Virtual (Jueves 7:00 p. m.)">
                      {t('Virtual (Jueves 7:00 p. m.)', 'Online (Thursdays 7:00 PM)')}
                    </option>
                    <option value="Ambas">{t('Ambas', 'Both')}</option>
                  </select>
                </div>
              </div>
            )}

            {/* Specific Fields for HOLY KIDS */}
            {groupId === 'holy-kids' && (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {t('Nombre del niño o niña', 'Child’s name')}
                    </label>
                    <input
                      type="text"
                      required
                      placeholder={t('Ej. Sofía / Mateo', 'E.g. Sophia / Matthew')}
                      value={childName}
                      onChange={(e) => setChildName(e.target.value)}
                      className={`w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 ${config.ringClass}`}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {t('Edad del niño o niña', 'Child’s age')}
                    </label>
                    <select
                      value={childAgeRange}
                      onChange={(e) => setChildAgeRange(e.target.value)}
                      className={`w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 ${config.ringClass}`}
                    >
                      <option value="3 a 5 años">{t('3 a 5 años', 'Ages 3–5')}</option>
                      <option value="6 a 8 años">{t('6 a 8 años', 'Ages 6–8')}</option>
                      <option value="9 a 12 años">{t('9 a 12 años', 'Ages 9–12')}</option>
                      <option value="Varios niños">
                        {t('Varios niños', 'Multiple children')}
                      </option>
                    </select>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {t('Alergias o cuidados especiales (Opcional)', 'Allergies or special care notes (Optional)')}
                  </label>
                  <input
                    type="text"
                    placeholder={t('Ej. Ninguna, o detalle importante para los maestros', 'E.g. None, or important info for teachers')}
                    value={childAllergies}
                    onChange={(e) => setChildAllergies(e.target.value)}
                    className={`w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 ${config.ringClass}`}
                  />
                </div>
              </>
            )}

            {/* Shared Comments / Prayer Note */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {t('Mensaje, inquietud o motivo de oración (Opcional)', 'Message, question, or prayer note (Optional)')}
              </label>
              <textarea
                rows={3}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder={t(
                  'Cuéntanos cómo podemos acompañarte o qué te gustaría saber del grupo...',
                  'Let us know how we can walk with you or what you would like to know...'
                )}
                className={`w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 ${config.ringClass}`}
              />
            </div>

            {/* Canal de envío directo: WhatsApp o Correo consolidacion.eels@gmail.com */}
            <div className="space-y-2 pt-1">
              <span className="block text-xs font-semibold text-slate-700">
                {t('¿Por dónde deseas enviar tu formulario?', 'How would you like to send your form?')}
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setDeliveryMethod('whatsapp')}
                  className={`flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                    deliveryMethod === 'whatsapp'
                      ? 'bg-[#f0f6fd] border-[#306692] text-[#306692]'
                      : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{t('WhatsApp (+57 305 4351398)', 'WhatsApp (+57 305 4351398)')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDeliveryMethod('email')}
                  className={`flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                    deliveryMethod === 'email'
                      ? 'bg-[#f0f6fd] border-[#306692] text-[#306692]'
                      : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <Mail className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{CONSOLIDATION_EMAIL}</span>
                </button>
              </div>
            </div>

            <button
              type="submit"
              className="w-full py-3 px-4 bg-[#306692] hover:bg-[#245075] text-white font-semibold text-xs sm:text-sm rounded-xl shadow-sm transition-colors flex items-center justify-center gap-2 cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              <span>
                {deliveryMethod === 'email'
                  ? t(`Enviar formulario a ${CONSOLIDATION_EMAIL}`, `Send form to ${CONSOLIDATION_EMAIL}`)
                  : t('Enviar formulario por WhatsApp', 'Send form via WhatsApp')}
              </span>
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
