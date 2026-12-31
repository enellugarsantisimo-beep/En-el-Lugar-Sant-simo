import 'dotenv/config';
import express from 'express';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mysql, { type Pool, type ResultSetHeader, type RowDataPacket } from 'mysql2/promise';
import nodemailer, { type Transporter } from 'nodemailer';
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

const ALLOWED_DONATION_TYPES = new Set(['Ofrenda', 'Diezmo', 'Misiones', 'Apoyo Social', 'Tienda']);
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

function toMysqlUtcDateTime(dateInput: Date | string): string {
  const d = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
  return d.toISOString().slice(0, 19).replace('T', ' ');
}

function getBogotaDateParts(date = new Date()): { year: number; month: number; day: number } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Bogota',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const map: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }
  return {
    year: Number(map.year) || date.getUTCFullYear(),
    month: Number(map.month) || date.getUTCMonth() + 1,
    day: Number(map.day) || date.getUTCDate(),
  };
}

// Colombia (America/Bogota) is fixed UTC-5 with no DST
function bogotaDateToMysqlUtc(year: number, month: number, day: number, hourBogota = 9): string {
  const utcDate = new Date(Date.UTC(year, month - 1, day, hourBogota + 5, 0, 0));
  return toMysqlUtcDateTime(utcDate);
}

function getLastDayOfMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

interface CycleInfo {
  periodKey: string;
  windowStartDay: number;
  windowEndDay: number;
  bogotaDay: number;
  bogotaYear: number;
  bogotaMonth: number;
  inWindow: boolean;
  labelEs: string;
}

function getCycleInfo(
  frequency: string,
  now = new Date(),
  overrideHalf?: 'Q1' | 'Q2'
): CycleInfo {
  const { year, month, day } = getBogotaDateParts(now);
  const mm = String(month).padStart(2, '0');
  const lastDay = getLastDayOfMonth(year, month);
  const end25_30 = Math.min(30, lastDay);

  if (frequency === '15_days') {
    const useQ1 = overrideHalf ? overrideHalf === 'Q1' : day <= 14;
    if (useQ1) {
      return {
        periodKey: `${year}-${mm}-Q1`,
        windowStartDay: 10,
        windowEndDay: 15,
        bogotaDay: day,
        bogotaYear: year,
        bogotaMonth: month,
        inWindow: day >= 10 && day <= 15,
        labelEs: `Quincena 1 (evalúa 1–14 · cobro 10 · reintentos 11–15) · ${mm}/${year}`,
      };
    }
    return {
      periodKey: `${year}-${mm}-Q2`,
      windowStartDay: 25,
      windowEndDay: end25_30,
      bogotaDay: day,
      bogotaYear: year,
      bogotaMonth: month,
      inWindow: day >= 25 && day <= end25_30,
      labelEs: `Quincena 2 (evalúa 15–${lastDay} · cobro 25 · reintentos 25–${end25_30}) · ${mm}/${year}`,
    };
  }

  const suffix = frequency === '3_months' ? '3M' : frequency === '6_months' ? '6M' : 'M';
  return {
    periodKey: `${year}-${mm}-${suffix}`,
    windowStartDay: 25,
    windowEndDay: end25_30,
    bogotaDay: day,
    bogotaYear: year,
    bogotaMonth: month,
    inWindow: day >= 25 && day <= end25_30,
    labelEs: `Ciclo ${suffix} (evalúa 15–${lastDay} · cobro 25 · reintentos 25–${end25_30}) · ${mm}/${year}`,
  };
}

function addMonthsYearMonth(year: number, month: number, monthsToAdd: number): { year: number; month: number } {
  const total = year * 12 + (month - 1) + monthsToAdd;
  return {
    year: Math.floor(total / 12),
    month: (total % 12) + 1,
  };
}

function getNextCycleStartMysqlUtc(
  frequency: string,
  now = new Date(),
  completedPeriodKey?: string | null
): string {
  const { year, month, day } = getBogotaDateParts(now);

  if (frequency === '15_days') {
    const completedQ1 = completedPeriodKey
      ? completedPeriodKey.endsWith('-Q1')
      : day <= 14;
    if (completedQ1) {
      return bogotaDateToMysqlUtc(year, month, 25, 9);
    }
    const next = addMonthsYearMonth(year, month, 1);
    return bogotaDateToMysqlUtc(next.year, next.month, 10, 9);
  }

  const monthsToAdd = frequency === '3_months' ? 3 : frequency === '6_months' ? 6 : 1;
  const next = addMonthsYearMonth(year, month, monthsToAdd);
  return bogotaDateToMysqlUtc(next.year, next.month, 25, 9);
}

function getNextRetryMysqlUtc(now = new Date()): string {
  const next = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  const { year, month, day } = getBogotaDateParts(next);
  return bogotaDateToMysqlUtc(year, month, day, 9);
}

type FailureCategory =
  | 'EXPIRED_OR_INVALID'
  | 'INSUFFICIENT_FUNDS'
  | 'TEMPORARY_DECLINE'
  | 'NETWORK_ERROR';

