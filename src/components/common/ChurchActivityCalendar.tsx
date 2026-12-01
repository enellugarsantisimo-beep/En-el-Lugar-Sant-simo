import React, { useState, useEffect, useCallback, useRef } from 'react';
import { CHURCH_INFO } from '../../data/churchData';
import { useLanguage } from '../../context/LanguageContext';
import {
  parseIcsForMonth,
  CalendarActivityEvent,
} from '../../utils/icsCalendar';
import {
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  RefreshCw,
  CalendarCheck,
  Clock,
  MapPin,
  Flame,
  Church,
  Sparkles,
  Heart,
  Shield,
  HeartHandshake,
  Smile,
  Droplets,
  BookOpen,
  HandHelping,
  Video,
  Music,
  X,
} from 'lucide-react';

const GOOGLE_CALENDAR_ID =
  '1e8710d6b9d7be2bc83d20d1dbad058c0eeb2cac2431029cee807ab7b3cb9318@group.calendar.google.com';
const GOOGLE_CALENDAR_ICS_URL = `https://calendar.google.com/calendar/ical/${encodeURIComponent(
  GOOGLE_CALENDAR_ID
)}/public/basic.ics`;

export type CalendarActivityItem = CalendarActivityEvent;

interface ActivityVisual {
  Icon: React.ElementType;
  pillClass: string;
  iconBgClass: string;
}

function getActivityVisual(title: string, description: string): ActivityVisual {
  const text = `${title} ${description}`.toLowerCase();

  if (
    /oraci[oó]n|clamor|vigilia|ayuno|intercesi[oó]n|madrugada|orando/.test(text)
  ) {
    return {
      Icon: Flame,
      pillClass: 'bg-[#eb1339] text-white border-[#c90f30]',
      iconBgClass: 'bg-white/20 text-white',
    };
  }
  if (/ni[ñn]o|kids|infantil|holy kids|escuela dominical/.test(text)) {
    return {
      Icon: Smile,
      pillClass: 'bg-[#f6be14] text-slate-950 border-[#e0ab0b]',
      iconBgClass: 'bg-slate-950/15 text-slate-950',
    };
  }
  if (/j[oó]ven|juvenil|adolescent|teens/.test(text)) {
    return {
      Icon: Sparkles,
      pillClass: 'bg-[#306692] text-white border-[#245075]',
      iconBgClass: 'bg-white/20 text-white',
    };
  }
  if (/pareja|matrimonio|familia|hogar/.test(text)) {
    return {
      Icon: HeartHandshake,
      pillClass: 'bg-[#eb1339] text-white border-[#c90f30]',
      iconBgClass: 'bg-white/20 text-white',
    };
  }
  if (/dama|mujer|femenin/.test(text)) {
    return {
      Icon: Heart,
      pillClass: 'bg-[#eb1339] text-white border-[#c90f30]',
      iconBgClass: 'bg-white/20 text-white',
    };
  }
  if (/hombre|caballero|var[oó]n/.test(text)) {
    return {
      Icon: Shield,
      pillClass: 'bg-[#306692] text-white border-[#245075]',
      iconBgClass: 'bg-white/20 text-white',
    };
  }
  if (/bautis|encuentro|retiro|campamento/.test(text)) {
    return {
      Icon: Droplets,
      pillClass: 'bg-[#306692] text-white border-[#245075]',
      iconBgClass: 'bg-white/20 text-white',
    };
  }
  if (/social|bocachica|misi[oó]n|brigada|mercado|apoyo|ayuda|ofrenda|donaci/.test(text)) {
    return {
      Icon: HandHelping,
      pillClass: 'bg-emerald-600 text-white border-emerald-700',
      iconBgClass: 'bg-white/20 text-white',
    };
  }
  if (/virtual|meet|en vivo|transmisi[oó]n|youtube|online|zoom/.test(text)) {
    return {
      Icon: Video,
      pillClass: 'bg-[#eb1339] text-white border-[#c90f30]',
      iconBgClass: 'bg-white/20 text-white',
    };
  }
  if (/alabanza|adoraci[oó]n|m[uú]sica|concierto|coro/.test(text)) {
    return {
      Icon: Music,
      pillClass: 'bg-[#f6be14] text-slate-950 border-[#e0ab0b]',
      iconBgClass: 'bg-slate-950/15 text-slate-950',
    };
  }
  if (/estudio|b[ií]bl|discipulado|escuela|nivel|l[ií]der|taller|ruta|palabra/.test(text)) {
    return {
      Icon: BookOpen,
      pillClass: 'bg-[#306692] text-white border-[#245075]',
      iconBgClass: 'bg-white/20 text-white',
    };
  }
  if (/culto|reuni[oó]n|servicio|domingo|general|santa cena|iglesia/.test(text)) {
    return {
      Icon: Church,
      pillClass: 'bg-[#306692] text-white border-[#245075]',
      iconBgClass: 'bg-white/20 text-white',
    };
  }

  return {
    Icon: CalendarCheck,
    pillClass: 'bg-[#306692] text-white border-[#245075]',
    iconBgClass: 'bg-white/20 text-white',
  };
}

