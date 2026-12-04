import React, { useState, useEffect } from 'react';
import { PageId } from '../types';
import { CHURCH_INFO, INFO_SECTION_DATA } from '../data/churchData';
import { useLanguage } from '../context/LanguageContext';
import {
  ChevronLeft,
  ChevronRight,
  BookOpen,
  ExternalLink,
  MessageCircle,
  Sparkles,
} from 'lucide-react';

interface StorePageProps {
  onNavigate: (page: PageId) => void;
  onOpenPrayerModal?: () => void;
}

export const StorePage: React.FC<StorePageProps> = ({ onNavigate }) => {
  const { lang, t } = useLanguage();
  const [heroSlide, setHeroSlide] = useState<0 | 1 | 2>(0);
  const [isHeroHovered, setIsHeroHovered] = useState(false);

  useEffect(() => {
    if (isHeroHovered) return;
    const timer = setInterval(() => {
      setHeroSlide((prev) => ((prev + 1) % 3) as 0 | 1 | 2);
    }, 6500);
    return () => clearInterval(timer);
  }, [isHeroHovered]);

  const { heroBanners, pastorBio, bookShowcase, seriesReflection } = INFO_SECTION_DATA;

  const handlePrevSlide = () => {
    setHeroSlide((prev) => ((prev - 1 + 3) % 3) as 0 | 1 | 2);
  };

  const handleNextSlide = () => {
    setHeroSlide((prev) => ((prev + 1) % 3) as 0 | 1 | 2);
  };

  return (
    <div>
      {/* Subtle Breadcrumb Bar */}
      <div className="bg-[#f0f6fd] border-b border-[#306692]/15 py-4">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <nav className="flex items-center gap-2 text-xs text-slate-500">
            <button
              type="button"
              onClick={() => onNavigate('nosotros')}
              className="hover:text-[#306692] transition-colors cursor-pointer"
            >
              {t('Nosotros', 'About Us')}
            </button>
            <span>/</span>
            <span className="text-[#306692] font-semibold">{t('Tienda', 'Store')}</span>
          </nav>
        </div>
      </div>

      {/* 3-Slide Salvavidas Full-Screen Showcase (Dedicated Tienda Section) */}
      <section
        onMouseEnter={() => setIsHeroHovered(true)}
        onMouseLeave={() => setIsHeroHovered(false)}
        className="relative w-full min-h-[85svh] sm:min-h-[calc(100svh-68px)] bg-slate-950 text-white border-b border-slate-800 shadow-2xl overflow-hidden flex items-stretch"
      >
        {heroSlide === 0 && (
          /* SLIDE 1: LIBRO SALVAVIDAS - PANTALLA COMPLETA */
          <div className="relative w-full min-h-[85svh] sm:min-h-[calc(100svh-68px)] flex items-center">
            <img
              src={heroBanners.slide1Background}
              alt={lang === 'es' ? heroBanners.slide1AltEs : heroBanners.slide1AltEn}
              referrerPolicy="no-referrer"
              className="absolute inset-0 w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-r from-slate-950/80 via-cyan-950/60 to-slate-950/45" />

            <div className="relative z-10 w-full max-w-7xl mx-auto px-12 sm:px-16 lg:px-20 py-14 sm:py-20 grid grid-cols-1 md:grid-cols-12 gap-8 lg:gap-12 items-center">
              {/* Independent 3D Book Image */}
              <div className="md:col-span-5 flex justify-center">
                <img
                  src={heroBanners.bookCoverImage}
                  alt={lang === 'es' ? bookShowcase.imageAltEs : bookShowcase.imageAltEn}
                  referrerPolicy="no-referrer"
                  className="w-48 sm:w-64 lg:w-80 h-auto object-contain drop-shadow-[0_28px_46px_rgba(0,0,0,0.75)]"
                />
              </div>

              {/* All Editable Headline & CTA Copy Overlaid on Image */}
              <div className="md:col-span-7 text-center md:text-left space-y-5">
                <div className="space-y-2">
                  <h1 className="text-4xl sm:text-6xl lg:text-7xl font-black font-display tracking-tight text-white drop-shadow-md leading-none">
                    {bookShowcase.title}
                  </h1>
                  <p className="text-xl sm:text-3xl lg:text-4xl font-bold tracking-wider text-stone-100 drop-shadow">
                    {lang === 'es' ? bookShowcase.subtitleEs : bookShowcase.subtitleEn}
                  </p>
                  <span className="inline-block text-xs sm:text-sm font-semibold tracking-[0.3em] uppercase text-sky-300 pt-1">
                    {lang === 'es' ? bookShowcase.badgeEs : bookShowcase.badgeEn}
                  </span>
                </div>

                <p className="text-sm sm:text-lg lg:text-xl text-stone-200 max-w-xl mx-auto md:mx-0">
                  {lang === 'es' ? bookShowcase.descriptionEs : bookShowcase.descriptionEn}
                </p>

                <div className="pt-2 flex flex-wrap items-center justify-center md:justify-start gap-3.5">
                  <a
                    href={CHURCH_INFO.salvavidasBookUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-7 py-3.5 bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-xs sm:text-sm rounded-xl transition-all shadow-xl inline-flex items-center gap-2"
                  >
                    <BookOpen className="w-4 h-4" />
                    <span>{lang === 'es' ? bookShowcase.ctaButtonEs : bookShowcase.ctaButtonEn}</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                  <a
                    href={CHURCH_INFO.social.whatsapp}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-6 py-3.5 bg-slate-900/80 hover:bg-slate-900 text-white border border-white/25 backdrop-blur-sm font-semibold text-xs sm:text-sm rounded-xl transition-colors inline-flex items-center gap-2"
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
          /* SLIDE 2: BIOGRAFÍA PASTORAL - PANTALLA COMPLETA */
          <div className="relative w-full min-h-[85svh] sm:min-h-[calc(100svh-68px)] flex items-center">
            <img
              src={heroBanners.slide2Background}
              alt={lang === 'es' ? heroBanners.slide2AltEs : heroBanners.slide2AltEn}
              referrerPolicy="no-referrer"
              className="absolute inset-0 w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-r from-slate-950/88 via-slate-950/75 to-slate-950/50" />

            <div className="relative z-10 w-full max-w-7xl mx-auto px-12 sm:px-16 lg:px-20 py-14 sm:py-20">
              <div className="max-w-4xl space-y-4 sm:space-y-5">
                <div className="space-y-1.5">
                  <h2 className="text-3xl sm:text-5xl font-bold font-display text-white drop-shadow">
                    {pastorBio.name}
                  </h2>
                  <div className="inline-flex items-center gap-2 text-xs sm:text-sm font-bold text-[#f6be14] uppercase tracking-widest">
                    <Sparkles className="w-4 h-4" />
                    <span>{lang === 'es' ? pastorBio.eyebrowEs : pastorBio.eyebrowEn}</span>
                  </div>
                </div>
                <div className="space-y-3 sm:space-y-4 text-xs sm:text-base text-stone-100 leading-relaxed italic drop-shadow-sm">
                  {(lang === 'es' ? pastorBio.paragraphsEs : pastorBio.paragraphsEn).map(
                    (para, i) => (
                      <p key={i}>{para}</p>
                    )
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {heroSlide === 2 && (
          /* SLIDE 3: REFLEXIÓN SERIE SALVAVIDAS - PANTALLA COMPLETA */
          <div className="relative w-full min-h-[85svh] sm:min-h-[calc(100svh-68px)] flex items-center">
            <img
              src={heroBanners.slide3Background}
              alt={lang === 'es' ? heroBanners.slide3AltEs : heroBanners.slide3AltEn}
              referrerPolicy="no-referrer"
              className="absolute inset-0 w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-r from-slate-950/90 via-slate-950/75 to-cyan-950/50" />

            <div className="relative z-10 w-full max-w-7xl mx-auto px-12 sm:px-16 lg:px-20 py-14 sm:py-20 grid grid-cols-1 md:grid-cols-12 gap-8 lg:gap-12 items-center">
              {/* Left: Editable Reflection Copy + Romanos 8:26 Quote */}
              <div className="md:col-span-8 space-y-4 text-left">
                <div className="space-y-1.5">
                  <h2 className="text-2xl sm:text-4xl lg:text-5xl font-bold font-display text-white drop-shadow">
                    {bookShowcase.title}
                  </h2>
                  <div className="inline-flex items-center gap-2 text-xs sm:text-sm font-bold text-sky-300 uppercase tracking-widest">
                    <BookOpen className="w-4 h-4" />
                    <span>
                      {lang === 'es' ? seriesReflection.eyebrowEs : seriesReflection.eyebrowEn}
                    </span>
                  </div>
                </div>

                <div className="space-y-2.5 text-xs sm:text-base text-stone-100 leading-relaxed italic drop-shadow-sm">
                  {(lang === 'es'
                    ? seriesReflection.paragraphsEs
                    : seriesReflection.paragraphsEn
                  ).map((para, i) => (
                    <p key={i}>{para}</p>
                  ))}
                </div>

                <div className="pt-2 space-y-1">
                  <p className="text-base sm:text-2xl font-black font-display text-white drop-shadow">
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
                    className="px-6 py-3 bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-xs sm:text-sm rounded-xl transition-all shadow-xl inline-flex items-center gap-2"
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
                  className="w-44 sm:w-60 lg:w-72 h-auto object-contain drop-shadow-[0_28px_46px_rgba(0,0,0,0.75)]"
                />
              </div>
            </div>
          </div>
        )}

        {/* Slider Controls */}
        <button
          type="button"
          onClick={handlePrevSlide}
          aria-label={t('Anterior', 'Previous')}
          className="absolute left-3 sm:left-6 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-slate-950/65 hover:bg-slate-950 text-white flex items-center justify-center border border-white/25 backdrop-blur-sm transition-colors cursor-pointer z-20"
        >
          <ChevronLeft className="w-5 h-5" />
        </button>
        <button
          type="button"
          onClick={handleNextSlide}
          aria-label={t('Siguiente', 'Next')}
          className="absolute right-3 sm:right-6 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-slate-950/65 hover:bg-slate-950 text-white flex items-center justify-center border border-white/25 backdrop-blur-sm transition-colors cursor-pointer z-20"
        >
          <ChevronRight className="w-5 h-5" />
        </button>

        <div className="absolute bottom-6 left-1/2 -translate-x-1/2 flex items-center justify-center gap-2 px-3.5 py-2 rounded-full bg-slate-950/55 backdrop-blur-sm border border-white/15 z-20">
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
      </section>
    </div>
  );
};