function classifyWompiFailure(rawMessage: string, isNetworkError = false): FailureCategory {
  if (isNetworkError) return 'NETWORK_ERROR';
  const msg = rawMessage.toLowerCase();

  const nonRecoverablePatterns = [
    'expired',
    'vencid',
    'expirad',
    'invalid card',
    'invalid_card',
    'tarjeta inválida',
    'tarjeta invalida',
    'invalid_payment_source',
    'payment_source_not_found',
    'token_invalid',
    'token inválido',
    'token invalido',
    'stolen',
    'robada',
    'lost',
    'perdida',
    'fraud',
    'fraude',
    'pick_up',
    'pickup',
    'account closed',
    'cuenta cerrada',
    'card_closed',
    'closed',
    'cerrada',
    'not_permitted',
    'restricted',
    'restringid',
    'blocked',
    'bloquead',
    'do_not_honor',
    'no encontrada',
    'not found',
  ];
  if (nonRecoverablePatterns.some((kw) => msg.includes(kw))) {
    return 'EXPIRED_OR_INVALID';
  }

  const insufficientPatterns = [
    'insufficient',
    'fondos insuficientes',
    'saldo',
    'cupo',
    'exceeds',
    'excede',
    'limit',
    'límite',
    'limite',
  ];
  if (insufficientPatterns.some((kw) => msg.includes(kw))) {
    return 'INSUFFICIENT_FUNDS';
  }

  return 'TEMPORARY_DECLINE';
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getSmtpConfig() {
  const host = (process.env.SMTP_HOST || '').trim();
  const user = (process.env.SMTP_USER || '').trim();
  const pass = process.env.SMTP_PASS || '';
  const portRaw = Number(process.env.SMTP_PORT || '465');
  const port = Number.isInteger(portRaw) && portRaw > 0 && portRaw <= 65535 ? portRaw : 465;
  const secureEnv = (process.env.SMTP_SECURE || '').trim().toLowerCase();
  const secure = secureEnv ? secureEnv === 'true' : port === 465;
  const from = (process.env.SMTP_FROM || user || '').trim();
  const adminEmail = (process.env.ADMIN_NOTIFY_EMAIL || '').trim();

  const configured =
    !isPlaceholderEnvValue(host) &&
    !isPlaceholderEnvValue(user) &&
    !isPlaceholderEnvValue(pass) &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(from.includes('<') ? (from.match(/<([^>]+)>/)?.[1] || '') : from);

  return {
    configured,
    host,
    port,
    secure,
    user,
    pass,
    from,
    adminEmail: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(adminEmail) ? adminEmail : '',
  };
}

let smtpTransporter: Transporter | null = null;
function getSmtpTransporter(): Transporter | null {
  const smtp = getSmtpConfig();
  if (!smtp.configured) return null;
  if (!smtpTransporter) {
    smtpTransporter = nodemailer.createTransport({
      host: smtp.host,
      port: smtp.port,
      secure: smtp.secure,
      auth: {
        user: smtp.user,
        pass: smtp.pass,
      },
      connectionTimeout: 8000,
      socketTimeout: 10000,
    });
  }
  return smtpTransporter;
}

function getDonatePagePublicUrl(): string {
  const fallback = 'https://nuevapagweb.enellugarsantisimo.com/#/dona';
  const configured = (process.env.APP_URL || '').trim();
  if (!configured || configured.startsWith('MY_')) return fallback;
  try {
    const parsed = new URL(configured);
    return parsed.protocol === 'https:' ? `${parsed.origin}/#/dona` : fallback;
  } catch {
    return fallback;
  }
}

function formatCOPPlain(amount: number): string {
  return new Intl.NumberFormat('es-CO', {
    style: 'currency',
    currency: 'COP',
    maximumFractionDigits: 0,
  }).format(amount);
}

async function recordAndSendNotification(params: {
  pool: Pool;
  subscriptionId: number;
  periodKey: string;
  recipientEmail: string;
  recipientName: string;
  maskedLabel: string;
  amountCOP: number;
  donationType: string;
  notificationType: 'PAYMENT_RETRYING' | 'UPDATE_REQUIRED' | 'PAYMENT_RECOVERED' | 'PAUSED_AFTER_GRACE';
  reasonEs: string;
}): Promise<'SENT' | 'PENDING_SMTP' | 'FAILED' | 'DUPLICATE'> {
  const {
    pool,
    subscriptionId,
    periodKey,
    recipientEmail,
    recipientName,
    maskedLabel,
    amountCOP,
    donationType,
    notificationType,
    reasonEs,
  } = params;

  const donateUrl = getDonatePagePublicUrl();
  const formattedAmount = formatCOPPlain(amountCOP);

  let subject = '';
  let headline = '';
  let bodyText = '';

  if (notificationType === 'UPDATE_REQUIRED') {
    subject = 'Actualiza tu método de pago · Iglesia En el Lugar Santísimo';
    headline = 'Necesitamos que actualices tu método de pago';
    bodyText =
      `Hola ${recipientName},\n\n` +
      `Intentamos procesar tu siembra recurrente de ${donationType} por ${formattedAmount} (${maskedLabel}), ` +
      `pero no fue posible debitarla (${reasonEs}).\n\n` +
      `Para continuar apoyando sin interrupciones, por favor actualiza tu tarjeta o cuenta Nequi durante los próximos 15 días en:\n${donateUrl}\n\n` +
      `No realizaremos cobros duplicados.\n\nDios te bendiga,\nIglesia En el Lugar Santísimo`;
  } else if (notificationType === 'PAYMENT_RECOVERED') {
    subject = 'Tu donación recurrente fue procesada · Iglesia En el Lugar Santísimo';
    headline = '¡Tu siembra recurrente quedó al día!';
    bodyText =
      `Hola ${recipientName},\n\n` +
      `Confirmamos que tu siembra de ${donationType} por ${formattedAmount} (${maskedLabel}) fue procesada correctamente.\n\n` +
      `Gracias por tu generosidad.\n\nDios te bendiga,\nIglesia En el Lugar Santísimo`;
  } else if (notificationType === 'PAUSED_AFTER_GRACE') {
    subject = 'Tu donación recurrente fue pausada · Iglesia En el Lugar Santísimo';
    headline = 'Pausamos temporalmente tu donación recurrente';
    bodyText =
      `Hola ${recipientName},\n\n` +
      `Pasaron 15 días sin poder actualizar tu método de pago (${maskedLabel}) para tu aporte de ${donationType} (${formattedAmount}). ` +
      `Por tu tranquilidad, pausamos los intentos automáticos.\n\n` +
      `Cuando desees reactivarla, puedes registrar un nuevo método en:\n${donateUrl}\n\nDios te bendiga,\nIglesia En el Lugar Santísimo`;
  } else {
    subject = 'Seguimos intentando tu donación recurrente · En el Lugar Santísimo';
    headline = 'No pudimos completar tu cobro hoy';
    bodyText =
      `Hola ${recipientName},\n\n` +
      `Hoy intentamos procesar tu siembra de ${donationType} por ${formattedAmount} (${maskedLabel}), pero fue rechazada temporalmente (${reasonEs}). ` +
      `Volveremos a intentarlo automáticamente en los próximos días sin cobrarte más de lo programado.\n\n` +
      `Si deseas actualizar tu método ahora:\n${donateUrl}\n\nIglesia En el Lugar Santísimo`;
  }

  const [insertRes] = await pool.execute<ResultSetHeader>(
    `INSERT IGNORE INTO wompi_notifications
      (subscription_id, period_key, recipient_email, notification_type, subject, body_text, delivery_status)
     VALUES (?, ?, ?, ?, ?, ?, 'PENDING_SMTP')`,
    [subscriptionId, periodKey, recipientEmail, notificationType, subject.slice(0, 200), bodyText]
  );

  if (insertRes.affectedRows === 0) {
    return 'DUPLICATE';
  }

  const notificationId = insertRes.insertId;
  const smtp = getSmtpConfig();
  const transporter = getSmtpTransporter();
  if (!smtp.configured || !transporter) {
    return 'PENDING_SMTP';
  }

  try {
    const safeHtml =
      `<div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;color:#1e293b;line-height:1.5;">` +
      `<div style="background:#306692;color:#ffffff;padding:20px 24px;border-radius:12px 12px 0 0;">` +
      `<h2 style="margin:0;font-size:18px;">${escapeHtml(headline)}</h2>` +
      `</div>` +
      `<div style="border:1px solid #e2e8f0;border-top:none;padding:24px;border-radius:0 0 12px 12px;">` +
      `<p>Hola <strong>${escapeHtml(recipientName)}</strong>,</p>` +
      `<p>${escapeHtml(bodyText.split('\n\n')[1] || '')}</p>` +
      `<p style="margin:20px 0;"><a href="${escapeHtml(donateUrl)}" style="display:inline-block;background:#306692;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:8px;font-weight:bold;">Actualizar método de pago</a></p>` +
      `<p style="font-size:12px;color:#64748b;">Iglesia En el Lugar Santísimo · Pagos seguros con Wompi Colombia</p>` +
      `</div></div>`;

    await transporter.sendMail({
      from: smtp.from,
      to: recipientEmail,
      cc: notificationType === 'UPDATE_REQUIRED' && smtp.adminEmail ? smtp.adminEmail : undefined,
      subject,
      text: bodyText,
      html: safeHtml,
    });

    await pool.execute(
      `UPDATE wompi_notifications SET delivery_status = 'SENT', sent_at = UTC_TIMESTAMP() WHERE id = ?`,
      [notificationId]
    );
    await pool.execute(
      `UPDATE wompi_subscriptions
       SET last_notified_at = UTC_TIMESTAMP(), last_notified_period_key = ?
       WHERE id = ?`,
      [periodKey, subscriptionId]
    );
    return 'SENT';
  } catch (mailErr) {
    const errText = mailErr instanceof Error ? mailErr.message : 'SMTP error';
    await pool.execute(
      `UPDATE wompi_notifications SET delivery_status = 'FAILED', delivery_error = ? WHERE id = ?`,
      [errText.slice(0, 240), notificationId]
    );
    return 'FAILED';
  }
}

function isPlaceholderEnvValue(val: string): boolean {
  return !val || val.startsWith('MY_') || val === 'undefined' || val === 'null';
}

function getDbConfig() {
  const databaseUrl = (process.env.DATABASE_URL || '').trim();
  const sslEnabled = (process.env.DB_SSL || '').trim().toLowerCase() === 'true';

  if (!isPlaceholderEnvValue(databaseUrl)) {
    return { mode: 'url' as const, uri: databaseUrl, sslEnabled };
  }

  const host = (process.env.DB_HOST || '').trim();
  const user = (process.env.DB_USER || '').trim();
  const password = process.env.DB_PASSWORD ?? '';
  const database = (process.env.DB_NAME || '').trim();
  const parsedPort = Number(process.env.DB_PORT || '3306');
  const port = Number.isInteger(parsedPort) && parsedPort > 0 && parsedPort <= 65535 ? parsedPort : 3306;

  if (
    !isPlaceholderEnvValue(host) &&
    !isPlaceholderEnvValue(user) &&
    !isPlaceholderEnvValue(database)
  ) {
    return { mode: 'fields' as const, host, port, user, password, database, sslEnabled };
  }

  return null;
}

function getCronSecret(): string {
  const secret = (process.env.CRON_SECRET || '').trim();
  if (isPlaceholderEnvValue(secret) || secret.length < 16) return '';
  return secret;
}

function verifyCronSecret(req: express.Request): boolean {
  const configured = getCronSecret();
  if (!configured) return false;
  const authHeader = (req.get('authorization') || '').trim();
  const bearerToken = authHeader.toLowerCase().startsWith('bearer ')
    ? authHeader.slice(7).trim()
    : '';
  const headerToken = (req.get('x-cron-secret') || '').trim();
  const provided = bearerToken || headerToken;
  if (!provided) return false;
  const a = Buffer.from(configured, 'utf8');
  const b = Buffer.from(provided, 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

let dbPool: Pool | null = null;
let dbSchemaPromise: Promise<void> | null = null;
let cronRunInProgress = false;

async function getReadyDbPool(): Promise<Pool | null> {
  const dbCfg = getDbConfig();
  if (!dbCfg) return null;

  if (!dbPool) {
    const sslOption = dbCfg.sslEnabled ? { rejectUnauthorized: true } : undefined;
    if (dbCfg.mode === 'url') {
      dbPool = mysql.createPool({
        uri: dbCfg.uri,
        connectionLimit: 5,
        waitForConnections: true,
        queueLimit: 20,
        timezone: 'Z',
        ssl: sslOption,
      });
    } else {
      dbPool = mysql.createPool({
        host: dbCfg.host,
        port: dbCfg.port,
        user: dbCfg.user,
        password: dbCfg.password,
        database: dbCfg.database,
        connectionLimit: 5,
        waitForConnections: true,
        queueLimit: 20,
        timezone: 'Z',
        ssl: sslOption,
      });
    }
  }

  if (!dbSchemaPromise) {
    dbSchemaPromise = (async () => {
      await dbPool!.query(`
        CREATE TABLE IF NOT EXISTS wompi_subscriptions (
          id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
          payment_source_id VARCHAR(64) NOT NULL,
          source_type ENUM('CARD', 'NEQUI') NOT NULL,
          masked_label VARCHAR(64) NOT NULL,
          customer_name VARCHAR(120) NOT NULL,
          customer_email VARCHAR(160) NOT NULL,
          donation_type VARCHAR(40) NOT NULL,
          amount_cop INT UNSIGNED NOT NULL,
          frequency ENUM('15_days', '1_month', '3_months', '6_months') NOT NULL,
          installments TINYINT UNSIGNED NOT NULL DEFAULT 1,
          status ENUM('ACTIVE', 'RETRYING', 'NEEDS_UPDATE', 'PAUSED', 'CANCELLED') NOT NULL DEFAULT 'ACTIVE',
          environment ENUM('sandbox', 'production') NOT NULL,
          next_charge_at DATETIME NOT NULL,
          last_charged_at DATETIME NULL,
          last_tx_id VARCHAR(120) NULL,
          last_tx_status VARCHAR(40) NULL,
          last_tx_reference VARCHAR(120) NULL,
          failed_attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
          failure_category VARCHAR(40) NULL,
          last_paid_period_key VARCHAR(32) NULL,
          current_cycle_key VARCHAR(32) NULL,
          first_failed_at DATETIME NULL,
          retry_deadline_at DATETIME NULL,
          last_notified_at DATETIME NULL,
          last_notified_period_key VARCHAR(32) NULL,
          last_error VARCHAR(255) NULL,
          processing_until DATETIME NULL,
          created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          UNIQUE KEY uniq_payment_source_id (payment_source_id),
          KEY idx_due_charges (status, next_charge_at),
          KEY idx_customer_email (customer_email)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
      await dbPool!.query(`
        CREATE TABLE IF NOT EXISTS wompi_subscription_charges (
          id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
          subscription_id BIGINT UNSIGNED NOT NULL,
          tx_id VARCHAR(120) NOT NULL,
          reference VARCHAR(120) NOT NULL,
          amount_in_cents BIGINT UNSIGNED NOT NULL,
          currency VARCHAR(8) NOT NULL DEFAULT 'COP',
          status VARCHAR(40) NOT NULL,
          status_message VARCHAR(255) NULL,
          trigger_source ENUM('INITIAL', 'AUTO_CRON', 'MANUAL') NOT NULL,
          period_key VARCHAR(32) NULL,
          failure_category VARCHAR(40) NULL,
          created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          UNIQUE KEY uniq_tx_id (tx_id),
          UNIQUE KEY uniq_reference (reference),
          KEY idx_subscription_id (subscription_id),
          KEY idx_sub_period (subscription_id, period_key),
          CONSTRAINT fk_wompi_charge_sub FOREIGN KEY (subscription_id)
            REFERENCES wompi_subscriptions(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
      await dbPool!.query(`
        CREATE TABLE IF NOT EXISTS wompi_notifications (
          id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
          subscription_id BIGINT UNSIGNED NOT NULL,
          period_key VARCHAR(32) NOT NULL,
          recipient_email VARCHAR(160) NOT NULL,
          notification_type ENUM('PAYMENT_RETRYING', 'UPDATE_REQUIRED', 'PAYMENT_RECOVERED', 'PAUSED_AFTER_GRACE') NOT NULL,
          subject VARCHAR(200) NOT NULL,
          body_text TEXT NOT NULL,
          delivery_status ENUM('SENT', 'PENDING_SMTP', 'FAILED') NOT NULL DEFAULT 'PENDING_SMTP',
          delivery_error VARCHAR(255) NULL,
          sent_at DATETIME NULL,
          created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          UNIQUE KEY uniq_sub_period_type (subscription_id, period_key, notification_type),
          KEY idx_delivery_status (delivery_status),
          CONSTRAINT fk_wompi_notif_sub FOREIGN KEY (subscription_id)
            REFERENCES wompi_subscriptions(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);

      // Idempotent upgrades for existing tables created before billing-window evaluation
      const [subCols] = await dbPool!.execute<RowDataPacket[]>(
        `SELECT COLUMN_NAME, COLUMN_TYPE FROM INFORMATION_SCHEMA.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'wompi_subscriptions'`
      );
      const existingSubCols = new Map<string, string>(
        subCols.map((r) => [String(r.COLUMN_NAME), String(r.COLUMN_TYPE)])
      );
      const statusType = existingSubCols.get('status') || '';
      if (!statusType.includes('RETRYING') || !statusType.includes('NEEDS_UPDATE')) {
        await dbPool!.query(
          `ALTER TABLE wompi_subscriptions
           MODIFY COLUMN status ENUM('ACTIVE', 'RETRYING', 'NEEDS_UPDATE', 'PAUSED', 'CANCELLED') NOT NULL DEFAULT 'ACTIVE'`
        );
      }
      const missingSubColumns: Array<[string, string]> = [
        ['failure_category', 'VARCHAR(40) NULL'],
        ['last_paid_period_key', 'VARCHAR(32) NULL'],
        ['current_cycle_key', 'VARCHAR(32) NULL'],
        ['first_failed_at', 'DATETIME NULL'],
        ['retry_deadline_at', 'DATETIME NULL'],
        ['last_notified_at', 'DATETIME NULL'],
        ['last_notified_period_key', 'VARCHAR(32) NULL'],
      ];
      for (const [colName, colDef] of missingSubColumns) {
        if (!existingSubCols.has(colName)) {
          await dbPool!.query(`ALTER TABLE wompi_subscriptions ADD COLUMN ${colName} ${colDef}`);
        }
      }

      const [chgCols] = await dbPool!.execute<RowDataPacket[]>(
        `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'wompi_subscription_charges'`
      );
      const existingChgCols = new Set(chgCols.map((r) => String(r.COLUMN_NAME)));
      if (!existingChgCols.has('period_key')) {
        await dbPool!.query(`ALTER TABLE wompi_subscription_charges ADD COLUMN period_key VARCHAR(32) NULL`);
        await dbPool!.query(`ALTER TABLE wompi_subscription_charges ADD KEY idx_sub_period (subscription_id, period_key)`);
      }
      if (!existingChgCols.has('failure_category')) {
        await dbPool!.query(`ALTER TABLE wompi_subscription_charges ADD COLUMN failure_category VARCHAR(40) NULL`);
      }

      // Donor user profile ecosystem tables (MySQL)
      await dbPool!.query(`
        CREATE TABLE IF NOT EXISTS donor_users (
          id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
          first_names VARCHAR(120) NOT NULL,
          last_names VARCHAR(120) NOT NULL,
          document_type ENUM('CC', 'CE', 'TI', 'PA', 'NIT', 'PPT') NOT NULL,
          document_number VARCHAR(40) NOT NULL,
          email VARCHAR(160) NOT NULL,
          phone VARCHAR(30) NOT NULL,
          password_hash VARCHAR(255) NOT NULL,
          status ENUM('ACTIVE', 'UNLINKED') NOT NULL DEFAULT 'ACTIVE',
          unlinked_at DATETIME NULL,
          last_login_at DATETIME NULL,
          created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          UNIQUE KEY uniq_donor_email (email),
          UNIQUE KEY uniq_donor_document (document_type, document_number),
          KEY idx_donor_status (status)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
      await dbPool!.query(`
        CREATE TABLE IF NOT EXISTS donor_sessions (
          id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
          user_id BIGINT UNSIGNED NOT NULL,
          token_hash CHAR(64) NOT NULL,
          expires_at DATETIME NOT NULL,
          created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          UNIQUE KEY uniq_donor_token_hash (token_hash),
          KEY idx_donor_session_user (user_id),
          KEY idx_donor_session_expires (expires_at),
          CONSTRAINT fk_donor_session_user FOREIGN KEY (user_id)
            REFERENCES donor_users(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
      await dbPool!.query(`
        CREATE TABLE IF NOT EXISTS donor_password_resets (
          id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
          user_id BIGINT UNSIGNED NOT NULL,
          token_hash CHAR(64) NOT NULL,
          code_hash CHAR(64) NOT NULL,
          attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
          expires_at DATETIME NOT NULL,
          used_at DATETIME NULL,
          created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          UNIQUE KEY uniq_donor_reset_token (token_hash),
          KEY idx_donor_reset_user (user_id),
          KEY idx_donor_reset_expires (expires_at),
          CONSTRAINT fk_donor_reset_user FOREIGN KEY (user_id)
            REFERENCES donor_users(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
      if (!existingSubCols.has('donor_user_id')) {
        await dbPool!.query(`ALTER TABLE wompi_subscriptions ADD COLUMN donor_user_id BIGINT UNSIGNED NULL`);
        await dbPool!.query(`ALTER TABLE wompi_subscriptions ADD KEY idx_donor_user_id (donor_user_id)`);
      }

      // Unified site-wide user history tables (Store orders, one-time donations, prayer/groups/care activities)
      await dbPool!.query(`
        CREATE TABLE IF NOT EXISTS user_orders (
          id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
          user_id BIGINT UNSIGNED NULL,
          order_code VARCHAR(40) NOT NULL,
          wompi_reference VARCHAR(120) NULL,
          tx_id VARCHAR(120) NULL,
          customer_name VARCHAR(120) NOT NULL,
          customer_email VARCHAR(160) NOT NULL,
          customer_phone VARCHAR(40) NOT NULL,
          delivery_method ENUM('pickup', 'bogota', 'nacional') NOT NULL DEFAULT 'pickup',
          shipping_address VARCHAR(240) NULL,
          shipping_city VARCHAR(80) NULL,
          items_json TEXT NOT NULL,
          subtotal_cop INT UNSIGNED NOT NULL DEFAULT 0,
          shipping_cop INT UNSIGNED NOT NULL DEFAULT 0,
          total_cop INT UNSIGNED NOT NULL DEFAULT 0,
          payment_method ENUM('WOMPI', 'WHATSAPP') NOT NULL DEFAULT 'WHATSAPP',
          status ENUM('PENDING', 'APPROVED', 'DECLINED', 'VOIDED', 'ERROR', 'REQUESTED') NOT NULL DEFAULT 'REQUESTED',
          fulfillment_status ENUM('PREPARANDO', 'PRODUCTO_DISPONIBLE', 'AGOTADO', 'YA_ENVIADO', 'EN_ENVIO', 'POR_ENTREGAR', 'ENTREGADO') NOT NULL DEFAULT 'PREPARANDO',
          carrier VARCHAR(60) NOT NULL DEFAULT 'Interrapidísimo',
          tracking_number VARCHAR(80) NULL,
          created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          UNIQUE KEY uniq_order_wompi_ref (wompi_reference),
          KEY idx_orders_user (user_id),
          KEY idx_orders_email (customer_email),
          KEY idx_orders_tx (tx_id),
          KEY idx_orders_status (status)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
      // Idempotently add new fulfillment/tracking columns for existing user_orders tables
      const [ordCols] = await dbPool!.query<RowDataPacket[]>(
        `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'user_orders'`
      );
      const existingOrdCols = new Set(ordCols.map((r) => String(r.COLUMN_NAME)));
      if (!existingOrdCols.has('fulfillment_status')) {
        await dbPool!.query(
          `ALTER TABLE user_orders ADD COLUMN fulfillment_status ENUM('PREPARANDO', 'PRODUCTO_DISPONIBLE', 'AGOTADO', 'YA_ENVIADO', 'EN_ENVIO', 'POR_ENTREGAR', 'ENTREGADO') NOT NULL DEFAULT 'PREPARANDO'`
        );
      }
      if (!existingOrdCols.has('carrier')) {
        await dbPool!.query(
          `ALTER TABLE user_orders ADD COLUMN carrier VARCHAR(60) NOT NULL DEFAULT 'Interrapidísimo'`
        );
      }
      if (!existingOrdCols.has('tracking_number')) {
        await dbPool!.query(
          `ALTER TABLE user_orders ADD COLUMN tracking_number VARCHAR(80) NULL`
        );
      }
      // Live store inventory synced with Google Sheets
      await dbPool!.query(`
        CREATE TABLE IF NOT EXISTS store_inventory (
          product_id VARCHAR(80) NOT NULL PRIMARY KEY,
          sku VARCHAR(60) NOT NULL DEFAULT '',
          category_sku VARCHAR(40) NOT NULL DEFAULT '',
          extra_field VARCHAR(240) NOT NULL DEFAULT '',
          custom_fields_json LONGTEXT NULL,
          product_name VARCHAR(160) NOT NULL,
          category VARCHAR(80) NOT NULL DEFAULT '',
          variant_label VARCHAR(160) NOT NULL DEFAULT '',
          product_description TEXT NULL,
          image_url VARCHAR(500) NOT NULL DEFAULT '',
          stock_initial INT UNSIGNED NOT NULL DEFAULT 0,
          stock_sold INT UNSIGNED NOT NULL DEFAULT 0,
          stock_available INT UNSIGNED NOT NULL DEFAULT 0,
          unit_price_cop INT UNSIGNED NOT NULL DEFAULT 0,
          product_status ENUM('PRODUCTO_DISPONIBLE', 'AGOTADO', 'EN_ENVIO') NOT NULL DEFAULT 'PRODUCTO_DISPONIBLE',
          updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
      // Idempotent migrations for existing Hostinger tables
      const [invColsRows] = await dbPool!.query<RowDataPacket[]>(
        `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'store_inventory'`
      );
      const existingInvCols = new Set(invColsRows.map((r) => String(r.COLUMN_NAME)));
      if (!existingInvCols.has('product_description')) {
        await dbPool!.query(`ALTER TABLE store_inventory ADD COLUMN product_description TEXT NULL AFTER variant_label`);
      }
      if (!existingInvCols.has('image_url')) {
        await dbPool!.query(`ALTER TABLE store_inventory ADD COLUMN image_url VARCHAR(500) NOT NULL DEFAULT '' AFTER product_description`);
      }
      if (!existingInvCols.has('sku')) {
        await dbPool!.query(`ALTER TABLE store_inventory ADD COLUMN sku VARCHAR(60) NOT NULL DEFAULT '' AFTER product_id`);
      }
      if (!existingInvCols.has('category_sku')) {
        await dbPool!.query(`ALTER TABLE store_inventory ADD COLUMN category_sku VARCHAR(40) NOT NULL DEFAULT '' AFTER sku`);
      }
      if (!existingInvCols.has('extra_field')) {
        await dbPool!.query(`ALTER TABLE store_inventory ADD COLUMN extra_field VARCHAR(240) NOT NULL DEFAULT '' AFTER category_sku`);
      }
      if (!existingInvCols.has('custom_fields_json')) {
        await dbPool!.query(`ALTER TABLE store_inventory ADD COLUMN custom_fields_json LONGTEXT NULL AFTER extra_field`);
      }
      // Custom products added by admin directly from the Store panel or Google Sheets
      await dbPool!.query(`
        CREATE TABLE IF NOT EXISTS store_custom_products (
          product_id VARCHAR(80) NOT NULL PRIMARY KEY,
          sku VARCHAR(60) NOT NULL DEFAULT '',
          name_es VARCHAR(160) NOT NULL,
          name_en VARCHAR(160) NOT NULL,
          category VARCHAR(40) NOT NULL DEFAULT 'hogar',
          subtitle_es VARCHAR(160) NOT NULL DEFAULT '',
          description_es TEXT NOT NULL,
          variants_json JSON NOT NULL,
          price_cop INT UNSIGNED NOT NULL DEFAULT 0,
          image_url VARCHAR(500) NOT NULL DEFAULT '',
          created_by VARCHAR(160) NULL,
          created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
      const [customColsRows] = await dbPool!.query<RowDataPacket[]>(
        `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'store_custom_products'`
      );
      const existingCustomCols = new Set(customColsRows.map((r) => String(r.COLUMN_NAME)));
      if (!existingCustomCols.has('sku')) {
        await dbPool!.query(`ALTER TABLE store_custom_products ADD COLUMN sku VARCHAR(60) NOT NULL DEFAULT '' AFTER product_id`);
      }
      // Uploaded store product images (stored as MEDIUMBLOB so photos survive Hostinger redeploys)
      await dbPool!.query(`
        CREATE TABLE IF NOT EXISTS store_product_images (
          image_id VARCHAR(64) NOT NULL PRIMARY KEY,
          product_id VARCHAR(80) NOT NULL DEFAULT '',
          mime_type VARCHAR(40) NOT NULL,
          image_data MEDIUMBLOB NOT NULL,
          created_by VARCHAR(160) NULL,
          created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          KEY idx_store_img_product (product_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
      await dbPool!.query(`
        CREATE TABLE IF NOT EXISTS user_donations (
          id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
          user_id BIGINT UNSIGNED NULL,
          reference VARCHAR(120) NOT NULL,
          tx_id VARCHAR(120) NULL,
          donation_type VARCHAR(60) NOT NULL DEFAULT 'Ofrenda',
          amount_cop INT UNSIGNED NOT NULL,
          customer_name VARCHAR(120) NOT NULL,
          customer_email VARCHAR(160) NOT NULL,
          customer_phone VARCHAR(40) NULL,
          status ENUM('PENDING', 'APPROVED', 'DECLINED', 'VOIDED', 'ERROR') NOT NULL DEFAULT 'PENDING',
          payment_method_type VARCHAR(40) NULL,
          created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          UNIQUE KEY uniq_donation_ref (reference),
          KEY idx_donations_user (user_id),
          KEY idx_donations_email (customer_email),
          KEY idx_donations_tx (tx_id),
          KEY idx_donations_status (status)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
      await dbPool!.query(`
        CREATE TABLE IF NOT EXISTS user_activities (
          id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
          user_id BIGINT UNSIGNED NULL,
          activity_type ENUM('PRAYER_REQUEST', 'LIFE_GROUP', 'PASTORAL_CARE', 'SERVING', 'OTHER') NOT NULL,
          title VARCHAR(160) NOT NULL,
          detail TEXT NULL,
          category VARCHAR(80) NULL,
          status ENUM('RECEIVED', 'IN_REVIEW', 'CONNECTED', 'CLOSED') NOT NULL DEFAULT 'RECEIVED',
          contact_name VARCHAR(120) NULL,
          contact_email VARCHAR(160) NULL,
          contact_phone VARCHAR(40) NULL,
          is_confidential TINYINT(1) NOT NULL DEFAULT 1,
          created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          KEY idx_activities_user (user_id),
          KEY idx_activities_email (contact_email),
          KEY idx_activities_type (activity_type),
          KEY idx_activities_status (status)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
    })().catch((err) => {
      dbSchemaPromise = null;
      throw err;
    });
  }

  await dbSchemaPromise;
  return dbPool;
}

interface SubscriptionRow extends RowDataPacket {
  id: number;
  payment_source_id: string;
  source_type: 'CARD' | 'NEQUI';
  masked_label: string;
  customer_name: string;
  customer_email: string;
  donation_type: string;
  amount_cop: number;
  frequency: string;
  installments: number;
  status: 'ACTIVE' | 'RETRYING' | 'NEEDS_UPDATE' | 'PAUSED' | 'CANCELLED';
  environment: 'sandbox' | 'production';
  next_charge_at: Date | string;
  last_charged_at: Date | string | null;
  last_tx_id: string | null;
  last_tx_status: string | null;
  last_tx_reference: string | null;
  failed_attempts: number;
  failure_category: string | null;
  last_paid_period_key: string | null;
  current_cycle_key: string | null;
  first_failed_at: Date | string | null;
  retry_deadline_at: Date | string | null;
  last_notified_at: Date | string | null;
  last_error: string | null;
  donor_user_id: number | null;
  created_at: Date | string;
}

interface DonorUserRow extends RowDataPacket {
  id: number;
  first_names: string;
  last_names: string;
  document_type: 'CC' | 'CE' | 'TI' | 'PA' | 'NIT' | 'PPT';
  document_number: string;
  email: string;
  phone: string;
  password_hash: string;
  status: 'ACTIVE' | 'UNLINKED';
  unlinked_at: Date | string | null;
  last_login_at: Date | string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

const ALLOWED_DOCUMENT_TYPES = new Set(['CC', 'CE', 'TI', 'PA', 'NIT', 'PPT']);
const DONOR_SESSION_TTL_DAYS = 7;
const authAttemptBuckets = new Map<string, { count: number; resetAt: number }>();

function checkAuthRateLimit(ipKey: string, maxAttempts = 20, windowMs = 15 * 60 * 1000): boolean {
  const now = Date.now();
  const current = authAttemptBuckets.get(ipKey);
  if (!current || current.resetAt <= now) {
    authAttemptBuckets.set(ipKey, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (current.count >= maxAttempts) {
    return false;
  }
  current.count += 1;
  return true;
}

function hashPassword(plainPassword: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(plainPassword, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

function verifyPassword(plainPassword: string, storedHash: string): boolean {
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, saltHex, hashHex] = parts;
  if (!saltHex || !hashHex) return false;
  try {
    const derived = crypto.scryptSync(plainPassword, saltHex, 64);
    const expected = Buffer.from(hashHex, 'hex');
    return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

function hashSessionToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

function extractBearerToken(req: express.Request): string {
  const header = (req.get('authorization') || '').trim();
  if (!header.toLowerCase().startsWith('bearer ')) return '';
  const token = header.slice(7).trim();
  return /^[a-f0-9]{64}$/.test(token) ? token : '';
}

function getStoreAdminEmailAllowlist(): string[] {
  const raw = (process.env.STORE_ADMIN_EMAILS || '').trim();
  if (raw) {
    const parsed = raw
      .split(',')
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean);
    if (parsed.length > 0) return parsed;
  }
  return ['enellugarsantisimo@gmail.com'];
}

function isEmailStoreAdmin(email: string | null | undefined): boolean {
  const normalized = String(email || '').trim().toLowerCase();
  if (!normalized) return false;
  return getStoreAdminEmailAllowlist().includes(normalized);
}

function serializeDonorUser(row: DonorUserRow) {
  return {
    id: Number(row.id),
    firstNames: row.first_names,
    lastNames: row.last_names,
    fullName: `${row.first_names} ${row.last_names}`.trim(),
    documentType: row.document_type,
    documentNumber: row.document_number,
    email: row.email,
    phone: row.phone,
    status: row.status,
    isStoreAdmin: isEmailStoreAdmin(row.email),
    unlinkedAt: row.unlinked_at,
    lastLoginAt: row.last_login_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function validateDonorProfileFields(body: Record<string, unknown>) {
  const firstNames = typeof body.firstNames === 'string' ? body.firstNames.trim().replace(/\s+/g, ' ').slice(0, 120) : '';
  const lastNames = typeof body.lastNames === 'string' ? body.lastNames.trim().replace(/\s+/g, ' ').slice(0, 120) : '';
  const documentType = typeof body.documentType === 'string' ? body.documentType.trim().toUpperCase() : '';
  const documentNumber =
    typeof body.documentNumber === 'string'
      ? body.documentNumber.trim().replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 40)
      : '';
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase().slice(0, 160) : '';
  const phone = typeof body.phone === 'string' ? body.phone.replace(/[^\d+\-\s()]/g, '').trim().slice(0, 30) : '';
  const phoneDigits = phone.replace(/\D/g, '');

  if (firstNames.length < 2) {
    return { error: 'Ingresa tus nombres (mínimo 2 caracteres).' };
  }
  if (lastNames.length < 2) {
    return { error: 'Ingresa tus apellidos (mínimo 2 caracteres).' };
  }
  if (!ALLOWED_DOCUMENT_TYPES.has(documentType)) {
    return { error: 'Selecciona un tipo de documento válido (CC, CE, TI, PA, NIT o PPT).' };
  }
  if (documentNumber.length < 4) {
    return { error: 'Ingresa un número de documento válido.' };
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { error: 'Ingresa un correo electrónico válido.' };
  }
  if (phoneDigits.length < 7 || phoneDigits.length > 15) {
    return { error: 'Ingresa un número de teléfono válido (entre 7 y 15 dígitos).' };
  }

  return {
    data: {
      firstNames,
      lastNames,
      documentType: documentType as DonorUserRow['document_type'],
      documentNumber,
      email,
      phone,
    },
  };
}

async function createDonorSession(pool: Pool, userId: number): Promise<string> {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashSessionToken(rawToken);
  const expiresAt = toMysqlUtcDateTime(new Date(Date.now() + DONOR_SESSION_TTL_DAYS * 24 * 60 * 60 * 1000));
  await pool.execute(
    `DELETE FROM donor_sessions WHERE expires_at <= UTC_TIMESTAMP()`
  ).catch(() => {});
  await pool.execute(
    `INSERT INTO donor_sessions (user_id, token_hash, expires_at) VALUES (?, ?, ?)`,
    [userId, tokenHash, expiresAt]
  );
  return rawToken;
}

async function getAuthenticatedDonor(req: express.Request): Promise<{ pool: Pool; user: DonorUserRow; tokenHash: string } | null> {
  if (!getDbConfig()) return null;
  const rawToken = extractBearerToken(req);
  if (!rawToken) return null;
  const pool = await getReadyDbPool();
  if (!pool) return null;
  const tokenHash = hashSessionToken(rawToken);
  const [rows] = await pool.execute<DonorUserRow[]>(
    `SELECT u.id, u.first_names, u.last_names, u.document_type, u.document_number,
            u.email, u.phone, u.password_hash, u.status, u.unlinked_at,
            u.last_login_at, u.created_at, u.updated_at
     FROM donor_sessions s
     INNER JOIN donor_users u ON u.id = s.user_id
     WHERE s.token_hash = ? AND s.expires_at > UTC_TIMESTAMP()
     LIMIT 1`,
    [tokenHash]
  );
  const user = rows[0];
  if (!user || user.status !== 'ACTIVE') return null;
  return { pool, user, tokenHash };
}

async function linkUnassignedSubscriptionsToDonor(pool: Pool, userId: number, email: string): Promise<void> {
  const normalizedEmail = email.toLowerCase();
  await pool.execute(
    `UPDATE wompi_subscriptions
     SET donor_user_id = ?
     WHERE donor_user_id IS NULL AND LOWER(customer_email) = ?`,
    [userId, normalizedEmail]
  );
  await pool.execute(
    `UPDATE user_orders
     SET user_id = ?
     WHERE user_id IS NULL AND LOWER(customer_email) = ?`,
    [userId, normalizedEmail]
  );
  await pool.execute(
    `UPDATE user_donations
     SET user_id = ?
     WHERE user_id IS NULL AND LOWER(customer_email) = ?`,
    [userId, normalizedEmail]
  );
  await pool.execute(
    `UPDATE user_activities
     SET user_id = ?
     WHERE user_id IS NULL AND contact_email IS NOT NULL AND LOWER(contact_email) = ?`,
    [userId, normalizedEmail]
  );
}

interface StoreOrderItemSnapshot {
  name: string;
  variant: string;
  qty: number;
  unitPriceCOP: number;
}

function normalizeTransactionStatus(rawStatus: string): 'PENDING' | 'APPROVED' | 'DECLINED' | 'VOIDED' | 'ERROR' {
  const upper = rawStatus.trim().toUpperCase();
  if (upper === 'APPROVED') return 'APPROVED';
  if (upper === 'DECLINED') return 'DECLINED';
  if (upper === 'VOIDED') return 'VOIDED';
  if (upper === 'ERROR') return 'ERROR';
  return 'PENDING';
}

function sanitizeOrderItems(rawItems: unknown): StoreOrderItemSnapshot[] {
  if (!Array.isArray(rawItems)) return [];
  const items: StoreOrderItemSnapshot[] = [];
  for (const entry of rawItems.slice(0, 30)) {
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Record<string, unknown>;
    const name = typeof obj.name === 'string' ? obj.name.trim().slice(0, 120) : '';
    const variant = typeof obj.variant === 'string' ? obj.variant.trim().slice(0, 80) : '';
    const qty = Number(obj.qty);
    const unitPriceCOP = Number(obj.unitPriceCOP);
    if (!name || !Number.isFinite(qty) || qty < 1 || qty > 100) continue;
    items.push({
      name,
      variant: variant || 'Estándar',
      qty: Math.floor(qty),
      unitPriceCOP: Number.isFinite(unitPriceCOP) && unitPriceCOP >= 0 ? Math.round(unitPriceCOP) : 0,
    });
  }
  return items;
}

async function fetchUserAccountSnapshot(pool: Pool, user: DonorUserRow) {
  const emailLower = user.email.toLowerCase();
  const [subscriptions, orderRows, donationRows, activityRows] = await Promise.all([
    fetchDonorSubscriptionsWithCharges(pool, user),
    pool.execute<RowDataPacket[]>(
      `SELECT id, order_code, wompi_reference, tx_id, customer_name, customer_email, customer_phone,
              delivery_method, shipping_address, shipping_city, items_json,
              subtotal_cop, shipping_cop, total_cop, payment_method, status,
              fulfillment_status, carrier, tracking_number, created_at, updated_at
       FROM user_orders
       WHERE user_id = ? OR (user_id IS NULL AND LOWER(customer_email) = ?)
       ORDER BY created_at DESC
       LIMIT 50`,
      [user.id, emailLower]
    ),
    pool.execute<RowDataPacket[]>(
      `SELECT id, reference, tx_id, donation_type, amount_cop, customer_name, customer_email,
              customer_phone, status, payment_method_type, created_at, updated_at
       FROM user_donations
       WHERE user_id = ? OR (user_id IS NULL AND LOWER(customer_email) = ?)
       ORDER BY created_at DESC
       LIMIT 50`,
      [user.id, emailLower]
    ),
    pool.execute<RowDataPacket[]>(
      `SELECT id, activity_type, title, detail, category, status, contact_name,
              contact_email, contact_phone, is_confidential, created_at, updated_at
       FROM user_activities
       WHERE user_id = ? OR (user_id IS NULL AND contact_email IS NOT NULL AND LOWER(contact_email) = ?)
       ORDER BY created_at DESC
       LIMIT 50`,
      [user.id, emailLower]
    ),
  ]);

  const orders = orderRows[0].map((r) => {
    let items: StoreOrderItemSnapshot[] = [];
    try {
      const parsed = JSON.parse(String(r.items_json || '[]'));
      items = sanitizeOrderItems(parsed);
    } catch {
      items = [];
    }
    return {
      id: Number(r.id),
      orderCode: String(r.order_code),
      wompiReference: r.wompi_reference ? String(r.wompi_reference) : null,
      txId: r.tx_id ? String(r.tx_id) : null,
      customerName: String(r.customer_name),
      customerEmail: String(r.customer_email),
      customerPhone: String(r.customer_phone),
      deliveryMethod: String(r.delivery_method) as 'pickup' | 'bogota' | 'nacional',
      shippingAddress: r.shipping_address ? String(r.shipping_address) : null,
      shippingCity: r.shipping_city ? String(r.shipping_city) : null,
      items,
      subtotalCOP: Number(r.subtotal_cop || 0),
      shippingCOP: Number(r.shipping_cop || 0),
      totalCOP: Number(r.total_cop || 0),
      paymentMethod: String(r.payment_method) as 'WOMPI' | 'WHATSAPP',
      status: String(r.status) as 'PENDING' | 'APPROVED' | 'DECLINED' | 'VOIDED' | 'ERROR' | 'REQUESTED',
      fulfillmentStatus: String(r.fulfillment_status || 'PREPARANDO') as
        | 'PREPARANDO'
        | 'PRODUCTO_DISPONIBLE'
        | 'AGOTADO'
        | 'YA_ENVIADO'
        | 'EN_ENVIO'
        | 'POR_ENTREGAR'
        | 'ENTREGADO',
      carrier: r.carrier ? String(r.carrier) : 'Interrapidísimo',
      trackingNumber: r.tracking_number ? String(r.tracking_number) : null,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    };
  });

  const donations = donationRows[0].map((r) => ({
    id: Number(r.id),
    reference: String(r.reference),
    txId: r.tx_id ? String(r.tx_id) : null,
    donationType: String(r.donation_type),
    amountCOP: Number(r.amount_cop || 0),
    customerName: String(r.customer_name),
    customerEmail: String(r.customer_email),
    customerPhone: r.customer_phone ? String(r.customer_phone) : null,
    status: String(r.status) as 'PENDING' | 'APPROVED' | 'DECLINED' | 'VOIDED' | 'ERROR',
    paymentMethodType: r.payment_method_type ? String(r.payment_method_type) : null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));

  const activities = activityRows[0].map((r) => ({
    id: Number(r.id),
    activityType: String(r.activity_type) as 'PRAYER_REQUEST' | 'LIFE_GROUP' | 'PASTORAL_CARE' | 'SERVING' | 'OTHER',
    title: String(r.title),
    detail: r.detail ? String(r.detail) : null,
    category: r.category ? String(r.category) : null,
    status: String(r.status) as 'RECEIVED' | 'IN_REVIEW' | 'CONNECTED' | 'CLOSED',
    contactName: r.contact_name ? String(r.contact_name) : null,
    contactEmail: r.contact_email ? String(r.contact_email) : null,
    contactPhone: r.contact_phone ? String(r.contact_phone) : null,
    isConfidential: Boolean(r.is_confidential),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));

  return { subscriptions, orders, donations, activities };
}

async function fetchDonorSubscriptionsWithCharges(pool: Pool, user: DonorUserRow) {
  const [subs] = await pool.execute<SubscriptionRow[]>(
    `SELECT id, payment_source_id, source_type, masked_label, customer_name, customer_email,
            donation_type, amount_cop, frequency, installments, status, environment,
            next_charge_at, last_charged_at, last_tx_id, last_tx_status, last_tx_reference,
            failed_attempts, failure_category, last_paid_period_key, current_cycle_key,
            retry_deadline_at, last_notified_at, last_error, donor_user_id, created_at
     FROM wompi_subscriptions
     WHERE donor_user_id = ?
        OR (donor_user_id IS NULL AND LOWER(customer_email) = ?)
     ORDER BY created_at DESC
     LIMIT 50`,
    [user.id, user.email.toLowerCase()]
  );

  if (subs.length === 0) return [];

  const subIds = subs.map((s) => Number(s.id));
  const placeholders = subIds.map(() => '?').join(',');
  const [chargeRows] = await pool.execute<RowDataPacket[]>(
    `SELECT id, subscription_id, tx_id, reference, amount_in_cents, currency, status,
            status_message, trigger_source, period_key, created_at
     FROM wompi_subscription_charges
     WHERE subscription_id IN (${placeholders})
     ORDER BY created_at DESC
     LIMIT 100`,
    subIds
  );

  const chargesBySub = new Map<number, Array<{
    id: number;
    txId: string;
    reference: string;
    amountCOP: number;
    status: string;
    statusMessage: string | null;
    triggerSource: string;
    periodKey: string | null;
    createdAt: Date | string;
  }>>();

  for (const c of chargeRows) {
    const sid = Number(c.subscription_id);
    if (!chargesBySub.has(sid)) chargesBySub.set(sid, []);
    const list = chargesBySub.get(sid)!;
    if (list.length < 10) {
      list.push({
        id: Number(c.id),
        txId: String(c.tx_id),
        reference: String(c.reference),
        amountCOP: Math.round(Number(c.amount_in_cents || 0) / 100),
        status: String(c.status),
        statusMessage: c.status_message ? String(c.status_message) : null,
        triggerSource: String(c.trigger_source),
        periodKey: c.period_key ? String(c.period_key) : null,
        createdAt: c.created_at,
      });
    }
  }

  return subs.map((s) => ({
    id: Number(s.id),
    paymentSourceId: s.payment_source_id,
    sourceType: s.source_type,
    maskedLabel: s.masked_label,
    customerName: s.customer_name,
    customerEmail: s.customer_email,
    donationType: s.donation_type,
    amountCOP: Number(s.amount_cop),
    frequency: s.frequency,
    installments: Number(s.installments || 1),
    status: s.status,
    environment: s.environment,
    nextChargeAt: s.next_charge_at,
    lastChargedAt: s.last_charged_at,
    lastTxId: s.last_tx_id,
    lastTxStatus: s.last_tx_status,
    lastTxReference: s.last_tx_reference,
    failedAttempts: Number(s.failed_attempts || 0),
    failureCategory: s.failure_category,
    retryDeadlineAt: s.retry_deadline_at,
    lastError: s.last_error,
    createdAt: s.created_at,
    charges: chargesBySub.get(Number(s.id)) || [],
  }));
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

function buildSafeRedirectUrl(req: express.Request, targetHash: 'dona' | 'tienda' | 'cuenta' = 'dona'): string {
  const safeHash = targetHash === 'tienda' || targetHash === 'cuenta' ? targetHash : 'dona';
  const matchedOrigin = getAllowedCorsOrigin(req.get('origin'));
  if (matchedOrigin) {
    return `${matchedOrigin}/#/${safeHash}`;
  }
  const configuredAppUrl = (process.env.APP_URL || '').trim();
  if (configuredAppUrl && !configuredAppUrl.startsWith('MY_')) {
    try {
      const parsed = new URL(configuredAppUrl);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return `${parsed.origin}/#/${safeHash}`;
      }
    } catch {
      // Fallback below
    }
  }
  const forwardedProto = req.get('x-forwarded-proto')?.split(',')[0]?.trim();
  const protocol = forwardedProto === 'https' || req.protocol === 'https' ? 'https' : 'http';
  const host = req.get('x-forwarded-host')?.split(',')[0]?.trim() || req.get('host') || 'localhost:3000';
  return `${protocol}://${host}/#/${safeHash}`;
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
  app.use('/api/store/admin/upload-image', express.json({ limit: '5mb' }));
  app.use('/api/store/webhook/sheets-sync', express.json({ limit: '2mb' }));
  app.use('/api/store/admin/sync-inventory', express.json({ limit: '2mb' }));
  app.use(express.json({ limit: '100kb' }));

  app.use('/api', (req, res, next) => {
    const allowedOrigin = getAllowedCorsOrigin(req.get('origin'));
    if (allowedOrigin) {
      res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      if (req.method === 'OPTIONS') {
        return res.status(204).end();
      }
    }
    return next();
  });

  // =========================================================================
  // DONOR USER PROFILE & SELF-SERVICE RECURRING SUBSCRIPTION MANAGEMENT (MySQL)
  // =========================================================================

  app.post('/api/donor-auth/register', async (req, res) => {
    const ipKey = `reg:${req.ip || 'unknown'}`;
    if (!checkAuthRateLimit(ipKey, 15, 15 * 60 * 1000)) {
      return res.status(429).json({ error: 'Demasiados intentos. Espera unos minutos e intenta de nuevo.' });
    }
    if (!getDbConfig()) {
      return res.status(503).json({
        error: 'La base de datos MySQL no está configurada en este entorno.',
      });
    }

    const validation = validateDonorProfileFields(req.body ?? {});
    if ('error' in validation) {
      return res.status(400).json({ error: validation.error });
    }
    const { firstNames, lastNames, documentType, documentNumber, email, phone } = validation.data;
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (password.length < 8 || password.length > 128) {
      return res.status(400).json({ error: 'La contraseña debe tener entre 8 y 128 caracteres.' });
    }

    try {
      const pool = await getReadyDbPool();
      if (!pool) return res.status(503).json({ error: 'Base de datos no disponible.' });

      const [existing] = await pool.execute<RowDataPacket[]>(
        `SELECT email, document_type, document_number FROM donor_users
         WHERE email = ? OR REPLACE(REPLACE(REPLACE(document_number, '.', ''), '-', ''), ' ', '') = ?
         LIMIT 1`,
        [email, documentNumber]
      );
      if (existing.length > 0) {
        const match = existing[0];
        if (String(match.email).toLowerCase() === email) {
          return res.status(409).json({ error: 'Ya existe una cuenta registrada con este correo electrónico.' });
        }
        return res.status(409).json({ error: 'Ya existe una cuenta registrada con este número de cédula o documento.' });
      }

      const passwordHash = hashPassword(password);
      const [insertRes] = await pool.execute<ResultSetHeader>(
        `INSERT INTO donor_users
          (first_names, last_names, document_type, document_number, email, phone, password_hash, status, last_login_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'ACTIVE', UTC_TIMESTAMP())`,
        [firstNames, lastNames, documentType, documentNumber, email, phone, passwordHash]
      );
      const userId = insertRes.insertId;

      // Link any previous recurring subscriptions with matching email that aren't bound to another account
      await linkUnassignedSubscriptionsToDonor(pool, userId, email);

      const sessionToken = await createDonorSession(pool, userId);
      const [userRows] = await pool.execute<DonorUserRow[]>(
        `SELECT id, first_names, last_names, document_type, document_number,
                email, phone, password_hash, status, unlinked_at,
                last_login_at, created_at, updated_at
         FROM donor_users WHERE id = ? LIMIT 1`,
        [userId]
      );
      const user = userRows[0];
      const snapshot = await fetchUserAccountSnapshot(pool, user);

      return res.status(201).json({
        sessionToken,
        user: serializeDonorUser(user),
        ...snapshot,
      });
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code === 'ER_DUP_ENTRY') {
        return res.status(409).json({ error: 'El correo o documento ya se encuentra registrado.' });
      }
      console.error('Donor register error:', err instanceof Error ? err.message : err);
      return res.status(500).json({ error: 'No fue posible crear tu perfil en este momento.' });
    }
  });

  app.post('/api/donor-auth/login', async (req, res) => {
    const ipKey = `login:${req.ip || 'unknown'}`;
    if (!checkAuthRateLimit(ipKey, 20, 15 * 60 * 1000)) {
      return res.status(429).json({ error: 'Demasiados intentos de inicio de sesión. Espera unos minutos.' });
    }
    if (!getDbConfig()) {
      return res.status(503).json({
        error: 'La base de datos MySQL no está configurada en este entorno.',
      });
    }

    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase().slice(0, 160) : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !password) {
      return res.status(400).json({ error: 'Ingresa tu correo electrónico y contraseña.' });
    }

    try {
      const pool = await getReadyDbPool();
      if (!pool) return res.status(503).json({ error: 'Base de datos no disponible.' });

      const [rows] = await pool.execute<DonorUserRow[]>(
        `SELECT id, first_names, last_names, document_type, document_number,
                email, phone, password_hash, status, unlinked_at,
                last_login_at, created_at, updated_at
         FROM donor_users WHERE email = ? LIMIT 1`,
        [email]
      );
      const user = rows[0];
      if (!user || !verifyPassword(password, user.password_hash)) {
        return res.status(401).json({ error: 'Correo o contraseña incorrectos.' });
      }

      if (user.status === 'UNLINKED') {
        return res.status(403).json({
          accountUnlinked: true,
          error: 'Esta cuenta se encuentra desvinculada. Todos tus cobros recurrentes fueron cancelados. Si deseas volver, puedes reactivar tu perfil.',
        });
      }

      await pool.execute(
        `UPDATE donor_users SET last_login_at = UTC_TIMESTAMP() WHERE id = ?`,
        [user.id]
      );
      await linkUnassignedSubscriptionsToDonor(pool, Number(user.id), user.email);
      const sessionToken = await createDonorSession(pool, Number(user.id));
      const snapshot = await fetchUserAccountSnapshot(pool, user);

      return res.json({
        sessionToken,
        user: serializeDonorUser(user),
        ...snapshot,
      });
    } catch (err) {
      console.error('Donor login error:', err instanceof Error ? err.message : err);
      return res.status(500).json({ error: 'No fue posible iniciar sesión en este momento.' });
    }
  });

  app.post('/api/donor-auth/reactivate', async (req, res) => {
    const ipKey = `reactivate:${req.ip || 'unknown'}`;
    if (!checkAuthRateLimit(ipKey, 10, 15 * 60 * 1000)) {
      return res.status(429).json({ error: 'Demasiados intentos. Espera unos minutos.' });
    }
    if (!getDbConfig()) {
      return res.status(503).json({ error: 'Base de datos MySQL no configurada.' });
    }

    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase().slice(0, 160) : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !password) {
      return res.status(400).json({ error: 'Ingresa tu correo y contraseña para reactivar tu perfil.' });
    }

    try {
      const pool = await getReadyDbPool();
      if (!pool) return res.status(503).json({ error: 'Base de datos no disponible.' });

      const [rows] = await pool.execute<DonorUserRow[]>(
        `SELECT id, first_names, last_names, document_type, document_number,
                email, phone, password_hash, status, unlinked_at,
                last_login_at, created_at, updated_at
         FROM donor_users WHERE email = ? LIMIT 1`,
        [email]
      );
      const user = rows[0];
      if (!user || !verifyPassword(password, user.password_hash)) {
        return res.status(401).json({ error: 'Correo o contraseña incorrectos.' });
      }

      await pool.execute(
        `UPDATE donor_users SET status = 'ACTIVE', unlinked_at = NULL, last_login_at = UTC_TIMESTAMP() WHERE id = ?`,
        [user.id]
      );
      user.status = 'ACTIVE';
      user.unlinked_at = null;
      const sessionToken = await createDonorSession(pool, Number(user.id));
      const snapshot = await fetchUserAccountSnapshot(pool, user);

      return res.json({
        sessionToken,
        user: serializeDonorUser(user),
        ...snapshot,
      });
    } catch (err) {
      console.error('Donor reactivate error:', err instanceof Error ? err.message : err);
      return res.status(500).json({ error: 'No fue posible reactivar el perfil.' });
    }
  });

  app.post('/api/donor-auth/logout', async (req, res) => {
    try {
      const rawToken = extractBearerToken(req);
      if (rawToken && getDbConfig()) {
        const pool = await getReadyDbPool();
        if (pool) {
          await pool.execute(`DELETE FROM donor_sessions WHERE token_hash = ?`, [hashSessionToken(rawToken)]);
        }
      }
    } catch {
      // Ignore logout cleanup error
    }
    return res.json({ loggedOut: true });
  });

  app.get('/api/donor-auth/me', async (req, res) => {
    try {
      const auth = await getAuthenticatedDonor(req);
      if (!auth) {
        return res.status(401).json({ error: 'Sesión no válida o expirada.' });
      }
      const snapshot = await fetchUserAccountSnapshot(auth.pool, auth.user);
      return res.json({
        user: serializeDonorUser(auth.user),
        ...snapshot,
      });
    } catch (err) {
      console.error('Donor me error:', err instanceof Error ? err.message : err);
      return res.status(500).json({ error: 'No fue posible cargar tu perfil.' });
    }
  });

  app.put('/api/donor-auth/profile', async (req, res) => {
    try {
      const auth = await getAuthenticatedDonor(req);
      if (!auth) {
        return res.status(401).json({ error: 'Sesión no válida o expirada.' });
      }

      // SECURITY: Email, document type, and document number are strictly immutable after registration.
      const body = req.body ?? {};
      const firstNames = typeof body.firstNames === 'string' ? body.firstNames.trim().slice(0, 120) : '';
      const lastNames = typeof body.lastNames === 'string' ? body.lastNames.trim().slice(0, 120) : '';
      const phone = typeof body.phone === 'string' ? body.phone.replace(/[^\d+\-\s()]/g, '').trim().slice(0, 30) : '';

      if (firstNames.length < 2 || lastNames.length < 2) {
        return res.status(400).json({ error: 'Ingresa tus nombres y apellidos completos.' });
      }
      if (phone.replace(/\D/g, '').length < 7) {
        return res.status(400).json({ error: 'Ingresa un número de teléfono válido.' });
      }

      const lockedEmail = auth.user.email.toLowerCase();
      await auth.pool.execute(
        `UPDATE donor_users
         SET first_names = ?, last_names = ?, phone = ?
         WHERE id = ?`,
        [firstNames, lastNames, phone, auth.user.id]
      );

      // Keep display name aligned on linked records (email never changes)
      const fullName = `${firstNames} ${lastNames}`.trim().slice(0, 120);
      await Promise.all([
        auth.pool.execute(
          `UPDATE wompi_subscriptions
           SET customer_name = ?, donor_user_id = ?
           WHERE donor_user_id = ? OR (donor_user_id IS NULL AND LOWER(customer_email) = ?)`,
          [fullName, auth.user.id, auth.user.id, lockedEmail]
        ),
        auth.pool.execute(
          `UPDATE user_orders
           SET customer_name = ?, user_id = ?
           WHERE user_id = ? OR (user_id IS NULL AND LOWER(customer_email) = ?)`,
          [fullName, auth.user.id, auth.user.id, lockedEmail]
        ),
        auth.pool.execute(
          `UPDATE user_donations
           SET customer_name = ?, user_id = ?
           WHERE user_id = ? OR (user_id IS NULL AND LOWER(customer_email) = ?)`,
          [fullName, auth.user.id, auth.user.id, lockedEmail]
        ),
        auth.pool.execute(
          `UPDATE user_activities
           SET contact_name = COALESCE(contact_name, ?), user_id = ?
           WHERE user_id = ? OR (user_id IS NULL AND contact_email IS NOT NULL AND LOWER(contact_email) = ?)`,
          [fullName, auth.user.id, auth.user.id, lockedEmail]
        ),
      ]);

      const [updatedRows] = await auth.pool.execute<DonorUserRow[]>(
        `SELECT id, first_names, last_names, document_type, document_number,
                email, phone, password_hash, status, unlinked_at,
                last_login_at, created_at, updated_at
         FROM donor_users WHERE id = ? LIMIT 1`,
        [auth.user.id]
      );
      const updatedUser = updatedRows[0];
      const snapshot = await fetchUserAccountSnapshot(auth.pool, updatedUser);

      return res.json({
        user: serializeDonorUser(updatedUser),
        ...snapshot,
      });
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code === 'ER_DUP_ENTRY') {
        return res.status(409).json({ error: 'El correo o documento ya está registrado en otra cuenta.' });
      }
      console.error('Donor profile update error:', err instanceof Error ? err.message : err);
      return res.status(500).json({ error: 'No fue posible actualizar tus datos.' });
    }
  });

  app.put('/api/donor-auth/password', async (req, res) => {
    try {
      const auth = await getAuthenticatedDonor(req);
      if (!auth) {
        return res.status(401).json({ error: 'Sesión no válida o expirada.' });
      }
      const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
      const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
      if (!currentPassword || !verifyPassword(currentPassword, auth.user.password_hash)) {
        return res.status(403).json({ error: 'La contraseña actual no es correcta.' });
      }
      if (newPassword.length < 8 || newPassword.length > 128) {
        return res.status(400).json({ error: 'La nueva contraseña debe tener entre 8 y 128 caracteres.' });
      }

      const nextHash = hashPassword(newPassword);
      await auth.pool.execute(`UPDATE donor_users SET password_hash = ? WHERE id = ?`, [nextHash, auth.user.id]);
      await auth.pool.execute(
        `DELETE FROM donor_sessions WHERE user_id = ? AND token_hash <> ?`,
        [auth.user.id, auth.tokenHash]
      );

      return res.json({ updated: true });
    } catch (err) {
      console.error('Donor password update error:', err instanceof Error ? err.message : err);
      return res.status(500).json({ error: 'No fue posible cambiar la contraseña.' });
    }
  });

  app.post('/api/donor-auth/forgot-password', async (req, res) => {
    const ipKey = `forgot:${req.ip || 'unknown'}`;
    if (!checkAuthRateLimit(ipKey, 8, 15 * 60 * 1000)) {
      return res.status(429).json({ error: 'Demasiados intentos de recuperación. Espera unos minutos.' });
    }
    if (!getDbConfig()) {
      return res.status(503).json({
        error: 'La base de datos MySQL no está configurada en este entorno.',
      });
    }

    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase().slice(0, 160) : '';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'Ingresa un correo electrónico válido.' });
    }

    const smtp = getSmtpConfig();
    const transporter = getSmtpTransporter();
    if (!smtp.configured || !transporter) {
      return res.json({
        requested: true,
        smtpConfigured: false,
        message:
          'El envío automático de correos aún no está configurado en el servidor. Mientras activamos el correo institucional, puedes solicitar el restablecimiento por WhatsApp con Tesorería.',
      });
    }

    const neutralResponse = {
      requested: true,
      smtpConfigured: true,
      message:
        'Si este correo está registrado, enviamos un código de 6 dígitos y un enlace de recuperación (válidos por 30 minutos). Revisa también tu carpeta de spam.',
    };

    try {
      const pool = await getReadyDbPool();
      if (!pool) return res.status(503).json({ error: 'Base de datos no disponible.' });

      const [rows] = await pool.execute<DonorUserRow[]>(
        `SELECT id, first_names, email, status FROM donor_users WHERE email = ? LIMIT 1`,
        [email]
      );
      const user = rows[0];
      if (!user) {
        return res.json(neutralResponse);
      }

      const rawToken = crypto.randomBytes(32).toString('hex');
      const tokenHash = hashSessionToken(rawToken);
      const recoveryCode = String(crypto.randomInt(100000, 1000000));
      const codeHash = hashSessionToken(`${user.email.toLowerCase()}:${recoveryCode}`);
      const expiresAt = toMysqlUtcDateTime(new Date(Date.now() + 30 * 60 * 1000));

      // Invalidate previous unused reset tokens for this user
      await pool.execute(
        `DELETE FROM donor_password_resets WHERE user_id = ? OR expires_at <= UTC_TIMESTAMP()`,
        [user.id]
      );
      await pool.execute(
        `INSERT INTO donor_password_resets (user_id, token_hash, code_hash, expires_at)
         VALUES (?, ?, ?, ?)`,
        [user.id, tokenHash, codeHash, expiresAt]
      );

      const donateUrl = getDonatePagePublicUrl();
      const resetUrl = `${donateUrl}?resetToken=${encodeURIComponent(rawToken)}`;
      const subject = 'Recuperación de contraseña · Iglesia En el Lugar Santísimo';
      const textBody =
        `Hola ${user.first_names},\n\n` +
        `Recibimos una solicitud para restablecer la contraseña de tu perfil de donante.\n\n` +
        `Tu código de recuperación es: ${recoveryCode}\n\n` +
        `También puedes abrir este enlace directo (válido por 30 minutos):\n${resetUrl}\n\n` +
        `Si no realizaste esta solicitud, puedes ignorar este mensaje.\n\n` +
        `Dios te bendiga,\nIglesia En el Lugar Santísimo`;

      const htmlBody =
        `<div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;color:#1e293b;line-height:1.5;">` +
        `<div style="background:#306692;color:#ffffff;padding:20px 24px;border-radius:12px 12px 0 0;">` +
        `<h2 style="margin:0;font-size:18px;">Recuperación de contraseña</h2>` +
        `</div>` +
        `<div style="border:1px solid #e2e8f0;border-top:none;padding:24px;border-radius:0 0 12px 12px;">` +
        `<p>Hola <strong>${escapeHtml(user.first_names)}</strong>,</p>` +
        `<p>Recibimos una solicitud para restablecer la contraseña de tu perfil de donante.</p>` +
        `<div style="background:#f0f6fd;border:1px solid #cbd5e1;border-radius:10px;padding:14px 18px;text-align:center;margin:18px 0;">` +
        `<p style="margin:0 0 4px;font-size:12px;color:#475569;">Código de recuperación (válido por 30 minutos)</p>` +
        `<p style="margin:0;font-size:26px;font-weight:bold;letter-spacing:4px;color:#306692;">${escapeHtml(recoveryCode)}</p>` +
        `</div>` +
        `<p style="margin:20px 0;"><a href="${escapeHtml(resetUrl)}" style="display:inline-block;background:#306692;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:8px;font-weight:bold;">Restablecer contraseña</a></p>` +
        `<p style="font-size:12px;color:#64748b;">Si no solicitaste este cambio, ignora este correo. Tu cuenta sigue segura.</p>` +
        `</div></div>`;

      await transporter.sendMail({
        from: smtp.from,
        to: user.email,
        subject,
        text: textBody,
        html: htmlBody,
      });

      return res.json(neutralResponse);
    } catch (err) {
      console.error('Donor forgot-password error:', err instanceof Error ? err.message : err);
      return res.json(neutralResponse);
    }
  });

  app.post('/api/donor-auth/reset-password', async (req, res) => {
    const ipKey = `reset:${req.ip || 'unknown'}`;
    if (!checkAuthRateLimit(ipKey, 12, 15 * 60 * 1000)) {
      return res.status(429).json({ error: 'Demasiados intentos. Espera unos minutos.' });
    }
    if (!getDbConfig()) {
      return res.status(503).json({
        error: 'La base de datos MySQL no está configurada en este entorno.',
      });
    }

    const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase().slice(0, 160) : '';
    const code = typeof req.body?.code === 'string' ? req.body.code.replace(/\D/g, '').slice(0, 6) : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

    if (newPassword.length < 8 || newPassword.length > 128) {
      return res.status(400).json({ error: 'La nueva contraseña debe tener entre 8 y 128 caracteres.' });
    }
    if (!token && (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || code.length !== 6)) {
      return res.status(400).json({
        error: 'Ingresa tu correo y el código de 6 dígitos (o abre el enlace enviado a tu correo).',
      });
    }

    try {
      const pool = await getReadyDbPool();
      if (!pool) return res.status(503).json({ error: 'Base de datos no disponible.' });

      interface ResetRow extends RowDataPacket {
        id: number;
        user_id: number;
        code_hash: string;
        attempts: number;
      }

      let resetRow: ResetRow | undefined;

      if (token) {
        if (!/^[a-f0-9]{64}$/.test(token)) {
          return res.status(400).json({ error: 'El enlace de recuperación no es válido o expiró.' });
        }
        const tokenHash = hashSessionToken(token);
        const [rows] = await pool.execute<ResetRow[]>(
          `SELECT id, user_id, code_hash, attempts
           FROM donor_password_resets
           WHERE token_hash = ? AND used_at IS NULL AND expires_at > UTC_TIMESTAMP()
           LIMIT 1`,
          [tokenHash]
        );
        resetRow = rows[0];
        if (!resetRow) {
          return res.status(400).json({ error: 'El enlace de recuperación no es válido o ya expiró. Solicita uno nuevo.' });
        }
      } else {
        const [rows] = await pool.execute<ResetRow[]>(
          `SELECT r.id, r.user_id, r.code_hash, r.attempts
           FROM donor_password_resets r
           INNER JOIN donor_users u ON u.id = r.user_id
           WHERE u.email = ? AND r.used_at IS NULL AND r.expires_at > UTC_TIMESTAMP()
           ORDER BY r.created_at DESC
           LIMIT 1`,
          [email]
        );
        resetRow = rows[0];
        if (!resetRow) {
          return res.status(400).json({ error: 'Código inválido o expirado. Solicita un nuevo código.' });
        }
        if (Number(resetRow.attempts) >= 5) {
          return res.status(429).json({ error: 'Superaste el límite de intentos para este código. Solicita uno nuevo.' });
        }
        const providedCodeHash = hashSessionToken(`${email}:${code}`);
        const a = Buffer.from(providedCodeHash, 'hex');
        const b = Buffer.from(String(resetRow.code_hash), 'hex');
        if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
          await pool.execute(
            `UPDATE donor_password_resets SET attempts = attempts + 1 WHERE id = ?`,
            [resetRow.id]
          );
          return res.status(400).json({ error: 'El código de recuperación no coincide.' });
        }
      }

      const nextPasswordHash = hashPassword(newPassword);
      await pool.execute(
        `UPDATE donor_users SET password_hash = ? WHERE id = ?`,
        [nextPasswordHash, resetRow.user_id]
      );
      await pool.execute(
        `UPDATE donor_password_resets SET used_at = UTC_TIMESTAMP() WHERE id = ?`,
        [resetRow.id]
      );
      await pool.execute(
        `DELETE FROM donor_sessions WHERE user_id = ?`,
        [resetRow.user_id]
      );

      return res.json({ reset: true });
    } catch (err) {
      console.error('Donor reset-password error:', err instanceof Error ? err.message : err);
      return res.status(500).json({ error: 'No fue posible restablecer la contraseña.' });
    }
  });

  app.post('/api/donor-auth/subscriptions/:paymentSourceId/cancel', async (req, res) => {
    try {
      const auth = await getAuthenticatedDonor(req);
      if (!auth) {
        return res.status(401).json({ error: 'Sesión no válida o expirada.' });
      }
      const paymentSourceId = (req.params.paymentSourceId || '').trim();
      if (!/^[a-zA-Z0-9_-]{1,64}$/.test(paymentSourceId)) {
        return res.status(400).json({ error: 'Identificador de suscripción inválido.' });
      }

      const [updateRes] = await auth.pool.execute<ResultSetHeader>(
        `UPDATE wompi_subscriptions
         SET status = 'CANCELLED',
             processing_until = NULL,
             retry_deadline_at = NULL,
             last_error = 'Desvinculado por el donante desde su perfil'
         WHERE payment_source_id = ?
           AND (donor_user_id = ? OR (donor_user_id IS NULL AND LOWER(customer_email) = ?))`,
        [paymentSourceId, auth.user.id, auth.user.email.toLowerCase()]
      );

      if (updateRes.affectedRows === 0) {
        return res.status(404).json({ error: 'No se encontró una suscripción vinculada a tu cuenta con ese identificador.' });
      }

      const subscriptions = await fetchDonorSubscriptionsWithCharges(auth.pool, auth.user);
      return res.json({ cancelled: true, paymentSourceId, subscriptions });
    } catch (err) {
      console.error('Donor cancel subscription error:', err instanceof Error ? err.message : err);
      return res.status(500).json({ error: 'No fue posible desvincular este medio de pago.' });
    }
  });

  app.post('/api/donor-auth/unlink', async (req, res) => {
    try {
      const auth = await getAuthenticatedDonor(req);
      if (!auth) {
        return res.status(401).json({ error: 'Sesión no válida o expirada.' });
      }
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      if (!password || !verifyPassword(password, auth.user.password_hash)) {
        return res.status(403).json({ error: 'Confirma tu contraseña actual para desvincular tu cuenta.' });
      }

      const [cancelRes] = await auth.pool.execute<ResultSetHeader>(
        `UPDATE wompi_subscriptions
         SET status = 'CANCELLED',
             processing_until = NULL,
             retry_deadline_at = NULL,
             last_error = 'Cuenta desvinculada por el donante'
         WHERE (donor_user_id = ? OR (donor_user_id IS NULL AND LOWER(customer_email) = ?))
           AND status IN ('ACTIVE', 'RETRYING', 'NEEDS_UPDATE', 'PAUSED')`,
        [auth.user.id, auth.user.email.toLowerCase()]
      );

      await auth.pool.execute(
        `UPDATE donor_users
         SET status = 'UNLINKED', unlinked_at = UTC_TIMESTAMP()
         WHERE id = ?`,
        [auth.user.id]
      );
      await auth.pool.execute(`DELETE FROM donor_sessions WHERE user_id = ?`, [auth.user.id]);

      return res.json({
        unlinked: true,
        cancelledSubscriptions: cancelRes.affectedRows || 0,
      });
    } catch (err) {
      console.error('Donor unlink account error:', err instanceof Error ? err.message : err);
      return res.status(500).json({ error: 'No fue posible desvincular tu cuenta.' });
    }
  });

  // In-memory store fallback when MySQL is unavailable (e.g. AI Studio preview before Hostinger deploy)
  interface MemoryInventoryItem {
    productId: string;
    sku?: string;
    categorySku?: string;
    extraField?: string;
    customFields?: Record<string, string>;
    productName: string;
    category: string;
    variantLabel: string;
    description?: string;
    imageUrl?: string;
    stockInitial: number;
    stockSold: number;
    stockAvailable: number;
    unitPriceCOP: number;
    productStatus: 'PRODUCTO_DISPONIBLE' | 'AGOTADO' | 'EN_ENVIO';
    updatedAt: string;
  }
  interface MemoryCustomProduct {
    productId: string;
    sku?: string;
    nameEs: string;
    nameEn: string;
    category: 'libros' | 'hogar' | 'vestuario' | 'papeleria';
    subtitleEs: string;
    descriptionEs: string;
    variants: Array<{ id: string; labelEs: string; labelEn: string }>;
    priceCOP: number;
    imageUrl: string;
    createdAt: string;
  }
  const memoryStoreInventory = new Map<string, MemoryInventoryItem>();
  const memoryCustomProducts = new Map<string, MemoryCustomProduct>();
  const memoryStoreOrders: Array<Record<string, unknown>> = [];
  const STORE_SPREADSHEET_ID = (process.env.GOOGLE_SHEETS_SPREADSHEET_ID || '1-wnc9Pr6aV5Q0ctrcFdQQOgAsFWL_NGrPH6BBkJHw6s').trim();
  const BASE_PRODUCT_NUMERIC_IDS: Record<string, string> = {
    'libro-salvavidas': '1001',
    'mugs-salvavidas': '1002',
    'camiseta-salvavidas': '1003',
    'libreta-devocional': '1004',
  };
  const BASE_PRODUCT_ID_SET = new Set([
    ...Object.keys(BASE_PRODUCT_NUMERIC_IDS),
    ...Object.values(BASE_PRODUCT_NUMERIC_IDS),
  ]);
  const ALLOWED_STORE_CATEGORIES = new Set(['libros', 'hogar', 'vestuario', 'papeleria']);
  const CATEGORY_LABELS_MAP: Record<string, { es: string; en: string }> = {
    libros: { es: 'Libros', en: 'Books' },
    hogar: { es: 'Hogar', en: 'Home' },
    vestuario: { es: 'Vestuario', en: 'Apparel' },
    papeleria: { es: 'Papelería', en: 'Stationery' },
  };
  function normalizeCategorySlug(raw: unknown): 'libros' | 'hogar' | 'vestuario' | 'papeleria' {
    const norm = String(raw || '')
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
    if (norm.includes('libr')) return 'libros';
    if (norm.includes('vest') || norm.includes('ropa') || norm.includes('camis') || norm.includes('gorr')) return 'vestuario';
    if (norm.includes('papel') || norm.includes('cuadern') || norm.includes('libret')) return 'papeleria';
    return 'hogar';
  }
  function getCategorySkuCode(raw: unknown): 'CAT-LIB' | 'CAT-HOG' | 'CAT-VES' | 'CAT-PAP' {
    const slug = normalizeCategorySlug(raw);
    if (slug === 'libros') return 'CAT-LIB';
    if (slug === 'vestuario') return 'CAT-VES';
    if (slug === 'papeleria') return 'CAT-PAP';
    return 'CAT-HOG';
  }
  function columnIndexToLetterServer(index: number): string {
    let n = index;
    let out = '';
    while (n >= 0) {
      out = String.fromCharCode((n % 26) + 65) + out;
      n = Math.floor(n / 26) - 1;
    }
    return out;
  }
  function sanitizeCustomFieldsMap(raw: unknown): Record<string, string> {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    const out: Record<string, string> = {};
    let count = 0;
    for (const [rawKey, rawVal] of Object.entries(raw as Record<string, unknown>)) {
      if (count >= 50) break;
      const key = String(rawKey || '').trim().slice(0, 80);
      if (!key) continue;
      const val = rawVal === null || rawVal === undefined ? '' : String(rawVal).trim().slice(0, 300);
      if (!val) continue;
      out[key] = val;
      count += 1;
    }
    return out;
  }
  function parseCustomFieldsJson(raw: unknown): Record<string, string> {
    if (!raw) return {};
    if (typeof raw === 'object' && !Array.isArray(raw)) {
      return sanitizeCustomFieldsMap(raw);
    }
    try {
      const parsed = JSON.parse(String(raw));
      return sanitizeCustomFieldsMap(parsed);
    } catch {
      return {};
    }
  }
  function parseVariantsList(rawText: string): Array<{ id: string; labelEs: string; labelEn: string }> {
    const labels = rawText
      ? rawText
          .split('/')
          .map((v) => v.trim().slice(0, 60))
          .filter(Boolean)
          .slice(0, 10)
      : ['Estándar'];
    const safeLabels = labels.length > 0 ? labels : ['Estándar'];
    return safeLabels.map((label, idx) => ({
      id: `${label.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-') || 'opt'}-${idx + 1}`,
      labelEs: label,
      labelEn: label,
    }));
  }
  function sanitizeProductImageUrl(raw: unknown): string {
    if (typeof raw !== 'string') return '';
    let trimmed = raw.trim().slice(0, 500);
    if (!trimmed) return '';
    const imageFormulaMatch = trimmed.match(/^=\s*IMAGE\s*\(\s*["']([^"']+)["']/i);
    if (imageFormulaMatch?.[1]) trimmed = imageFormulaMatch[1].trim();
    if (trimmed.startsWith('/assets/') && !trimmed.includes('..')) return trimmed;
    if (trimmed.startsWith('/api/store/images/') && !trimmed.includes('..')) return trimmed;
    const driveFileMatch = trimmed.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/i);
    if (driveFileMatch?.[1]) {
      return `https://lh3.googleusercontent.com/d/${driveFileMatch[1]}`;
    }
    const driveOpenMatch = trimmed.match(/drive\.google\.com\/(?:open|uc)\?(?:[^#]*&)?id=([a-zA-Z0-9_-]+)/i);
    if (driveOpenMatch?.[1]) {
      return `https://lh3.googleusercontent.com/d/${driveOpenMatch[1]}`;
    }
    try {
      let parsed = new URL(trimmed);
      let host = parsed.hostname.toLowerCase();
      // Unwrap real direct image URL from Yahoo / Google / Bing image search links
      if (host.includes('images.search.yahoo.') || (host.includes('google.') && parsed.pathname.includes('/imgres')) || host.includes('bing.com')) {
        const embedded = parsed.searchParams.get('imgurl') || parsed.searchParams.get('mediaurl');
        if (embedded) {
          const inner = new URL(embedded);
          if (inner.protocol === 'https:' || inner.protocol === 'http:') {
            parsed = inner;
            host = inner.hostname.toLowerCase();
          }
        }
      }
      // Reject private Google Photos album pages (multiple photos, no single image)
      if (host === 'photos.google.com' && !parsed.pathname.startsWith('/share/')) {
        return '';
      }
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return parsed.toString();
    } catch {
      // Invalid URL
    }
    return '';
  }

  function isGooglePhotosShareUrlServer(rawUrl: string): boolean {
    if (!rawUrl) return false;
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol !== 'https:') return false;
      const host = parsed.hostname.toLowerCase();
      if (host === 'photos.app.goo.gl') return parsed.pathname.length > 1;
      if (host === 'photos.google.com') return parsed.pathname.startsWith('/share/');
      return false;
    } catch {
      return false;
    }
  }

  async function resolveAndStoreGooglePhotosShareUrl(
    rawShareUrl: string,
    productId: string,
    actorEmail: string,
    baseOrigin: string
  ): Promise<string> {
    if (!isGooglePhotosShareUrlServer(rawShareUrl)) return '';
    const allowedPageHosts = new Set(['photos.app.goo.gl', 'photos.google.com']);
    try {
      let currentUrl = rawShareUrl;
      let html = '';
      for (let hop = 0; hop < 4; hop += 1) {
        const parsed = new URL(currentUrl);
        if (parsed.protocol !== 'https:' || !allowedPageHosts.has(parsed.hostname.toLowerCase())) {
          return '';
        }
        const ctrl = new AbortController();
        const timeout = setTimeout(() => ctrl.abort(), 8000);
        let resp: Response;
        try {
          resp = await fetch(currentUrl, {
            method: 'GET',
            redirect: 'manual',
            headers: {
              'User-Agent': 'Mozilla/5.0 (compatible; EnElLugarSantisimoStore/1.0)',
              Accept: 'text/html,application/xhtml+xml',
            },
            signal: ctrl.signal,
          });
        } finally {
          clearTimeout(timeout);
        }
        if (resp.status >= 300 && resp.status < 400) {
          const loc = resp.headers.get('location');
          if (!loc) return '';
          currentUrl = new URL(loc, currentUrl).toString();
          continue;
        }
        if (!resp.ok) return '';
        const text = await resp.text();
        html = text.slice(0, 2 * 1024 * 1024);
        break;
      }
      if (!html) return '';

      // Extract real image URL from og:image or embedded lh3.googleusercontent.com/pw/... URL
      let directImg = '';
      const ogMatch = html.match(
        /<meta[^>]+property=["']og:image["'][^>]+content=["'](https:\/\/lh3\.googleusercontent\.com\/pw\/[^"']+)["']/i
      ) || html.match(
        /<meta[^>]+content=["'](https:\/\/lh3\.googleusercontent\.com\/pw\/[^"']+)["'][^>]+property=["']og:image["']/i
      );
      if (ogMatch?.[1]) {
        directImg = ogMatch[1].replace(/=[^/?#]+$/, '');
      } else {
        const rawMatch = html.match(/https:\/\/lh3\.googleusercontent\.com\/pw\/[A-Za-z0-9_-]{30,}/);
        if (rawMatch?.[0]) directImg = rawMatch[0];
      }
      if (!directImg) return '';

      const imgParsed = new URL(directImg);
      if (imgParsed.protocol !== 'https:' || imgParsed.hostname.toLowerCase() !== 'lh3.googleusercontent.com') {
        return '';
      }
      const fetchImgUrl = `${directImg}=w1200`;
      const imgCtrl = new AbortController();
      const imgTimeout = setTimeout(() => imgCtrl.abort(), 9000);
      let imgResp: Response;
      try {
        imgResp = await fetch(fetchImgUrl, {
          method: 'GET',
          redirect: 'error',
          signal: imgCtrl.signal,
        });
      } finally {
        clearTimeout(imgTimeout);
      }
      if (!imgResp.ok) return '';
      const arrayBuf = await imgResp.arrayBuffer();
      const buffer = Buffer.from(arrayBuf);
      if (buffer.length < 16 || buffer.length > 3 * 1024 * 1024) return '';
      const detectedMime = detectImageMimeFromMagicBytes(buffer);
      if (!detectedMime || !ALLOWED_IMAGE_MIME_EXT[detectedMime]) return '';

      const ext = ALLOWED_IMAGE_MIME_EXT[detectedMime];
      const imageId = crypto.randomBytes(12).toString('hex');
      const permanentUrl = `${baseOrigin}/api/store/images/${imageId}.${ext}`;
      memoryUploadedImages.set(imageId, { mimeType: detectedMime, data: buffer });

      if (getDbConfig()) {
        const pool = await getReadyDbPool();
        if (pool) {
          await pool.execute(
            `INSERT INTO store_product_images (image_id, product_id, mime_type, image_data, created_by)
             VALUES (?, ?, ?, ?, ?)`,
            [imageId, productId || '', detectedMime, buffer, actorEmail || null]
          );
          if (productId && /^[a-zA-Z0-9_-]{1,80}$/.test(productId)) {
            await pool.execute(`UPDATE store_inventory SET image_url = ? WHERE product_id = ?`, [permanentUrl, productId]);
            await pool.execute(`UPDATE store_custom_products SET image_url = ? WHERE product_id = ?`, [permanentUrl, productId]);
          }
        }
      }
      return permanentUrl;
    } catch (err) {
      console.error('Resolve Google Photos share error:', err instanceof Error ? err.message : err);
      return '';
    }
  }
  function getNextNumericProductId(existingIds: Iterable<string>): string {
    const used = new Set<string>(Object.values(BASE_PRODUCT_NUMERIC_IDS));
    let maxNum = 1004;
    for (const id of existingIds) {
      const clean = String(id || '').trim();
      if (!clean) continue;
      used.add(clean);
      if (/^\d{1,9}$/.test(clean)) {
        const n = Number(clean);
        if (Number.isFinite(n) && n >= 1000 && n < 100000 && n > maxNum) {
          maxNum = n;
        }
      }
    }
    let candidate = maxNum + 1;
    while (used.has(String(candidate))) {
      candidate += 1;
    }
    return String(candidate);
  }
  function makeUniqueSkuServer(numericId: string, rawSku: unknown, usedSkus: Set<string>): string {
    const cleaned = String(rawSku || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 60);
    if (cleaned && cleaned !== numericId && !usedSkus.has(cleaned)) {
      usedSkus.add(cleaned);
      return cleaned;
    }
    let candidate = `ELS-${numericId}`;
    let counter = 2;
    while (usedSkus.has(candidate) || candidate === numericId) {
      candidate = `ELS-${numericId}-${counter}`;
      counter += 1;
    }
    usedSkus.add(candidate);
    return candidate;
  }
  const ALLOWED_FULFILLMENT_STATUSES = new Set([
    'PREPARANDO',
    'PRODUCTO_DISPONIBLE',
    'AGOTADO',
    'YA_ENVIADO',
    'EN_ENVIO',
    'POR_ENTREGAR',
    'ENTREGADO',
  ]);
  const ALLOWED_STOCK_STATUSES = new Set(['PRODUCTO_DISPONIBLE', 'AGOTADO', 'EN_ENVIO']);

  function extractGoogleBearerToken(req: express.Request): string {
    const header = (req.get('authorization') || '').trim();
    if (!header.toLowerCase().startsWith('bearer ')) return '';
    const token = header.slice(7).trim();
    return token.length >= 20 && token.length <= 4096 && /^[A-Za-z0-9._\-~+/=]+$/.test(token)
      ? token
      : '';
  }

  async function verifyStoreAdminGoogleToken(req: express.Request): Promise<{ ok: true; email: string } | { ok: false; status: number; error: string }> {
    const token = extractGoogleBearerToken(req);
    if (!token) {
      return { ok: false, status: 401, error: 'Inicia sesión con tu cuenta de Google administradora.' };
    }
    try {
      const infoRes = await fetch(`https://www.googleapis.com/oauth2/v3/tokeninfo?access_token=${encodeURIComponent(token)}`, {
        signal: AbortSignal.timeout(7000),
      });
      if (!infoRes.ok) {
        return { ok: false, status: 401, error: 'La sesión de Google expiró o no es válida. Vuelve a iniciar sesión.' };
      }
      const info = (await infoRes.json()) as { scope?: string; email?: string; email_verified?: string };
      const scopeStr = String(info.scope || '');
      if (!scopeStr.includes('spreadsheets')) {
        return { ok: false, status: 403, error: 'La cuenta no tiene permiso de acceso a Google Sheets.' };
      }
      const email = String(info.email || '').trim().toLowerCase();
      if (!isEmailStoreAdmin(email)) {
        return { ok: false, status: 403, error: 'Solo la cuenta administradora autorizada puede acceder a Administrar stock.' };
      }
      // Verify the bearer token genuinely has access to the church's spreadsheet
      const sheetCheck = await fetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(STORE_SPREADSHEET_ID)}?fields=spreadsheetId`,
        {
          headers: { Authorization: `Bearer ${token}` },
          signal: AbortSignal.timeout(7000),
        }
      );
      if (!sheetCheck.ok) {
        return { ok: false, status: 403, error: 'No tienes acceso a la hoja «Stock actualizado En el Lugar Santísimo».' };
      }
      return { ok: true, email };
    } catch {
      return { ok: false, status: 502, error: 'No se pudo verificar el permiso con Google en este momento.' };
    }
  }

  // Public config for custom-domain Google Sheets OAuth (Client ID is public, never a secret)
  app.get('/api/store/google-auth-config', (_req, res) => {
    const oauthClientId = (
      process.env.GOOGLE_OAUTH_CLIENT_ID ||
      process.env.VITE_GOOGLE_OAUTH_CLIENT_ID ||
      ''
    ).trim();
    return res.json({
      oauthClientId: oauthClientId.endsWith('.apps.googleusercontent.com') ? oauthClientId : '',
      spreadsheetId: STORE_SPREADSHEET_ID,
    });
  });

  // HttpOnly HMAC-signed cookie helpers to remember the verified owner admin browser
  // without storing any token in localStorage/sessionStorage or asking for password
  const STORE_ADMIN_COOKIE_NAME = 'eels_store_admin';
  const STORE_ADMIN_COOKIE_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
  const ephemeralAdminCookieSecret = crypto.randomBytes(32).toString('hex');

  function getStoreAdminCookieSecret(): string {
    return (
      process.env.STORE_ADMIN_COOKIE_SECRET ||
      process.env.SESSION_SECRET ||
      process.env.CRON_SECRET ||
      process.env.WOMPI_INTEGRITY_SECRET ||
      ephemeralAdminCookieSecret
    );
  }

  function parseCookieHeader(header: string | undefined): Record<string, string> {
    const map: Record<string, string> = {};
    if (!header) return map;
    for (const part of header.split(';')) {
      const idx = part.indexOf('=');
      if (idx <= 0) continue;
      const key = part.slice(0, idx).trim();
      const val = part.slice(idx + 1).trim();
      if (key) map[key] = decodeURIComponent(val);
    }
    return map;
  }

  function signStoreAdminCookie(email: string): string {
    const payload = Buffer.from(
      JSON.stringify({ email: email.toLowerCase(), exp: Date.now() + STORE_ADMIN_COOKIE_MAX_AGE_MS }),
      'utf8'
    ).toString('base64url');
    const sig = crypto
      .createHmac('sha256', getStoreAdminCookieSecret())
      .update(payload)
      .digest('base64url');
    return `${payload}.${sig}`;
  }

  function readVerifiedStoreAdminCookie(req: express.Request): string | null {
    const cookies = parseCookieHeader(req.headers.cookie);
    const raw = cookies[STORE_ADMIN_COOKIE_NAME];
    if (!raw || !raw.includes('.')) return null;
    const [payload, sig] = raw.split('.');
    if (!payload || !sig) return null;
    const expectedSig = crypto
      .createHmac('sha256', getStoreAdminCookieSecret())
      .update(payload)
      .digest('base64url');
    const a = Buffer.from(sig, 'utf8');
    const b = Buffer.from(expectedSig, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    try {
      const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
        email?: string;
        exp?: number;
      };
      if (!decoded?.email || !decoded?.exp || Date.now() > decoded.exp) return null;
      return isEmailStoreAdmin(decoded.email) ? decoded.email.toLowerCase() : null;
    } catch {
      return null;
    }
  }

  function setStoreAdminCookie(req: express.Request, res: express.Response, email: string) {
    const isHttps = Boolean(req.secure || String(req.get('x-forwarded-proto') || '').includes('https'));
    res.cookie(STORE_ADMIN_COOKIE_NAME, signStoreAdminCookie(email), {
      httpOnly: true,
      sameSite: 'lax',
      secure: isHttps,
      path: '/',
      maxAge: STORE_ADMIN_COOKIE_MAX_AGE_MS,
    });
  }

  function clearStoreAdminCookie(req: express.Request, res: express.Response) {
    const isHttps = Boolean(req.secure || String(req.get('x-forwarded-proto') || '').includes('https'));
    res.clearCookie(STORE_ADMIN_COOKIE_NAME, {
      httpOnly: true,
      sameSite: 'lax',
      secure: isHttps,
      path: '/',
    });
  }

  app.get('/api/store/admin/session', (req, res) => {
    const email = readVerifiedStoreAdminCookie(req);
    return res.json({ isAdmin: Boolean(email), email });
  });

  app.post('/api/store/admin/identify', async (req, res) => {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const idToken = typeof body.idToken === 'string' ? body.idToken.trim() : '';
    const accessToken = typeof body.accessToken === 'string' ? body.accessToken.trim() : '';
    const configuredClientId = (
      process.env.GOOGLE_OAUTH_CLIENT_ID ||
      process.env.VITE_GOOGLE_OAUTH_CLIENT_ID ||
      ''
    ).trim();

    try {
      if (idToken && idToken.length <= 4096) {
        const infoRes = await fetch(
          `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`,
          { signal: AbortSignal.timeout(7000) }
        );
        if (!infoRes.ok) {
          clearStoreAdminCookie(req, res);
          return res.status(401).json({ isAdmin: false, error: 'Token de Google no válido.' });
        }
        const info = (await infoRes.json()) as {
          aud?: string;
          email?: string;
          email_verified?: string | boolean;
        };
        if (configuredClientId && String(info.aud || '').trim() !== configuredClientId) {
          clearStoreAdminCookie(req, res);
          return res.status(403).json({ isAdmin: false, error: 'Audiencia de token no válida.' });
        }
        const emailVerified = info.email_verified === true || String(info.email_verified) === 'true';
        const email = String(info.email || '').trim().toLowerCase();
        if (!emailVerified || !isEmailStoreAdmin(email)) {
          clearStoreAdminCookie(req, res);
          return res.status(403).json({ isAdmin: false, error: 'Esta cuenta de Google no es la administradora.' });
        }
        setStoreAdminCookie(req, res, email);
        return res.json({ isAdmin: true, email });
      }

      if (accessToken && accessToken.length >= 20 && accessToken.length <= 4096) {
        const infoRes = await fetch(
          `https://www.googleapis.com/oauth2/v3/tokeninfo?access_token=${encodeURIComponent(accessToken)}`,
          { signal: AbortSignal.timeout(7000) }
        );
        if (!infoRes.ok) {
          clearStoreAdminCookie(req, res);
          return res.status(401).json({ isAdmin: false, error: 'Sesión de Google expirada.' });
        }
        const info = (await infoRes.json()) as { scope?: string; email?: string };
        const email = String(info.email || '').trim().toLowerCase();
        if (!String(info.scope || '').includes('spreadsheets') || !isEmailStoreAdmin(email)) {
          clearStoreAdminCookie(req, res);
          return res.status(403).json({ isAdmin: false, error: 'Esta cuenta de Google no es la administradora.' });
        }
        setStoreAdminCookie(req, res, email);
        return res.json({ isAdmin: true, email });
      }

      return res.status(400).json({ isAdmin: false, error: 'Falta credencial de Google.' });
    } catch {
      return res.status(502).json({ isAdmin: false, error: 'No se pudo verificar la cuenta con Google.' });
    }
  });

  app.post('/api/store/admin/logout-device', (req, res) => {
    clearStoreAdminCookie(req, res);
    return res.json({ cleared: true });
  });

  // Public real-time inventory endpoint for storefront & cart limits
  app.get('/api/store/inventory', async (_req, res) => {
    try {
      if (getDbConfig()) {
        const pool = await getReadyDbPool();
        if (pool) {
          const [rows] = await pool.execute<RowDataPacket[]>(
            `SELECT product_id, sku, category_sku, extra_field, custom_fields_json, product_name, category, variant_label, product_description,
                    image_url, stock_initial, stock_sold, stock_available, unit_price_cop,
                    product_status, updated_at
             FROM store_inventory
             ORDER BY product_name ASC`
          );
          return res.json({
            dbConfigured: true,
            spreadsheetId: STORE_SPREADSHEET_ID,
            items: rows.map((r) => {
              const cat = String(r.category || '');
              return {
                productId: String(r.product_id),
                sku: r.sku ? String(r.sku) : '',
                categorySku: r.category_sku ? String(r.category_sku) : getCategorySkuCode(cat),
                extraField: r.extra_field ? String(r.extra_field) : '',
                customFields: parseCustomFieldsJson(r.custom_fields_json),
                productName: String(r.product_name),
                category: cat,
                variantLabel: String(r.variant_label || ''),
                description: r.product_description ? String(r.product_description) : '',
                imageUrl: r.image_url ? sanitizeProductImageUrl(String(r.image_url)) : '',
                stockInitial: Number(r.stock_initial || 0),
                stockSold: Number(r.stock_sold || 0),
                stockAvailable: Number(r.stock_available || 0),
                unitPriceCOP: Number(r.unit_price_cop || 0),
                productStatus: String(r.product_status || 'PRODUCTO_DISPONIBLE'),
                updatedAt: r.updated_at,
              };
            }),
          });
        }
      }
      return res.json({
        dbConfigured: false,
        spreadsheetId: STORE_SPREADSHEET_ID,
        items: Array.from(memoryStoreInventory.values()).map((it) => ({
          ...it,
          categorySku: it.categorySku || getCategorySkuCode(it.category),
          extraField: it.extraField || '',
          customFields: it.customFields || {},
        })),
      });
    } catch (err) {
      console.error('Fetch store inventory error:', err instanceof Error ? err.message : err);
      return res.status(500).json({ error: 'No se pudo consultar el inventario.' });
    }
  });

  async function upsertSyncedInventoryItems(
    rawItems: unknown[],
    actorEmail: string,
    preserveWebSales: boolean,
    pruneRemoved = true,
    baseOrigin = 'https://nuevapagweb.enellugarsantisimo.com'
  ): Promise<
    | { ok: false; status: number; error: string }
    | { ok: true; persistedToDb: boolean; count: number; removedCount: number; items: MemoryInventoryItem[] }
  > {
    const sanitized: MemoryInventoryItem[] = [];
    const usedIds = new Set<string>();
    const usedSkus = new Set<string>();
    const nowIso = new Date().toISOString();
    for (const raw of rawItems.slice(0, 5000)) {
      if (!raw || typeof raw !== 'object') continue;
      const obj = raw as Record<string, unknown>;
      const rawPid = typeof obj.productId === 'string' ? obj.productId.trim().slice(0, 80) : '';
      const rawName = typeof obj.productName === 'string' ? obj.productName.trim().slice(0, 160) : '';
      if (!rawPid && !rawName) continue;
      if (rawPid.toUpperCase() === 'TOTALES' || rawName.toUpperCase() === 'TOTALES') continue;

      let productId = BASE_PRODUCT_NUMERIC_IDS[rawPid] || rawPid;
      if (!productId || !/^\d{1,12}$/.test(productId) || usedIds.has(productId)) {
        productId = getNextNumericProductId(usedIds);
      }
      usedIds.add(productId);

      const sku = makeUniqueSkuServer(productId, obj.sku, usedSkus);
      const productName = rawName || productId;
      const category = CATEGORY_LABELS_MAP[normalizeCategorySlug(obj.category)].es;
      const categorySku = getCategorySkuCode(category);
      const extraField = typeof obj.extraField === 'string' ? obj.extraField.trim().slice(0, 240) : '';
      const customFields = sanitizeCustomFieldsMap(obj.customFields);
      const variantLabel = typeof obj.variantLabel === 'string' ? obj.variantLabel.trim().slice(0, 160) : 'Estándar';
      const description = typeof obj.description === 'string' ? obj.description.trim().slice(0, 1000) : '';
      let imageUrl = sanitizeProductImageUrl(obj.imageUrl);
      if (isGooglePhotosShareUrlServer(imageUrl)) {
        const resolved = await resolveAndStoreGooglePhotosShareUrl(
          imageUrl,
          productId,
          actorEmail,
          baseOrigin
        );
        imageUrl = resolved || '';
      }
      const stockInitial = Math.max(0, Math.min(100000, Math.round(Number(obj.stockInitial) || 0)));
      const stockSold = Math.max(0, Math.min(100000, Math.round(Number(obj.stockSold) || 0)));
      const stockAvailable = Math.max(0, stockInitial - stockSold);
      const unitPriceCOP = Math.max(0, Math.min(50000000, Math.round(Number(obj.unitPriceCOP) || 0)));
      const rawStatus = typeof obj.productStatus === 'string' ? obj.productStatus.trim().toUpperCase() : 'PRODUCTO_DISPONIBLE';
      const productStatus =
        stockAvailable <= 0
          ? 'AGOTADO'
          : ALLOWED_STOCK_STATUSES.has(rawStatus)
          ? (rawStatus as 'PRODUCTO_DISPONIBLE' | 'AGOTADO' | 'EN_ENVIO')
          : 'PRODUCTO_DISPONIBLE';

      sanitized.push({
        productId,
        sku,
        categorySku,
        extraField,
        customFields,
        productName,
        category,
        variantLabel,
        description,
        imageUrl,
        stockInitial,
        stockSold,
        stockAvailable,
        unitPriceCOP,
        productStatus,
        updatedAt: nowIso,
      });
    }

    if (sanitized.length === 0) {
      return { ok: false, status: 400, error: 'Ningún producto válido para actualizar.' };
    }

    // Update in-memory preview state and remove non-base products deleted from Google Sheets
    const syncedIdSet = new Set(sanitized.map((it) => it.productId));
    let memoryRemovedCount = 0;
    for (const [oldId, oldItem] of Array.from(memoryStoreInventory.entries())) {
      if (BASE_PRODUCT_ID_SET.has(oldId)) continue;
      if (!syncedIdSet.has(oldId)) {
        const replaced = sanitized.some(
          (s) => s.productName.toLowerCase() === oldItem.productName.toLowerCase()
        );
        if (pruneRemoved || replaced) {
          memoryStoreInventory.delete(oldId);
          memoryCustomProducts.delete(oldId);
          memoryRemovedCount += 1;
        }
      }
    }
    if (pruneRemoved) {
      for (const oldCustomId of Array.from(memoryCustomProducts.keys())) {
        if (BASE_PRODUCT_ID_SET.has(oldCustomId)) continue;
        if (!syncedIdSet.has(oldCustomId)) {
          memoryCustomProducts.delete(oldCustomId);
          memoryRemovedCount += 1;
        }
      }
    }
    for (const item of sanitized) {
      const prevMem = memoryStoreInventory.get(item.productId);
      const finalSold = preserveWebSales
        ? Math.max(item.stockSold, prevMem?.stockSold ?? 0)
        : item.stockSold;
      const finalAvail = Math.max(0, item.stockInitial - finalSold);
      const finalStatus: 'PRODUCTO_DISPONIBLE' | 'AGOTADO' | 'EN_ENVIO' =
        finalAvail <= 0
          ? 'AGOTADO'
          : item.productStatus === 'EN_ENVIO'
          ? 'EN_ENVIO'
          : 'PRODUCTO_DISPONIBLE';
      const mergedItem: MemoryInventoryItem = {
        ...item,
        stockSold: finalSold,
        stockAvailable: finalAvail,
        productStatus: finalStatus,
      };
      memoryStoreInventory.set(item.productId, mergedItem);
      if (!BASE_PRODUCT_ID_SET.has(item.productId)) {
        const existing = memoryCustomProducts.get(item.productId);
        const catSlug = normalizeCategorySlug(item.category);
        const variants = parseVariantsList(item.variantLabel);
        memoryCustomProducts.set(item.productId, {
          productId: item.productId,
          sku: item.sku,
          nameEs: item.productName,
          nameEn: item.productName,
          category: catSlug,
          subtitleEs: existing?.subtitleEs || 'Producto oficial',
          descriptionEs:
            item.description ||
            existing?.descriptionEs ||
            `Producto oficial ${item.productName} de la Tienda En el Lugar Santísimo.`,
          variants,
          priceCOP: item.unitPriceCOP >= 1500 ? item.unitPriceCOP : existing?.priceCOP || item.unitPriceCOP,
          imageUrl: item.imageUrl || existing?.imageUrl || '',
          createdAt: existing?.createdAt || nowIso,
        });
      }
    }

    if (getDbConfig()) {
      try {
        const pool = await getReadyDbPool();
        if (pool) {
          const [existingInvRows] = await pool.execute<RowDataPacket[]>(
            `SELECT product_id, product_name, image_url, product_description, stock_sold FROM store_inventory`
          );
          const [existingCustomRows] = await pool.execute<RowDataPacket[]>(
            `SELECT product_id, name_es, subtitle_es, description_es, image_url FROM store_custom_products`
          );
          const existingCustomById = new Map<string, RowDataPacket>();
          const existingCustomByName = new Map<string, RowDataPacket>();
          for (const row of existingCustomRows) {
            existingCustomById.set(String(row.product_id), row);
            existingCustomByName.set(String(row.name_es || '').trim().toLowerCase(), row);
          }
          const existingInvById = new Map<string, RowDataPacket>();
          const existingInvByName = new Map<string, RowDataPacket>();
          for (const row of existingInvRows) {
            existingInvById.set(String(row.product_id), row);
            existingInvByName.set(String(row.product_name || '').trim().toLowerCase(), row);
          }

          for (const item of sanitized) {
            const baseSlug = Object.entries(BASE_PRODUCT_NUMERIC_IDS).find(([, num]) => num === item.productId)?.[0];
            if (baseSlug) {
              await pool.execute(`DELETE FROM store_inventory WHERE product_id = ?`, [baseSlug]);
            }

            const existingInvMatch =
              existingInvById.get(item.productId) ||
              existingInvByName.get(item.productName.toLowerCase());
            const existingCustomMatch =
              existingCustomById.get(item.productId) ||
              existingCustomByName.get(item.productName.toLowerCase());

            if (
              !BASE_PRODUCT_ID_SET.has(item.productId) &&
              existingCustomMatch &&
              String(existingCustomMatch.product_id) !== item.productId
            ) {
              const oldPid = String(existingCustomMatch.product_id);
              if (!syncedIdSet.has(oldPid) && !BASE_PRODUCT_ID_SET.has(oldPid)) {
                await pool.execute(`DELETE FROM store_custom_products WHERE product_id = ?`, [oldPid]);
                await pool.execute(`DELETE FROM store_inventory WHERE product_id = ?`, [oldPid]);
              }
            }
            if (
              !BASE_PRODUCT_ID_SET.has(item.productId) &&
              existingInvMatch &&
              String(existingInvMatch.product_id) !== item.productId
            ) {
              const oldInvPid = String(existingInvMatch.product_id);
              if (!syncedIdSet.has(oldInvPid) && !BASE_PRODUCT_ID_SET.has(oldInvPid)) {
                await pool.execute(`DELETE FROM store_inventory WHERE product_id = ?`, [oldInvPid]);
              }
            }

            const dbSold = existingInvMatch ? Number(existingInvMatch.stock_sold || 0) : 0;
            const finalSold = preserveWebSales ? Math.max(item.stockSold, dbSold) : item.stockSold;
            const finalAvail = Math.max(0, item.stockInitial - finalSold);
            const finalStatus: 'PRODUCTO_DISPONIBLE' | 'AGOTADO' | 'EN_ENVIO' =
              finalAvail <= 0
                ? 'AGOTADO'
                : item.productStatus === 'EN_ENVIO'
                ? 'EN_ENVIO'
                : 'PRODUCTO_DISPONIBLE';
            item.stockSold = finalSold;
            item.stockAvailable = finalAvail;
            item.productStatus = finalStatus;

            const preservedImg =
              item.imageUrl ||
              (existingCustomMatch ? sanitizeProductImageUrl(existingCustomMatch.image_url) : '') ||
              (existingInvMatch ? sanitizeProductImageUrl(existingInvMatch.image_url) : '');
            const preservedDesc =
              item.description ||
              (existingCustomMatch ? String(existingCustomMatch.description_es || '').trim() : '') ||
              (existingInvMatch ? String(existingInvMatch.product_description || '').trim() : '');

            const customFieldsJson =
              item.customFields && Object.keys(item.customFields).length > 0
                ? JSON.stringify(item.customFields)
                : null;

            await pool.execute(
              `INSERT INTO store_inventory
                (product_id, sku, category_sku, extra_field, custom_fields_json, product_name, category, variant_label, product_description, image_url, stock_initial, stock_sold, stock_available, unit_price_cop, product_status)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
               ON DUPLICATE KEY UPDATE
                 sku = VALUES(sku),
                 category_sku = VALUES(category_sku),
                 extra_field = VALUES(extra_field),
                 custom_fields_json = VALUES(custom_fields_json),
                 product_name = VALUES(product_name),
                 category = VALUES(category),
                 variant_label = VALUES(variant_label),
                 product_description = IF(VALUES(product_description) <> '', VALUES(product_description), product_description),
                 image_url = IF(VALUES(image_url) <> '', VALUES(image_url), image_url),
                 stock_initial = VALUES(stock_initial),
                 stock_sold = VALUES(stock_sold),
                 stock_available = VALUES(stock_available),
                 unit_price_cop = VALUES(unit_price_cop),
                 product_status = VALUES(product_status)`,
              [
                item.productId,
                item.sku || `ELS-${item.productId}`,
                item.categorySku || getCategorySkuCode(item.category),
                item.extraField || '',
                customFieldsJson,
                item.productName,
                item.category,
                item.variantLabel,
                preservedDesc,
                preservedImg,
                item.stockInitial,
                finalSold,
                finalAvail,
                item.unitPriceCOP,
                finalStatus,
              ]
            );

            if (!BASE_PRODUCT_ID_SET.has(item.productId)) {
              const catSlug = normalizeCategorySlug(item.category);
              const variants = parseVariantsList(item.variantLabel);
              const subtitleEs = existingCustomMatch
                ? String(existingCustomMatch.subtitle_es || '').trim() || 'Producto oficial'
                : 'Producto oficial';
              const finalDesc =
                preservedDesc || `Producto oficial ${item.productName} de la Tienda En el Lugar Santísimo.`;

              await pool.execute(
                `INSERT INTO store_custom_products
                  (product_id, sku, name_es, name_en, category, subtitle_es, description_es, variants_json, price_cop, image_url, created_by)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                 ON DUPLICATE KEY UPDATE
                   sku = VALUES(sku),
                   name_es = VALUES(name_es),
                   name_en = VALUES(name_en),
                   category = VALUES(category),
                   description_es = IF(VALUES(description_es) <> '', VALUES(description_es), description_es),
                   variants_json = VALUES(variants_json),
                   price_cop = IF(VALUES(price_cop) >= 1500, VALUES(price_cop), price_cop),
                   image_url = IF(VALUES(image_url) <> '', VALUES(image_url), image_url)`,
                [
                  item.productId,
                  item.sku || `ELS-${item.productId}`,
                  item.productName,
                  item.productName,
                  catSlug,
                  subtitleEs,
                  finalDesc,
                  JSON.stringify(variants),
                  item.unitPriceCOP,
                  preservedImg,
                  actorEmail,
                ]
              );
            }
          }
          // Remove non-base products that are no longer present in Google Sheets
          let removedCount = 0;
          if (pruneRemoved) {
            const removedIds = new Set<string>();
            for (const row of existingCustomRows) {
              const oldPid = String(row.product_id || '').trim();
              if (oldPid && !BASE_PRODUCT_ID_SET.has(oldPid) && !syncedIdSet.has(oldPid)) {
                removedIds.add(oldPid);
              }
            }
            for (const row of existingInvRows) {
              const oldPid = String(row.product_id || '').trim();
              if (oldPid && !BASE_PRODUCT_ID_SET.has(oldPid) && !syncedIdSet.has(oldPid)) {
                removedIds.add(oldPid);
              }
            }
            for (const oldPid of removedIds) {
              await pool.execute(`DELETE FROM store_custom_products WHERE product_id = ?`, [oldPid]);
              await pool.execute(`DELETE FROM store_inventory WHERE product_id = ?`, [oldPid]);
              removedCount += 1;
            }
          }
          return {
            ok: true,
            persistedToDb: true,
            count: sanitized.length,
            removedCount,
            items: sanitized,
          };
        }
      } catch (err) {
        console.error('Sync inventory DB error:', err instanceof Error ? err.message : err);
        return { ok: false, status: 500, error: 'No se pudo guardar el inventario en MySQL.' };
      }
    }

    return {
      ok: true,
      persistedToDb: false,
      count: sanitized.length,
      removedCount: memoryRemovedCount,
      items: sanitized,
    };
  }

  function mapRawSheetRowsToItems(rows: unknown[], headers: unknown[] = []): Array<Record<string, unknown>> {
    const out: Array<Record<string, unknown>> = [];
    const parseNum = (val: unknown) => {
      if (typeof val === 'number' && Number.isFinite(val)) return Math.max(0, Math.round(val));
      const raw = String(val ?? '');
      if (raw.startsWith('#')) return 0;
      const n = Number(raw.replace(/[^0-9-]/g, ''));
      return Number.isFinite(n) && n >= 0 ? Math.round(n) : 0;
    };
    for (const row of rows) {
      if (!Array.isArray(row)) continue;
      const rawId = String(row[0] ?? '').trim();
      const rawName = String(row[1] ?? '').trim();
      if (!rawId && !rawName) continue;
      if (rawId.toUpperCase() === 'TOTALES' || rawName.toUpperCase() === 'TOTALES') continue;
      const stockInitial = parseNum(row[5]);
      const stockSold = parseNum(row[6]);
      const availCell = String(row[7] ?? '').trim();
      const stockAvailable =
        availCell !== '' && !availCell.startsWith('#')
          ? parseNum(row[7])
          : Math.max(0, stockInitial - stockSold);
      const rawStatus = String(row[8] ?? '').toLowerCase();
      const productStatus =
        stockAvailable <= 0 || rawStatus.includes('agotado')
          ? 'AGOTADO'
          : rawStatus.includes('env')
          ? 'EN_ENVIO'
          : 'PRODUCTO_DISPONIBLE';
      // Dynamically read ANY extra columns from Column S (index 18) onward
      const customFields: Record<string, string> = {};
      const maxCols = Math.min(68, Math.max(row.length, headers.length));
      for (let c = 18; c < maxCols; c += 1) {
        const val = row[c] !== undefined && row[c] !== null ? String(row[c]).trim().slice(0, 300) : '';
        if (!val) continue;
        const headerLabel = String(headers[c] ?? '').trim().slice(0, 80) || `Columna ${columnIndexToLetterServer(c)}`;
        customFields[headerLabel] = val;
      }
      out.push({
        productId: rawId,
        productName: rawName || rawId,
        category: String(row[2] ?? '').trim() || 'Hogar',
        variantLabel: String(row[3] ?? '').trim() || 'Estándar',
        unitPriceCOP: parseNum(row[4]),
        stockInitial,
        stockSold,
        stockAvailable,
        productStatus,
        description: row[12] !== undefined ? String(row[12]).trim().slice(0, 1000) : '',
        imageUrl: row[13] !== undefined ? String(row[13]).trim().slice(0, 500) : '',
        sku: row[14] !== undefined ? String(row[14]).trim().slice(0, 60) : '',
        categorySku: row[16] !== undefined ? String(row[16]).trim().slice(0, 40) : '',
        extraField: row[17] !== undefined ? String(row[17]).trim().slice(0, 240) : '',
        customFields,
      });
    }
    return out;
  }

  // Admin: sync stock from Google Sheets into MySQL (and auto-publish Sheet-added products with images)
  app.post('/api/store/admin/sync-inventory', async (req, res) => {
    const adminCheck = await verifyStoreAdminGoogleToken(req);
    if (!adminCheck.ok) {
      return res.status(adminCheck.status).json({ error: adminCheck.error });
    }
    const rawItems = req.body?.items;
    if (!Array.isArray(rawItems) || rawItems.length === 0) {
      return res.status(400).json({ error: 'No se recibieron productos válidos para sincronizar.' });
    }
    const proto = (req.get('x-forwarded-proto') || req.protocol || 'https').split(',')[0].trim();
    const host = (req.get('x-forwarded-host') || req.get('host') || 'nuevapagweb.enellugarsantisimo.com')
      .split(',')[0]
      .trim();
    const baseOrigin = `${proto}://${host}`;
    const pruneRemoved = req.body?.pruneRemoved !== false;
    const result = await upsertSyncedInventoryItems(
      rawItems,
      adminCheck.email || 'google-sheets-sync',
      false,
      pruneRemoved,
      baseOrigin
    );
    if (!result.ok) {
      return res.status(result.status).json({ error: result.error });
    }
    return res.json({
      synced: true,
      persistedToDb: result.persistedToDb,
      count: result.count,
      removedCount: result.removedCount,
      items: result.items,
    });
  });

  // Private real-time webhook called automatically by Google Apps Script on every Sheet edit
  app.post('/api/store/webhook/sheets-sync', async (req, res) => {
    const ipKey = `sheets-webhook:${req.ip || 'unknown'}`;
    if (!checkAuthRateLimit(ipKey, 60, 15 * 60 * 1000)) {
      return res.status(429).json({ error: 'Demasiadas solicitudes de sincronización.' });
    }
    const expectedSecret = (process.env.SHEETS_WEBHOOK_SECRET || '').trim();
    if (expectedSecret.length < 16) {
      return res.status(503).json({
        error: 'Falta configurar SHEETS_WEBHOOK_SECRET (mínimo 16 caracteres) en Hostinger.',
      });
    }
    const headerSecret = (req.get('x-sheets-webhook-secret') || '').trim();
    const bearerSecret = extractGoogleBearerToken(req);
    const bodySecret = typeof req.body?.secret === 'string' ? req.body.secret.trim() : '';
    const providedSecret = headerSecret || bearerSecret || bodySecret;

    const a = Buffer.from(providedSecret);
    const b = Buffer.from(expectedSecret);
    if (!providedSecret || a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return res.status(401).json({ error: 'Clave de sincronización inválida.' });
    }

    const rawHeaders = Array.isArray(req.body?.headers) ? req.body.headers : [];
    const rawItems = Array.isArray(req.body?.items)
      ? req.body.items
      : Array.isArray(req.body?.rows)
      ? mapRawSheetRowsToItems(req.body.rows, rawHeaders)
      : [];

    if (rawItems.length === 0) {
      return res.status(400).json({ error: 'No se recibieron filas válidas de Google Sheets.' });
    }

    const whProto = (req.get('x-forwarded-proto') || req.protocol || 'https').split(',')[0].trim();
    const whHost = (req.get('x-forwarded-host') || req.get('host') || 'nuevapagweb.enellugarsantisimo.com')
      .split(',')[0]
      .trim();
    const result = await upsertSyncedInventoryItems(
      rawItems,
      'apps-script-webhook',
      true,
      true,
      `${whProto}://${whHost}`
    );
    if (!result.ok) {
      return res.status(result.status).json({ error: result.error });
    }
    return res.json({
      synced: true,
      persistedToDb: result.persistedToDb,
      count: result.count,
      removedCount: result.removedCount,
      items: result.items.map((it) => ({
        productId: it.productId,
        sku: it.sku,
        stockSold: it.stockSold,
        stockAvailable: it.stockAvailable,
      })),
    });
  });

  // Admin: check whether the automatic Google Sheets webhook secret is configured in Hostinger
  app.get('/api/store/admin/webhook-status', async (req, res) => {
    const adminCheck = await verifyStoreAdminGoogleToken(req);
    if (!adminCheck.ok) {
      return res.status(adminCheck.status).json({ error: adminCheck.error });
    }
    const configured = (process.env.SHEETS_WEBHOOK_SECRET || '').trim().length >= 16;
    const proto = (req.get('x-forwarded-proto') || req.protocol || 'https').split(',')[0].trim();
    const host = (req.get('x-forwarded-host') || req.get('host') || 'nuevapagweb.enellugarsantisimo.com')
      .split(',')[0]
      .trim();
    return res.json({
      configured,
      webhookUrl: `${proto}://${host}/api/store/webhook/sheets-sync`,
    });
  });

  const memoryUploadedImages = new Map<string, { mimeType: string; data: Buffer }>();
  const ALLOWED_IMAGE_MIME_EXT: Record<string, string> = {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'image/gif': 'gif',
  };

  function detectImageMimeFromMagicBytes(buf: Buffer): string | null {
    if (buf.length < 12) return null;
    // JPEG: FF D8 FF
    if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
    // PNG: 89 50 4E 47 0D 0A 1A 0A
    if (
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47 &&
      buf[4] === 0x0d &&
      buf[5] === 0x0a &&
      buf[6] === 0x1a &&
      buf[7] === 0x0a
    ) {
      return 'image/png';
    }
    // GIF: GIF8
    if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38) return 'image/gif';
    // WebP: RIFF....WEBP
    if (
      buf[0] === 0x52 &&
      buf[1] === 0x49 &&
      buf[2] === 0x46 &&
      buf[3] === 0x46 &&
      buf[8] === 0x57 &&
      buf[9] === 0x45 &&
      buf[10] === 0x42 &&
      buf[11] === 0x50
    ) {
      return 'image/webp';
    }
    return null;
  }

  // Public permanent image serving endpoint for uploaded Store product photos
  app.get('/api/store/images/:fileName', async (req, res) => {
    const rawFile = String(req.params.fileName || '').trim();
    const match = rawFile.match(/^([a-f0-9]{16,40})\.(jpg|jpeg|png|webp|gif)$/i);
    if (!match) {
      return res.status(400).send('Imagen inválida.');
    }
    const imageId = match[1].toLowerCase();
    try {
      if (getDbConfig()) {
        const pool = await getReadyDbPool();
        if (pool) {
          const [rows] = await pool.execute<RowDataPacket[]>(
            `SELECT mime_type, image_data FROM store_product_images WHERE image_id = ? LIMIT 1`,
            [imageId]
          );
          if (rows.length > 0 && rows[0].image_data) {
            const mime = String(rows[0].mime_type || 'image/jpeg');
            res.setHeader('Content-Type', ALLOWED_IMAGE_MIME_EXT[mime] ? mime : 'image/jpeg');
            res.setHeader('X-Content-Type-Options', 'nosniff');
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
            return res.send(rows[0].image_data as Buffer);
          }
        }
      }
      const mem = memoryUploadedImages.get(imageId);
      if (mem) {
        res.setHeader('Content-Type', mem.mimeType);
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        return res.send(mem.data);
      }
      return res.status(404).send('Imagen no encontrada.');
    } catch (err) {
      console.error('Serve store image error:', err instanceof Error ? err.message : err);
      return res.status(500).send('Error al leer imagen.');
    }
  });

  // Admin: upload a product photo directly and receive a permanent HTTPS URL for Sheets & Store
  app.post('/api/store/admin/upload-image', async (req, res) => {
    const adminCheck = await verifyStoreAdminGoogleToken(req);
    if (!adminCheck.ok) {
      return res.status(adminCheck.status).json({ error: adminCheck.error });
    }
    const dataUrl = typeof req.body?.dataUrl === 'string' ? req.body.dataUrl.trim() : '';
    const productId = typeof req.body?.productId === 'string'
      ? req.body.productId.trim().slice(0, 80)
      : '';
    const match = dataUrl.match(/^data:(image\/(?:jpeg|jpg|png|webp|gif));base64,([A-Za-z0-9+/=\s]+)$/i);
    if (!match) {
      return res.status(400).json({ error: 'Formato de imagen no válido. Usa JPG, PNG, WebP o GIF.' });
    }
    const cleanB64 = match[2].replace(/\s+/g, '');
    const buffer = Buffer.from(cleanB64, 'base64');
    if (buffer.length < 16 || buffer.length > 3 * 1024 * 1024) {
      return res.status(400).json({ error: 'La imagen debe pesar máximo 3 MB.' });
    }
    const detectedMime = detectImageMimeFromMagicBytes(buffer);
    if (!detectedMime || !ALLOWED_IMAGE_MIME_EXT[detectedMime]) {
      return res.status(400).json({ error: 'El archivo no corresponde a una imagen válida.' });
    }
    const ext = ALLOWED_IMAGE_MIME_EXT[detectedMime];
    const imageId = crypto.randomBytes(12).toString('hex');

    const proto = (req.get('x-forwarded-proto') || req.protocol || 'https').split(',')[0].trim();
    const host = (req.get('x-forwarded-host') || req.get('host') || 'nuevapagweb.enellugarsantisimo.com')
      .split(',')[0]
      .trim();
    const imageUrl = `${proto}://${host}/api/store/images/${imageId}.${ext}`;

    memoryUploadedImages.set(imageId, { mimeType: detectedMime, data: buffer });

    if (getDbConfig()) {
      try {
        const pool = await getReadyDbPool();
        if (pool) {
          await pool.execute(
            `INSERT INTO store_product_images (image_id, product_id, mime_type, image_data, created_by)
             VALUES (?, ?, ?, ?, ?)`,
            [imageId, productId, detectedMime, buffer, adminCheck.email || null]
          );
          if (productId && /^[a-zA-Z0-9_-]{1,80}$/.test(productId)) {
            const idsToUpdate = new Set<string>([productId]);
            if (BASE_PRODUCT_NUMERIC_IDS[productId]) {
              idsToUpdate.add(BASE_PRODUCT_NUMERIC_IDS[productId]);
            }
            for (const [slug, numId] of Object.entries(BASE_PRODUCT_NUMERIC_IDS)) {
              if (numId === productId) idsToUpdate.add(slug);
            }
            for (const idCandidate of idsToUpdate) {
              await pool.execute(
                `UPDATE store_inventory SET image_url = ? WHERE product_id = ?`,
                [imageUrl, idCandidate]
              );
              await pool.execute(
                `UPDATE store_custom_products SET image_url = ? WHERE product_id = ?`,
                [imageUrl, idCandidate]
              );
            }
          }
          return res.status(201).json({ uploaded: true, persistedToDb: true, imageUrl, imageId });
        }
      } catch (err) {
        console.error('Upload store image DB error:', err instanceof Error ? err.message : err);
        return res.status(500).json({ error: 'No se pudo guardar la imagen en MySQL.' });
      }
    }

    if (productId && /^[a-zA-Z0-9_-]{1,80}$/.test(productId)) {
      const idsToUpdate = new Set<string>([productId]);
      if (BASE_PRODUCT_NUMERIC_IDS[productId]) idsToUpdate.add(BASE_PRODUCT_NUMERIC_IDS[productId]);
      for (const [slug, numId] of Object.entries(BASE_PRODUCT_NUMERIC_IDS)) {
        if (numId === productId) idsToUpdate.add(slug);
      }
      for (const idCandidate of idsToUpdate) {
        const invItem = memoryStoreInventory.get(idCandidate);
        if (invItem) invItem.imageUrl = imageUrl;
        const customItem = memoryCustomProducts.get(idCandidate);
        if (customItem) customItem.imageUrl = imageUrl;
      }
    }

    return res.status(201).json({ uploaded: true, persistedToDb: false, imageUrl, imageId });
  });

  // Admin: resolve a Google Photos share link (photos.app.goo.gl / photos.google.com/share) into a permanent image URL
  app.post('/api/store/admin/resolve-image-url', async (req, res) => {
    const adminCheck = await verifyStoreAdminGoogleToken(req);
    if (!adminCheck.ok) {
      return res.status(adminCheck.status).json({ error: adminCheck.error });
    }
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim().slice(0, 500) : '';
    const productId = typeof req.body?.productId === 'string'
      ? req.body.productId.trim().slice(0, 80)
      : '';
    if (!isGooglePhotosShareUrlServer(rawUrl)) {
      return res.status(400).json({
        error: 'Pega un enlace de compartir de una foto de Google Fotos (https://photos.app.goo.gl/...).',
      });
    }
    const proto = (req.get('x-forwarded-proto') || req.protocol || 'https').split(',')[0].trim();
    const host = (req.get('x-forwarded-host') || req.get('host') || 'nuevapagweb.enellugarsantisimo.com')
      .split(',')[0]
      .trim();
    const permanentUrl = await resolveAndStoreGooglePhotosShareUrl(
      rawUrl,
      productId,
      adminCheck.email || 'google-photos-import',
      `${proto}://${host}`
    );
    if (!permanentUrl) {
      return res.status(422).json({
        error: 'No se pudo leer la imagen desde ese enlace. Verifica que el enlace sea público o usa «Subir foto».',
      });
    }
    return res.status(201).json({ resolved: true, imageUrl: permanentUrl });
  });

  // Public custom products list (merged with static catalog on storefront)
  app.get('/api/store/products', async (_req, res) => {
    try {
      if (getDbConfig()) {
        const pool = await getReadyDbPool();
        if (pool) {
          const [rows] = await pool.execute<RowDataPacket[]>(
            `SELECT product_id, sku, name_es, name_en, category, subtitle_es, description_es,
                    variants_json, price_cop, image_url, created_at
             FROM store_custom_products
             ORDER BY created_at DESC`
          );
          return res.json({
            dbConfigured: true,
            products: rows.map((r) => {
              let variants: Array<{ id: string; labelEs: string; labelEn: string }> = [
                { id: 'unica', labelEs: 'Estándar', labelEn: 'Standard' },
              ];
              try {
                const parsed = typeof r.variants_json === 'string' ? JSON.parse(r.variants_json) : r.variants_json;
                if (Array.isArray(parsed) && parsed.length > 0) variants = parsed;
              } catch {
                // Keep default
              }
              return {
                productId: String(r.product_id),
                sku: r.sku ? String(r.sku) : '',
                nameEs: String(r.name_es),
                nameEn: String(r.name_en || r.name_es),
                category: ALLOWED_STORE_CATEGORIES.has(String(r.category))
                  ? String(r.category)
                  : 'hogar',
                subtitleEs: String(r.subtitle_es || ''),
                descriptionEs: String(r.description_es || ''),
                variants,
                priceCOP: Number(r.price_cop || 0),
                imageUrl: sanitizeProductImageUrl(String(r.image_url || '')),
                createdAt: r.created_at,
              };
            }),
          });
        }
      }
      return res.json({
        dbConfigured: false,
        products: Array.from(memoryCustomProducts.values()),
      });
    } catch (err) {
      console.error('Fetch custom products error:', err instanceof Error ? err.message : err);
      return res.status(500).json({ error: 'No se pudieron consultar los productos personalizados.' });
    }
  });

  // Admin: create a new product directly from Store admin panel
  app.post('/api/store/admin/products', async (req, res) => {
    const adminCheck = await verifyStoreAdminGoogleToken(req);
    if (!adminCheck.ok) {
      return res.status(adminCheck.status).json({ error: adminCheck.error });
    }

    const body = req.body ?? {};
    const nameEs = typeof body.nameEs === 'string' ? body.nameEs.trim().slice(0, 140) : '';
    if (nameEs.length < 2) {
      return res.status(400).json({ error: 'Ingresa un nombre válido para el producto.' });
    }
    const rawCat = typeof body.category === 'string' ? body.category.trim().toLowerCase() : 'hogar';
    const category = (ALLOWED_STORE_CATEGORIES.has(rawCat) ? rawCat : 'hogar') as
      | 'libros'
      | 'hogar'
      | 'vestuario'
      | 'papeleria';
    const subtitleEs = typeof body.subtitleEs === 'string' ? body.subtitleEs.trim().slice(0, 120) : '';
    const descriptionEs =
      typeof body.descriptionEs === 'string' && body.descriptionEs.trim().length > 0
        ? body.descriptionEs.trim().slice(0, 1000)
        : `Producto oficial ${nameEs} de la Tienda En el Lugar Santísimo.`;
    const priceCOP = Math.max(0, Math.min(50000000, Math.round(Number(body.priceCOP) || 0)));
    if (priceCOP < 1500) {
      return res.status(400).json({ error: 'El precio mínimo debe ser $1.500 COP.' });
    }
    const stockInitial = Math.max(0, Math.min(100000, Math.round(Number(body.stockInitial) || 0)));
    const rawStatus = typeof body.productStatus === 'string' ? body.productStatus.trim().toUpperCase() : 'PRODUCTO_DISPONIBLE';
    const productStatus: 'PRODUCTO_DISPONIBLE' | 'AGOTADO' | 'EN_ENVIO' =
      stockInitial <= 0
        ? 'AGOTADO'
        : ALLOWED_STOCK_STATUSES.has(rawStatus)
        ? (rawStatus as 'PRODUCTO_DISPONIBLE' | 'AGOTADO' | 'EN_ENVIO')
        : 'PRODUCTO_DISPONIBLE';
    const rawVariantsText: string = typeof body.variantsText === 'string' ? body.variantsText.trim() : '';
    const variants = parseVariantsList(rawVariantsText);
    let imageUrl = sanitizeProductImageUrl(body.imageUrl);
    if (isGooglePhotosShareUrlServer(imageUrl)) {
      const proto = (req.get('x-forwarded-proto') || req.protocol || 'https').split(',')[0].trim();
      const host = (req.get('x-forwarded-host') || req.get('host') || 'nuevapagweb.enellugarsantisimo.com')
        .split(',')[0]
        .trim();
      imageUrl = await resolveAndStoreGooglePhotosShareUrl(
        imageUrl,
        '',
        adminCheck.email || 'google-photos-import',
        `${proto}://${host}`
      );
    }
    const existingIdsForNext: string[] = [
      ...Array.from(memoryStoreInventory.keys()),
      ...Array.from(memoryCustomProducts.keys()),
    ];
    const usedSkus = new Set<string>();
    for (const item of memoryStoreInventory.values()) {
      if (item.sku) usedSkus.add(item.sku.toUpperCase());
    }
    if (getDbConfig()) {
      try {
        const pool = await getReadyDbPool();
        if (pool) {
          const [invIds] = await pool.execute<RowDataPacket[]>(`SELECT product_id, sku FROM store_inventory`);
          for (const r of invIds) {
            existingIdsForNext.push(String(r.product_id));
            if (r.sku) usedSkus.add(String(r.sku).toUpperCase());
          }
          const [custIds] = await pool.execute<RowDataPacket[]>(`SELECT product_id, sku FROM store_custom_products`);
          for (const r of custIds) {
            existingIdsForNext.push(String(r.product_id));
            if (r.sku) usedSkus.add(String(r.sku).toUpperCase());
          }
        }
      } catch {
        // Fallback to in-memory IDs
      }
    }
    const productId = getNextNumericProductId(existingIdsForNext);
    const sku = makeUniqueSkuServer(productId, body.sku, usedSkus);
    const nowIso = new Date().toISOString();
    const categoryLabelEs = CATEGORY_LABELS_MAP[category]?.es || 'Hogar';
    const categorySku = getCategorySkuCode(categoryLabelEs);
    const extraField = typeof body.extraField === 'string' ? body.extraField.trim().slice(0, 240) : '';
    const variantLabel = variants.map((v: { labelEs: string }) => v.labelEs).join(' / ');

    const newProduct: MemoryCustomProduct = {
      productId,
      sku,
      nameEs,
      nameEn: nameEs,
      category,
      subtitleEs,
      descriptionEs,
      variants,
      priceCOP,
      imageUrl,
      createdAt: nowIso,
    };

    const newInvItem: MemoryInventoryItem = {
      productId,
      sku,
      categorySku,
      extraField,
      productName: nameEs,
      category: categoryLabelEs,
      variantLabel,
      description: descriptionEs,
      imageUrl,
      stockInitial,
      stockSold: 0,
      stockAvailable: stockInitial,
      unitPriceCOP: priceCOP,
      productStatus,
      updatedAt: nowIso,
    };

    memoryCustomProducts.set(productId, newProduct);
    memoryStoreInventory.set(productId, newInvItem);

    if (getDbConfig()) {
      try {
        const pool = await getReadyDbPool();
        if (pool) {
          await pool.execute(
            `INSERT INTO store_custom_products
              (product_id, sku, name_es, name_en, category, subtitle_es, description_es, variants_json, price_cop, image_url, created_by)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              productId,
              sku,
              nameEs,
              nameEs,
              category,
              subtitleEs,
              descriptionEs,
              JSON.stringify(variants),
              priceCOP,
              imageUrl,
              adminCheck.email || null,
            ]
          );
          await pool.execute(
            `INSERT INTO store_inventory
              (product_id, sku, category_sku, extra_field, product_name, category, variant_label, product_description, image_url, stock_initial, stock_sold, stock_available, unit_price_cop, product_status)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)
             ON DUPLICATE KEY UPDATE
               sku = VALUES(sku),
               category_sku = VALUES(category_sku),
               extra_field = VALUES(extra_field),
               product_name = VALUES(product_name),
               category = VALUES(category),
               variant_label = VALUES(variant_label),
               product_description = VALUES(product_description),
               image_url = VALUES(image_url),
               stock_initial = VALUES(stock_initial),
               stock_available = VALUES(stock_available),
               unit_price_cop = VALUES(unit_price_cop),
               product_status = VALUES(product_status)`,
            [productId, sku, categorySku, extraField, nameEs, categoryLabelEs, variantLabel, descriptionEs, imageUrl, stockInitial, stockInitial, priceCOP, productStatus]
          );
          return res.status(201).json({
            created: true,
            persistedToDb: true,
            product: newProduct,
            inventoryItem: newInvItem,
          });
        }
      } catch (err) {
        console.error('Create custom product DB error:', err instanceof Error ? err.message : err);
        return res.status(500).json({ error: 'No se pudo guardar el producto en MySQL.' });
      }
    }

    return res.status(201).json({
      created: true,
      persistedToDb: false,
      product: newProduct,
      inventoryItem: newInvItem,
    });
  });

  // Admin: delete a custom product added from Store admin panel or Google Sheets
  app.delete('/api/store/admin/products/:productId', async (req, res) => {
    const adminCheck = await verifyStoreAdminGoogleToken(req);
    if (!adminCheck.ok) {
      return res.status(adminCheck.status).json({ error: adminCheck.error });
    }
    const productId = String(req.params.productId || '').trim().slice(0, 80);
    if (!productId || !/^[a-zA-Z0-9_-]{1,80}$/.test(productId)) {
      return res.status(400).json({ error: 'ID de producto inválido.' });
    }

    memoryCustomProducts.delete(productId);
    memoryStoreInventory.delete(productId);

    if (getDbConfig()) {
      try {
        const pool = await getReadyDbPool();
        if (pool) {
          await pool.execute(`DELETE FROM store_custom_products WHERE product_id = ?`, [productId]);
          await pool.execute(`DELETE FROM store_inventory WHERE product_id = ?`, [productId]);
          return res.json({ deleted: true, persistedToDb: true, productId });
        }
      } catch (err) {
        console.error('Delete custom product DB error:', err instanceof Error ? err.message : err);
        return res.status(500).json({ error: 'No se pudo eliminar el producto de MySQL.' });
      }
    }

    return res.json({ deleted: true, persistedToDb: false, productId });
  });

  // Admin: fetch all store orders to display in admin panel / sync to Google Sheets
  app.get('/api/store/admin/orders', async (req, res) => {
    const adminCheck = await verifyStoreAdminGoogleToken(req);
    if (!adminCheck.ok) {
      return res.status(adminCheck.status).json({ error: adminCheck.error });
    }
    try {
      if (getDbConfig()) {
        const pool = await getReadyDbPool();
        if (pool) {
          const [rows] = await pool.execute<RowDataPacket[]>(
            `SELECT id, order_code, wompi_reference, tx_id, customer_name, customer_email, customer_phone,
                    delivery_method, shipping_address, shipping_city, items_json,
                    subtotal_cop, shipping_cop, total_cop, payment_method, status,
                    fulfillment_status, carrier, tracking_number, created_at, updated_at
             FROM user_orders
             ORDER BY created_at DESC
             LIMIT 150`
          );
          const orders = rows.map((r) => {
            let items: StoreOrderItemSnapshot[] = [];
            try {
              items = sanitizeOrderItems(JSON.parse(String(r.items_json || '[]')));
            } catch {
              items = [];
            }
            return {
              id: Number(r.id),
              orderCode: String(r.order_code),
              wompiReference: r.wompi_reference ? String(r.wompi_reference) : null,
              txId: r.tx_id ? String(r.tx_id) : null,
              customerName: String(r.customer_name),
              customerEmail: String(r.customer_email),
              customerPhone: String(r.customer_phone),
              deliveryMethod: String(r.delivery_method),
              shippingAddress: r.shipping_address ? String(r.shipping_address) : null,
              shippingCity: r.shipping_city ? String(r.shipping_city) : null,
              items,
              subtotalCOP: Number(r.subtotal_cop || 0),
              shippingCOP: Number(r.shipping_cop || 0),
              totalCOP: Number(r.total_cop || 0),
              paymentMethod: String(r.payment_method),
              status: String(r.status),
              fulfillmentStatus: String(r.fulfillment_status || 'PREPARANDO'),
              carrier: r.carrier ? String(r.carrier) : 'Interrapidísimo',
              trackingNumber: r.tracking_number ? String(r.tracking_number) : null,
              createdAt: r.created_at,
              updatedAt: r.updated_at,
            };
          });
          return res.json({ dbConfigured: true, orders });
        }
      }
      return res.json({ dbConfigured: false, orders: memoryStoreOrders });
    } catch (err) {
      console.error('Admin orders fetch error:', err instanceof Error ? err.message : err);
      return res.status(500).json({ error: 'No se pudieron consultar los pedidos.' });
    }
  });

  // Admin: update fulfillment status & Interrapidísimo tracking number for an order
  app.put('/api/store/admin/orders/:orderCode/fulfillment', async (req, res) => {
    const adminCheck = await verifyStoreAdminGoogleToken(req);
    if (!adminCheck.ok) {
      return res.status(adminCheck.status).json({ error: adminCheck.error });
    }
    const orderCode = decodeURIComponent(req.params.orderCode || '').trim().slice(0, 40);
    if (!orderCode) {
      return res.status(400).json({ error: 'Código de pedido inválido.' });
    }
    const rawStatus = typeof req.body?.fulfillmentStatus === 'string' ? req.body.fulfillmentStatus.trim().toUpperCase() : 'PREPARANDO';
    const fulfillmentStatus = ALLOWED_FULFILLMENT_STATUSES.has(rawStatus) ? rawStatus : 'PREPARANDO';
    const carrier = typeof req.body?.carrier === 'string' && req.body.carrier.trim() ? req.body.carrier.trim().slice(0, 60) : 'Interrapidísimo';
    const trackingNumber =
      typeof req.body?.trackingNumber === 'string' && req.body.trackingNumber.trim()
        ? req.body.trackingNumber.replace(/[^a-zA-Z0-9-]/g, '').trim().slice(0, 80)
        : null;

    try {
      const memMatch = memoryStoreOrders.find((o) => String(o.orderCode) === orderCode);
      if (memMatch) {
        memMatch.fulfillmentStatus = fulfillmentStatus;
        memMatch.carrier = carrier;
        memMatch.trackingNumber = trackingNumber;
        memMatch.updatedAt = new Date().toISOString();
      }

      if (getDbConfig()) {
        const pool = await getReadyDbPool();
        if (pool) {
          const [updateRes] = await pool.execute<ResultSetHeader>(
            `UPDATE user_orders
             SET fulfillment_status = ?, carrier = ?, tracking_number = ?
             WHERE order_code = ?`,
            [fulfillmentStatus, carrier, trackingNumber, orderCode]
          );
          if (updateRes.affectedRows === 0) {
            return res.status(404).json({ error: 'Pedido no encontrado.' });
          }
        }
      }
      return res.json({ updated: true, orderCode, fulfillmentStatus, carrier, trackingNumber });
    } catch (err) {
      console.error('Update fulfillment error:', err instanceof Error ? err.message : err);
      return res.status(500).json({ error: 'No fue posible actualizar el estado del envío.' });
    }
  });

  // Persist WhatsApp store orders into MySQL (linked to authenticated user if logged in)
  app.post('/api/orders', async (req, res) => {
    const ipKey = `orders:${req.ip || 'unknown'}`;
    if (!checkAuthRateLimit(ipKey, 30, 15 * 60 * 1000)) {
      return res.status(429).json({ error: 'Demasiadas solicitudes de pedido. Intenta en unos minutos.' });
    }

    const body = req.body ?? {};
    const orderCode =
      typeof body.orderCode === 'string' && /^#?[A-Z0-9-]{4,30}$/i.test(body.orderCode.trim())
        ? body.orderCode.trim().slice(0, 40)
        : `#EELS-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    const customerName = typeof body.customerName === 'string' ? body.customerName.trim().slice(0, 120) : '';
    const customerEmail = typeof body.customerEmail === 'string' ? body.customerEmail.trim().toLowerCase().slice(0, 160) : '';
    const customerPhone = typeof body.customerPhone === 'string' ? body.customerPhone.replace(/[^\d+\-\s]/g, '').trim().slice(0, 40) : '';
    const rawDelivery = typeof body.deliveryMethod === 'string' ? body.deliveryMethod.trim() : 'pickup';
    const deliveryMethod: 'pickup' | 'bogota' | 'nacional' =
      rawDelivery === 'bogota' || rawDelivery === 'nacional' ? rawDelivery : 'pickup';
    const shippingAddress = typeof body.shippingAddress === 'string' ? body.shippingAddress.trim().slice(0, 240) : null;
    const shippingCity = typeof body.shippingCity === 'string' ? body.shippingCity.trim().slice(0, 80) : null;
    const items = sanitizeOrderItems(body.items);
    const subtotalCOP = Math.max(0, Math.round(Number(body.subtotalCOP) || 0));
    const expectedShipping = deliveryMethod === 'nacional' ? 20000 : deliveryMethod === 'bogota' ? 10000 : 0;
    const shippingCOP = expectedShipping;
    const totalCOP = subtotalCOP + shippingCOP;

    if (customerName.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customerEmail) || items.length === 0) {
      return res.status(400).json({ error: 'Datos de pedido incompletos.' });
    }

    // Check in-memory synced stock limit if present
    for (const it of items) {
      const stockMatch = Array.from(memoryStoreInventory.values()).find(
        (inv) => inv.productName.toLowerCase() === it.name.toLowerCase()
      );
      if (stockMatch && (stockMatch.stockAvailable <= 0 || it.qty > stockMatch.stockAvailable)) {
        return res.status(409).json({
          error: `Stock insuficiente para ${stockMatch.productName}. Disponible: ${stockMatch.stockAvailable}.`,
        });
      }
    }

    if (!getDbConfig()) {
      // Save in memory preview orders and decrement preview stock
      for (const it of items) {
        const stockMatch = Array.from(memoryStoreInventory.values()).find(
          (inv) => inv.productName.toLowerCase() === it.name.toLowerCase()
        );
        if (stockMatch) {
          const nextSold = stockMatch.stockSold + it.qty;
          const nextAvail = Math.max(0, stockMatch.stockInitial - nextSold);
          memoryStoreInventory.set(stockMatch.productId, {
            ...stockMatch,
            stockSold: nextSold,
            stockAvailable: nextAvail,
            productStatus: nextAvail > 0 ? 'PRODUCTO_DISPONIBLE' : 'AGOTADO',
            updatedAt: new Date().toISOString(),
          });
        }
      }
      memoryStoreOrders.unshift({
        id: Date.now(),
        orderCode,
        wompiReference: null,
        txId: null,
        customerName,
        customerEmail,
        customerPhone,
        deliveryMethod,
        shippingAddress,
        shippingCity,
        items,
        subtotalCOP,
        shippingCOP,
        totalCOP,
        paymentMethod: 'WHATSAPP',
        status: 'REQUESTED',
        fulfillmentStatus: 'PREPARANDO',
        carrier: 'Interrapidísimo',
        trackingNumber: null,
        createdAt: new Date().toISOString(),
      });
      return res.json({ persisted: false, dbConfigured: false, orderCode });
    }

    try {
      const auth = await getAuthenticatedDonor(req);
      const pool = auth?.pool ?? (await getReadyDbPool());
      if (!pool) return res.json({ persisted: false, dbConfigured: false });

      // Validate live MySQL stock limits if inventory has been synced
      for (const it of items) {
        const [invRows] = await pool.execute<RowDataPacket[]>(
          `SELECT product_id, product_name, stock_available
           FROM store_inventory
           WHERE LOWER(product_name) = ? LIMIT 1`,
          [it.name.toLowerCase()]
        );
        if (invRows.length > 0) {
          const avail = Number(invRows[0].stock_available || 0);
          if (avail <= 0 || it.qty > avail) {
            return res.status(409).json({
              error: `Stock insuficiente para ${String(invRows[0].product_name)}. Disponible: ${avail}.`,
            });
          }
        }
      }

      const userId = auth ? Number(auth.user.id) : null;
      await pool.execute(
        `INSERT INTO user_orders
          (user_id, order_code, wompi_reference, customer_name, customer_email, customer_phone,
           delivery_method, shipping_address, shipping_city, items_json,
           subtotal_cop, shipping_cop, total_cop, payment_method, status, fulfillment_status, carrier)
         VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'WHATSAPP', 'REQUESTED', 'PREPARANDO', 'Interrapidísimo')`,
        [
          userId,
          orderCode,
          customerName,
          customerEmail,
          customerPhone,
          deliveryMethod,
          shippingAddress,
          shippingCity,
          JSON.stringify(items),
          subtotalCOP,
          shippingCOP,
          totalCOP,
        ]
      );

      // Decrement synced stock counts automatically
      for (const it of items) {
        await pool.execute(
          `UPDATE store_inventory
           SET stock_sold = stock_sold + ?,
               stock_available = GREATEST(0, stock_initial - (stock_sold + ?)),
               product_status = IF(GREATEST(0, stock_initial - (stock_sold + ?)) > 0, 'PRODUCTO_DISPONIBLE', 'AGOTADO')
           WHERE LOWER(product_name) = ?`,
          [it.qty, it.qty, it.qty, it.name.toLowerCase()]
        );
      }

      return res.status(201).json({ persisted: true, orderCode, linkedToUser: Boolean(userId) });
    } catch (err) {
      console.error('Persist order error:', err instanceof Error ? err.message : err);
      return res.status(500).json({ error: 'No fue posible registrar el pedido.' });
    }
  });

  // Persist church activities (Prayer requests, S.O.S pastoral care, Life Groups, Serving)
  const ALLOWED_ACTIVITY_TYPES = new Set(['PRAYER_REQUEST', 'LIFE_GROUP', 'PASTORAL_CARE', 'SERVING', 'OTHER']);
  app.post('/api/account/activities', async (req, res) => {
    const ipKey = `activities:${req.ip || 'unknown'}`;
    if (!checkAuthRateLimit(ipKey, 40, 15 * 60 * 1000)) {
      return res.status(429).json({ error: 'Demasiadas solicitudes. Intenta en unos minutos.' });
    }
    if (!getDbConfig()) {
      return res.json({ persisted: false, dbConfigured: false });
    }

    const body = req.body ?? {};
    const rawType = typeof body.activityType === 'string' ? body.activityType.trim().toUpperCase() : '';
    const activityType = ALLOWED_ACTIVITY_TYPES.has(rawType) ? rawType : 'OTHER';
    const title = typeof body.title === 'string' ? body.title.trim().slice(0, 160) : '';
    const detail = typeof body.detail === 'string' ? body.detail.trim().slice(0, 2000) : null;
    const category = typeof body.category === 'string' ? body.category.trim().slice(0, 80) : null;
    const contactName = typeof body.contactName === 'string' ? body.contactName.trim().slice(0, 120) : null;
    const rawEmail = typeof body.contactEmail === 'string' ? body.contactEmail.trim().toLowerCase().slice(0, 160) : '';
    const contactEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail) ? rawEmail : null;
    const contactPhone = typeof body.contactPhone === 'string' ? body.contactPhone.replace(/[^\d+\-\s]/g, '').trim().slice(0, 40) : null;
    const isConfidential = body.isConfidential === false ? 0 : 1;

    if (title.length < 2) {
      return res.status(400).json({ error: 'Título de actividad requerido.' });
    }

    try {
      const auth = await getAuthenticatedDonor(req);
      const pool = auth?.pool ?? (await getReadyDbPool());
      if (!pool) return res.json({ persisted: false, dbConfigured: false });

      const userId = auth ? Number(auth.user.id) : null;
      const finalEmail = contactEmail || (auth ? auth.user.email.toLowerCase() : null);
      const finalName = contactName || (auth ? `${auth.user.first_names} ${auth.user.last_names}`.trim().slice(0, 120) : null);
      const finalPhone = contactPhone || (auth ? auth.user.phone : null);

      const [insertRes] = await pool.execute<ResultSetHeader>(
        `INSERT INTO user_activities
          (user_id, activity_type, title, detail, category, status,
           contact_name, contact_email, contact_phone, is_confidential)
         VALUES (?, ?, ?, ?, ?, 'RECEIVED', ?, ?, ?, ?)`,
        [
          userId,
          activityType,
          title,
          detail,
          category,
          finalName,
          finalEmail,
          finalPhone,
          isConfidential,
        ]
      );

      return res.status(201).json({
        persisted: true,
        id: insertRes.insertId,
        linkedToUser: Boolean(userId),
      });
    } catch (err) {
      console.error('Persist activity error:', err instanceof Error ? err.message : err);
      return res.status(500).json({ error: 'No fue posible registrar la solicitud.' });
    }
  });

  app.get('/api/wompi/status', (_req, res) => {
    const cfg = getWompiConfig();
    const dbConfigured = Boolean(getDbConfig());
    const autoBillingConfigured = dbConfigured && Boolean(getCronSecret());
    return res.json({
      configured: cfg.configured,
      canTokenize: cfg.canTokenize,
      environment: cfg.environment,
      hasPublicKey: cfg.hasPublicKey,
      hasIntegritySecret: cfg.hasIntegritySecret,
      hasPrivateKey: cfg.hasPrivateKey,
      hasEventsSecret: cfg.hasEventsSecret,
      dbConfigured,
      autoBillingConfigured,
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
      replacePaymentSourceId,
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

      const txStatus = txResult.json.data.status || 'PENDING';
      const txReference = txResult.json.data.reference || txResult.reference;
      const txAmountInCents = txResult.json.data.amount_in_cents || txResult.amountInCents;
      const txId = txResult.json.data.id;
      const txStatusMessage = txResult.json.data.status_message || '';

      let autoBillingSaved = false;
      let replacedPreviousCount = 0;
      if (getDbConfig()) {
        try {
          const pool = await getReadyDbPool();
          if (pool && (cfg.environment === 'sandbox' || cfg.environment === 'production')) {
            const initialCycle = getCycleInfo(cleanFrequency);
            const isHardFail = txStatus === 'DECLINED' || txStatus === 'ERROR';
            const failureCat = isHardFail ? classifyWompiFailure(txStatusMessage || txStatus) : null;
            const initialDbStatus = isHardFail
              ? failureCat === 'EXPIRED_OR_INVALID'
                ? 'NEEDS_UPDATE'
                : 'RETRYING'
              : 'ACTIVE';
            const nextChargeMysql = isHardFail
              ? getNextRetryMysqlUtc()
              : getNextCycleStartMysqlUtc(cleanFrequency);
            const lastPaidKey = isHardFail ? null : initialCycle.periodKey;

            // Cancel older active (same donation type) or failing (retrying/needs_update)
            // plans for the same donor email so updating a card/Nequi never double-charges.
            // Only runs when the new payment source did not immediately fail.
            if (!isHardFail) {
              const replacementNote = `Reemplazada por nuevo método de pago (fuente ${paymentSourceId})`.slice(0, 240);
              const [replaceRes] = await pool.execute<ResultSetHeader>(
                `UPDATE wompi_subscriptions
                 SET status = 'CANCELLED',
                     processing_until = NULL,
                     retry_deadline_at = NULL,
                     last_error = ?
                 WHERE customer_email = ?
                   AND environment = ?
                   AND payment_source_id <> ?
                   AND (
                     (status = 'ACTIVE' AND donation_type = ?)
                     OR status IN ('RETRYING', 'NEEDS_UPDATE')
                   )`,
                [
                  replacementNote,
                  cleanEmail.toLowerCase(),
                  cfg.environment,
                  paymentSourceId,
                  cleanDonationType,
                ]
              );
              replacedPreviousCount = replaceRes.affectedRows || 0;
            }

            const authenticatedDonor = await getAuthenticatedDonor(req).catch(() => null);
            const boundDonorUserId = authenticatedDonor ? Number(authenticatedDonor.user.id) : null;

            // If user explicitly clicked "Cambiar método de pago", cancel that exact owned subscription once the new source succeeds
            const cleanReplaceId =
              typeof replacePaymentSourceId === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(replacePaymentSourceId.trim())
                ? replacePaymentSourceId.trim()
                : '';
            if (!isHardFail && cleanReplaceId && cleanReplaceId !== paymentSourceId && authenticatedDonor) {
              const explicitNote = `Método de pago cambiado por el donante (reemplazado por ${paymentSourceId})`.slice(0, 240);
              const [explicitRes] = await pool.execute<ResultSetHeader>(
                `UPDATE wompi_subscriptions
                 SET status = 'CANCELLED',
                     processing_until = NULL,
                     retry_deadline_at = NULL,
                     last_error = ?
                 WHERE payment_source_id = ?
                   AND (donor_user_id = ? OR (donor_user_id IS NULL AND LOWER(customer_email) = ?))
                   AND status IN ('ACTIVE', 'RETRYING', 'NEEDS_UPDATE', 'PAUSED')`,
                [
                  explicitNote,
                  cleanReplaceId,
                  Number(authenticatedDonor.user.id),
                  authenticatedDonor.user.email.toLowerCase(),
                ]
              );
              replacedPreviousCount += explicitRes.affectedRows || 0;
            }

            const [upsertRes] = await pool.execute<ResultSetHeader>(
              `INSERT INTO wompi_subscriptions
                (payment_source_id, source_type, masked_label, customer_name, customer_email,
                 donation_type, amount_cop, frequency, installments, status, environment,
                 next_charge_at, last_charged_at, last_tx_id, last_tx_status, last_tx_reference,
                 failed_attempts, failure_category, last_paid_period_key, current_cycle_key,
                 first_failed_at, retry_deadline_at, last_error, donor_user_id)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP(), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
               ON DUPLICATE KEY UPDATE
                 masked_label = VALUES(masked_label),
                 customer_name = VALUES(customer_name),
                 donation_type = VALUES(donation_type),
                 amount_cop = VALUES(amount_cop),
                 frequency = VALUES(frequency),
                 installments = VALUES(installments),
                 status = VALUES(status),
                 environment = VALUES(environment),
                 next_charge_at = VALUES(next_charge_at),
                 last_charged_at = UTC_TIMESTAMP(),
                 last_tx_id = VALUES(last_tx_id),
                 last_tx_status = VALUES(last_tx_status),
                 last_tx_reference = VALUES(last_tx_reference),
                 failed_attempts = VALUES(failed_attempts),
                 failure_category = VALUES(failure_category),
                 last_paid_period_key = VALUES(last_paid_period_key),
                 current_cycle_key = VALUES(current_cycle_key),
                 first_failed_at = VALUES(first_failed_at),
                 retry_deadline_at = VALUES(retry_deadline_at),
                 last_error = VALUES(last_error),
                 donor_user_id = COALESCE(VALUES(donor_user_id), donor_user_id),
                 processing_until = NULL`,
              [
                paymentSourceId,
                sourceType,
                cleanMaskedLabel,
                cleanName,
                cleanEmail.toLowerCase(),
                cleanDonationType,
                parsedAmount,
                cleanFrequency,
                cleanInstallments,
                initialDbStatus,
                cfg.environment,
                nextChargeMysql,
                txId,
                txStatus,
                txReference,
                isHardFail ? 1 : 0,
                failureCat,
                lastPaidKey,
                initialCycle.periodKey,
                isHardFail ? toMysqlUtcDateTime(new Date()) : null,
                initialDbStatus === 'NEEDS_UPDATE'
                  ? toMysqlUtcDateTime(new Date(Date.now() + 15 * 24 * 60 * 60 * 1000))
                  : null,
                isHardFail ? txStatusMessage.slice(0, 240) || txStatus : null,
                boundDonorUserId,
              ]
            );

            let subId = upsertRes.insertId;
            if (!subId) {
              const [rows] = await pool.execute<SubscriptionRow[]>(
                'SELECT id FROM wompi_subscriptions WHERE payment_source_id = ? LIMIT 1',
                [paymentSourceId]
              );
              subId = rows[0]?.id || 0;
            }

            if (subId > 0) {
              await pool.execute(
                `INSERT INTO wompi_subscription_charges
                  (subscription_id, tx_id, reference, amount_in_cents, currency, status, status_message, trigger_source, period_key, failure_category)
                 VALUES (?, ?, ?, ?, 'COP', ?, ?, 'INITIAL', ?, ?)
                 ON DUPLICATE KEY UPDATE status = VALUES(status), status_message = VALUES(status_message), failure_category = VALUES(failure_category)`,
                [
                  subId,
                  txId,
                  txReference,
                  txAmountInCents,
                  txStatus,
                  txStatusMessage.slice(0, 240) || null,
                  initialCycle.periodKey,
                  failureCat,
                ]
              );
              autoBillingSaved = true;

              if (initialDbStatus === 'NEEDS_UPDATE') {
                await recordAndSendNotification({
                  pool,
                  subscriptionId: subId,
                  periodKey: initialCycle.periodKey,
                  recipientEmail: cleanEmail.toLowerCase(),
                  recipientName: cleanName,
                  maskedLabel: cleanMaskedLabel,
                  amountCOP: parsedAmount,
                  donationType: cleanDonationType,
                  notificationType: 'UPDATE_REQUIRED',
                  reasonEs: txStatusMessage || 'Tarjeta vencida o inválida',
                }).catch(() => {});
              }
            }
          }
        } catch (dbErr) {
          console.error('Failed to persist Wompi subscription in MySQL:', dbErr instanceof Error ? dbErr.message : dbErr);
        }
      }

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
        autoBillingSaved,
        replacedPreviousCount,
        subscriptionAuthToken,
        transaction: {
          id: txId,
          status: txStatus,
          statusMessage: txStatusMessage,
          reference: txReference,
          amountInCents: txAmountInCents,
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

      const nextChargeAt = calculateNextChargeIso(cleanFrequency);
      const txId = txResult.json.data.id;
      const txStatus = txResult.json.data.status || 'PENDING';
      const txStatusMessage = txResult.json.data.status_message || '';
      const txReference = txResult.json.data.reference || txResult.reference;
      const txAmountInCents = txResult.json.data.amount_in_cents || txResult.amountInCents;

      if (getDbConfig()) {
        try {
          const pool = await getReadyDbPool();
          if (pool) {
            const [rows] = await pool.execute<SubscriptionRow[]>(
              'SELECT id FROM wompi_subscriptions WHERE payment_source_id = ? LIMIT 1',
              [cleanSourceId]
            );
            const subId = rows[0]?.id;
            if (subId) {
              const cycle = getCycleInfo(cleanFrequency);
              const isHardFailure = txStatus === 'DECLINED' || txStatus === 'ERROR';
              const failureCat = isHardFailure ? classifyWompiFailure(txStatusMessage || txStatus) : null;
              await pool.execute(
                `INSERT INTO wompi_subscription_charges
                  (subscription_id, tx_id, reference, amount_in_cents, currency, status, status_message, trigger_source, period_key, failure_category)
                 VALUES (?, ?, ?, ?, 'COP', ?, ?, 'MANUAL', ?, ?)
                 ON DUPLICATE KEY UPDATE status = VALUES(status), status_message = VALUES(status_message), failure_category = VALUES(failure_category)`,
                [subId, txId, txReference, txAmountInCents, txStatus, txStatusMessage.slice(0, 240) || null, cycle.periodKey, failureCat]
              );
              if (!isHardFailure) {
                await pool.execute(
                  `UPDATE wompi_subscriptions
                   SET status = 'ACTIVE',
                       next_charge_at = ?, last_charged_at = UTC_TIMESTAMP(),
                       last_tx_id = ?, last_tx_status = ?, last_tx_reference = ?,
                       last_paid_period_key = ?, current_cycle_key = ?,
                       failed_attempts = 0, failure_category = NULL,
                       first_failed_at = NULL, retry_deadline_at = NULL,
                       last_error = NULL, processing_until = NULL
                   WHERE id = ?`,
                  [
                    getNextCycleStartMysqlUtc(cleanFrequency),
                    txId,
                    txStatus,
                    txReference,
                    cycle.periodKey,
                    cycle.periodKey,
                    subId,
                  ]
                );
              } else {
                await pool.execute(
                  `UPDATE wompi_subscriptions
                   SET last_tx_id = ?, last_tx_status = ?, last_tx_reference = ?,
                       failure_category = ?, last_error = ?, processing_until = NULL
                   WHERE id = ?`,
                  [txId, txStatus, txReference, failureCat, txStatusMessage.slice(0, 240) || txStatus, subId]
                );
              }
            }
          }
        } catch (dbErr) {
          console.error('Failed to log manual recurring charge in MySQL:', dbErr instanceof Error ? dbErr.message : dbErr);
        }
      }

      return res.json({
        nextChargeAt,
        transaction: {
          id: txId,
          status: txStatus,
          statusMessage: txStatusMessage,
          reference: txReference,
          amountInCents: txAmountInCents,
        },
      });
    } catch {
      return res.status(502).json({ error: 'Error conectando con Wompi para ejecutar el cobro recurrente.' });
    }
  });

  app.post('/api/wompi/subscriptions/cancel', async (req, res) => {
    const isAdmin = verifyCronSecret(req);
    const {
      paymentSourceId,
      customerEmail,
      amountCOP,
      frequency,
      type,
      subscriptionAuthToken,
    } = req.body ?? {};

    const cleanSourceId =
      typeof paymentSourceId === 'string' || typeof paymentSourceId === 'number'
        ? String(paymentSourceId).trim()
        : '';
    if (!/^[a-zA-Z0-9_-]{1,64}$/.test(cleanSourceId)) {
      return res.status(400).json({ error: 'Fuente de pago inválida.' });
    }

    const cleanEmail = typeof customerEmail === 'string' ? customerEmail.trim().slice(0, 160) : '';
    if (!isAdmin) {
      const cfg = getWompiConfig();
      const parsedAmount = Number(amountCOP);
      const cleanFrequency = typeof frequency === 'string' && ALLOWED_FREQUENCIES.has(frequency) ? frequency : '';
      const sourceType = type === 'CARD' || type === 'NEQUI' ? type : null;
      const authToken = typeof subscriptionAuthToken === 'string' ? subscriptionAuthToken : '';

      if (!cleanEmail || !Number.isInteger(parsedAmount) || parsedAmount < 1500 || !cleanFrequency || !sourceType || !authToken) {
        return res.status(400).json({ error: 'Datos de autorización incompletos para cancelar la suscripción.' });
      }
      const isAuthentic = verifySubscriptionToken(
        authToken,
        {
          paymentSourceId: cleanSourceId,
          customerEmail: cleanEmail,
          amountCOP: parsedAmount,
          frequency: cleanFrequency,
          type: sourceType,
        },
        getSubscriptionHmacSecret(cfg)
      );
      if (!isAuthentic) {
        return res.status(403).json({ error: 'No autorizado para cancelar esta suscripción.' });
      }
    }

    if (!getDbConfig()) {
      return res.json({ cancelled: true, persisted: false, paymentSourceId: cleanSourceId });
    }

    try {
      const pool = await getReadyDbPool();
      if (!pool) {
        return res.json({ cancelled: true, persisted: false, paymentSourceId: cleanSourceId });
      }
      if (isAdmin) {
        await pool.execute(
          `UPDATE wompi_subscriptions
           SET status = 'CANCELLED', processing_until = NULL
           WHERE payment_source_id = ?`,
          [cleanSourceId]
        );
      } else {
        await pool.execute(
          `UPDATE wompi_subscriptions
           SET status = 'CANCELLED', processing_until = NULL
           WHERE payment_source_id = ? AND customer_email = ?`,
          [cleanSourceId, cleanEmail.toLowerCase()]
        );
      }
      return res.json({ cancelled: true, persisted: true, paymentSourceId: cleanSourceId });
    } catch (dbErr) {
      console.error('Failed to cancel Wompi subscription in MySQL:', dbErr instanceof Error ? dbErr.message : dbErr);
      return res.status(500).json({ error: 'No se pudo cancelar la suscripción en la base de datos.' });
    }
  });

  app.get('/api/wompi/subscriptions', async (req, res) => {
    if (!getCronSecret()) {
      return res.status(503).json({ error: 'CRON_SECRET no configurado en el servidor.' });
    }
    if (!verifyCronSecret(req)) {
      return res.status(401).json({ error: 'No autorizado.' });
    }
    if (!getDbConfig()) {
      return res.status(503).json({ error: 'Base de datos MySQL no configurada en el servidor.' });
    }

    try {
      const pool = await getReadyDbPool();
      if (!pool) {
        return res.status(503).json({ error: 'Base de datos no disponible.' });
      }
      const [rows] = await pool.execute<SubscriptionRow[]>(
        `SELECT id, payment_source_id, source_type, masked_label, customer_name, customer_email,
                donation_type, amount_cop, frequency, status, environment, next_charge_at,
                last_charged_at, last_tx_id, last_tx_status, failed_attempts, failure_category,
                last_paid_period_key, current_cycle_key, retry_deadline_at, last_notified_at,
                last_error, created_at
         FROM wompi_subscriptions
         ORDER BY created_at DESC
         LIMIT 200`
      );
      return res.json({ count: rows.length, subscriptions: rows });
    } catch (dbErr) {
      console.error('Failed to list Wompi subscriptions:', dbErr instanceof Error ? dbErr.message : dbErr);
      return res.status(500).json({ error: 'Error consultando suscripciones.' });
    }
  });

  app.get('/api/wompi/subscriptions/report', async (req, res) => {
    if (!getCronSecret()) {
      return res.status(503).json({ error: 'CRON_SECRET no configurado en el servidor.' });
    }
    if (!verifyCronSecret(req)) {
      return res.status(401).json({ error: 'No autorizado.' });
    }
    if (!getDbConfig()) {
      return res.status(503).json({ error: 'Base de datos MySQL no configurada en el servidor.' });
    }

    try {
      const pool = await getReadyDbPool();
      if (!pool) return res.status(503).json({ error: 'Base de datos no disponible.' });

      const [statusCounts] = await pool.execute<RowDataPacket[]>(
        `SELECT status, COUNT(*) AS total FROM wompi_subscriptions GROUP BY status`
      );
      const [needsAction] = await pool.execute<SubscriptionRow[]>(
        `SELECT id, payment_source_id, masked_label, customer_name, customer_email,
                donation_type, amount_cop, frequency, status, failure_category,
                failed_attempts, retry_deadline_at, last_notified_at, last_error
         FROM wompi_subscriptions
         WHERE status IN ('RETRYING', 'NEEDS_UPDATE', 'PAUSED')
         ORDER BY updated_at DESC
         LIMIT 100`
      );
      const [notifications] = await pool.execute<RowDataPacket[]>(
        `SELECT id, subscription_id, period_key, recipient_email, notification_type,
                delivery_status, sent_at, created_at
         FROM wompi_notifications
         ORDER BY created_at DESC
         LIMIT 100`
      );
      const byStatus: Record<string, number> = {};
      for (const row of statusCounts) {
        byStatus[String(row.status)] = Number(row.total || 0);
      }

      return res.json({
        smtpConfigured: getSmtpConfig().configured,
        bogotaCycleQuincenal: getCycleInfo('15_days'),
        bogotaCycleMensual: getCycleInfo('1_month'),
        byStatus,
        needsAction,
        recentNotifications: notifications,
      });
    } catch (dbErr) {
      console.error('Failed to build subscription report:', dbErr instanceof Error ? dbErr.message : dbErr);
      return res.status(500).json({ error: 'Error generando el reporte de suscripciones.' });
    }
  });

  app.post('/api/wompi/cron/charge-due', async (req, res) => {
    if (!getCronSecret()) {
      return res.status(503).json({ error: 'CRON_SECRET no configurado en el servidor (mín. 16 caracteres).' });
    }
    if (!verifyCronSecret(req)) {
      return res.status(401).json({ error: 'No autorizado.' });
    }

    const cfg = getWompiConfig();
    if (!cfg.canTokenize || (cfg.environment !== 'sandbox' && cfg.environment !== 'production')) {
      return res.status(503).json({ error: 'Wompi no está configurado para cobros recurrentes.' });
    }
    if (!getDbConfig()) {
      return res.status(503).json({ error: 'Base de datos MySQL no configurada en el servidor.' });
    }
    if (cronRunInProgress) {
      return res.status(409).json({ error: 'Ya hay una ejecución de cobros automáticos en curso.' });
    }

    cronRunInProgress = true;
    try {
      const pool = await getReadyDbPool();
      if (!pool) {
        return res.status(503).json({ error: 'Base de datos no disponible.' });
      }

      // Phase 1: Pause subscriptions whose 15-day update grace window expired
      const [graceExpired] = await pool.execute<SubscriptionRow[]>(
        `SELECT id, payment_source_id, masked_label, customer_name, customer_email,
                donation_type, amount_cop, frequency, current_cycle_key
         FROM wompi_subscriptions
         WHERE status = 'NEEDS_UPDATE'
           AND environment = ?
           AND retry_deadline_at IS NOT NULL
           AND retry_deadline_at <= UTC_TIMESTAMP()
         LIMIT 50`,
        [cfg.environment]
      );
      let pausedAfterGrace = 0;
      for (const expiredSub of graceExpired) {
        const [pauseRes] = await pool.execute<ResultSetHeader>(
          `UPDATE wompi_subscriptions
           SET status = 'PAUSED', processing_until = NULL
           WHERE id = ? AND status = 'NEEDS_UPDATE'`,
          [expiredSub.id]
        );
        if (pauseRes.affectedRows === 1) {
          pausedAfterGrace++;
          const periodKey = expiredSub.current_cycle_key || getCycleInfo(expiredSub.frequency).periodKey;
          await recordAndSendNotification({
            pool,
            subscriptionId: expiredSub.id,
            periodKey,
            recipientEmail: expiredSub.customer_email,
            recipientName: expiredSub.customer_name,
            maskedLabel: expiredSub.masked_label,
            amountCOP: Number(expiredSub.amount_cop),
            donationType: expiredSub.donation_type,
            notificationType: 'PAUSED_AFTER_GRACE',
            reasonEs: 'No se actualizó el método de pago durante los 15 días de gracia',
          }).catch(() => {});
        }
      }

      // Determine which conditional rule applies today (or explicit ?mode= override)
      const bogotaToday = getBogotaDateParts();
      const lastDayOfMonth = getLastDayOfMonth(bogotaToday.year, bogotaToday.month);
      const retryEnd25_30 = Math.min(30, lastDayOfMonth);
      const rawMode = typeof req.query.mode === 'string' ? req.query.mode.trim().toLowerCase() : 'auto';
      const allowedModes = new Set([
        'auto',
        'eval_1_14',
        'eval_15_31',
        'retry_10_15',
        'retry_25_30',
      ]);
      const requestedMode = allowedModes.has(rawMode) ? rawMode : 'auto';

      type ActiveRule =
        | 'eval_1_14'
        | 'eval_15_31'
        | 'retry_10_15'
        | 'retry_25_30'
        | 'grace_check_only';

      let activeRule: ActiveRule = 'grace_check_only';
      if (requestedMode !== 'auto') {
        activeRule = requestedMode as ActiveRule;
      } else if (bogotaToday.day === 10) {
        activeRule = 'eval_1_14';
      } else if (bogotaToday.day >= 11 && bogotaToday.day <= 15) {
        activeRule = 'retry_10_15';
      } else if (bogotaToday.day === 25) {
        activeRule = 'eval_15_31';
      } else if (bogotaToday.day >= 26 && bogotaToday.day <= retryEnd25_30) {
        activeRule = 'retry_25_30';
      } else {
        activeRule = 'grace_check_only';
      }

      if (activeRule === 'grace_check_only') {
        return res.json({
          environment: cfg.environment,
          bogotaDate: bogotaToday,
          requestedMode,
          activeRule,
          smtpConfigured: getSmtpConfig().configured,
          dueFound: 0,
          processed: 0,
          approvedOrPending: 0,
          skippedAlreadyPaid: 0,
          retrying: 0,
          needsUpdate: 0,
          pausedAfterGrace,
          notificationsSent: 0,
          notificationsPendingSmtp: 0,
          results: [],
        });
      }

      // Phase 2: Select strictly the subscriptions matching today's conditional rule
      let candidateWhereSql = '';
      if (activeRule === 'eval_1_14') {
        candidateWhereSql = `status = 'ACTIVE' AND frequency = '15_days'`;
      } else if (activeRule === 'retry_10_15') {
        candidateWhereSql = `(
          (status = 'RETRYING' AND current_cycle_key LIKE '%-Q1')
          OR (status = 'ACTIVE' AND frequency = '15_days')
        )`;
      } else if (activeRule === 'eval_15_31') {
        candidateWhereSql = `(
          status = 'ACTIVE'
          OR (status = 'RETRYING' AND (
            current_cycle_key LIKE '%-Q2'
            OR current_cycle_key LIKE '%-M'
            OR current_cycle_key LIKE '%-3M'
            OR current_cycle_key LIKE '%-6M'
          ))
        )`;
      } else {
        // retry_25_30: strictly retry rejected payments from the 25-30 window
        candidateWhereSql = `status = 'RETRYING' AND (
          current_cycle_key LIKE '%-Q2'
          OR current_cycle_key LIKE '%-M'
          OR current_cycle_key LIKE '%-3M'
          OR current_cycle_key LIKE '%-6M'
        )`;
      }

      const [candidates] = await pool.execute<SubscriptionRow[]>(
        `SELECT id, payment_source_id, source_type, masked_label, customer_name, customer_email,
                donation_type, amount_cop, frequency, installments, status, environment,
                failed_attempts, last_paid_period_key, current_cycle_key, first_failed_at
         FROM wompi_subscriptions
         WHERE ${candidateWhereSql}
           AND environment = ?
           AND next_charge_at <= UTC_TIMESTAMP()
           AND (processing_until IS NULL OR processing_until < UTC_TIMESTAMP())
         ORDER BY next_charge_at ASC
         LIMIT 25`,
        [cfg.environment]
      );

      let processed = 0;
      let approvedOrPending = 0;
      let skippedAlreadyPaid = 0;
      let retrying = 0;
      let needsUpdate = 0;
      let notificationsSent = 0;
      let notificationsPendingSmtp = 0;
      const results: Array<{
        paymentSourceId: string;
        periodKey: string;
        outcome: 'charged' | 'retrying' | 'needs_update' | 'skipped_paid' | 'skipped_locked';
        txStatus?: string;
        failureCategory?: string;
      }> = [];

      const cycleHalfOverride: 'Q1' | 'Q2' | undefined =
        activeRule === 'eval_1_14' || activeRule === 'retry_10_15'
          ? 'Q1'
          : activeRule === 'eval_15_31' || activeRule === 'retry_25_30'
          ? 'Q2'
          : undefined;

      for (const sub of candidates) {
        const cycle = getCycleInfo(sub.frequency, new Date(), cycleHalfOverride);

        // Atomic row lock so overlapping cron triggers can never double-charge the same donor
        const [lockRes] = await pool.execute<ResultSetHeader>(
          `UPDATE wompi_subscriptions
           SET processing_until = DATE_ADD(UTC_TIMESTAMP(), INTERVAL 10 MINUTE)
           WHERE id = ?
             AND status IN ('ACTIVE', 'RETRYING')
             AND next_charge_at <= UTC_TIMESTAMP()
             AND (processing_until IS NULL OR processing_until < UTC_TIMESTAMP())`,
          [sub.id]
        );
        if (lockRes.affectedRows !== 1) {
          results.push({
            paymentSourceId: sub.payment_source_id,
            periodKey: cycle.periodKey,
            outcome: 'skipped_locked',
          });
          continue;
        }

        // Strict anti-double-charge evaluation for the period (1-14 for Q1, 15-31 for Q2/monthly)
        const [paidRows] = await pool.execute<RowDataPacket[]>(
          `SELECT COUNT(*) AS cnt FROM wompi_subscription_charges
           WHERE subscription_id = ? AND period_key = ? AND status IN ('APPROVED', 'PENDING')`,
          [sub.id, cycle.periodKey]
        );
        const alreadyPaidInPeriod =
          sub.last_paid_period_key === cycle.periodKey || Number(paidRows[0]?.cnt || 0) > 0;

        if (alreadyPaidInPeriod) {
          await pool.execute(
            `UPDATE wompi_subscriptions
             SET status = 'ACTIVE',
                 last_paid_period_key = ?,
                 current_cycle_key = ?,
                 next_charge_at = ?,
                 failed_attempts = 0,
                 failure_category = NULL,
                 first_failed_at = NULL,
                 retry_deadline_at = NULL,
                 processing_until = NULL
             WHERE id = ?`,
            [
              cycle.periodKey,
              cycle.periodKey,
              getNextCycleStartMysqlUtc(sub.frequency, new Date(), cycle.periodKey),
              sub.id,
            ]
          );
          skippedAlreadyPaid++;
          results.push({
            paymentSourceId: sub.payment_source_id,
            periodKey: cycle.periodKey,
            outcome: 'skipped_paid',
          });
          continue;
        }

        processed++;
        const isSameCycleRetry = sub.status === 'RETRYING' && sub.current_cycle_key === cycle.periodKey;
        const previousFailures = isSameCycleRetry ? Number(sub.failed_attempts || 0) : 0;

        try {
          const txResult = await createWompiSourceTransaction({
            cfg,
            amountCOP: Number(sub.amount_cop),
            customerEmail: sub.customer_email,
            donationType: ALLOWED_DONATION_TYPES.has(sub.donation_type) ? sub.donation_type : 'Ofrenda',
            frequency: sub.frequency,
            paymentSourceId: sub.payment_source_id,
            sourceType: sub.source_type,
            installments: Number(sub.installments) >= 1 ? Number(sub.installments) : 1,
          });

          const txData = txResult.json?.data;
          const txId = txData?.id || '';
          const txStatus = txData?.status || '';
          const txStatusMessage = txData?.status_message || '';
          const txReference = txData?.reference || txResult.reference;
          const txAmountInCents = txData?.amount_in_cents || txResult.amountInCents;

          const isAccepted =
            txResult.ok && Boolean(txId) && txStatus !== 'DECLINED' && txStatus !== 'ERROR';

          const rawReason =
            txStatusMessage ||
            txResult.json?.error?.reason ||
            (txResult.json?.error?.messages
              ? Object.values(txResult.json.error.messages).flat().join(' ')
              : '') ||
            `HTTP ${txResult.httpStatus}`;
          const failureCategory = isAccepted ? null : classifyWompiFailure(rawReason);

          if (txId) {
            await pool.execute(
              `INSERT INTO wompi_subscription_charges
                (subscription_id, tx_id, reference, amount_in_cents, currency, status, status_message, trigger_source, period_key, failure_category)
               VALUES (?, ?, ?, ?, 'COP', ?, ?, 'AUTO_CRON', ?, ?)
               ON DUPLICATE KEY UPDATE status = VALUES(status), status_message = VALUES(status_message), failure_category = VALUES(failure_category)`,
              [
                sub.id,
                txId,
                txReference,
                txAmountInCents,
                txStatus || 'UNKNOWN',
                txStatusMessage.slice(0, 240) || null,
                cycle.periodKey,
                failureCategory,
              ]
            );
          }

          if (isAccepted) {
            const nextChargeMysql = getNextCycleStartMysqlUtc(
              sub.frequency,
              new Date(),
              cycle.periodKey
            );
            await pool.execute(
              `UPDATE wompi_subscriptions
               SET status = 'ACTIVE',
                   next_charge_at = ?, last_charged_at = UTC_TIMESTAMP(),
                   last_tx_id = ?, last_tx_status = ?, last_tx_reference = ?,
                   last_paid_period_key = ?, current_cycle_key = ?,
                   failed_attempts = 0, failure_category = NULL,
                   first_failed_at = NULL, retry_deadline_at = NULL,
                   last_error = NULL, processing_until = NULL
               WHERE id = ?`,
              [nextChargeMysql, txId, txStatus || 'PENDING', txReference, cycle.periodKey, cycle.periodKey, sub.id]
            );
            if (sub.status === 'RETRYING') {
              const notifOutcome = await recordAndSendNotification({
                pool,
                subscriptionId: sub.id,
                periodKey: cycle.periodKey,
                recipientEmail: sub.customer_email,
                recipientName: sub.customer_name,
                maskedLabel: sub.masked_label,
                amountCOP: Number(sub.amount_cop),
                donationType: sub.donation_type,
                notificationType: 'PAYMENT_RECOVERED',
                reasonEs: 'Pago aprobado',
              }).catch(() => 'FAILED' as const);
              if (notifOutcome === 'SENT') notificationsSent++;
              if (notifOutcome === 'PENDING_SMTP') notificationsPendingSmtp++;
            }
            approvedOrPending++;
            results.push({
              paymentSourceId: sub.payment_source_id,
              periodKey: cycle.periodKey,
              outcome: 'charged',
              txStatus: txStatus || 'PENDING',
            });
          } else {
            const nextFailures = previousFailures + 1;
            const pastWindowEnd = cycle.bogotaDay >= cycle.windowEndDay;
            const mustNotifyUpdate =
              failureCategory === 'EXPIRED_OR_INVALID' || pastWindowEnd || nextFailures >= 5;

            if (mustNotifyUpdate) {
              const deadlineMysql = toMysqlUtcDateTime(new Date(Date.now() + 15 * 24 * 60 * 60 * 1000));
              await pool.execute(
                `UPDATE wompi_subscriptions
                 SET status = 'NEEDS_UPDATE',
                     failed_attempts = ?,
                     failure_category = ?,
                     current_cycle_key = ?,
                     first_failed_at = COALESCE(first_failed_at, UTC_TIMESTAMP()),
                     retry_deadline_at = ?,
                     last_tx_id = COALESCE(NULLIF(?, ''), last_tx_id),
                     last_tx_status = COALESCE(NULLIF(?, ''), last_tx_status),
                     last_tx_reference = COALESCE(NULLIF(?, ''), last_tx_reference),
                     last_error = ?,
                     processing_until = NULL
                 WHERE id = ?`,
                [
                  nextFailures,
                  failureCategory,
                  cycle.periodKey,
                  deadlineMysql,
                  txId,
                  txStatus,
                  txReference,
                  rawReason.slice(0, 240),
                  sub.id,
                ]
              );
              const friendlyReason =
                failureCategory === 'EXPIRED_OR_INVALID'
                  ? 'Tarjeta vencida, bloqueada o inválida'
                  : failureCategory === 'INSUFFICIENT_FUNDS'
                  ? 'Fondos insuficientes tras varios intentos'
                  : `Pago rechazado (${rawReason.slice(0, 120)})`;
              const notifOutcome = await recordAndSendNotification({
                pool,
                subscriptionId: sub.id,
                periodKey: cycle.periodKey,
                recipientEmail: sub.customer_email,
                recipientName: sub.customer_name,
                maskedLabel: sub.masked_label,
                amountCOP: Number(sub.amount_cop),
                donationType: sub.donation_type,
                notificationType: 'UPDATE_REQUIRED',
                reasonEs: friendlyReason,
              }).catch(() => 'FAILED' as const);
              if (notifOutcome === 'SENT') notificationsSent++;
              if (notifOutcome === 'PENDING_SMTP') notificationsPendingSmtp++;
              needsUpdate++;
              results.push({
                paymentSourceId: sub.payment_source_id,
                periodKey: cycle.periodKey,
                outcome: 'needs_update',
                txStatus: txStatus || 'ERROR',
                failureCategory: failureCategory || undefined,
              });
            } else {
              await pool.execute(
                `UPDATE wompi_subscriptions
                 SET status = 'RETRYING',
                     failed_attempts = ?,
                     failure_category = ?,
                     current_cycle_key = ?,
                     first_failed_at = COALESCE(first_failed_at, UTC_TIMESTAMP()),
                     next_charge_at = ?,
                     last_tx_id = COALESCE(NULLIF(?, ''), last_tx_id),
                     last_tx_status = COALESCE(NULLIF(?, ''), last_tx_status),
                     last_tx_reference = COALESCE(NULLIF(?, ''), last_tx_reference),
                     last_error = ?,
                     processing_until = NULL
                 WHERE id = ?`,
                [
                  nextFailures,
                  failureCategory,
                  cycle.periodKey,
                  getNextRetryMysqlUtc(),
                  txId,
                  txStatus,
                  txReference,
                  rawReason.slice(0, 240),
                  sub.id,
                ]
              );
              retrying++;
              results.push({
                paymentSourceId: sub.payment_source_id,
                periodKey: cycle.periodKey,
                outcome: 'retrying',
                txStatus: txStatus || 'ERROR',
                failureCategory: failureCategory || undefined,
              });
            }
          }
        } catch (chargeErr) {
          const nextFailures = previousFailures + 1;
          const errMsg = chargeErr instanceof Error ? chargeErr.message : 'Network error';
          await pool.execute(
            `UPDATE wompi_subscriptions
             SET status = 'RETRYING',
                 failed_attempts = ?,
                 failure_category = 'NETWORK_ERROR',
                 current_cycle_key = ?,
                 first_failed_at = COALESCE(first_failed_at, UTC_TIMESTAMP()),
                 next_charge_at = ?,
                 last_error = ?,
                 processing_until = NULL
             WHERE id = ?`,
            [nextFailures, cycle.periodKey, getNextRetryMysqlUtc(), errMsg.slice(0, 240), sub.id]
          );
          retrying++;
          results.push({
            paymentSourceId: sub.payment_source_id,
            periodKey: cycle.periodKey,
            outcome: 'retrying',
            txStatus: 'ERROR',
            failureCategory: 'NETWORK_ERROR',
          });
        }
      }

      return res.json({
        environment: cfg.environment,
        bogotaDate: bogotaToday,
        requestedMode,
        activeRule,
        smtpConfigured: getSmtpConfig().configured,
        dueFound: candidates.length,
        processed,
        approvedOrPending,
        skippedAlreadyPaid,
        retrying,
        needsUpdate,
        pausedAfterGrace,
        notificationsSent,
        notificationsPendingSmtp,
        results,
      });
    } catch (err) {
      console.error('Cron charge-due error:', err instanceof Error ? err.message : err);
      return res.status(500).json({ error: 'Error ejecutando los cobros automáticos.' });
    } finally {
      cronRunInProgress = false;
    }
  });

  app.post('/api/wompi/checkout', async (req, res) => {
    const { amountCOP, donorName, donorEmail, donorPhone, donationType, storeOrder } = req.body ?? {};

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

    // Validate live stock and enforce shipping rate for Store orders
    if (cleanType === 'Tienda') {
      const ord = storeOrder && typeof storeOrder === 'object' ? (storeOrder as Record<string, unknown>) : {};
      const items = sanitizeOrderItems(ord.items);
      const rawDelivery = typeof ord.deliveryMethod === 'string' ? ord.deliveryMethod.trim() : 'pickup';
      const deliveryMethod: 'pickup' | 'bogota' | 'nacional' =
        rawDelivery === 'bogota' || rawDelivery === 'nacional' ? rawDelivery : 'pickup';
      const expectedShipping = deliveryMethod === 'nacional' ? 20000 : deliveryMethod === 'bogota' ? 10000 : 0;

      for (const it of items) {
        const stockMatch = Array.from(memoryStoreInventory.values()).find(
          (inv) => inv.productName.toLowerCase() === it.name.toLowerCase()
        );
        if (stockMatch && (stockMatch.stockAvailable <= 0 || it.qty > stockMatch.stockAvailable)) {
          return res.status(409).json({
            error: `Stock insuficiente para ${stockMatch.productName}. Disponible: ${stockMatch.stockAvailable}.`,
          });
        }
      }

      if (getDbConfig()) {
        try {
          const checkPool = await getReadyDbPool();
          if (checkPool) {
            for (const it of items) {
              const [invRows] = await checkPool.execute<RowDataPacket[]>(
                `SELECT product_name, stock_available FROM store_inventory WHERE LOWER(product_name) = ? LIMIT 1`,
                [it.name.toLowerCase()]
              );
              if (invRows.length > 0) {
                const avail = Number(invRows[0].stock_available || 0);
                if (avail <= 0 || it.qty > avail) {
                  return res.status(409).json({
                    error: `Stock insuficiente para ${String(invRows[0].product_name)}. Disponible: ${avail}.`,
                  });
                }
              }
            }
          }
        } catch (stockErr) {
          console.error('Checkout stock check failed:', stockErr instanceof Error ? stockErr.message : stockErr);
        }
      }

      // Override client shipping amount check by enforcing expected shipping in persisted record below
      if (storeOrder && typeof storeOrder === 'object') {
        (storeOrder as Record<string, unknown>).shippingCOP = expectedShipping;
      }
    }

    // Best-effort persistence in MySQL (linked to authenticated user if Bearer token is present)
    if (getDbConfig()) {
      try {
        const auth = await getAuthenticatedDonor(req);
        const pool = auth?.pool ?? (await getReadyDbPool());
        if (pool) {
          const userId = auth ? Number(auth.user.id) : null;
          if (cleanType === 'Tienda') {
            const ord = storeOrder && typeof storeOrder === 'object' ? (storeOrder as Record<string, unknown>) : {};
            const items = sanitizeOrderItems(ord.items);
            const rawDelivery = typeof ord.deliveryMethod === 'string' ? ord.deliveryMethod.trim() : 'pickup';
            const deliveryMethod: 'pickup' | 'bogota' | 'nacional' =
              rawDelivery === 'bogota' || rawDelivery === 'nacional' ? rawDelivery : 'pickup';
            const shippingAddress = typeof ord.shippingAddress === 'string' ? ord.shippingAddress.trim().slice(0, 240) : null;
            const shippingCity = typeof ord.shippingCity === 'string' ? ord.shippingCity.trim().slice(0, 80) : null;
            const expectedShipping = deliveryMethod === 'nacional' ? 20000 : deliveryMethod === 'bogota' ? 10000 : 0;
            const shippingCOP = expectedShipping;
            const subtotalCOP = Math.max(0, Math.round(Number(ord.subtotalCOP) || Math.max(0, parsedAmount - shippingCOP)));
            const orderCode = `#EELS-${reference.slice(-6)}`;
            await pool.execute(
              `INSERT INTO user_orders
                (user_id, order_code, wompi_reference, customer_name, customer_email, customer_phone,
                 delivery_method, shipping_address, shipping_city, items_json,
                 subtotal_cop, shipping_cop, total_cop, payment_method, status, fulfillment_status, carrier)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'WOMPI', 'PENDING', 'PREPARANDO', 'Interrapidísimo')`,
              [
                userId,
                orderCode,
                reference,
                cleanName,
                cleanEmail.toLowerCase(),
                cleanPhone,
                deliveryMethod,
                shippingAddress,
                shippingCity,
                JSON.stringify(items),
                subtotalCOP,
                shippingCOP,
                subtotalCOP + shippingCOP,
              ]
            );
          } else {
            await pool.execute(
              `INSERT INTO user_donations
                (user_id, reference, donation_type, amount_cop, customer_name, customer_email, customer_phone, status)
               VALUES (?, ?, ?, ?, ?, ?, ?, 'PENDING')`,
              [
                userId,
                reference,
                cleanType,
                parsedAmount,
                cleanName,
                cleanEmail.toLowerCase(),
                cleanPhone || null,
              ]
            );
          }
        }
      } catch (dbErr) {
        console.error('Checkout DB record failed:', dbErr instanceof Error ? dbErr.message : dbErr);
      }
    }

    const signaturePayload = `${reference}${amountInCents}${currency}${cfg.integritySecret}`;
    const integritySignature = crypto.createHash('sha256').update(signaturePayload).digest('hex');
    const redirectUrl = buildSafeRedirectUrl(req, cleanType === 'Tienda' ? 'tienda' : 'dona');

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

      // Sync verified transaction status into user_orders / user_donations when MySQL is configured
      if (getDbConfig() && tx.reference && tx.status) {
        const normStatus = normalizeTransactionStatus(String(tx.status));
        const txIdSafe = tx.id ? String(tx.id).slice(0, 120) : null;
        const refSafe = String(tx.reference).slice(0, 120);
        const methodSafe = tx.payment_method_type ? String(tx.payment_method_type).slice(0, 40) : null;
        getReadyDbPool()
          .then(async (pool) => {
            if (!pool) return;
            const [prevOrders] = await pool.execute<RowDataPacket[]>(
              `SELECT status, items_json FROM user_orders WHERE wompi_reference = ? LIMIT 1`,
              [refSafe]
            );
            const prevOrderStatus = prevOrders.length > 0 ? String(prevOrders[0].status || '') : null;
            await Promise.all([
              pool.execute(
                `UPDATE user_orders SET status = ?, tx_id = COALESCE(?, tx_id) WHERE wompi_reference = ?`,
                [normStatus, txIdSafe, refSafe]
              ),
              pool.execute(
                `UPDATE user_donations
                 SET status = ?, tx_id = COALESCE(?, tx_id), payment_method_type = COALESCE(?, payment_method_type)
                 WHERE reference = ?`,
                [normStatus, txIdSafe, methodSafe, refSafe]
              ),
            ]);
            if (normStatus === 'APPROVED' && prevOrderStatus && prevOrderStatus !== 'APPROVED') {
              try {
                const parsedItems = JSON.parse(String(prevOrders[0].items_json || '[]'));
                const safeItems = sanitizeOrderItems(parsedItems);
                for (const it of safeItems) {
                  await pool.execute(
                    `UPDATE store_inventory
                     SET stock_sold = stock_sold + ?,
                         stock_available = GREATEST(0, stock_initial - (stock_sold + ?)),
                         product_status = IF(GREATEST(0, stock_initial - (stock_sold + ?)) > 0, 'PRODUCTO_DISPONIBLE', 'AGOTADO')
                     WHERE LOWER(product_name) = ?`,
                    [it.qty, it.qty, it.qty, it.name.toLowerCase()]
                  );
                }
              } catch {
                // Ignore malformed items_json
              }
            }
          })
          .catch(() => {});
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

    if (body.event === 'transaction.updated' && getDbConfig()) {
      const tx = body.data?.transaction;
      const txId = typeof tx?.id === 'string' ? tx.id.trim().slice(0, 120) : '';
      const txStatus = typeof tx?.status === 'string' ? tx.status.trim().slice(0, 40) : '';
      const txMessage =
        typeof tx?.status_message === 'string' ? tx.status_message.trim().slice(0, 240) : null;

      if (txId && txStatus) {
        getReadyDbPool()
          .then(async (pool) => {
            if (!pool) return;
            const isFailure = txStatus === 'DECLINED' || txStatus === 'ERROR';
            const failureCat = isFailure ? classifyWompiFailure(txMessage || txStatus) : null;
            await pool.execute(
              `UPDATE wompi_subscription_charges
               SET status = ?, status_message = COALESCE(?, status_message), failure_category = COALESCE(?, failure_category)
               WHERE tx_id = ?`,
              [txStatus, txMessage, failureCat, txId]
            );
            const txRef = typeof tx?.reference === 'string' ? tx.reference.trim().slice(0, 120) : '';
            const txMethod = typeof tx?.payment_method_type === 'string' ? tx.payment_method_type.trim().slice(0, 40) : null;
            if (txRef) {
              const normStatus = normalizeTransactionStatus(txStatus);
              const [prevOrders] = await pool.execute<RowDataPacket[]>(
                `SELECT status, items_json FROM user_orders WHERE wompi_reference = ? LIMIT 1`,
                [txRef]
              );
              const prevOrderStatus = prevOrders.length > 0 ? String(prevOrders[0].status || '') : null;
              await Promise.all([
                pool.execute(
                  `UPDATE user_orders SET status = ?, tx_id = ? WHERE wompi_reference = ?`,
                  [normStatus, txId, txRef]
                ),
                pool.execute(
                  `UPDATE user_donations
                   SET status = ?, tx_id = ?, payment_method_type = COALESCE(?, payment_method_type)
                   WHERE reference = ?`,
                  [normStatus, txId, txMethod, txRef]
                ),
              ]);
              if (normStatus === 'APPROVED' && prevOrderStatus && prevOrderStatus !== 'APPROVED') {
                try {
                  const parsedItems = JSON.parse(String(prevOrders[0].items_json || '[]'));
                  const safeItems = sanitizeOrderItems(parsedItems);
                  for (const it of safeItems) {
                    await pool.execute(
                      `UPDATE store_inventory
                       SET stock_sold = stock_sold + ?,
                           stock_available = GREATEST(0, stock_initial - (stock_sold + ?)),
                           product_status = IF(GREATEST(0, stock_initial - (stock_sold + ?)) > 0, 'PRODUCTO_DISPONIBLE', 'AGOTADO')
                       WHERE LOWER(product_name) = ?`,
                      [it.qty, it.qty, it.qty, it.name.toLowerCase()]
                    );
                  }
                } catch {
                  // Ignore malformed items_json
                }
              }
            }
            if (!isFailure) {
              await pool.execute(
                `UPDATE wompi_subscriptions
                 SET last_tx_status = ?, status = IF(status = 'RETRYING', 'ACTIVE', status)
                 WHERE last_tx_id = ?`,
                [txStatus, txId]
              );
              return;
            }
            const [subRows] = await pool.execute<SubscriptionRow[]>(
              `SELECT id, masked_label, customer_name, customer_email, donation_type, amount_cop,
                      frequency, current_cycle_key, last_paid_period_key
               FROM wompi_subscriptions
               WHERE last_tx_id = ?
               LIMIT 1`,
              [txId]
            );
            const sub = subRows[0];
            if (!sub) return;
            const periodKey = sub.current_cycle_key || getCycleInfo(sub.frequency).periodKey;
            const shouldClearPaid = sub.last_paid_period_key === periodKey;
            const nextStatus = failureCat === 'EXPIRED_OR_INVALID' ? 'NEEDS_UPDATE' : 'RETRYING';
            const deadlineMysql =
              nextStatus === 'NEEDS_UPDATE'
                ? toMysqlUtcDateTime(new Date(Date.now() + 15 * 24 * 60 * 60 * 1000))
                : null;
            await pool.execute(
              `UPDATE wompi_subscriptions
               SET status = ?,
                   last_tx_status = ?,
                   failure_category = ?,
                   last_error = COALESCE(?, last_error),
                   last_paid_period_key = IF(?, NULL, last_paid_period_key),
                   first_failed_at = COALESCE(first_failed_at, UTC_TIMESTAMP()),
                   retry_deadline_at = COALESCE(?, retry_deadline_at),
                   next_charge_at = IF(? = 'RETRYING', ?, next_charge_at)
               WHERE id = ?`,
              [
                nextStatus,
                txStatus,
                failureCat,
                txMessage,
                shouldClearPaid ? 1 : 0,
                deadlineMysql,
                nextStatus,
                getNextRetryMysqlUtc(),
                sub.id,
              ]
            );
            if (nextStatus === 'NEEDS_UPDATE') {
              await recordAndSendNotification({
                pool,
                subscriptionId: sub.id,
                periodKey,
                recipientEmail: sub.customer_email,
                recipientName: sub.customer_name,
                maskedLabel: sub.masked_label,
                amountCOP: Number(sub.amount_cop),
                donationType: sub.donation_type,
                notificationType: 'UPDATE_REQUIRED',
                reasonEs: txMessage || 'Tarjeta vencida o inválida',
              }).catch(() => {});
            }
          })
          .catch((dbErr) => {
            console.error('Webhook DB sync failed:', dbErr instanceof Error ? dbErr.message : dbErr);
          });
      }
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
