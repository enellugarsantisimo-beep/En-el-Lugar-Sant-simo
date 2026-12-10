import express from 'express';
import crypto from 'node:crypto';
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

function getWompiConfig() {
  const publicKey = (process.env.WOMPI_PUBLIC_KEY || '').trim();
  const integritySecret = (
    process.env.WOMPI_INTEGRITY_SECRET ||
    process.env.WOMPI_INTEGRITY_KEY ||
    ''
  ).trim();
  const privateKey = (process.env.WOMPI_PRIVATE_KEY || '').trim();
  const eventsSecret = (process.env.WOMPI_EVENTS_SECRET || '').trim();

  const isPlaceholder = (val: string) =>
    !val || val.startsWith('MY_') || val === 'undefined' || val === 'null';

  const validPublicKey = !isPlaceholder(publicKey) ? publicKey : '';
  const validIntegrity = !isPlaceholder(integritySecret) ? integritySecret : '';
  const validPrivateKey = !isPlaceholder(privateKey) ? privateKey : '';
  const validEventsSecret = !isPlaceholder(eventsSecret) ? eventsSecret : '';
  const isSandbox = validPublicKey.startsWith('pub_test_');

  return {
    configured: Boolean(validPublicKey && validIntegrity),
    hasPublicKey: Boolean(validPublicKey),
    hasIntegritySecret: Boolean(validIntegrity),
    hasPrivateKey: Boolean(validPrivateKey),
    hasEventsSecret: Boolean(validEventsSecret),
    publicKey: validPublicKey,
    integritySecret: validIntegrity,
    privateKey: validPrivateKey,
    eventsSecret: validEventsSecret,
    environment: validPublicKey ? (isSandbox ? 'sandbox' : 'production') : 'unconfigured',
    apiBaseUrl: isSandbox ? 'https://sandbox.wompi.co/v1' : 'https://production.wompi.co/v1',
  };
}

const ALLOWED_DONATION_TYPES = new Set(['Ofrenda', 'Diezmo', 'Misiones', 'Apoyo Social']);

function buildSafeRedirectUrl(req: express.Request): string {
  const configuredAppUrl = (process.env.APP_URL || '').trim();
  if (configuredAppUrl && !configuredAppUrl.startsWith('MY_')) {
    try {
      const parsed = new URL(configuredAppUrl);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return `${parsed.origin}/#/dona`;
      }
    } catch {
      // Fallback below
    }
  }
  const forwardedProto = req.get('x-forwarded-proto')?.split(',')[0]?.trim();
  const protocol = forwardedProto === 'https' || req.protocol === 'https' ? 'https' : 'http';
  const host = req.get('x-forwarded-host')?.split(',')[0]?.trim() || req.get('host') || 'localhost:3000';
  return `${protocol}://${host}/#/dona`;
}

