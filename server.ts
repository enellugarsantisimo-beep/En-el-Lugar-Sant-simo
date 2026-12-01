import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseIcsForMonth } from './src/utils/icsCalendar.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const GOOGLE_CALENDAR_ID =
  '1e8710d6b9d7be2bc83d20d1dbad058c0eeb2cac2431029cee807ab7b3cb9318@group.calendar.google.com';
const GOOGLE_CALENDAR_ICS_URL = `https://calendar.google.com/calendar/ical/${encodeURIComponent(
  GOOGLE_CALENDAR_ID
)}/public/basic.ics`;

function getDefaultBogotaYearMonth(): { year: number; month: number } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Bogota',
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(new Date());
  const map: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }
  return {
    year: Number(map.year) || new Date().getFullYear(),
    month: Number(map.month) || new Date().getMonth() + 1,
  };
}

async function startServer() {
  const app = express();
  const port = Number(process.env.PORT) || 3000;

  app.get('/api/calendar', async (req, res) => {
    try {
      const defaults = getDefaultBogotaYearMonth();
      const rawYear = Number(req.query.year);
      const rawMonth = Number(req.query.month);

      const year =
        Number.isInteger(rawYear) && rawYear >= 2000 && rawYear <= 2100
          ? rawYear
          : defaults.year;
      const month =
        Number.isInteger(rawMonth) && rawMonth >= 1 && rawMonth <= 12
          ? rawMonth
          : defaults.month;

      const response = await fetch(GOOGLE_CALENDAR_ICS_URL, {
        headers: {
          'User-Agent': 'EnElLugarSantisimoWeb/1.0',
          Accept: 'text/calendar, text/plain;q=0.9',
        },
        cache: 'no-store',
        signal: AbortSignal.timeout(8000),
      });

      if (!response.ok) {
        return res.status(502).json({
          error: `Google Calendar returned HTTP ${response.status}`,
          calendarName: 'CRONOGRAMA ACTIVIDADES',
          timezone: 'America/Bogota',
          year,
          month,
          events: [],
        });
      }

      const icsText = await response.text();
      const parsed = parseIcsForMonth(icsText, year, month, 'America/Bogota');
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Cache-Control', 'no-store');
      return res.json(parsed);
    } catch (error) {
      const defaults = getDefaultBogotaYearMonth();
      const message = error instanceof Error ? error.message : 'Unknown error';
      return res.status(502).json({
        error: message,
        calendarName: 'CRONOGRAMA ACTIVIDADES',
        timezone: 'America/Bogota',
        year: defaults.year,
        month: defaults.month,
        events: [],
      });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${port}`);
  });
}

startServer();
