import React, { useState, useRef } from 'react';
import { PageId } from '../types';
import { CHURCH_INFO, INFO_SECTION_DATA } from '../data/churchData';
import { useLanguage } from '../context/LanguageContext';
import { motion, useScroll, useTransform, useSpring } from 'motion/react';
import { SocialOrb3D, SocialPlatformId } from '../components/common/SocialOrb3D';
import { ChurchActivityCalendar } from '../components/common/ChurchActivityCalendar';
import {
  MapPin,
  ExternalLink,
  Navigation,
  ChevronLeft,
  ChevronRight,
  BookOpen,
  MessageCircle,
  Sparkles,
  Clock,
  Compass,
  HeartHandshake,
} from 'lucide-react';

interface EventsInfoPageProps {
  onNavigate: (page: PageId) => void;
  onOpenPrayerModal: () => void;
}

interface ActivitySquareCardProps {
  title: string;
  subtitle: string;
  address?: string;
  schedule: string;
  alignLeft: boolean;
  meetLink?: string;
  joinMeetLabel: string;
}

// Aesthetic scroll-reactive activity row where the schedule square smoothly enlarges on scroll
const ActivitySquareCard: React.FC<ActivitySquareCardProps> = ({
  title,
  subtitle,
  address,
  schedule,
  alignLeft,
  meetLink,
  joinMeetLabel,
}) => {
  const cardRef = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({
    target: cardRef,
    offset: ['start 95%', 'center center', 'end 5%'],
  });

  const rawScale = useTransform(scrollYProgress, [0, 0.5, 1], [0.92, 1.05, 0.94]);
  const smoothScale = useSpring(rawScale, { stiffness: 160, damping: 24, mass: 0.5 });

  return (
    <div
      ref={cardRef}
      className="grid grid-cols-12 gap-3 sm:gap-6 items-center p-4 sm:p-8 rounded-2xl sm:rounded-3xl bg-white border border-[#306692]/20 shadow-sm"
    >
      {/* Text Block */}
      <div
        className={`col-span-6 space-y-1.5 sm:space-y-2 ${
          alignLeft ? 'order-1' : 'order-2'
        }`}
      >
        <h3 className="text-base sm:text-3xl font-bold font-display text-slate-900 tracking-tight leading-tight">
          {title}
        </h3>
        <p className="text-[11px] sm:text-sm font-medium text-slate-600 leading-snug">{subtitle}</p>
        {address && (
          <div className="pt-0.5 sm:pt-1">
            <a
              href={CHURCH_INFO.googleMapsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 sm:gap-1.5 text-[10px] sm:text-xs font-semibold text-[#eb1339] hover:text-[#c90f30] leading-tight"
            >
              <MapPin className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
              <span>{address}</span>
            </a>
          </div>
        )}
        {meetLink && (
          <div className="pt-1 sm:pt-2">
            <a
              href={meetLink}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 sm:gap-1.5 text-[10px] sm:text-xs font-bold text-[#eb1339] hover:text-[#c90f30]"
            >
              <span>{joinMeetLabel}</span>
              <ExternalLink className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
            </a>
          </div>
        )}
      </div>

      {/* Scroll-Reactive Enlarging Square Card */}
      <div
        className={`col-span-6 flex justify-center ${
          alignLeft ? 'order-2' : 'order-1'
        }`}
      >
        <motion.div
          style={{ scale: smoothScale }}
          whileHover={{ scale: 1.08 }}
          transition={{ duration: 0.2 }}
          className="w-full max-w-md px-2.5 py-4 sm:px-6 sm:py-7 rounded-xl sm:rounded-2xl bg-[#f6be14] text-slate-950 shadow-lg border border-[#e0ab0b] flex items-center justify-center gap-1.5 sm:gap-3 text-center"
        >
          <Clock className="w-4 h-4 sm:w-5 sm:h-5 shrink-0 text-slate-900" />
          <span className="text-xs sm:text-xl font-extrabold font-display tracking-tight leading-tight">
            {schedule}
          </span>
        </motion.div>
      </div>
    </div>
  );
};

export const EventsInfoPage: React.FC<EventsInfoPageProps> = ({
  onNavigate,
}) => {
  const { lang, t } = useLanguage();
  const [heroSlide, setHeroSlide] = useState<0 | 1 | 2>(0);
  const [isHeroHovered, setIsHeroHovered] = useState(false);

  React.useEffect(() => {
    if (isHeroHovered) return;
    const timer = setInterval(() => {
      setHeroSlide((prev) => ((prev + 1) % 3) as 0 | 1 | 2);
    }, 6500);
    return () => clearInterval(timer);
  }, [isHeroHovered]);

  // Scroll-driven rotation for the social spheres (smoothly spins clockwise scrolling down, counter-clockwise scrolling up)
  const { scrollY } = useScroll();
  const rawRotateClockwise = useTransform(scrollY, (value) => value * 0.65);
  const rawRotateCounter = useTransform(scrollY, (value) => -value * 0.55);
  const sphereRotateClockwise = useSpring(rawRotateClockwise, {
    stiffness: 110,
    damping: 18,
    mass: 0.35,
  });
  const sphereRotateCounter = useSpring(rawRotateCounter, {
    stiffness: 110,
    damping: 18,
    mass: 0.35,
  });

  const socialSpheres: Array<{
    platform: SocialPlatformId;
    name: string;
    href: string;
    rotate: typeof sphereRotateClockwise;
  }> = [
    {
      platform: 'instagram',
      name: 'Instagram',
      href: CHURCH_INFO.social.instagram,
      rotate: sphereRotateClockwise,
    },
    {
      platform: 'tiktok',
      name: 'TikTok',
      href: CHURCH_INFO.social.tiktok,
      rotate: sphereRotateCounter,
    },
    {
      platform: 'facebook',
      name: 'Facebook',
      href: CHURCH_INFO.social.facebook,
      rotate: sphereRotateClockwise,
    },
    {
      platform: 'youtube',
      name: 'YouTube',
      href: CHURCH_INFO.social.youtube,
      rotate: sphereRotateCounter,
    },
    {
      platform: 'x',
      name: 'X',
      href: CHURCH_INFO.social.x,
      rotate: sphereRotateClockwise,
    },
    {
      platform: 'whatsapp',
      name: 'WhatsApp',
      href: CHURCH_INFO.social.whatsapp,
      rotate: sphereRotateCounter,
    },
  ];

  const {
    heroBanners,
    pastorBio,
    bookShowcase,
    seriesReflection,
    activities,
  } = INFO_SECTION_DATA;

  const handlePrevSlide = () => {
    setHeroSlide((prev) => ((prev - 1 + 3) % 3) as 0 | 1 | 2);
  };

  const handleNextSlide = () => {
    setHeroSlide((prev) => ((prev + 1) % 3) as 0 | 1 | 2);
  };

  return (
    <div className="space-y-16 lg:space-y-24 pb-20">
      {/* 1. INDEPENDENT PAGE HERO + 3-SLIDE EDITABLE BACKGROUND SLIDER */}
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
            <span className="text-[#eb1339] font-semibold">Info</span>
          </nav>

          {/* Calendario de Actividades alimentado desde Google Calendar arriba del slider Salvavidas */}
          <ChurchActivityCalendar />

          {/* 3-Slide Showcase Slider (Independent Background Images + 100% Editable Text Overlaid on Top) */}
          <div
            onMouseEnter={() => setIsHeroHovered(true)}
            onMouseLeave={() => setIsHeroHovered(false)}
            className="relative rounded-3xl bg-slate-950 text-white border border-slate-800 shadow-2xl overflow-hidden"
          >
            {heroSlide === 0 && (
              /* SLIDE 1: LIBRO SALVAVIDAS - FONDO INDEPENDIENTE + TEXTOS EDITABLES ENCIMA */
              <div className="relative w-full min-h-[440px] sm:min-h-[480px] lg:min-h-[520px] flex items-center">
                <img
                  src={heroBanners.slide1Background}
                  alt={lang === 'es' ? heroBanners.slide1AltEs : heroBanners.slide1AltEn}
                  referrerPolicy="no-referrer"
                  className="absolute inset-0 w-full h-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-r from-slate-950/85 via-cyan-950/70 to-slate-950/55" />

                <div className="relative z-10 w-full px-10 sm:px-14 lg:px-16 pt-10 pb-14 grid grid-cols-1 md:grid-cols-12 gap-8 items-center">
                  {/* Independent 3D Book Image */}
                  <div className="md:col-span-4 flex justify-center">
                    <img
                      src={heroBanners.bookCoverImage}
                      alt={lang === 'es' ? bookShowcase.imageAltEs : bookShowcase.imageAltEn}
                      referrerPolicy="no-referrer"
                      className="w-44 sm:w-52 lg:w-64 h-auto object-contain drop-shadow-[0_24px_38px_rgba(0,0,0,0.65)]"
                    />
                  </div>

                  {/* All Editable Headline & CTA Copy Overlaid on Image (Title first, subtitle below) */}
                  <div className="md:col-span-8 text-center md:text-left space-y-4">
                    <div className="space-y-1.5">
                      <h1 className="text-4xl sm:text-6xl font-black font-display tracking-tight text-white drop-shadow-md leading-none">
                        {bookShowcase.title}
                      </h1>
                      <p className="text-xl sm:text-3xl font-bold tracking-wider text-stone-100 drop-shadow">
                        {lang === 'es' ? bookShowcase.subtitleEs : bookShowcase.subtitleEn}
                      </p>
                      <span className="inline-block text-xs sm:text-sm font-semibold tracking-[0.3em] uppercase text-sky-300 pt-1">
                        {lang === 'es' ? bookShowcase.badgeEs : bookShowcase.badgeEn}
                      </span>
                    </div>

                    <p className="text-sm sm:text-lg text-stone-200 max-w-xl mx-auto lg:mx-0">
                      {lang === 'es' ? bookShowcase.descriptionEs : bookShowcase.descriptionEn}
                    </p>

                    <div className="pt-2 flex flex-wrap items-center justify-center lg:justify-start gap-3">
                      <a
                        href={CHURCH_INFO.salvavidasBookUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-6 py-3 bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-xs sm:text-sm rounded-xl transition-all shadow-xl inline-flex items-center gap-2"
                      >
                        <BookOpen className="w-4 h-4" />
                        <span>{lang === 'es' ? bookShowcase.ctaButtonEs : bookShowcase.ctaButtonEn}</span>
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                      <a
                        href={CHURCH_INFO.social.whatsapp}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-5 py-3 bg-slate-900/80 hover:bg-slate-900 text-white border border-white/25 backdrop-blur-sm font-semibold text-xs sm:text-sm rounded-xl transition-colors inline-flex items-center gap-2"
                      >
                        <MessageCircle className="w-4 h-4 text-emerald-400" />
                        <span>WhatsApp</span>
                      </a>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {heroSlide === 1 && (
              /* SLIDE 2: BIOGRAFÍA PASTORAL - FONDO INDEPENDIENTE + TEXTOS EDITABLES ENCIMA */
              <div className="relative w-full min-h-[440px] sm:min-h-[480px] lg:min-h-[520px] flex items-center">
                <img
                  src={heroBanners.slide2Background}
                  alt={lang === 'es' ? heroBanners.slide2AltEs : heroBanners.slide2AltEn}
                  referrerPolicy="no-referrer"
                  className="absolute inset-0 w-full h-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-r from-slate-950/90 via-slate-950/78 to-slate-950/55" />

                <div className="relative z-10 w-full px-11 sm:px-14 lg:px-16 pt-10 pb-14 max-w-4xl space-y-3 sm:space-y-4">
                  <div className="space-y-1">
                    <h2 className="text-2xl sm:text-4xl font-bold font-display text-white drop-shadow">
                      {pastorBio.name}
                    </h2>
                    <div className="inline-flex items-center gap-2 text-xs font-bold text-[#f6be14] uppercase tracking-widest">
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>{lang === 'es' ? pastorBio.eyebrowEs : pastorBio.eyebrowEn}</span>
                    </div>
                  </div>
                  <div className="space-y-2.5 sm:space-y-3 text-xs sm:text-sm text-stone-100 leading-relaxed italic drop-shadow-sm">
                    {(lang === 'es' ? pastorBio.paragraphsEs : pastorBio.paragraphsEn).map(
                      (para, i) => (
                        <p key={i}>{para}</p>
                      )
                    )}
                  </div>
                </div>
              </div>
            )}

            {heroSlide === 2 && (
              /* SLIDE 3: REFLEXIÓN SERIE SALVAVIDAS - FONDO INDEPENDIENTE + TEXTOS EDITABLES ENCIMA */
              <div className="relative w-full min-h-[440px] sm:min-h-[480px] lg:min-h-[520px] flex items-center">
                <img
                  src={heroBanners.slide3Background}
                  alt={lang === 'es' ? heroBanners.slide3AltEs : heroBanners.slide3AltEn}
                  referrerPolicy="no-referrer"
                  className="absolute inset-0 w-full h-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-r from-slate-950/92 via-slate-950/78 to-cyan-950/55" />

                <div className="relative z-10 w-full px-11 sm:px-14 lg:px-16 pt-10 pb-14 grid grid-cols-1 md:grid-cols-12 gap-8 items-center">
                  {/* Left: Editable Reflection Copy + Romanos 8:26 Quote */}
                  <div className="md:col-span-8 space-y-3 text-left">
                    <div className="space-y-1">
                      <h2 className="text-xl sm:text-3xl font-bold font-display text-white drop-shadow">
                        {lang === 'es' ? bookShowcase.title : bookShowcase.title}
                      </h2>
                      <div className="inline-flex items-center gap-2 text-xs font-bold text-sky-300 uppercase tracking-widest">
                        <BookOpen className="w-3.5 h-3.5" />
                        <span>
                          {lang === 'es' ? seriesReflection.eyebrowEs : seriesReflection.eyebrowEn}
                        </span>
                      </div>
                    </div>

                    <div className="space-y-2 text-xs sm:text-sm text-stone-100 leading-relaxed italic drop-shadow-sm">
                      {(lang === 'es'
                        ? seriesReflection.paragraphsEs
                        : seriesReflection.paragraphsEn
                      ).map((para, i) => (
                        <p key={i}>{para}</p>
                      ))}
                    </div>

                    <div className="pt-2 space-y-1">
                      <p className="text-base sm:text-xl font-black font-display text-white drop-shadow">
                        {lang === 'es' ? seriesReflection.quoteEs : seriesReflection.quoteEn}
                      </p>
                      <span className="text-sm sm:text-base font-bold text-[#f6be14] block">
                        {lang === 'es' ? seriesReflection.referenceEs : seriesReflection.referenceEn}
                      </span>
                    </div>

                    <div className="pt-2">
                      <a
                        href={CHURCH_INFO.salvavidasBookUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-5 py-2.5 bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-xs sm:text-sm rounded-xl transition-all shadow-xl inline-flex items-center gap-2"
                      >
                        <BookOpen className="w-4 h-4" />
                        <span>{lang === 'es' ? bookShowcase.ctaButtonEs : bookShowcase.ctaButtonEn}</span>
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    </div>
                  </div>

                  {/* Right: Independent 3D Book Image */}
                  <div className="md:col-span-4 flex justify-center">
                    <img
                      src={heroBanners.bookCoverImage}
                      alt={lang === 'es' ? bookShowcase.imageAltEs : bookShowcase.imageAltEn}
                      referrerPolicy="no-referrer"
                      className="w-44 sm:w-52 lg:w-64 h-auto object-contain drop-shadow-[0_24px_38px_rgba(0,0,0,0.65)]"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* Slider Controls overlaid directly on the image */}
            <button
              type="button"
              onClick={handlePrevSlide}
              aria-label={t('Anterior', 'Previous')}
              className="absolute left-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-slate-950/65 hover:bg-slate-950 text-white flex items-center justify-center border border-white/25 backdrop-blur-sm transition-colors cursor-pointer z-20"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={handleNextSlide}
              aria-label={t('Siguiente', 'Next')}
              className="absolute right-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-slate-950/65 hover:bg-slate-950 text-white flex items-center justify-center border border-white/25 backdrop-blur-sm transition-colors cursor-pointer z-20"
            >
              <ChevronRight className="w-5 h-5" />
            </button>

            <div className="absolute bottom-4 left-1/2 -translate-x-1/2 flex items-center justify-center gap-2 px-3 py-1.5 rounded-full bg-slate-950/55 backdrop-blur-sm border border-white/15 z-20">
              {[0, 1, 2].map((idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setHeroSlide(idx as 0 | 1 | 2)}
                  className={`h-2 rounded-full transition-all cursor-pointer ${
                    heroSlide === idx ? 'w-6 bg-sky-400' : 'w-2 bg-white/50 hover:bg-white/80'
                  }`}
                  aria-label={`Slide ${idx + 1}`}
                />
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* 2. BANNER COMUNIDAD + ESFERAS SOCIALES QUE GIRAN CON EL SCROLL */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
        <div className="rounded-3xl bg-[#f0f6fd] text-[#306692] p-8 sm:p-10 text-center shadow-sm border border-[#306692]/20">
          <h2 className="text-2xl sm:text-4xl font-bold font-display tracking-tight">
            {t(
              '¡No esperes más para hacer parte de nuestra comunidad!',
              'Don’t wait any longer to be part of our community!'
            )}
          </h2>
        </div>

        {/* Scroll-Rotating Social Spheres Card (Text on left, vertical staggered spheres on right across ALL devices) */}
        <div className="rounded-3xl bg-[#f6be14] border border-[#e0ab0b] p-5 sm:p-12 lg:p-14 shadow-md">
          <div className="grid grid-cols-12 gap-3 sm:gap-8 items-center">
            <div className="col-span-6 text-left space-y-2 sm:space-y-3 pr-1 sm:pr-6">
              <h3 className="text-lg sm:text-3xl lg:text-4xl font-bold font-display text-slate-950 leading-snug">
                {t(
                  '¡Haz Click en las esferas y síguenos en todas nuestras redes!',
                  'Click the spheres and follow us on all our social networks!'
                )}
              </h3>
              <span className="text-[10px] sm:text-xs font-bold uppercase tracking-widest text-slate-900 block">
                {t('Redes Sociales Oficiales', 'Official Social Media')}
              </span>
            </div>

            <div className="col-span-6 flex flex-col items-center justify-center gap-3.5 sm:gap-6">
              {socialSpheres.map((item, idx) => (
                <div
                  key={item.platform}
                  className={
                    idx % 2 === 0
                      ? 'translate-x-4 sm:translate-x-12'
                      : '-translate-x-4 sm:-translate-x-12'
                  }
                >
                  <SocialOrb3D
                    platform={item.platform}
                    name={item.name}
                    href={item.href}
                    rotate={item.rotate}
                  />
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* 3. NUESTRAS ACTIVIDADES (CUADRADOS QUE SE AGRANDAN ESTÉTICAMENTE AL DESPLAZARSE) */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
        <div className="text-center max-w-2xl mx-auto space-y-1.5">
          <h2 className="text-3xl sm:text-4xl font-bold font-display text-slate-900">
            {t('Nuestras Actividades', 'Our Activities')}
          </h2>
          <span className="text-xs font-bold text-[#eb1339] uppercase tracking-widest block">
            {t('Horarios Semanales', 'Weekly Schedule')}
          </span>
        </div>

        <div className="space-y-6">
          {activities.map((act) => (
            <ActivitySquareCard
              key={act.id}
              title={lang === 'es' ? act.titleEs : act.titleEn}
              subtitle={lang === 'es' ? act.subtitleEs : act.subtitleEn}
              address={lang === 'es' ? act.addressEs : act.addressEn}
              schedule={lang === 'es' ? act.scheduleEs : act.scheduleEn}
              alignLeft={act.alignLeft}
              meetLink={act.meetLink}
              joinMeetLabel={t('Entrar a Google Meet', 'Join Google Meet')}
            />
          ))}
        </div>
      </section>

      {/* 4. NUESTROS PROGRAMAS */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
        <div className="text-center max-w-2xl mx-auto space-y-1.5">
          <h2 className="text-3xl sm:text-4xl font-bold font-display text-slate-900">
            {t('Nuestros Programas', 'Our Programs')}
          </h2>
          <span className="text-xs font-bold text-[#eb1339] uppercase tracking-widest block">
            {t('Crecimiento & Apoyo', 'Growth & Care')}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Holy Growth Way / Ruta de Crecimiento */}
          <div className="p-8 rounded-3xl bg-[#f0f6fd] text-slate-900 border border-[#306692]/20 shadow-sm flex flex-col justify-between space-y-6">
            <div className="space-y-3">
              <div className="space-y-1">
                <h3 className="text-2xl sm:text-3xl font-bold font-display text-[#306692]">
                  {t('RUTA DE CRECIMIENTO', 'GROWTH TRACK')}
                </h3>
                <div className="inline-flex items-center gap-2 text-[#eb1339] text-xs font-bold uppercase tracking-widest">
                  <Compass className="w-4 h-4" />
                  <span>Holy Growth Way</span>
                </div>
              </div>
              <p className="text-xs sm:text-sm text-slate-700 leading-relaxed">
                {t(
                  'Descubre nuestros 9 niveles de formación espiritual para crecer en la fe y servir con propósito.',
                  'Discover our 9 levels of spiritual training to grow in faith and serve with purpose.'
                )}
              </p>
            </div>
            <div>
              <button
                type="button"
                onClick={() => onNavigate('ruta-de-crecimiento')}
                className="px-6 py-3 bg-[#306692] hover:bg-[#245075] text-white font-bold text-xs rounded-xl transition-colors shadow-sm cursor-pointer"
              >
                {t('Inicia Ya', 'Start Now')}
              </button>
            </div>
          </div>

          {/* S.O.S Consejería Personalizada */}
          <div className="p-8 rounded-3xl bg-white border border-[#306692]/20 shadow-sm flex flex-col justify-between space-y-6">
            <div className="space-y-3">
              <div className="space-y-1">
                <h3 className="text-2xl sm:text-3xl font-bold font-display text-slate-900">
                  {t('CONSEJERÍA PERSONALIZADA', 'PERSONALIZED COUNSELING')}
                </h3>
                <div className="inline-flex items-center gap-2 text-[#eb1339] text-xs font-bold uppercase tracking-widest">
                  <HeartHandshake className="w-4 h-4" />
                  <span>S.O.S</span>
                </div>
              </div>
              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                {t(
                  '¿Necesitas orientación pastoral, oración o ser escuchado? Nuestro equipo está disponible para acompañarte.',
                  'Need pastoral guidance, prayer, or someone to listen? Our team is here to walk with you.'
                )}
              </p>
            </div>
            <div>
              <button
                type="button"
                onClick={() => onNavigate('sos')}
                className="px-6 py-3 bg-[#306692] hover:bg-[#245075] text-white font-bold text-xs rounded-xl transition-colors shadow-sm cursor-pointer"
              >
                {t('Contáctanos', 'Contact Us')}
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* 5. UBICACIÓN / GOOGLE MAPS ("AQUÍ") */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6" id="mapa-ubicacion">
        <div className="text-center max-w-2xl mx-auto space-y-1.5">
          <h2 className="text-3xl sm:text-4xl font-bold font-display text-slate-900">
            {t('Aquí nos encontramos', 'Find Us Here')}
          </h2>
          <span className="text-xs font-bold text-[#eb1339] uppercase tracking-widest block">
            {t('Visítanos', 'Visit Us')}
          </span>
          <p className="text-sm text-slate-600 pt-1">
            Iglesia Cristiana En El Lugar Santísimo · Av. Calle 24 #72b–30, Bogotá, Colombia
          </p>
        </div>

        <div className="rounded-3xl bg-white border border-[#306692]/20 shadow-lg overflow-hidden">
          <div className="relative aspect-[16/9] sm:aspect-[21/9] w-full bg-[#f0f6fd]">
            <iframe
              title="Mapa Iglesia Cristiana En El Lugar Santísimo"
              src="https://maps.google.com/maps?q=Iglesia%20Cristiana%20En%20El%20Lugar%20Santisimo%20Av%20Calle%2024%2072b%2030%20Bogota&t=&z=16&ie=UTF8&iwloc=&output=embed"
              className="absolute inset-0 w-full h-full border-0"
              loading="lazy"
              referrerPolicy="no-referrer-when-downgrade"
            />
          </div>
          <div className="p-4 sm:p-6 bg-[#f0f6fd] border-t border-[#306692]/15 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-2 text-xs sm:text-sm text-slate-800 font-semibold">
              <MapPin className="w-4 h-4 text-[#eb1339] shrink-0" />
              <span>Av. Calle 24 #72b–30 · Modelia / Salitre Occidental, Bogotá</span>
            </div>
            <a
              href={CHURCH_INFO.googleMapsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="px-4 py-2 bg-[#306692] hover:bg-[#245075] text-white rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
            >
              <Navigation className="w-3.5 h-3.5" />
              <span>{t('Abrir en Google Maps', 'Open in Google Maps')}</span>
            </a>
          </div>
        </div>
      </section>
    </div>
  );
};