function getBogotaToday(): { year: number; month: number; day: number; dateStr: string } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Bogota',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const map: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }
  const year = Number(map.year);
  const month = Number(map.month);
  const day = Number(map.day);
  return {
    year,
    month,
    day,
    dateStr: `${map.year}-${map.month}-${map.day}`,
  };
}

function formatTime12h(time24: string | null): string | null {
  if (!time24) return null;
  const [hStr, mStr] = time24.split(':');
  const h = Number(hStr);
  const suffix = h >= 12 ? 'p. m.' : 'a. m.';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${mStr} ${suffix}`;
}

async function fetchRawIcsFromStaticEndpoints(): Promise<string | null> {
  // 1. Try Hostinger / PHP endpoint (copied from /public/calendar-ics.php)
  try {
    const phpRes = await fetch('./calendar-ics.php', { cache: 'no-store' });
    if (phpRes.ok) {
      const text = await phpRes.text();
      if (text.includes('BEGIN:VCALENDAR')) {
        return text;
      }
    }
  } catch {
    // Fall through to CORS proxy
  }

  // 2. Fallback for pure static CDNs without Node or PHP
  try {
    const corsRes = await fetch(
      `https://api.cors.lol/?url=${encodeURIComponent(GOOGLE_CALENDAR_ICS_URL)}`,
      { cache: 'no-store' }
    );
    if (corsRes.ok) {
      const text = await corsRes.text();
      if (text.includes('BEGIN:VCALENDAR')) {
        return text;
      }
    }
  } catch {
    // Ignore
  }

  return null;
}

