import React, { useState } from 'react';
import { PageId } from '../types';
import {
  CHURCH_INFO,
  HOME_SECTION_DATA,
  PROPHETIC_WORD_5787,
} from '../data/churchData';
import { useLanguage } from '../context/LanguageContext';
import { motion, useMotionValue, useSpring } from 'motion/react';
import {
  MapPin,
  Radio,
  Clock,
  MessageCircle,
  Sparkles,
  Video,
  Copy,
  Check,
  ExternalLink,
} from 'lucide-react';

interface InteractiveParallaxCardProps {
  imageSrc: string;
  imageAlt: string;
  overlayClassName?: string;
  containerClassName?: string;
  stickyBackground?: boolean;
  children: React.ReactNode;
}

const InteractiveParallaxCard: React.FC<InteractiveParallaxCardProps> = ({
  imageSrc,
  imageAlt,
  overlayClassName = 'bg-gradient-to-r from-[#1c3e5b]/90 via-[#306692]/75 to-[#306692]/55',
  containerClassName = '',
  stickyBackground = false,
  children,
}) => {
  const rawX = useMotionValue(0);
  const rawY = useMotionValue(0);
  const rawScale = useMotionValue(1.02);

  const springConfig = { stiffness: 130, damping: 20, mass: 0.45 };
  const x = useSpring(rawX, springConfig);
  const y = useSpring(rawY, springConfig);
  const scale = useSpring(rawScale, springConfig);

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const normX = (e.clientX - rect.left) / rect.width - 0.5;
    const normY = (e.clientY - rect.top) / rect.height - 0.5;
    rawX.set(-normX * 28);
    rawY.set(-normY * 22);
    rawScale.set(1.06);
  };

  const handleMouseLeave = () => {
    rawX.set(0);
    rawY.set(0);
    rawScale.set(1.02);
  };

  return (
    <div
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      className={`relative ${stickyBackground ? 'overflow-clip' : 'overflow-hidden'} ${containerClassName}`}
    >
      {stickyBackground ? (
        <div className="absolute inset-0 pointer-events-none select-none">
          <div className="sticky top-0 h-screen w-full overflow-hidden">
            <motion.img
              src={imageSrc}
              alt={imageAlt}
              referrerPolicy="no-referrer"
              style={{ x, y, scale }}
              className="w-full h-full object-cover object-center will-change-transform"
            />
            <div className={`absolute inset-0 ${overlayClassName}`} />
          </div>
        </div>
      ) : (
        <>
          <motion.img
            src={imageSrc}
            alt={imageAlt}
            referrerPolicy="no-referrer"
            style={{ x, y, scale }}
            className="absolute inset-0 w-full h-full object-cover object-center pointer-events-none select-none will-change-transform"
          />
          <div className={`absolute inset-0 pointer-events-none ${overlayClassName}`} />
        </>
      )}
      <div className="relative z-10">{children}</div>
    </div>
  );
};

interface HomePageProps {
  onNavigate: (page: PageId) => void;
  onOpenPrayerModal: () => void;
}

