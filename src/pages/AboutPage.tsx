import React, { useState } from 'react';
import { PageId } from '../types';
import { CHURCH_INFO } from '../data/churchData';
import { useLanguage } from '../context/LanguageContext';
import { Compass, Sparkles, ArrowUpRight, MessageCircle } from 'lucide-react';

interface AboutPageProps {
  onNavigate: (page: PageId) => void;
  onOpenPrayerModal: () => void;
}

interface GrowthStepNode {
  number: number;
  title: string;
  titleColorClass: string;
  numberColorClass: string;
  activeBorderClass: string;
  glowClass: string;
  tooltip: string;
  offsetClass: string;
  sideBadge?: string;
  isFirstStepLink?: boolean;
}

export const AboutPage: React.FC<AboutPageProps> = ({
  onNavigate,
}) => {
  const { t } = useLanguage();
  const [hoveredStep, setHoveredStep] = useState<number | null>(null);
  const [pinnedStep, setPinnedStep] = useState<number | null>(null);

  const activeStep = hoveredStep ?? pinnedStep;

  // Ordered 9 -> 1 across all devices (ascending staircase from bottom-left 1 to top-right 9).
  const growthSteps: GrowthStepNode[] = [
    {
      number: 9,
      title: t('ESCUELA MINISTERIAL CON ÉNFASIS MISIONERO', 'MINISTRY SCHOOL WITH MISSIONAL EMPHASIS'),
      numberColorClass: 'text-purple-500',
      titleColorClass: 'text-purple-400',
      activeBorderClass: 'border-purple-400 ring-2 ring-purple-400/50 shadow-[0_0_32px_rgba(168,85,247,0.45)]',
      glowClass: 'hover:border-purple-500/70 hover:shadow-[0_0_28px_rgba(147,51,234,0.35)]',
      tooltip: t(
        'La persona podrá continuar su formación en un instituto bíblico mientras desarrollamos nuestra escuela ministerial.',
        'Participants can continue their training at a Bible institute while we develop our ministry school.'
      ),
      offsetClass: 'ml-[16%] sm:ml-[24%] lg:ml-[40%]',
    },
    {
      number: 8,
      title: t('FORMACIÓN DE LÍDERES', 'LEADERSHIP TRAINING'),
      numberColorClass: 'text-indigo-500',
      titleColorClass: 'text-indigo-400',
      activeBorderClass: 'border-indigo-400 ring-2 ring-indigo-400/50 shadow-[0_0_32px_rgba(99,102,241,0.45)]',
      glowClass: 'hover:border-indigo-500/70 hover:shadow-[0_0_28px_rgba(79,70,229,0.35)]',
      tooltip: t(
        'Para preparar líderes de Grupos de Vida, enseñándoles a ministrar según los doce pasos y liderar su grupo.',
        'To prepare Life Group leaders, teaching them to minister through the twelve steps and lead their group.'
      ),
      offsetClass: 'ml-[14%] sm:ml-[21%] lg:ml-[35%]',
    },
    {
      number: 7,
      title: t('ENCUENTRO SERVIDORES', 'SERVANTS ENCOUNTER'),
      numberColorClass: 'text-lime-400',
      titleColorClass: 'text-lime-400',
      activeBorderClass: 'border-lime-400 ring-2 ring-lime-400/50 shadow-[0_0_32px_rgba(163,230,53,0.45)]',
      glowClass: 'hover:border-lime-500/70 hover:shadow-[0_0_28px_rgba(132,204,22,0.35)]',
      tooltip: t(
        'Para sanar y empoderar a líderes, equipándolos con dones para su misión en la iglesia y el mundo.',
        'To heal and empower leaders, equipping them with spiritual gifts for their mission in the church and the world.'
      ),
      offsetClass: 'ml-[12%] sm:ml-[18%] lg:ml-[30%]',
    },
    {
      number: 6,
      title: t('ESCUELA DE SERVIDORES', 'SCHOOL OF SERVANTS'),
      numberColorClass: 'text-fuchsia-500',
      titleColorClass: 'text-fuchsia-400',
      activeBorderClass: 'border-fuchsia-400 ring-2 ring-fuchsia-400/50 shadow-[0_0_32px_rgba(232,121,249,0.45)]',
      glowClass: 'hover:border-fuchsia-500/70 hover:shadow-[0_0_28px_rgba(192,38,211,0.35)]',
      tooltip: t(
        'Formación y equipamiento para servidores comprometidos con la misión.',
        'Training and equipping for servants committed to the mission.'
      ),
      offsetClass: 'ml-[10%] sm:ml-[15%] lg:ml-[25%]',
      sideBadge: t('EL QUE SIRVE QUE SIRVA', 'LET THE ONE WHO SERVES, SERVE'),
    },
    {
      number: 5,
      title: t('NIVEL 1 Y 2', 'LEVEL 1 & 2'),
      numberColorClass: 'text-pink-500',
      titleColorClass: 'text-pink-400',
      activeBorderClass: 'border-pink-400 ring-2 ring-pink-400/50 shadow-[0_0_32px_rgba(244,114,182,0.45)]',
      glowClass: 'hover:border-pink-500/70 hover:shadow-[0_0_28px_rgba(236,72,153,0.35)]',
      tooltip: t(
        'Formación bíblica y práctica para alcanzar la madurez cristiana, enfocada en doctrina, relación con Dios, oración, adoración y dirección divina.',
        'Biblical and practical training to reach Christian maturity, focused on doctrine, relationship with God, prayer, worship, and divine guidance.'
      ),
      offsetClass: 'ml-[8%] sm:ml-[12%] lg:ml-[20%]',
    },
    {
      number: 4,
      title: t('12 PASOS SANIDAD INTERIOR', '12 STEPS INNER HEALING'),
      numberColorClass: 'text-white',
      titleColorClass: 'text-white',
      activeBorderClass: 'border-white ring-2 ring-white/50 shadow-[0_0_32px_rgba(255,255,255,0.35)]',
      glowClass: 'hover:border-white/70 hover:shadow-[0_0_28px_rgba(255,255,255,0.28)]',
      tooltip: t(
        'Para fortalecer la sanidad y el bienestar espiritual de los miembros.',
        'To strengthen the spiritual healing and wellbeing of members.'
      ),
      offsetClass: 'ml-[6%] sm:ml-[9%] lg:ml-[15%]',
    },
    {
      number: 3,
      title: t('¿AHORA QUÉ? 1 Y 2', 'WHAT NOW? 1 & 2'),
      numberColorClass: 'text-yellow-400',
      titleColorClass: 'text-yellow-400',
      activeBorderClass: 'border-yellow-400 ring-2 ring-yellow-400/50 shadow-[0_0_32px_rgba(250,204,21,0.45)]',
      glowClass: 'hover:border-yellow-400/70 hover:shadow-[0_0_28px_rgba(250,204,21,0.35)]',
      tooltip: t(
        'Son dos lecciones que enseñan nuestra identidad como hijos de Dios y las disciplinas cristianas, estas las tomamos para estar preparados para el encuentro.',
        'Two lessons teaching our identity as children of God and Christian disciplines, preparing us for the encounter retreat.'
      ),
      offsetClass: 'ml-[4%] sm:ml-[6%] lg:ml-[10%]',
    },
    {
      number: 2,
      title: t('ENCUENTRO DE NUEVOS CREYENTES Y BAUTISMOS', 'NEW BELIEVERS ENCOUNTER & BAPTISMS'),
      numberColorClass: 'text-[#eb1339]',
      titleColorClass: 'text-[#eb1339]',
      activeBorderClass: 'border-[#eb1339] ring-2 ring-[#eb1339]/60 shadow-[0_0_32px_rgba(235,19,57,0.45)]',
      glowClass: 'hover:border-[#eb1339]/80 hover:shadow-[0_0_28px_rgba(235,19,57,0.35)]',
      tooltip: t(
        'Este retiro confronta y libera de obstáculos espirituales, culminando con el Bautismo y la llenura del Espíritu Santo, guiando a los participantes hacia una vida cristiana plena.',
        'This retreat confronts and frees participants from spiritual obstacles, culminating in Baptism and the filling of the Holy Spirit, guiding them into a full Christian life.'
      ),
      offsetClass: 'ml-[2%] sm:ml-[3%] lg:ml-[5%]',
    },
    {
      number: 1,
      title: t('GRUPOS DE VIDA', 'LIFE GROUPS'),
      numberColorClass: 'text-lime-400',
      titleColorClass: 'text-lime-400',
      activeBorderClass: 'border-lime-400 ring-2 ring-lime-400/50 shadow-[0_0_32px_rgba(163,230,53,0.45)]',
      glowClass: 'hover:border-lime-400/70 hover:shadow-[0_0_28px_rgba(163,230,53,0.35)]',
      tooltip: t(
        'El primer paso para conectar en comunidad, compartir la Palabra, orar unos por otros y crecer acompañado en el cuerpo de Cristo.',
        'The first step to connect in community, share the Word, pray for one another, and grow together in the body of Christ.'
      ),
      offsetClass: 'ml-0',
      isFirstStepLink: true,
    },
  ];

  return (
    <div className="space-y-12 lg:space-y-16 pb-20">
      {/* 1. INDEPENDENT PAGE HERO & BREADCRUMBS */}
      <section className="bg-[#f0f6fd] bg-gradient-to-b from-[#f0f6fd] to-white pt-8 pb-12 border-b border-[#306692]/15">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
          <nav className="flex items-center gap-2 text-xs text-slate-500">
            <button
              onClick={() => onNavigate('nosotros')}
              className="hover:text-[#eb1339] transition-colors cursor-pointer"
            >
              {t('Nosotros', 'About Us')}
            </button>
            <span>/</span>
            <span className="text-[#eb1339] font-semibold">
              {t('Ruta de Crecimiento', 'Growth Track')}
            </span>
          </nav>

          <div className="max-w-3xl space-y-4">
            <div className="space-y-2">
              <h1 className="text-3xl sm:text-5xl font-bold font-display text-slate-900 tracking-tight leading-tight">
                {t(
                  'Tu camino de formación y propósito en Cristo',
                  'Your Path of Formation & Purpose in Christ'
                )}
              </h1>
              <div className="inline-flex items-center gap-2 text-xs font-bold text-[#eb1339] uppercase tracking-widest">
                <Compass className="w-4 h-4" />
                <span>{t('Ruta de Crecimiento', 'Growth Track')}</span>
              </div>
            </div>
            <p className="text-base sm:text-lg text-slate-600 leading-relaxed">
              {t(
                'Conoce los 9 niveles de nuestra Ruta de Crecimiento. Pasa el cursor (o toca en móvil) sobre cada escalón para desplegar su descripción al lado.',
                'Explore the 9 steps of our Growth Track. Hover over (or tap on mobile) any step to display its description beside it.'
              )}
            </p>
            <div className="pt-1">
              <a
                href={`https://wa.me/${CHURCH_INFO.phoneClean}?text=${encodeURIComponent(
                  t(
                    'Hola, quiero realizar mi inscripción en la Ruta de Crecimiento.',
                    'Hello, I would like to register for the Growth Track.'
                  )
                )}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 px-6 py-3 bg-[#306692] hover:bg-[#245075] text-white text-xs sm:text-sm font-semibold rounded-xl shadow-sm transition-colors"
              >
                <MessageCircle className="w-4 h-4" />
                <span>{t('Inscripción', 'Register')}</span>
              </a>
            </div>
          </div>
        </div>
      </section>

      {/* 2. ASCENDING INTERACTIVE STAIRCASE PATHWAY (1 -> 9) */}
      <section className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8">
        <div
          className="relative rounded-3xl border border-[#306692]/30 shadow-2xl p-4 sm:p-10 lg:p-14 overflow-hidden"
          style={{
            background: 'linear-gradient(125deg, #f0f6fd 0%, #306692 40%, #306692 100%)',
          }}
          onClick={(e) => {
            if (e.target === e.currentTarget) setPinnedStep(null);
          }}
        >
          {/* Header inside stage (Title first, subtitle below) + Inscripción CTA */}
          <div className="flex flex-wrap items-center justify-between gap-4 pb-6 sm:pb-8 mb-6 sm:mb-8 border-b border-[#306692]/25 relative z-10">
            <div className="flex flex-col items-start gap-1.5 max-w-sm">
              <h2 className="text-xl sm:text-2xl font-bold font-display text-slate-900 tracking-tight">
                {t('Escalera de Formación', 'Formation Stairway')}
              </h2>
              <div className="flex items-center gap-2 text-xs font-semibold text-[#306692] uppercase tracking-widest">
                <Sparkles className="w-4 h-4" />
                <span>{t('9 Niveles de Crecimiento', '9 Levels of Growth')}</span>
              </div>
            </div>
            <a
              href={`https://wa.me/${CHURCH_INFO.phoneClean}?text=${encodeURIComponent(
                t(
                  'Hola, quiero realizar mi inscripción en la Ruta de Crecimiento.',
                  'Hello, I would like to register for the Growth Track.'
                )
              )}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-white hover:bg-[#f0f6fd] text-[#306692] border border-white/40 text-xs sm:text-sm font-bold rounded-xl shadow-md transition-colors"
            >
              <MessageCircle className="w-4 h-4" />
              <span>{t('Inscripción', 'Register')}</span>
            </a>
          </div>

          {/* Staircase Nodes: ascending 1 (bottom-left) -> 9 (top-right) across ALL devices */}
          <div className="flex flex-col gap-3 sm:gap-3.5 lg:gap-4 relative z-10">
            {growthSteps.map((step) => {
              const isActive = activeStep === step.number;

              return (
                <div
                  key={step.number}
                  className={`relative flex flex-wrap sm:flex-nowrap items-center gap-3 sm:gap-5 transition-all duration-300 ${
                    step.offsetClass
                  } ${isActive ? 'z-20' : 'z-10'}`}
                >
                  {/* Interactive Step Button Card (No (i) icon) */}
                  <button
                    type="button"
                    onMouseEnter={() => setHoveredStep(step.number)}
                    onMouseLeave={() => setHoveredStep(null)}
                    onFocus={() => setHoveredStep(step.number)}
                    onBlur={() => setHoveredStep(null)}
                    onClick={() => {
                      if (step.isFirstStepLink && activeStep === step.number) {
                        onNavigate('grupos-de-vida');
                        return;
                      }
                      setPinnedStep((prev) => (prev === step.number ? null : step.number));
                    }}
                    aria-pressed={isActive}
                    className={`relative w-[54%] sm:w-[240px] md:w-[270px] lg:w-[320px] shrink-0 bg-black/95 rounded-xl sm:rounded-2xl px-2.5 py-2 sm:px-5 sm:py-4 border transition-all duration-300 flex items-center justify-between gap-2 sm:gap-4 text-left cursor-pointer focus:outline-none ${
                      isActive
                        ? step.activeBorderClass
                        : `border-white/15 shadow-[0_0_22px_rgba(0,0,0,0.28)] ${step.glowClass}`
                    }`}
                  >
                    <div className="flex items-center gap-2 sm:gap-4 min-w-0 w-full">
                      <span
                        className={`text-2xl sm:text-5xl lg:text-6xl font-black italic font-display leading-none select-none shrink-0 ${step.numberColorClass}`}
                      >
                        {step.number}
                      </span>
                      <div className="flex items-center justify-between w-full gap-1.5 min-w-0">
                        <span
                          className={`text-[9.5px] sm:text-xs md:text-sm font-extrabold italic font-display uppercase tracking-wide leading-tight sm:leading-snug ${step.titleColorClass}`}
                        >
                          {step.title}
                        </span>
                        {step.isFirstStepLink && (
                          <ArrowUpRight className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-lime-400 opacity-85 shrink-0" />
                        )}
                      </div>
                    </div>
                  </button>

                  {/* Optional Side Badge ("EL QUE SIRVE QUE SIRVA" next to Step 6) */}
                  {step.sideBadge && (
                    <div className="w-[22%] min-w-[64px] sm:w-28 shrink-0 bg-black/95 rounded-xl sm:rounded-2xl px-1.5 py-2 sm:px-3.5 sm:py-4 border border-white/15 shadow-[0_0_22px_rgba(0,0,0,0.28)] flex items-center justify-center text-center">
                      <span className="text-white font-black italic font-display text-[8.5px] sm:text-xs md:text-sm uppercase tracking-wide leading-tight">
                        {step.sideBadge}
                      </span>
                    </div>
                  )}

                  {/* Plain White Description Text Displayed Inline Beside the Button */}
                  {isActive && (
                    <p className="flex-1 min-w-[130px] max-w-md text-white text-xs sm:text-sm lg:text-[15px] font-medium leading-relaxed drop-shadow-[0_1px_2px_rgba(0,0,0,0.35)]">
                      {step.tooltip}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </section>
    </div>
  );
};
