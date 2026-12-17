import 'dotenv/config';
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
    canTokenize: Boolean(validPublicKey && validIntegrity && validPrivateKey),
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
const ALLOWED_FREQUENCIES = new Set(['15_days', '1_month', '3_months', '6_months']);
const FALLBACK_SUBSCRIPTION_SECRET = crypto.randomBytes(32).toString('hex');

function getSubscriptionHmacSecret(cfg: ReturnType<typeof getWompiConfig>): string {
  return (
    process.env.WOMPI_SUBSCRIPTION_HMAC_SECRET?.trim() ||
    cfg.integritySecret ||
    cfg.privateKey ||
    FALLBACK_SUBSCRIPTION_SECRET
  );
}

function signSubscriptionPayload(
  payload: {
    paymentSourceId: string;
    customerEmail: string;
    amountCOP: number;
    frequency: string;
    type: string;
  },
  secret: string
): string {
  const canonical = JSON.stringify([
    payload.paymentSourceId,
    payload.customerEmail.toLowerCase(),
    payload.amountCOP,
    payload.frequency,
    payload.type,
  ]);
  return crypto.createHmac('sha256', secret).update(canonical).digest('hex');
}

function verifySubscriptionToken(
  token: string,
  payload: {
    paymentSourceId: string;
    customerEmail: string;
    amountCOP: number;
    frequency: string;
    type: string;
  },
  secret: string
): boolean {
  const expected = signSubscriptionPayload(payload, secret);
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(token.trim(), 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function calculateNextChargeIso(frequency: string, fromDate = new Date()): string {
  const next = new Date(fromDate.getTime());
  if (frequency === '15_days') {
    next.setUTCDate(next.getUTCDate() + 15);
  } else if (frequency === '1_month') {
    next.setUTCMonth(next.getUTCMonth() + 1);
  } else if (frequency === '3_months') {
    next.setUTCMonth(next.getUTCMonth() + 3);
  } else if (frequency === '6_months') {
    next.setUTCMonth(next.getUTCMonth() + 6);
  }
  return next.toISOString();
}

function sanitizeHttpsUrl(urlValue: unknown): string {
  if (typeof urlValue !== 'string') return '';
  try {
    const parsed = new URL(urlValue.trim());
    return parsed.protocol === 'https:' ? parsed.toString() : '';
  } catch {
    return '';
  }
}

const TRUSTED_CHURCH_ORIGINS = new Set([
  'https://nuevapagweb.enellugarsantisimo.com',
  'https://enellugarsantisimo.com',
  'https://www.enellugarsantisimo.com',
]);

function getAllowedCorsOrigin(originHeader: string | undefined): string | null {
  if (!originHeader) return null;
  const cleanOrigin = originHeader.trim();
  if (TRUSTED_CHURCH_ORIGINS.has(cleanOrigin)) return cleanOrigin;
  const extraOrigin = (process.env.ALLOWED_CORS_ORIGIN || '').trim();
  if (extraOrigin && cleanOrigin === extraOrigin) return cleanOrigin;
  return null;
}

function buildSafeRedirectUrl(req: express.Request): string {
  const matchedOrigin = getAllowedCorsOrigin(req.get('origin'));
  if (matchedOrigin) {
    return `${matchedOrigin}/#/dona`;
  }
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

async function createWompiSourceTransaction(params: {
  cfg: ReturnType<typeof getWompiConfig>;
  amountCOP: number;
  customerEmail: string;
  donationType: string;
  frequency: string;
  paymentSourceId: string;
  sourceType: 'CARD' | 'NEQUI';
  installments: number;
}) {
  const { cfg, amountCOP, customerEmail, donationType, frequency, paymentSourceId, sourceType, installments } = params;
  const amountInCents = amountCOP * 100;
  const currency = 'COP';
  const typeSlug = donationType.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 6) || 'OFR';
  const freqSlug = frequency.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4) || 'REC';
  const reference = `EELS-${typeSlug}-${freqSlug}-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const signaturePayload = `${reference}${amountInCents}${currency}${cfg.integritySecret}`;
  const integritySignature = crypto.createHash('sha256').update(signaturePayload).digest('hex');

  const numericOrStringSourceId = /^\d+$/.test(paymentSourceId)
    ? Number(paymentSourceId)
    : paymentSourceId;

  const txBody: Record<string, unknown> = {
    amount_in_cents: amountInCents,
    currency,
    customer_email: customerEmail,
    reference,
    signature: integritySignature,
    payment_source_id: numericOrStringSourceId,
    recurrent: true,
  };

  if (sourceType === 'CARD') {
    txBody.payment_method = {
      installments,
    };
  }

  const txRes = await fetch(`${cfg.apiBaseUrl}/transactions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cfg.privateKey}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(txBody),
    signal: AbortSignal.timeout(12000),
  });

  const txJson = (await txRes.json().catch(() => ({}))) as {
    data?: {
      id?: string;
      status?: string;
      status_message?: string;
      reference?: string;
      amount_in_cents?: number;
      currency?: string;
      payment_method_type?: string;
    };
    error?: {
      type?: string;
      reason?: string;
      messages?: Record<string, string[]>;
    };
  };

  return { ok: txRes.ok, httpStatus: txRes.status, json: txJson, reference, amountInCents };
}