export const HomePage: React.FC<HomePageProps> = ({
  onNavigate,
  onOpenPrayerModal,
}) => {
  const { lang, t } = useLanguage();
  const [copiedMeet, setCopiedMeet] = useState(false);

  const handleCopyMeet = () => {
    navigator.clipboard.writeText(CHURCH_INFO.googleMeetMorningPrayer);
    setCopiedMeet(true);
    setTimeout(() => setCopiedMeet(false), 2000);
  };

  return (
    <div className="bg-white">
      {/* 1. HERO SECTION FULL-BLEED (IMAGEN DE FONDO OCUPA TODO EL ESPACIO COMO NUESTRA MISIÓN) */}
      <section className="w-full">
        <InteractiveParallaxCard
          imageSrc={HOME_SECTION_DATA.heroBackgroundImage}
          imageAlt={
            lang === 'es'
              ? HOME_SECTION_DATA.heroBackgroundAltEs
              : HOME_SECTION_DATA.heroBackgroundAltEn
          }
          overlayClassName="bg-gradient-to-r from-slate-950/60 via-[#1a3a56]/40 to-slate-950/20"
          containerClassName="w-full bg-[#306692]"
        >
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 sm:py-20 lg:py-28">
            <div className="space-y-6 max-w-4xl">
              <div className="space-y-2.5">
                <h1 className="text-3xl sm:text-5xl lg:text-6xl font-bold font-display tracking-tight text-white leading-[1.12] text-balance drop-shadow-[0_2px_10px_rgba(0,0,0,0.6)]">
                  {lang === 'es'
                    ? HOME_SECTION_DATA.titleStartEs
                    : HOME_SECTION_DATA.titleStartEn}
                  <span className="text-[#f0f6fd] underline decoration-[#eb1339]/80 decoration-4 underline-offset-8">
                    {lang === 'es'
                      ? HOME_SECTION_DATA.titleHighlightEs
                      : HOME_SECTION_DATA.titleHighlightEn}
                  </span>
                  {lang === 'es'
                    ? HOME_SECTION_DATA.titleEndEs
                    : HOME_SECTION_DATA.titleEndEn}
                </h1>

                <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-widest text-[#f0f6fd]">
                  <Sparkles className="w-3.5 h-3.5 text-[#f0f6fd]" />
                  <span>
                    {lang === 'es'
                      ? HOME_SECTION_DATA.eyebrowEs
                      : HOME_SECTION_DATA.eyebrowEn}
                  </span>
                </div>
              </div>

              <p className="text-sm sm:text-lg text-white leading-relaxed max-w-3xl drop-shadow-[0_1px_6px_rgba(0,0,0,0.65)]">
                {lang === 'es'
                  ? HOME_SECTION_DATA.introEs
                  : HOME_SECTION_DATA.introEn}
              </p>

              {/* Quick action buttons */}
              <div className="flex flex-wrap items-center gap-3 pt-1">
                <a
                  href={`https://wa.me/${CHURCH_INFO.phoneClean}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-6 py-3.5 bg-[#eb1339] hover:bg-[#c90f30] text-white rounded-xl text-sm font-semibold transition-all shadow-lg flex items-center gap-2"
                >
                  <MessageCircle className="w-4 h-4" />
                  <span>{t('Conéctate con nosotros', 'Connect with us')}</span>
                </a>

                <button
                  type="button"
                  onClick={() => onNavigate('en-vivo')}
                  className="px-5 py-3.5 bg-white hover:bg-[#f0f6fd] text-[#306692] rounded-xl text-sm font-semibold transition-all shadow-md flex items-center gap-2 cursor-pointer"
                >
                  <Radio className="w-4 h-4 text-[#eb1339]" />
                  <span>{t('En Vivo', 'Live')}</span>
                </button>

                <button
                  type="button"
                  onClick={onOpenPrayerModal}
                  className="px-5 py-3.5 bg-white/15 hover:bg-white/25 backdrop-blur-md text-white border border-white/30 rounded-xl text-sm font-semibold transition-all cursor-pointer"
                >
                  {t('Pedir Oración', 'Request Prayer')}
                </button>
              </div>

              {/* 3 Quick operational cards */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-4 border-t border-white/25">
                <div className="flex items-start gap-3 p-3.5 rounded-xl bg-slate-950/40 border border-white/25">
                  <Clock className="w-4 h-4 text-[#f0f6fd] shrink-0 mt-0.5" />
                  <div>
                    <span className="text-xs font-bold text-white block">
                      {t('Domingos 10:30 a. m.', 'Sundays 10:30 a. m.')}
                    </span>
                    <span className="text-[11px] text-[#f0f6fd]/90">
                      {t('Reunión General familiar', 'Family General Service')}
                    </span>
                  </div>
                </div>

                <div className="flex items-start gap-3 p-3.5 rounded-xl bg-slate-950/40 border border-white/25">
                  <MapPin className="w-4 h-4 text-[#f0f6fd] shrink-0 mt-0.5" />
                  <div>
                    <span className="text-xs font-bold text-white block">Av. Calle 24 #72b–30</span>
                    <span className="text-[11px] text-[#f0f6fd]/90">Bogotá, Colombia</span>
                  </div>
                </div>

                <div className="flex items-start gap-3 p-3.5 rounded-xl bg-slate-950/40 border border-white/25">
                  <Radio className="w-4 h-4 text-[#f0f6fd] shrink-0 mt-0.5" />
                  <div>
                    <span className="text-xs font-bold text-white block">
                      {t('Presencial y En Vivo', 'In-Person & Live')}
                    </span>
                    <span className="text-[11px] text-[#f0f6fd]/90">YouTube y TikTok</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </InteractiveParallaxCard>
      </section>

      {/* 2. NUESTRA MISIÓN (ANCHO COMPLETO EN TONO CLARO DE LA PALETA #f0f6fd) */}
      <section className="relative bg-[#f0f6fd] text-slate-800 py-16 lg:py-20 border-y border-[#306692]/15">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 text-center space-y-6">
          <div className="space-y-1.5">
            <h2 className="text-3xl sm:text-4xl font-bold font-display tracking-tight text-[#306692]">
              {t('NUESTRA MISIÓN', 'OUR MISSION')}
            </h2>
            <div className="inline-flex items-center gap-2 text-[#eb1339] text-xs font-bold uppercase tracking-widest">
              <Sparkles className="w-3.5 h-3.5" />
              <span>{t('Propósito de Casa', 'Our House Purpose')}</span>
            </div>
          </div>

          <div className="space-y-4 text-slate-700 text-base sm:text-lg leading-relaxed">
            <p>
              {t(
                'Nuestra misión es encontrar y llevar a las personas a un encuentro íntimo y reconciliación genuina con el Padre y consigo mismos. Esto lo haremos a través del discipulado y formación, mediante el cual conduciremos al nuevo hijo e hija a la estatura del Señor Jesucristo, en carácter, verdad y amor.',
                'Our mission is to find and lead people into an intimate encounter and genuine reconciliation with the Father and with themselves. We do this through discipleship and training, guiding each new son and daughter to the stature of the Lord Jesus Christ in character, truth, and love.'
              )}
            </p>
            <p>
              {t(
                'Nuestra meta es ayudarte a ser más como Jesucristo, viviendo con autenticidad, verdad y amor en tu vida diaria. Nos apasiona compartir la maravillosa presencia del Espíritu Santo e infundir una gran pasión por ella a través de una adoración profunda y sincera.',
                'Our goal is to help you become more like Jesus Christ, living with authenticity, truth, and love in your daily life. We are passionate about sharing the wonderful presence of the Holy Spirit and inspiring a deep passion for Him through sincere and heartfelt worship.'
              )}
            </p>
            <p className="font-semibold text-[#1d405d]">
              {t(
                'En nuestra comunidad, nos centramos en la Biblia, en Jesucristo y en cumplir la Gran Comisión a través de misiones significativas para expandir el Reino de Dios. ¡Únete a nosotros en esta travesía espiritual llena de amor y propósito!',
                'In our community, we focus on the Bible, on Jesus Christ, and on fulfilling the Great Commission through meaningful missions to expand the Kingdom of God. Join us on this spiritual journey full of love and purpose!'
              )}
            </p>
          </div>
        </div>
      </section>

      {/* 3. NUESTRA VISIÓN (FONDO BLANCO #ffffff) */}
      <section className="bg-white py-16 lg:py-20">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 text-center space-y-4">
          <div className="space-y-1.5">
            <h2 className="text-3xl sm:text-4xl font-bold font-display text-[#306692] tracking-tight">
              {t('NUESTRA VISIÓN', 'OUR VISION')}
            </h2>
            <span className="text-xs font-bold text-[#eb1339] uppercase tracking-widest block">
              {t('Hacia donde vamos', 'Where We Are Going')}
            </span>
          </div>
          <p className="text-slate-700 text-base sm:text-lg leading-relaxed">
            {t(
              'Soñamos con expandirnos y conquistar nuestra ciudad, nación y el mundo para Cristo, llevando el avivamiento del Espíritu Santo a través de la adoración sincera, el crecimiento en la Palabra y el uso de los dones espirituales. Visualizamos una comunidad comprometida en formar y equipar al cuerpo de Cristo, avanzando en el propósito eterno de Dios. Nuestro anhelo es cumplir la Gran Comisión, haciendo discípulos en todas las naciones, bautizándolos y enseñándoles a vivir conforme a los principios del Reino de Dios, transformando vidas y generaciones para Su gloria.',
              'We dream of expanding and winning our city, nation, and the world for Christ, bringing the revival of the Holy Spirit through sincere worship, growth in the Word, and the use of spiritual gifts. We envision a community committed to training and equipping the body of Christ, advancing in God’s eternal purpose. Our longing is to fulfill the Great Commission, making disciples in all nations, baptizing them, and teaching them to live according to the principles of the Kingdom of God, transforming lives and generations for His glory.'
            )}
          </p>
        </div>
      </section>

      {/* 4. PALABRA PROFÉTICA 5786 -> 5787 FULL-BLEED Y UNIFICADA CON DECLARACIÓN FINAL */}
      <section className="w-full">
        <InteractiveParallaxCard
          imageSrc={HOME_SECTION_DATA.propheticBackgroundImage}
          imageAlt={
            lang === 'es'
              ? HOME_SECTION_DATA.propheticBackgroundAltEs
              : HOME_SECTION_DATA.propheticBackgroundAltEn
          }
          overlayClassName="bg-gradient-to-b from-slate-950/45 via-[#1a3954]/30 to-slate-950/50"
          containerClassName="w-full bg-[#306692] text-white"
          stickyBackground
        >
          <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-14 sm:py-20 space-y-10">
            {/* Header (Title first, subtitle below) */}
            <div className="text-center max-w-3xl mx-auto space-y-2.5 border-b border-white/25 pb-8">
              <h2 className="text-3xl sm:text-5xl font-extrabold font-display text-white tracking-tight text-balance drop-shadow-[0_2px_10px_rgba(0,0,0,0.75)]">
                {lang === 'es'
                  ? PROPHETIC_WORD_5787.titleEs
                  : PROPHETIC_WORD_5787.titleEn}
              </h2>
              <p className="text-base sm:text-xl font-bold font-display text-white tracking-wide drop-shadow-[0_2px_6px_rgba(0,0,0,0.75)]">
                {lang === 'es'
                  ? PROPHETIC_WORD_5787.subtitleEs
                  : PROPHETIC_WORD_5787.subtitleEn}
              </p>
              <span className="text-xs font-bold text-[#f0f6fd] uppercase tracking-widest block pt-1 drop-shadow-[0_1px_4px_rgba(0,0,0,0.8)]">
                {lang === 'es'
                  ? PROPHETIC_WORD_5787.eyebrowEs
                  : PROPHETIC_WORD_5787.eyebrowEn}
              </span>
            </div>

            {/* Prophetic Cards Stack (All uniform full-width transparent rectangles over sharp background) */}
            <div className="max-w-4xl mx-auto space-y-5">
              {/* Opening Declaration */}
              <div className="w-full rounded-2xl bg-slate-950/40 border border-white/25 p-6 sm:p-8 space-y-3 text-sm sm:text-base text-white leading-relaxed drop-shadow-[0_1px_3px_rgba(0,0,0,0.65)]">
                {(lang === 'es'
                  ? PROPHETIC_WORD_5787.openingEs
                  : PROPHETIC_WORD_5787.openingEn
                ).map((line, idx) => (
                  <p
                    key={idx}
                    className={idx === 2 ? 'font-bold text-white text-base sm:text-lg' : ''}
                  >
                    {line}
                  </p>
                ))}
              </div>

              {/* 9 Fruit Prophetic Declarations */}
              {PROPHETIC_WORD_5787.fruitSections.map((item) => (
                <div
                  key={item.titleEs}
                  className="w-full rounded-2xl bg-slate-950/40 border border-white/25 p-6 sm:p-8 space-y-3"
                >
                  <h3 className="text-lg sm:text-xl font-extrabold font-display text-white tracking-wide border-b border-white/25 pb-2 drop-shadow-[0_1px_4px_rgba(0,0,0,0.75)]">
                    {lang === 'es' ? item.titleEs : item.titleEn}
                  </h3>
                  <div className="space-y-2.5 text-sm sm:text-base text-white leading-relaxed drop-shadow-[0_1px_3px_rgba(0,0,0,0.65)]">
                    {(lang === 'es' ? item.linesEs : item.linesEn).map((line, i) => (
                      <p key={i}>{line}</p>
                    ))}
                  </div>
                </div>
              ))}

              {/* Y VEO ALGO MÁS */}
              <div className="w-full rounded-2xl bg-slate-950/40 border border-white/25 p-6 sm:p-8 space-y-3">
                <h3 className="text-xl sm:text-2xl font-extrabold font-display text-white tracking-wide border-b border-white/25 pb-2 drop-shadow-[0_1px_4px_rgba(0,0,0,0.75)]">
                  {lang === 'es'
                    ? PROPHETIC_WORD_5787.andISeeMore.titleEs
                    : PROPHETIC_WORD_5787.andISeeMore.titleEn}
                </h3>
                <div className="space-y-2.5 text-sm sm:text-base text-white leading-relaxed drop-shadow-[0_1px_3px_rgba(0,0,0,0.65)]">
                  {(lang === 'es'
                    ? PROPHETIC_WORD_5787.andISeeMore.linesEs
                    : PROPHETIC_WORD_5787.andISeeMore.linesEn
                  ).map((line, i) => (
                    <p key={i}>{line}</p>
                  ))}
                </div>
              </div>

              {/* DECLARACIÓN FINAL (UNIFICADA DENTRO DE LA MISMA PALABRA PROFÉTICA) */}
              <div className="w-full rounded-2xl bg-[#1a3954]/50 border border-white/35 p-6 sm:p-8 space-y-4 shadow-xl">
                <h3 className="text-xl sm:text-2xl font-extrabold font-display text-white tracking-wide border-b border-white/25 pb-2 drop-shadow-[0_1px_4px_rgba(0,0,0,0.75)]">
                  {lang === 'es'
                    ? PROPHETIC_WORD_5787.finalDeclaration.titleEs
                    : PROPHETIC_WORD_5787.finalDeclaration.titleEn}
                </h3>
                <div className="space-y-2.5 text-sm sm:text-base text-white leading-relaxed drop-shadow-[0_1px_3px_rgba(0,0,0,0.65)]">
                  {(lang === 'es'
                    ? PROPHETIC_WORD_5787.finalDeclaration.linesEs
                    : PROPHETIC_WORD_5787.finalDeclaration.linesEn
                  ).map((line, i) => (
                    <p key={i}>{line}</p>
                  ))}
                </div>

                <div className="pt-4 border-t border-white/25 space-y-3 text-center drop-shadow-[0_1px_4px_rgba(0,0,0,0.75)]">
                  <p className="text-sm sm:text-base font-bold font-display text-white">
                    {lang === 'es'
                      ? PROPHETIC_WORD_5787.finalDeclaration.closingBannerEs
                      : PROPHETIC_WORD_5787.finalDeclaration.closingBannerEn}
                  </p>
                  <p className="text-sm sm:text-base text-white">
                    {lang === 'es'
                      ? PROPHETIC_WORD_5787.finalDeclaration.closingShoutEs
                      : PROPHETIC_WORD_5787.finalDeclaration.closingShoutEn}
                  </p>
                  <p className="text-lg sm:text-2xl font-black font-display text-white tracking-tight pt-1">
                    {lang === 'es'
                      ? PROPHETIC_WORD_5787.finalDeclaration.closingStampEs
                      : PROPHETIC_WORD_5787.finalDeclaration.closingStampEn}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </InteractiveParallaxCard>
      </section>

      {/* 5. SALA VIRTUAL DE ORACIÓN MATUTINA (MOVIDA DESDE EN VIVO AL FINAL DE NOSOTROS) */}
      <section className="bg-white py-16 lg:py-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="p-8 sm:p-12 rounded-3xl bg-[#f0f6fd] text-slate-900 border border-[#306692]/20 shadow-sm">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
              <div className="lg:col-span-8 space-y-4">
                <div className="space-y-1.5">
                  <h2 className="text-2xl sm:text-4xl font-bold font-display text-[#306692]">
                    {t('Oración de la Mañana', 'Morning Prayer')}
                  </h2>
                  <p className="text-lg sm:text-xl font-semibold font-display text-[#eb1339]">
                    {t(
                      'Comienza el día entrando en el Lugar Santísimo',
                      'Start Your Day Entering the Most Holy Place'
                    )}
                  </p>
                </div>

                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white text-[#306692] text-xs font-semibold border border-[#306692]/20">
                  <Clock className="w-3.5 h-3.5" />
                  <span>{t('Martes a Viernes · 7:00 a. m.', 'Tuesday to Friday · 7:00 AM')}</span>
                </div>

                <p className="text-slate-700 text-sm sm:text-base leading-relaxed max-w-2xl">
                  {t(
                    'Un espacio virtual íntimo para consagrar las primeras horas del día, entregando en las manos del Padre nuestros hogares, empleos, estudios y proyectos. No salgas a la batalla sin la armadura de la oración.',
                    'An intimate virtual space to consecrate the first hours of your day, placing our homes, jobs, studies, and projects in the Father’s hands.'
                  )}
                </p>

                <div className="flex flex-wrap items-center gap-3 pt-2">
                  <a
                    href={CHURCH_INFO.googleMeetMorningPrayer}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-6 py-3 bg-[#306692] hover:bg-[#245075] text-white font-bold text-xs rounded-xl transition-colors shadow-sm flex items-center gap-2"
                  >
                    <Video className="w-4 h-4" />
                    <span>{t('Unirme ahora en Google Meet', 'Join now on Google Meet')}</span>
                    <ExternalLink className="w-3.5 h-3.5 opacity-85" />
                  </a>

                  <button
                    type="button"
                    onClick={handleCopyMeet}
                    className="px-4 py-3 bg-white hover:bg-slate-50 text-[#306692] border border-[#306692]/25 font-semibold text-xs rounded-xl transition-colors flex items-center gap-1.5 cursor-pointer"
                  >
                    {copiedMeet ? (
                      <>
                        <Check className="w-4 h-4 text-emerald-600" />
                        <span>{t('Enlace copiado al portapapeles', 'Link copied to clipboard')}</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-4 h-4" />
                        <span>{t('Copiar enlace de Google Meet', 'Copy Google Meet link')}</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              <div className="lg:col-span-4 bg-white p-6 rounded-2xl border border-[#306692]/20 space-y-3 shadow-sm">
                <span className="text-xs font-mono text-[#306692] block font-bold">
                  {t('ENLACE DIRECTO MEET:', 'DIRECT MEET LINK:')}
                </span>
                <p className="font-mono text-xs text-slate-800 bg-[#f0f6fd] p-3 rounded-lg border border-[#306692]/15 break-all select-all">
                  {CHURCH_INFO.googleMeetMorningPrayer}
                </p>
                <p className="text-[11px] text-slate-600">
                  {t(
                    'Puedes unirte desde el computador, tablet o celular sin necesidad de descargar aplicaciones complejas.',
                    'You can join from any computer, tablet, or smartphone without complex downloads.'
                  )}
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