async function startServer() {
  const app = express();
  const port = Number(process.env.PORT) || 3000;
  app.use(express.json({ limit: '100kb' }));

  app.get('/api/wompi/status', (_req, res) => {
    const cfg = getWompiConfig();
    return res.json({
      configured: cfg.configured,
      environment: cfg.environment,
      hasPublicKey: cfg.hasPublicKey,
      hasIntegritySecret: cfg.hasIntegritySecret,
      hasPrivateKey: cfg.hasPrivateKey,
      hasEventsSecret: cfg.hasEventsSecret,
    });
  });

  app.post('/api/wompi/checkout', (req, res) => {
    const { amountCOP, donorName, donorEmail, donorPhone, donationType } = req.body ?? {};

    const parsedAmount = Number(amountCOP);
    if (!Number.isFinite(parsedAmount) || !Number.isInteger(parsedAmount) || parsedAmount < 1500 || parsedAmount > 500000000) {
      return res.status(400).json({
        error: 'El monto debe ser un valor entero entre $1.500 y $500.000.000 COP.',
      });
    }

    const cleanName = typeof donorName === 'string' ? donorName.trim().slice(0, 120) : '';
    if (cleanName.length < 2) {
      return res.status(400).json({
        error: 'Por favor ingresa tu nombre completo.',
      });
    }

    const cleanEmail = typeof donorEmail === 'string' ? donorEmail.trim().slice(0, 160) : '';
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(cleanEmail)) {
      return res.status(400).json({
        error: 'Por favor ingresa un correo electrónico válido.',
      });
    }

    const cleanPhone =
      typeof donorPhone === 'string' ? donorPhone.replace(/[^\d+\-\s]/g, '').trim().slice(0, 25) : '';
    const cleanType =
      typeof donationType === 'string' && ALLOWED_DONATION_TYPES.has(donationType)
        ? donationType
        : 'Ofrenda';

    const amountInCents = parsedAmount * 100;
    const currency = 'COP';
    const typeSlug = cleanType.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 6) || 'OFR';
    const reference = `EELS-${typeSlug}-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

    const cfg = getWompiConfig();
    if (!cfg.configured) {
      return res.json({
        configured: false,
        environment: 'unconfigured',
        reference,
        currency,
        amountInCents,
        donationType: cleanType,
      });
    }

    const signaturePayload = `${reference}${amountInCents}${currency}${cfg.integritySecret}`;
    const integritySignature = crypto.createHash('sha256').update(signaturePayload).digest('hex');
    const redirectUrl = buildSafeRedirectUrl(req);

    const checkoutParams = new URLSearchParams({
      'public-key': cfg.publicKey,
      currency,
      'amount-in-cents': String(amountInCents),
      reference,
      'signature:integrity': integritySignature,
      'redirect-url': redirectUrl,
      'customer-data:email': cleanEmail,
      'customer-data:full-name': cleanName,
    });
    if (cleanPhone) {
      checkoutParams.set('customer-data:phone-number', cleanPhone);
    }

    return res.json({
      configured: true,
      environment: cfg.environment,
      reference,
      currency,
      amountInCents,
      donationType: cleanType,
      checkoutUrl: `https://checkout.wompi.co/p/?${checkoutParams.toString()}`,
    });
  });

  app.get('/api/wompi/transaction/:id', async (req, res) => {
    const txId = (req.params.id || '').trim();
    if (!/^[a-zA-Z0-9_-]{4,80}$/.test(txId)) {
      return res.status(400).json({ error: 'ID de transacción inválido.' });
    }

    const cfg = getWompiConfig();
    if (!cfg.configured) {
      return res.status(503).json({ error: 'Pasarela Wompi aún no configurada.' });
    }

    try {
      const wompiRes = await fetch(`${cfg.apiBaseUrl}/transactions/${encodeURIComponent(txId)}`, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(8000),
      });
      if (!wompiRes.ok) {
        return res.status(wompiRes.status).json({ error: 'No se pudo consultar la transacción en Wompi.' });
      }
      const payload = (await wompiRes.json()) as {
        data?: {
          id?: string;
          status?: string;
          reference?: string;
          amount_in_cents?: number;
          currency?: string;
          payment_method_type?: string;
        };
      };
      const tx = payload?.data;
      if (!tx) {
        return res.status(404).json({ error: 'Transacción no encontrada.' });
      }
      return res.json({
        id: tx.id,
        status: tx.status,
        reference: tx.reference,
        amountInCents: tx.amount_in_cents,
        currency: tx.currency,
        paymentMethodType: tx.payment_method_type,
      });
    } catch {
      return res.status(502).json({ error: 'Error al consultar el estado de la transacción en Wompi.' });
    }
  });

  app.post('/api/wompi/webhook', (req, res) => {
    const cfg = getWompiConfig();
    if (!cfg.eventsSecret) {
      return res.status(503).json({ error: 'WOMPI_EVENTS_SECRET no configurado.' });
    }

    const body = req.body as {
      event?: string;
      data?: { transaction?: Record<string, unknown> };
      signature?: { properties?: string[]; checksum?: string };
      timestamp?: number | string;
    };

    const properties = body?.signature?.properties;
    const providedChecksum =
      typeof body?.signature?.checksum === 'string' ? body.signature.checksum.trim().toLowerCase() : '';
    const timestamp = body?.timestamp;

    if (!Array.isArray(properties) || !providedChecksum || timestamp === undefined) {
      return res.status(400).json({ error: 'Evento Wompi inválido.' });
    }

    const resolvePath = (obj: unknown, dotPath: string): string => {
      const parts = dotPath.split('.');
      let current: unknown = obj;
      for (const part of parts) {
        if (current && typeof current === 'object' && part in (current as Record<string, unknown>)) {
          current = (current as Record<string, unknown>)[part];
        } else {
          return '';
        }
      }
      return current === undefined || current === null ? '' : String(current);
    };

    const concatenated =
      properties.map((prop) => resolvePath(body.data, prop)).join('') + String(timestamp) + cfg.eventsSecret;
    const expectedChecksum = crypto.createHash('sha256').update(concatenated).digest('hex').toLowerCase();

    const a = Buffer.from(expectedChecksum, 'utf8');
    const b = Buffer.from(providedChecksum, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return res.status(401).json({ error: 'Firma de evento Wompi inválida.' });
    }

    return res.json({ received: true, event: body.event ?? 'unknown' });
  });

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