async function startServer() {
  const app = express();
  const port = Number(process.env.PORT) || 3000;
  app.use(express.json({ limit: '100kb' }));

  app.use('/api', (req, res, next) => {
    const allowedOrigin = getAllowedCorsOrigin(req.get('origin'));
    if (allowedOrigin) {
      res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
      if (req.method === 'OPTIONS') {
        return res.status(204).end();
      }
    }
    return next();
  });

  app.get('/api/wompi/status', (_req, res) => {
    const cfg = getWompiConfig();
    return res.json({
      configured: cfg.configured,
      canTokenize: cfg.canTokenize,
      environment: cfg.environment,
      hasPublicKey: cfg.hasPublicKey,
      hasIntegritySecret: cfg.hasIntegritySecret,
      hasPrivateKey: cfg.hasPrivateKey,
      hasEventsSecret: cfg.hasEventsSecret,
    });
  });

  app.get('/api/wompi/tokenization-info', async (_req, res) => {
    const cfg = getWompiConfig();
    if (!cfg.canTokenize) {
      return res.status(503).json({
        configured: false,
        error: 'Se requieren las llaves Pública, Privada e Integridad de Wompi en el servidor para tokenizar.',
      });
    }

    try {
      const [keyRes, merchantRes] = await Promise.all([
        fetch(`${cfg.apiBaseUrl}/tokens/keys/tokenization`, {
          headers: { Accept: 'application/json' },
          signal: AbortSignal.timeout(8000),
        }),
        fetch(`${cfg.apiBaseUrl}/merchants/info`, {
          headers: {
            'x-merchant-public-key': cfg.publicKey,
            Accept: 'application/json',
          },
          signal: AbortSignal.timeout(8000),
        }),
      ]);

      if (!keyRes.ok) {
        return res.status(502).json({ error: 'No se pudo obtener la llave pública de tokenización en Wompi.' });
      }
      if (!merchantRes.ok) {
        return res.status(502).json({ error: 'No se pudieron obtener los tokens de aceptación de Wompi.' });
      }

      const keyJson = (await keyRes.json()) as { data?: { publicKey?: string } };
      const merchantJson = (await merchantRes.json()) as {
        data?: {
          name?: string;
          presigned_acceptance?: { acceptance_token?: string; permalink?: string };
          presigned_personal_data_auth?: { acceptance_token?: string; permalink?: string };
        };
      };

      const publicKeyPem = keyJson?.data?.publicKey || '';
      const acceptanceToken = merchantJson?.data?.presigned_acceptance?.acceptance_token || '';
      const acceptancePermalink = sanitizeHttpsUrl(merchantJson?.data?.presigned_acceptance?.permalink);
      const personalAuthToken = merchantJson?.data?.presigned_personal_data_auth?.acceptance_token || '';
      const personalAuthPermalink = sanitizeHttpsUrl(merchantJson?.data?.presigned_personal_data_auth?.permalink);

      if (!publicKeyPem || !acceptanceToken || !personalAuthToken) {
        return res.status(502).json({ error: 'Respuesta incompleta de Wompi al preparar la tokenización.' });
      }

      return res.json({
        configured: true,
        environment: cfg.environment,
        publicKeyPem,
        acceptance: {
          acceptanceToken,
          acceptancePermalink,
          personalAuthToken,
          personalAuthPermalink,
        },
      });
    } catch {
      return res.status(502).json({ error: 'Error al consultar la configuración de tokenización en Wompi.' });
    }
  });

  app.post('/api/wompi/tokenize-card', async (req, res) => {
    const cfg = getWompiConfig();
    if (!cfg.canTokenize) {
      return res.status(503).json({ error: 'Tokenización Wompi no configurada en el servidor.' });
    }

    const rawPayload = typeof req.body?.payload === 'string' ? req.body.payload.trim() : '';
    if (!rawPayload || rawPayload.length > 8192 || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*\.[A-Za-z0-9_-]*\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(rawPayload)) {
      return res.status(400).json({ error: 'El paquete cifrado de la tarjeta no tiene un formato JWE válido.' });
    }

    try {
      const wompiRes = await fetch(`${cfg.apiBaseUrl}/tokens/cards`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${cfg.publicKey}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ payload: rawPayload }),
        signal: AbortSignal.timeout(10000),
      });

      const data = (await wompiRes.json().catch(() => ({}))) as {
        status?: string;
        data?: {
          id?: string;
          status?: string;
          brand?: string;
          last_four?: string;
          exp_month?: string;
          exp_year?: string;
          card_holder?: string;
        };
        error?: { reason?: string; messages?: Record<string, string[]> };
      };

      if (!wompiRes.ok || !data?.data?.id) {
        const reason =
          data?.error?.reason ||
          (data?.error?.messages ? Object.values(data.error.messages).flat().join(' ') : '') ||
          'Wompi no pudo tokenizar esta tarjeta. Verifica los datos ingresados.';
        return res.status(wompiRes.status >= 400 ? wompiRes.status : 400).json({ error: reason });
      }

      return res.json({
        tokenId: data.data.id,
        status: data.data.status || data.status || 'CREATED',
        brand: data.data.brand || 'CARD',
        lastFour: data.data.last_four || '••••',
        expMonth: data.data.exp_month,
        expYear: data.data.exp_year,
        cardHolder: data.data.card_holder,
      });
    } catch {
      return res.status(502).json({ error: 'No se pudo conectar con Wompi para tokenizar la tarjeta.' });
    }
  });

  app.post('/api/wompi/tokenize-nequi', async (req, res) => {
    const cfg = getWompiConfig();
    if (!cfg.canTokenize) {
      return res.status(503).json({ error: 'Tokenización Wompi no configurada en el servidor.' });
    }

    const rawPhone = typeof req.body?.phoneNumber === 'string' ? req.body.phoneNumber.replace(/\D/g, '') : '';
    const cleanPhone = rawPhone.startsWith('57') && rawPhone.length === 12 ? rawPhone.slice(2) : rawPhone;
    if (!/^3\d{9}$/.test(cleanPhone)) {
      return res.status(400).json({ error: 'Ingresa un número celular Nequi válido de 10 dígitos (ej. 3001234567).' });
    }

    try {
      const wompiRes = await fetch(`${cfg.apiBaseUrl}/tokens/nequi`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${cfg.publicKey}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ phone_number: cleanPhone }),
        signal: AbortSignal.timeout(10000),
      });

      const data = (await wompiRes.json().catch(() => ({}))) as {
        data?: { id?: string; status?: string; phone_number?: string };
        error?: { reason?: string; messages?: Record<string, string[]> };
      };

      if (!wompiRes.ok || !data?.data?.id) {
        const reason =
          data?.error?.reason ||
          (data?.error?.messages ? Object.values(data.error.messages).flat().join(' ') : '') ||
          'No fue posible iniciar la suscripción con Nequi.';
        return res.status(wompiRes.status >= 400 ? wompiRes.status : 400).json({ error: reason });
      }

      return res.json({
        tokenId: data.data.id,
        status: data.data.status || 'PENDING',
        lastFour: cleanPhone.slice(-4),
      });
    } catch {
      return res.status(502).json({ error: 'No se pudo conectar con Wompi para tokenizar Nequi.' });
    }
  });

  app.get('/api/wompi/nequi-token/:id', async (req, res) => {
    const cfg = getWompiConfig();
    if (!cfg.canTokenize) {
      return res.status(503).json({ error: 'Tokenización Wompi no configurada.' });
    }

    const tokenId = (req.params.id || '').trim();
    if (!/^[a-zA-Z0-9_-]{6,140}$/.test(tokenId)) {
      return res.status(400).json({ error: 'Token Nequi inválido.' });
    }

    try {
      const wompiRes = await fetch(`${cfg.apiBaseUrl}/tokens/nequi/${encodeURIComponent(tokenId)}`, {
        headers: {
          Authorization: `Bearer ${cfg.publicKey}`,
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(8000),
      });

      const data = (await wompiRes.json().catch(() => ({}))) as {
        data?: { id?: string; status?: string };
        error?: { reason?: string };
      };

      if (!wompiRes.ok || !data?.data?.id) {
        return res.status(wompiRes.status >= 400 ? wompiRes.status : 502).json({
          error: data?.error?.reason || 'No se pudo verificar el estado de la suscripción Nequi.',
        });
      }

      return res.json({
        tokenId: data.data.id,
        status: data.data.status || 'PENDING',
      });
    } catch {
      return res.status(502).json({ error: 'Error consultando el token Nequi en Wompi.' });
    }
  });

  app.post('/api/wompi/payment-sources', async (req, res) => {
    const cfg = getWompiConfig();
    if (!cfg.canTokenize) {
      return res.status(503).json({ error: 'Falta configurar las llaves de Wompi para crear fuentes de pago.' });
    }

    const {
      type,
      token,
      customerEmail,
      customerName,
      donationType,
      amountCOP,
      frequency,
      installments,
      acceptanceToken,
      personalAuthToken,
      maskedLabel,
    } = req.body ?? {};

    const sourceType = type === 'CARD' || type === 'NEQUI' ? type : null;
    if (!sourceType) {
      return res.status(400).json({ error: 'Tipo de fuente de pago no soportado (usa CARD o NEQUI).' });
    }

    const cleanToken = typeof token === 'string' ? token.trim() : '';
    if (!/^[a-zA-Z0-9_-]{6,160}$/.test(cleanToken)) {
      return res.status(400).json({ error: 'Token del medio de pago inválido.' });
    }

    const cleanEmail = typeof customerEmail === 'string' ? customerEmail.trim().slice(0, 160) : '';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ error: 'Correo electrónico inválido.' });
    }

    const cleanName = typeof customerName === 'string' ? customerName.trim().slice(0, 120) : '';
    if (cleanName.length < 2) {
      return res.status(400).json({ error: 'Nombre completo inválido.' });
    }

    const parsedAmount = Number(amountCOP);
    if (!Number.isInteger(parsedAmount) || parsedAmount < 1500 || parsedAmount > 500000000) {
      return res.status(400).json({ error: 'El monto debe estar entre $1.500 y $500.000.000 COP.' });
    }

    const cleanFrequency = typeof frequency === 'string' && ALLOWED_FREQUENCIES.has(frequency) ? frequency : '';
    if (!cleanFrequency) {
      return res.status(400).json({ error: 'Selecciona una frecuencia válida (15 días, 1 mes, 3 meses o 6 meses).' });
    }

    const cleanDonationType =
      typeof donationType === 'string' && ALLOWED_DONATION_TYPES.has(donationType)
        ? donationType
        : 'Ofrenda';

    const parsedInstallments = Number(installments);
    const cleanInstallments =
      Number.isInteger(parsedInstallments) && parsedInstallments >= 1 && parsedInstallments <= 36
        ? parsedInstallments
        : 1;

    const cleanAcceptance = typeof acceptanceToken === 'string' ? acceptanceToken.trim() : '';
    const cleanPersonalAuth = typeof personalAuthToken === 'string' ? personalAuthToken.trim() : '';
    if (!cleanAcceptance || !cleanPersonalAuth) {
      return res.status(400).json({ error: 'Debes aceptar los términos y la autorización de datos de Wompi.' });
    }

    const cleanMaskedLabel =
      typeof maskedLabel === 'string' ? maskedLabel.trim().slice(0, 48) : sourceType === 'CARD' ? 'Tarjeta' : 'Nequi';

    try {
      const psRes = await fetch(`${cfg.apiBaseUrl}/payment_sources`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${cfg.privateKey}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          type: sourceType,
          token: cleanToken,
          customer_email: cleanEmail,
          acceptance_token: cleanAcceptance,
          accept_personal_auth: cleanPersonalAuth,
        }),
        signal: AbortSignal.timeout(12000),
      });

      const psJson = (await psRes.json().catch(() => ({}))) as {
        data?: {
          id?: number | string;
          status?: string;
          type?: string;
          public_data?: { type?: string; last_four?: string; phone_number?: string };
        };
        error?: { reason?: string; messages?: Record<string, string[]> };
      };

      if (!psRes.ok || psJson?.data?.id === undefined) {
        const reason =
          psJson?.error?.reason ||
          (psJson?.error?.messages ? Object.values(psJson.error.messages).flat().join(' ') : '') ||
          'Wompi no pudo registrar la fuente de pago tokenizada.';
        return res.status(psRes.status >= 400 ? psRes.status : 400).json({ error: reason });
      }

      const paymentSourceId = String(psJson.data.id);
      const txResult = await createWompiSourceTransaction({
        cfg,
        amountCOP: parsedAmount,
        customerEmail: cleanEmail,
        donationType: cleanDonationType,
        frequency: cleanFrequency,
        paymentSourceId,
        sourceType,
        installments: cleanInstallments,
      });

      if (!txResult.ok || !txResult.json?.data?.id) {
        const reason =
          txResult.json?.error?.reason ||
          (txResult.json?.error?.messages
            ? Object.values(txResult.json.error.messages).flat().join(' ')
            : '') ||
          'Fuente creada, pero Wompi rechazó el cobro inicial.';
        return res.status(txResult.httpStatus >= 400 ? txResult.httpStatus : 400).json({
          error: reason,
          paymentSourceId,
        });
      }

      const nextChargeAt = calculateNextChargeIso(cleanFrequency);
      const secret = getSubscriptionHmacSecret(cfg);
      const subscriptionAuthToken = signSubscriptionPayload(
        {
          paymentSourceId,
          customerEmail: cleanEmail,
          amountCOP: parsedAmount,
          frequency: cleanFrequency,
          type: sourceType,
        },
        secret
      );

      return res.json({
        paymentSourceId,
        paymentSourceStatus: psJson.data.status || 'AVAILABLE',
        type: sourceType,
        maskedLabel: cleanMaskedLabel,
        customerName: cleanName,
        customerEmail: cleanEmail,
        donationType: cleanDonationType,
        amountCOP: parsedAmount,
        frequency: cleanFrequency,
        installments: cleanInstallments,
        nextChargeAt,
        subscriptionAuthToken,
        transaction: {
          id: txResult.json.data.id,
          status: txResult.json.data.status || 'PENDING',
          statusMessage: txResult.json.data.status_message || '',
          reference: txResult.json.data.reference || txResult.reference,
          amountInCents: txResult.json.data.amount_in_cents || txResult.amountInCents,
        },
      });
    } catch {
      return res.status(502).json({ error: 'Error al registrar la fuente de pago recurrente en Wompi.' });
    }
  });

  app.post('/api/wompi/charge-source', async (req, res) => {
    const cfg = getWompiConfig();
    if (!cfg.canTokenize) {
      return res.status(503).json({ error: 'Wompi no configurado en el servidor.' });
    }

    const {
      paymentSourceId,
      customerEmail,
      amountCOP,
      frequency,
      type,
      donationType,
      installments,
      subscriptionAuthToken,
    } = req.body ?? {};

    const cleanSourceId = typeof paymentSourceId === 'string' || typeof paymentSourceId === 'number'
      ? String(paymentSourceId).trim()
      : '';
    if (!/^[a-zA-Z0-9_-]{1,64}$/.test(cleanSourceId)) {
      return res.status(400).json({ error: 'Fuente de pago inválida.' });
    }

    const cleanEmail = typeof customerEmail === 'string' ? customerEmail.trim().slice(0, 160) : '';
    const parsedAmount = Number(amountCOP);
    const cleanFrequency = typeof frequency === 'string' && ALLOWED_FREQUENCIES.has(frequency) ? frequency : '';
    const sourceType = type === 'CARD' || type === 'NEQUI' ? type : null;
    const authToken = typeof subscriptionAuthToken === 'string' ? subscriptionAuthToken : '';

    if (!cleanEmail || !Number.isInteger(parsedAmount) || parsedAmount < 1500 || !cleanFrequency || !sourceType || !authToken) {
      return res.status(400).json({ error: 'Datos de suscripción incompletos.' });
    }

    const secret = getSubscriptionHmacSecret(cfg);
    const isAuthentic = verifySubscriptionToken(
      authToken,
      {
        paymentSourceId: cleanSourceId,
        customerEmail: cleanEmail,
        amountCOP: parsedAmount,
        frequency: cleanFrequency,
        type: sourceType,
      },
      secret
    );

    if (!isAuthentic) {
      return res.status(403).json({ error: 'Autorización de suscripción inválida o expirada. Vuelve a tokenizar tu método.' });
    }

    const cleanDonationType =
      typeof donationType === 'string' && ALLOWED_DONATION_TYPES.has(donationType)
        ? donationType
        : 'Ofrenda';
    const parsedInstallments = Number(installments);
    const cleanInstallments =
      Number.isInteger(parsedInstallments) && parsedInstallments >= 1 && parsedInstallments <= 36
        ? parsedInstallments
        : 1;

    try {
      const txResult = await createWompiSourceTransaction({
        cfg,
        amountCOP: parsedAmount,
        customerEmail: cleanEmail,
        donationType: cleanDonationType,
        frequency: cleanFrequency,
        paymentSourceId: cleanSourceId,
        sourceType,
        installments: cleanInstallments,
      });

      if (!txResult.ok || !txResult.json?.data?.id) {
        const reason =
          txResult.json?.error?.reason ||
          (txResult.json?.error?.messages
            ? Object.values(txResult.json.error.messages).flat().join(' ')
            : '') ||
          'Wompi no pudo procesar el cobro recurrente.';
        return res.status(txResult.httpStatus >= 400 ? txResult.httpStatus : 400).json({ error: reason });
      }

      return res.json({
        nextChargeAt: calculateNextChargeIso(cleanFrequency),
        transaction: {
          id: txResult.json.data.id,
          status: txResult.json.data.status || 'PENDING',
          statusMessage: txResult.json.data.status_message || '',
          reference: txResult.json.data.reference || txResult.reference,
          amountInCents: txResult.json.data.amount_in_cents || txResult.amountInCents,
        },
      });
    } catch {
      return res.status(502).json({ error: 'Error conectando con Wompi para ejecutar el cobro recurrente.' });
    }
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

  const shouldServeBuiltDist =
    process.env.NODE_ENV === 'production' || path.basename(__filename) === 'server.js';

  if (!shouldServeBuiltDist) {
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