export const ChurchActivityCalendar: React.FC = () => {
  const { lang, t } = useLanguage();
  const today = getBogotaToday();

  const [viewYear, setViewYear] = useState<number>(today.year);
  const [viewMonth, setViewMonth] = useState<number>(today.month);
  const [events, setEvents] = useState<CalendarActivityItem[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);

  // Cache full ICS text briefly (60s) so month navigation is instant and avoids proxy rate limits
  const cachedIcsRef = useRef<{ text: string; fetchedAt: number } | null>(null);

  const fetchCalendarEvents = useCallback(
    async (year: number, month: number, forceFresh = false) => {
      setIsLoading(true);
      try {
        // Use fresh cached ICS text if within 60s and not forcing refresh
        if (
          !forceFresh &&
          cachedIcsRef.current &&
          Date.now() - cachedIcsRef.current.fetchedAt < 60_000
        ) {
          const parsed = parseIcsForMonth(
            cachedIcsRef.current.text,
            year,
            month,
            'America/Bogota'
          );
          setEvents(parsed.events);
          return;
        }

        // Tier 1: Express backend endpoint (/api/calendar) when running with server.ts
        try {
          const apiRes = await fetch(`/api/calendar?year=${year}&month=${month}`, {
            cache: 'no-store',
          });
          const contentType = apiRes.headers.get('content-type') || '';
          if (apiRes.ok && contentType.includes('application/json')) {
            const data = await apiRes.json();
            if (Array.isArray(data.events)) {
              setEvents(data.events);
              return;
            }
          }
        } catch {
          // Static hosting fallback below
        }

        // Tier 2 & 3: PHP proxy (Hostinger) or CORS proxy + browser-side ICS parsing
        const icsText = await fetchRawIcsFromStaticEndpoints();
        if (icsText) {
          cachedIcsRef.current = { text: icsText, fetchedAt: Date.now() };
          const parsed = parseIcsForMonth(icsText, year, month, 'America/Bogota');
          setEvents(parsed.events);
          return;
        }

        setEvents([]);
      } finally {
        setIsLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    fetchCalendarEvents(viewYear, viewMonth);
    setSelectedDate(null);
  }, [viewYear, viewMonth, fetchCalendarEvents]);

  // Auto-sync when returning to the browser tab or periodically every 90s
  useEffect(() => {
    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        fetchCalendarEvents(viewYear, viewMonth, true);
      }
    };
    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);

    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') {
        fetchCalendarEvents(viewYear, viewMonth, true);
      }
    }, 90_000);

    return () => {
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      clearInterval(interval);
    };
  }, [viewYear, viewMonth, fetchCalendarEvents]);

  const handlePrevMonth = () => {
    if (viewMonth === 1) {
      setViewYear((y) => y - 1);
      setViewMonth(12);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (viewMonth === 12) {
      setViewYear((y) => y + 1);
      setViewMonth(1);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const handleGoToday = () => {
    setViewYear(today.year);
    setViewMonth(today.month);
  };

  const monthNamesEs = [
    'Enero',
    'Febrero',
    'Marzo',
    'Abril',
    'Mayo',
    'Junio',
    'Julio',
    'Agosto',
    'Septiembre',
    'Octubre',
    'Noviembre',
    'Diciembre',
  ];
  const monthNamesEn = [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
  ];

  const weekdayLabels =
    lang === 'es'
      ? ['DOM', 'LUN', 'MAR', 'MIÉ', 'JUE', 'VIE', 'SÁB']
      : ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];

  const firstDayOfWeek = new Date(Date.UTC(viewYear, viewMonth - 1, 1)).getUTCDay();
  const daysInMonth = new Date(Date.UTC(viewYear, viewMonth, 0)).getUTCDate();
  const totalCells = Math.ceil((firstDayOfWeek + daysInMonth) / 7) * 7;

  const pad = (n: number) => String(n).padStart(2, '0');

  const eventsByDate: Record<string, CalendarActivityItem[]> = {};
  for (const ev of events) {
    if (!eventsByDate[ev.date]) eventsByDate[ev.date] = [];
    eventsByDate[ev.date].push(ev);
  }

  const selectedDayEvents = selectedDate ? eventsByDate[selectedDate] || [] : [];

  const monthTitle = `${
    lang === 'es' ? monthNamesEs[viewMonth - 1] : monthNamesEn[viewMonth - 1]
  } ${viewYear}`;

  return (
    <div className="rounded-3xl bg-white border border-[#306692]/20 shadow-lg overflow-hidden">
      {/* Header: Title above Subtitle + Month Navigation */}
      <div className="p-5 sm:p-7 bg-[#f0f6fd] border-b border-[#306692]/15 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-2xl sm:text-3xl font-bold font-display text-slate-900 tracking-tight">
            {t('Calendario de Actividades', 'Activity Calendar')}
          </h2>
          <span className="text-xs font-bold text-[#eb1339] uppercase tracking-widest block">
            {t('Cronograma Oficial · En el Lugar Santísimo', 'Official Schedule · En el Lugar Santísimo')}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          {/* Month Switcher */}
          <div className="inline-flex items-center rounded-xl bg-white border border-[#306692]/20 shadow-xs p-1">
            <button
              type="button"
              onClick={handlePrevMonth}
              aria-label={t('Mes anterior', 'Previous month')}
              className="p-1.5 sm:p-2 rounded-lg text-slate-700 hover:bg-[#f0f6fd] hover:text-[#306692] transition-colors cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>

            <span className="px-3 sm:px-4 text-xs sm:text-sm font-bold font-display text-slate-900 min-w-[130px] sm:min-w-[155px] text-center capitalize">
              {monthTitle}
            </span>

            <button
              type="button"
              onClick={handleNextMonth}
              aria-label={t('Mes siguiente', 'Next month')}
              className="p-1.5 sm:p-2 rounded-lg text-slate-700 hover:bg-[#f0f6fd] hover:text-[#306692] transition-colors cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={handleGoToday}
            className="px-3 py-2 rounded-xl bg-white hover:bg-[#306692] hover:text-white text-[#306692] border border-[#306692]/25 text-xs font-bold transition-colors cursor-pointer"
          >
            {t('Hoy', 'Today')}
          </button>

          <button
            type="button"
            onClick={() => fetchCalendarEvents(viewYear, viewMonth, true)}
            aria-label={t('Actualizar calendario', 'Refresh calendar')}
            className="p-2 rounded-xl bg-white hover:bg-[#f0f6fd] text-[#306692] border border-[#306692]/25 transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
          </button>

          <a
            href={CHURCH_INFO.googleCalendarUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#eb1339] hover:bg-[#c90f30] text-white text-xs font-semibold transition-colors shadow-xs"
          >
            <span>{t('Google Calendar', 'Google Calendar')}</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      </div>

      {/* 7-Column Calendar Grid */}
      <div className="overflow-x-auto">
        <div className="min-w-[540px] sm:min-w-full">
          {/* Weekday Strip */}
          <div className="grid grid-cols-7 bg-[#306692] text-white">
            {weekdayLabels.map((label) => (
              <div
                key={label}
                className="py-2.5 px-2 text-center text-[11px] sm:text-xs font-bold font-display tracking-wider border-r border-white/10 last:border-r-0"
              >
                {label}
              </div>
            ))}
          </div>

          {/* Date Cells */}
          <div className="grid grid-cols-7 bg-slate-200 gap-px border-b border-slate-200">
            {Array.from({ length: totalCells }).map((_, idx) => {
              const dayNum = idx - firstDayOfWeek + 1;
              const isInMonth = dayNum >= 1 && dayNum <= daysInMonth;

              if (!isInMonth) {
                return (
                  <div
                    key={`empty-${idx}`}
                    className="min-h-[82px] sm:min-h-[112px] bg-[#f0f6fd]/45 p-2"
                  />
                );
              }

              const dateStr = `${viewYear}-${pad(viewMonth)}-${pad(dayNum)}`;
              const dayEvents = eventsByDate[dateStr] || [];
              const hasEvents = dayEvents.length > 0;
              const isToday = dateStr === today.dateStr;
              const isSelected = selectedDate === dateStr;

              return (
                <div
                  key={dateStr}
                  onClick={() => {
                    if (hasEvents) {
                      setSelectedDate((prev) => (prev === dateStr ? null : dateStr));
                    }
                  }}
                  className={`min-h-[82px] sm:min-h-[112px] p-1.5 sm:p-2.5 flex flex-col transition-colors ${
                    hasEvents ? 'bg-white hover:bg-[#f0f6fd]/70 cursor-pointer' : 'bg-white'
                  } ${isSelected ? 'ring-2 ring-inset ring-[#eb1339] bg-[#f0f6fd]/75' : ''}`}
                >
                  {/* Day Number */}
                  <div className="flex items-center justify-end mb-1.5">
                    <span
                      className={`w-6 h-6 sm:w-7 sm:h-7 rounded-full flex items-center justify-center text-xs font-bold font-display ${
                        isToday
                          ? 'bg-[#eb1339] text-white shadow-xs'
                          : hasEvents
                            ? 'text-[#306692] bg-[#f0f6fd]'
                            : 'text-slate-600'
                      }`}
                    >
                      {dayNum}
                    </span>
                  </div>

                  {/* Render ONLY when there are scheduled activities — NEVER render icons on empty dates */}
                  {hasEvents && (
                    <div className="space-y-1.5 flex-1">
                      {dayEvents.slice(0, 2).map((ev) => {
                        const { Icon, pillClass, iconBgClass } = getActivityVisual(
                          ev.title,
                          ev.description
                        );
                        const start12 = formatTime12h(ev.startTime);

                        return (
                          <div
                            key={ev.id}
                            title={`${ev.title}${start12 ? ` · ${start12}` : ''}`}
                            className={`rounded-lg border px-1.5 py-1 sm:px-2 sm:py-1.5 shadow-xs flex items-start gap-1.5 ${pillClass}`}
                          >
                            <span
                              className={`w-4 h-4 sm:w-5 sm:h-5 rounded-md flex items-center justify-center shrink-0 mt-0.5 ${iconBgClass}`}
                            >
                              <Icon className="w-2.5 h-2.5 sm:w-3 sm:h-3" />
                            </span>
                            <div className="min-w-0 flex-1">
                              <p className="text-[10px] sm:text-[11px] font-bold leading-tight line-clamp-2">
                                {ev.title}
                              </p>
                              {start12 && (
                                <span className="hidden sm:block text-[9px] opacity-90 font-medium mt-0.5">
                                  {start12}
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      })}

                      {dayEvents.length > 2 && (
                        <div className="text-[10px] font-bold text-[#306692] px-1">
                          +{dayEvents.length - 2} {t('más', 'more')}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Selected Day Expanded Activity Panel (appears only when user clicks a day with activities) */}
      {selectedDate && selectedDayEvents.length > 0 && (
        <div className="p-5 sm:p-6 bg-[#f0f6fd] border-t border-[#306692]/20 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h3 className="text-base sm:text-lg font-bold font-display text-slate-900">
                {t('Actividades del día', 'Activities for')} {selectedDate}
              </h3>
              <span className="text-xs font-bold text-[#eb1339] uppercase tracking-widest">
                {selectedDayEvents.length}{' '}
                {selectedDayEvents.length === 1
                  ? t('actividad programada', 'scheduled activity')
                  : t('actividades programadas', 'scheduled activities')}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setSelectedDate(null)}
              aria-label={t('Cerrar detalle', 'Close details')}
              className="p-1.5 rounded-lg bg-white text-slate-600 hover:text-slate-900 border border-[#306692]/20 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {selectedDayEvents.map((ev) => {
              const { Icon, pillClass, iconBgClass } = getActivityVisual(
                ev.title,
                ev.description
              );
              const start12 = formatTime12h(ev.startTime);
              const end12 = formatTime12h(ev.endTime);

              return (
                <div
                  key={ev.id}
                  className="p-4 rounded-2xl bg-white border border-[#306692]/20 shadow-xs flex items-start gap-3.5"
                >
                  <div
                    className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${pillClass}`}
                  >
                    <span className={`w-6 h-6 rounded-lg flex items-center justify-center ${iconBgClass}`}>
                      <Icon className="w-4 h-4" />
                    </span>
                  </div>

                  <div className="space-y-1.5 min-w-0 flex-1">
                    <h4 className="text-sm sm:text-base font-bold font-display text-slate-900 leading-snug">
                      {ev.title}
                    </h4>

                    <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
                      <span className="inline-flex items-center gap-1 font-semibold text-[#306692]">
                        <Clock className="w-3.5 h-3.5" />
                        {ev.allDay
                          ? t('Todo el día', 'All day')
                          : end12
                            ? `${start12} – ${end12}`
                            : start12}
                      </span>

                      {ev.location && (
                        <span className="inline-flex items-center gap-1 text-slate-600">
                          <MapPin className="w-3.5 h-3.5 text-[#eb1339]" />
                          <span>{ev.location}</span>
                        </span>
                      )}
                    </div>

                    {ev.description && (
                      <p className="text-xs text-slate-600 leading-relaxed whitespace-pre-line">
                        {ev.description}
                      </p>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Subtle footer note when the month has no events in Google Calendar */}
      {!isLoading && events.length === 0 && (
        <div className="px-5 py-3.5 bg-white text-center text-xs text-slate-500">
          {t(
            'No hay actividades programadas en el calendario para este mes.',
            'No activities scheduled in the calendar for this month.'
          )}
        </div>
      )}
    </div>
  );
};
