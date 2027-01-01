import type { FulfillmentStatus, StoreInventoryItem, StoreStockStatus, UserOrder } from '../types';
import { STORE_PRODUCTS, type StoreProduct } from '../data/storeData';

// Spreadsheet ID from the user's shared screenshot: "Stock actualizado En el Lugar Santísimo"
export const DEFAULT_STOCK_SPREADSHEET_ID = '1-wnc9Pr6aV5Q0ctrcFdQQOgAsFWL_NGrPH6BBkJHw6s';
export const DEFAULT_STOCK_SPREADSHEET_URL = `https://docs.google.com/spreadsheets/d/${DEFAULT_STOCK_SPREADSHEET_ID}/edit`;

export const INVENTORY_TAB_NAME = 'Inventario';
export const ORDERS_TAB_NAME = 'Pedidos_Envios';

// Stable unique numeric IDs for the 4 base catalog products
export const BASE_PRODUCT_NUMERIC_IDS: Record<string, string> = {
  'libro-salvavidas': '1001',
  'mugs-salvavidas': '1002',
  'camiseta-salvavidas': '1003',
  'libreta-devocional': '1004',
};

export const NUMERIC_TO_BASE_PRODUCT_ID: Record<string, string> = {
  '1001': 'libro-salvavidas',
  '1002': 'mugs-salvavidas',
  '1003': 'camiseta-salvavidas',
  '1004': 'libreta-devocional',
};

export function toSheetNumericId(productId: string): string {
  const clean = String(productId || '').trim();
  if (BASE_PRODUCT_NUMERIC_IDS[clean]) return BASE_PRODUCT_NUMERIC_IDS[clean];
  return clean;
}

export function isPureNumericId(val: string): boolean {
  return /^\d{1,12}$/.test(val.trim());
}

export function getNextNumericId(usedIds: Set<string>, start = 1005): string {
  let maxNum = start - 1;
  for (const id of usedIds) {
    if (/^\d{1,9}$/.test(id)) {
      const n = Number(id);
      // Keep auto-assigned IDs in the clean 1001+ range (ignore giant custom codes like 123456)
      if (Number.isFinite(n) && n >= 1000 && n < 100000 && n > maxNum) {
        maxNum = n;
      }
    }
  }
  let candidate = maxNum + 1;
  while (usedIds.has(String(candidate))) {
    candidate += 1;
  }
  return String(candidate);
}

export function makeUniqueSku(numericId: string, existingSku: string | undefined, usedSkus: Set<string>): string {
  const cleanedExisting = String(existingSku || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
  if (cleanedExisting && cleanedExisting !== numericId && !usedSkus.has(cleanedExisting)) {
    usedSkus.add(cleanedExisting);
    return cleanedExisting;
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

/**
 * Normalizes product image URLs, converting Google Drive sharing links to direct
 * embeddable URLs and extracting URLs if the user pasted =IMAGE("https://...").
 */
export const CATEGORY_DROPDOWN_OPTIONS = [
  'Libros',
  'Hogar',
  'Vestuario',
  'Papelería',
] as const;

export function normalizeCategoryLabel(raw: unknown): (typeof CATEGORY_DROPDOWN_OPTIONS)[number] {
  const norm = String(raw || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  if (norm.includes('libr')) return 'Libros';
  if (
    norm.includes('vest') ||
    norm.includes('ropa') ||
    norm.includes('camis') ||
    norm.includes('gorr') ||
    norm.includes('chaquet') ||
    norm.includes('talla') ||
    norm.includes('polo')
  ) {
    return 'Vestuario';
  }
  if (norm.includes('papel') || norm.includes('cuadern') || norm.includes('libret')) return 'Papelería';
  return 'Hogar';
}

export function getCategorySkuCode(raw: unknown): 'CAT-LIB' | 'CAT-HOG' | 'CAT-VES' | 'CAT-PAP' {
  const label = normalizeCategoryLabel(raw);
  if (label === 'Libros') return 'CAT-LIB';
  if (label === 'Vestuario') return 'CAT-VES';
  if (label === 'Papelería') return 'CAT-PAP';
  return 'CAT-HOG';
}

export function isGooglePhotosShareUrl(raw: unknown): boolean {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (host === 'photos.app.goo.gl') return parsed.pathname.length > 1;
    if (host === 'photos.google.com') return parsed.pathname.startsWith('/share/');
    return false;
  } catch {
    return false;
  }
}

export function isGooglePhotosAlbumOrPageUrl(raw: unknown): boolean {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    // Private album pages (/album/...) are not single shareable photos
    return host === 'photos.google.com' && !parsed.pathname.startsWith('/share/');
  } catch {
    return false;
  }
}

export function normalizeProductImageUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  let trimmed = raw.trim().slice(0, 500);
  if (!trimmed) return '';

  // Support =IMAGE("https://...") pasted into Google Sheets
  const imageFormulaMatch = trimmed.match(/^=\s*IMAGE\s*\(\s*["']([^"']+)["']/i);
  if (imageFormulaMatch?.[1]) {
    trimmed = imageFormulaMatch[1].trim();
  }

  if (trimmed.startsWith('/assets/') && !trimmed.includes('..')) return trimmed;
  if (trimmed.startsWith('/api/store/images/') && !trimmed.includes('..')) return trimmed;

  // Convert Google Drive share links to direct image links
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
    // Private Google Photos album HTML pages are not direct images;
    // photos.app.goo.gl and photos.google.com/share/ ARE kept so the server converts them automatically!
    if (host === 'photos.google.com' && !parsed.pathname.startsWith('/share/')) {
      return '';
    }
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    // Invalid URL
  }
  return '';
}

export const STORE_UPLOAD_PHOTO_BASE_URL =
  'https://nuevapagweb.enellugarsantisimo.com/#/tienda?admin=1&foto=';

export const INVENTORY_HEADERS = [
  'ID Producto',
  'Producto',
  'Categoría',
  'Variantes',
  'Precio Unitario (COP)',
  'Stock Inicial',
  'Vendidos',
  'Stock Disponible',
  'Estado',
  'Valor Stock (COP)',
  'Ingresos Estimados (COP)',
  'Última Actualización',
  'Descripción',
  'Imagen (URL)',
  'Código Único (SKU)',
  'Subir Imagen (Link)',
  'SKU Categoría',
  'Campo Extra',
];

export const FULFILLMENT_LABELS: Record<FulfillmentStatus, string> = {
  PREPARANDO: 'Preparando',
  PRODUCTO_DISPONIBLE: 'Producto disponible',
  AGOTADO: 'Agotado',
  YA_ENVIADO: 'Ya enviado',
  EN_ENVIO: 'En envío',
  POR_ENTREGAR: 'Por entregar',
  ENTREGADO: 'Entregado',
};

export function labelToFulfillmentStatus(raw: string): FulfillmentStatus {
  const norm = raw.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  if (norm.includes('entregado')) return 'ENTREGADO';
  if (norm.includes('por entregar')) return 'POR_ENTREGAR';
  if (norm.includes('en envio') || norm.includes('transito') || norm.includes('camino')) return 'EN_ENVIO';
  if (norm.includes('ya enviado') || norm === 'enviado') return 'YA_ENVIADO';
  if (norm.includes('agotado')) return 'AGOTADO';
  if (norm.includes('disponible')) return 'PRODUCTO_DISPONIBLE';
  return 'PREPARANDO';
}

export interface SheetMetadata {
  spreadsheetId: string;
  title: string;
  locale: string;
  sheets: Array<{ sheetId: number; title: string; rowCount: number; columnCount: number }>;
}

export function columnIndexToLetter(index: number): string {
  let n = index;
  let out = '';
  while (n >= 0) {
    out = String.fromCharCode((n % 26) + 65) + out;
    n = Math.floor(n / 26) - 1;
  }
  return out;
}

async function ensureSheetGridSize(
  accessToken: string,
  spreadsheetId: string,
  meta: SheetMetadata,
  sheetTitle: string,
  minRows: number,
  minCols: number
): Promise<void> {
  const target = meta.sheets.find((s) => s.title === sheetTitle);
  if (!target) return;
  const requests: Array<Record<string, unknown>> = [];
  if (minRows > target.rowCount) {
    requests.push({
      appendDimension: {
        sheetId: target.sheetId,
        dimension: 'ROWS',
        length: Math.min(2000, minRows - target.rowCount),
      },
    });
  }
  if (minCols > target.columnCount) {
    requests.push({
      appendDimension: {
        sheetId: target.sheetId,
        dimension: 'COLUMNS',
        length: Math.min(50, minCols - target.columnCount),
      },
    });
  }
  if (requests.length === 0) return;
  await sheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({ requests }),
    }
  );
  target.rowCount = Math.max(target.rowCount, minRows);
  target.columnCount = Math.max(target.columnCount, minCols);
}

async function sheetsFetch(url: string, accessToken: string, init?: RequestInit) {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
  });
  if (res.status === 401) {
    throw new Error('GOOGLE_AUTH_EXPIRED');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg =
      (data as { error?: { message?: string } })?.error?.message ||
      `Error HTTP ${res.status} al comunicarse con Google Sheets.`;
    throw new Error(msg);
  }
  return data;
}

export async function getSpreadsheetMetadata(
  accessToken: string,
  spreadsheetId = DEFAULT_STOCK_SPREADSHEET_ID
): Promise<SheetMetadata> {
  const data = (await sheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}?fields=spreadsheetId,properties(title,locale),sheets.properties(sheetId,title,gridProperties(rowCount,columnCount))`,
    accessToken
  )) as {
    spreadsheetId: string;
    properties?: { title?: string; locale?: string };
    sheets?: Array<{
      properties?: {
        sheetId?: number;
        title?: string;
        gridProperties?: { rowCount?: number; columnCount?: number };
      };
    }>;
  };

  return {
    spreadsheetId: data.spreadsheetId,
    title: data.properties?.title || 'Stock actualizado En el Lugar Santísimo',
    locale: data.properties?.locale || 'es_CO',
    sheets: (data.sheets || []).map((s) => ({
      sheetId: Number(s.properties?.sheetId ?? 0),
      title: String(s.properties?.title || ''),
      rowCount: Number(s.properties?.gridProperties?.rowCount ?? 1000),
      columnCount: Number(s.properties?.gridProperties?.columnCount ?? 26),
    })),
  };
}

const AUTO_FORMULA_LAST_ROW = 200;

/**
 * Applies non-destructive data validations and numeric formatting on Inventario:
 * - Column A (A2:A200): strict integer number format ("0") & validation >= 1
 * - Column C (C2:C200): dropdown list ("Libros", "Hogar", "Vestuario", "Papelería")
 * NEVER alters cell values or formulas in H..K, O, or P.
 */
export async function applyInventorySheetValidations(
  accessToken: string,
  spreadsheetId = DEFAULT_STOCK_SPREADSHEET_ID,
  knownMeta?: SheetMetadata
): Promise<boolean> {
  try {
    const meta = knownMeta || (await getSpreadsheetMetadata(accessToken, spreadsheetId));
    const invSheet = meta.sheets.find((s) => s.title === INVENTORY_TAB_NAME);
    if (!invSheet) return false;

    const sheetId = invSheet.sheetId;
    const lastRowIndex = Math.max(
      AUTO_FORMULA_LAST_ROW,
      Math.min(5000, invSheet.rowCount || AUTO_FORMULA_LAST_ROW)
    ); // exclusive 0-based -> covers rows 2..sheet end

    await sheetsFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
      accessToken,
      {
        method: 'POST',
        body: JSON.stringify({
          requests: [
            // Format Column A (ID Producto) as plain integer ("0")
            {
              repeatCell: {
                range: {
                  sheetId,
                  startRowIndex: 1,
                  endRowIndex: lastRowIndex,
                  startColumnIndex: 0,
                  endColumnIndex: 1,
                },
                cell: {
                  userEnteredFormat: {
                    numberFormat: { type: 'NUMBER', pattern: '0' },
                  },
                },
                fields: 'userEnteredFormat.numberFormat',
              },
            },
            // Strict numeric validation on Column A (ID Producto)
            {
              setDataValidation: {
                range: {
                  sheetId,
                  startRowIndex: 1,
                  endRowIndex: lastRowIndex,
                  startColumnIndex: 0,
                  endColumnIndex: 1,
                },
                rule: {
                  condition: {
                    type: 'NUMBER_GREATER_THAN_EQ',
                    values: [{ userEnteredValue: '1' }],
                  },
                  inputMessage: 'Solo números enteros únicos (ej. 1007).',
                  strict: true,
                  showCustomUi: false,
                },
              },
            },
            // Dropdown list validation on Column C (Categoría)
            {
              setDataValidation: {
                range: {
                  sheetId,
                  startRowIndex: 1,
                  endRowIndex: lastRowIndex,
                  startColumnIndex: 2,
                  endColumnIndex: 3,
                },
                rule: {
                  condition: {
                    type: 'ONE_OF_LIST',
                    values: CATEGORY_DROPDOWN_OPTIONS.map((v) => ({ userEnteredValue: v })),
                  },
                  inputMessage: 'Elige una categoría de la lista desplegable.',
                  strict: true,
                  showCustomUi: true,
                },
              },
            },
          ],
        }),
      }
    );
    return true;
  } catch {
    // Non-fatal if Sheets Table restricts one of the validation rules
    return false;
  }
}

function getFormulaSyntax(locale: string): { sep: string; ifFn: string; altIfFn: string } {
  const norm = (locale || 'es_CO').toLowerCase();
  const isEnglish = norm.startsWith('en');
  if (isEnglish) {
    return { sep: ',', ifFn: 'IF', altIfFn: 'SI' };
  }
  // Spanish and European/LatAm locales require ";" as argument separator
  return { sep: ';', ifFn: 'SI', altIfFn: 'IF' };
}

function buildMaxFormula(rowNum: number, sep: string, ifFn: string): string {
  return `=${ifFn}(B${rowNum}=""${sep}""${sep}MAX(0${sep}F${rowNum}-G${rowNum}))`;
}

function buildStatusFormula(rowNum: number, sep: string, ifFn: string): string {
  return `=${ifFn}(B${rowNum}=""${sep}""${sep}${ifFn}(H${rowNum}>0${sep}"Producto disponible"${sep}"Agotado"))`;
}

function buildStockValueFormula(rowNum: number, sep: string, ifFn: string): string {
  return `=${ifFn}(B${rowNum}=""${sep}""${sep}H${rowNum}*E${rowNum})`;
}

function buildRevenueFormula(rowNum: number, sep: string, ifFn: string): string {
  return `=${ifFn}(B${rowNum}=""${sep}""${sep}G${rowNum}*E${rowNum})`;
}

function buildAutoSkuFormula(rowNum: number, sep: string, ifFn: string): string {
  return `=${ifFn}(A${rowNum}=""${sep}""${sep}"ELS-"&A${rowNum})`;
}

function buildUploadPhotoFormula(rowNum: number, sep: string, ifFn: string): string {
  return `=${ifFn}(A${rowNum}=""${sep}""${sep}"${STORE_UPLOAD_PHOTO_BASE_URL}"&A${rowNum})`;
}

function buildCategorySkuFormula(rowNum: number, sep: string, ifFn: string): string {
  return `=${ifFn}(A${rowNum}=""${sep}""${sep}${ifFn}(C${rowNum}="Libros"${sep}"CAT-LIB"${sep}${ifFn}(C${rowNum}="Vestuario"${sep}"CAT-VES"${sep}${ifFn}(C${rowNum}="Papelería"${sep}"CAT-PAP"${sep}"CAT-HOG"))))`;
}

function buildAutoFormulaTemplateRows(
  startRow: number,
  endRow: number,
  sep: string,
  ifFn: string
): Array<Array<string | number>> {
  const extraRows: Array<Array<string | number>> = [];
  for (let rowNum = startRow; rowNum <= endRow; rowNum += 1) {
    extraRows.push([
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      buildMaxFormula(rowNum, sep, ifFn),
      buildStatusFormula(rowNum, sep, ifFn),
      buildStockValueFormula(rowNum, sep, ifFn),
      buildRevenueFormula(rowNum, sep, ifFn),
      '',
      '',
      '',
      buildAutoSkuFormula(rowNum, sep, ifFn),
      buildUploadPhotoFormula(rowNum, sep, ifFn),
      buildCategorySkuFormula(rowNum, sep, ifFn),
      '',
    ]);
  }
  return extraRows;
}

/**
 * After writing formulas to Inventario, checks ALL formula columns (H..K and O..Q)
 * across all rows up to lastRow. If ANY cell returned #NAME? or #ERROR! (e.g. sheet
 * uses English function names or comma separators), automatically rewrites formula
 * columns using the alternate syntax and falls back to universal US-English IF + ",".
 */
async function ensureFormulasHaveNoError(
  accessToken: string,
  spreadsheetId: string,
  items: StoreInventoryItem[],
  locale: string
): Promise<void> {
  if (items.length === 0) return;
  try {
    const lastRow = Math.max(AUTO_FORMULA_LAST_ROW, items.length + 1);
    const checkLastRow = Math.max(2, items.length + 1);
    const check = (await sheetsFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        spreadsheetId
      )}/values:batchGet?ranges=${encodeURIComponent(
        `'${INVENTORY_TAB_NAME}'!H2:K${checkLastRow}`
      )}&ranges=${encodeURIComponent(
        `'${INVENTORY_TAB_NAME}'!O2:Q${checkLastRow}`
      )}&valueRenderOption=FORMATTED_VALUE`,
      accessToken
    )) as { valueRanges?: Array<{ values?: unknown[][] }> };

    const flatValues = (check.valueRanges || [])
      .flatMap((vr) => vr.values || [])
      .flat()
      .map((v) => String(v ?? '').toUpperCase());

    const hasError = flatValues.some((v) => v.includes('#ERROR'));
    const hasName = flatValues.some((v) => v.includes('#NAME'));
    if (!hasError && !hasName) return;

    const candidates: Array<{ sep: string; ifFn: string }> = [
      { sep: ';', ifFn: 'IF' },
      { sep: ',', ifFn: 'IF' },
      { sep: ';', ifFn: 'SI' },
      { sep: ',', ifFn: 'SI' },
    ];
    // Move the locale's preferred combination to the front if not already first
    const { sep: prefSep, ifFn: prefIf } = getFormulaSyntax(locale);
    candidates.sort((a, b) => {
      const aMatch = a.sep === prefSep && a.ifFn === prefIf ? 1 : 0;
      const bMatch = b.sep === prefSep && b.ifFn === prefIf ? 1 : 0;
      return bMatch - aMatch;
    });
    // For Spanish/LatAm locales where IF + ";" is common with English function names, try IF + ";" immediately after preferred
    const writeWithSyntax = async (useSep: string, useIf: string) => {
      const fixHK: Array<Array<string>> = [];
      const fixOQ: Array<Array<string>> = [];
      for (let rowNum = 2; rowNum <= lastRow; rowNum += 1) {
        const it = items[rowNum - 2];
        fixHK.push([
          buildMaxFormula(rowNum, useSep, useIf),
          it && it.productStatus === 'EN_ENVIO'
            ? 'En envío'
            : buildStatusFormula(rowNum, useSep, useIf),
          buildStockValueFormula(rowNum, useSep, useIf),
          buildRevenueFormula(rowNum, useSep, useIf),
        ]);
        fixOQ.push([
          it?.sku ? it.sku : buildAutoSkuFormula(rowNum, useSep, useIf),
          buildUploadPhotoFormula(rowNum, useSep, useIf),
          buildCategorySkuFormula(rowNum, useSep, useIf),
        ]);
      }

      await sheetsFetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
          spreadsheetId
        )}/values:batchUpdate`,
        accessToken,
        {
          method: 'POST',
          body: JSON.stringify({
            valueInputOption: 'USER_ENTERED',
            data: [
              { range: `'${INVENTORY_TAB_NAME}'!H2:K${lastRow}`, values: fixHK },
              { range: `'${INVENTORY_TAB_NAME}'!O2:Q${lastRow}`, values: fixOQ },
            ],
          }),
        }
      );
    };

    for (const candidate of candidates) {
      await writeWithSyntax(candidate.sep, candidate.ifFn);
      const verify = (await sheetsFetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
          spreadsheetId
        )}/values:batchGet?ranges=${encodeURIComponent(
          `'${INVENTORY_TAB_NAME}'!H2:K${checkLastRow}`
        )}&ranges=${encodeURIComponent(
          `'${INVENTORY_TAB_NAME}'!O2:Q${checkLastRow}`
        )}&valueRenderOption=FORMATTED_VALUE`,
        accessToken
      )) as { valueRanges?: Array<{ values?: unknown[][] }> };
      const verifyFlat = (verify.valueRanges || [])
        .flatMap((vr) => vr.values || [])
        .flat()
        .map((v) => String(v ?? '').toUpperCase());
      if (!verifyFlat.some((v) => v.includes('#ERROR') || v.includes('#NAME'))) {
        return;
      }
    }
  } catch {
    // Non-fatal verification check
  }
}

function normalizeItemsWithUniqueIds(rawItems: StoreInventoryItem[]): {
  normalized: StoreInventoryItem[];
  assignedIdsCount: number;
  duplicateWarnings: string[];
} {
  const usedIds = new Set<string>();
  const usedSkus = new Set<string>();
  const seenNames = new Map<string, string>();
  const duplicateWarnings: string[] = [];
  let assignedIdsCount = 0;

  // Reserve base numeric IDs first so custom products never steal 1001..1004
  for (const numId of Object.values(BASE_PRODUCT_NUMERIC_IDS)) {
    usedIds.add(numId);
  }

  const normalized: StoreInventoryItem[] = [];

  for (const item of rawItems) {
    const rawId = String(item.productId || '').trim();
    const mappedBaseNum = BASE_PRODUCT_NUMERIC_IDS[rawId];
    let finalId: string;

    if (mappedBaseNum) {
      finalId = mappedBaseNum;
    } else if (NUMERIC_TO_BASE_PRODUCT_ID[rawId]) {
      finalId = rawId;
    } else if (isPureNumericId(rawId) && !usedIds.has(rawId)) {
      finalId = rawId;
      usedIds.add(finalId);
    } else {
      finalId = getNextNumericId(usedIds);
      usedIds.add(finalId);
      assignedIdsCount += 1;
      if (rawId && isPureNumericId(rawId)) {
        duplicateWarnings.push(
          `El ID ${rawId} estaba repetido; se asignó el ID único ${finalId} a "${item.productName}".`
        );
      }
    }

    const finalSku = makeUniqueSku(finalId, item.sku, usedSkus);
    const cleanName = (item.productName || `Producto ${finalId}`).trim();
    const nameKey = cleanName.toLowerCase();
    if (seenNames.has(nameKey)) {
      duplicateWarnings.push(
        `Nombre repetido: "${cleanName}" (IDs ${seenNames.get(nameKey)} y ${finalId}). Te recomendamos diferenciarlos.`
      );
    } else {
      seenNames.set(nameKey, finalId);
    }

    const normalizedCategory = normalizeCategoryLabel(item.category);
    normalized.push({
      ...item,
      productId: finalId,
      sku: finalSku,
      categorySku: getCategorySkuCode(normalizedCategory),
      extraField: typeof item.extraField === 'string' ? item.extraField.trim().slice(0, 240) : '',
      productName: cleanName,
      category: normalizedCategory,
      imageUrl: normalizeProductImageUrl(item.imageUrl),
    });
  }

  return { normalized, assignedIdsCount, duplicateWarnings };
}

/**
 * Ensures the spreadsheet has both tabs ("Inventario" and "Pedidos_Envios")
 * with headers, locale-safe formulas (";" in Spanish), unique numeric IDs,
 * unique SKU codes, image URL column, and NO TOTALES rows.
 */
export async function initializeStoreSpreadsheet(
  accessToken: string,
  existingInventory: StoreInventoryItem[] = [],
  existingOrders: UserOrder[] = [],
  spreadsheetId = DEFAULT_STOCK_SPREADSHEET_ID,
  allProducts: StoreProduct[] = STORE_PRODUCTS
): Promise<{ inventoryCount: number; orderCount: number }> {
  const meta = await getSpreadsheetMetadata(accessToken, spreadsheetId);
  const existingTitles = new Set(meta.sheets.map((s) => s.title));
  const requests: Array<Record<string, unknown>> = [];

  if (!existingTitles.has(INVENTORY_TAB_NAME)) {
    requests.push({ addSheet: { properties: { title: INVENTORY_TAB_NAME } } });
  }
  if (!existingTitles.has(ORDERS_TAB_NAME)) {
    requests.push({ addSheet: { properties: { title: ORDERS_TAB_NAME } } });
  }

  if (requests.length > 0) {
    await sheetsFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
      accessToken,
      {
        method: 'POST',
        body: JSON.stringify({ requests }),
      }
    );
  }

  // Merge all catalog products (base + custom admin-added) with any saved inventory
  const byId = new Map<string, StoreInventoryItem>();
  for (const item of existingInventory) {
    byId.set(toSheetNumericId(item.productId), item);
    byId.set(item.productId, item);
  }

  const catalogList = allProducts.length > 0 ? allProducts : STORE_PRODUCTS;
  const rawMerged: StoreInventoryItem[] = catalogList.map((p) => {
    const numId = toSheetNumericId(p.id);
    const saved = byId.get(numId) || byId.get(p.id);
    const stockInitial = saved ? saved.stockInitial : 20;
    const stockSold = saved ? saved.stockSold : 0;
    const unitPrice = saved && saved.unitPriceCOP > 0 ? saved.unitPriceCOP : p.priceCOP;
    const stockAvailable = Math.max(0, stockInitial - stockSold);
    const rawImg = saved?.imageUrl || (p.image && p.image.startsWith('http') ? p.image : '') || (p.image && p.image.startsWith('/assets/') ? p.image : '');
    return {
      productId: numId,
      sku: saved?.sku || `ELS-${numId}`,
      categorySku: saved?.categorySku || getCategorySkuCode(saved?.category || p.categoryLabelEs),
      extraField: saved?.extraField || '',
      productName: saved?.productName || p.nameEs,
      category: saved?.category || p.categoryLabelEs,
      variantLabel: saved?.variantLabel || p.variants.map((v) => v.labelEs).join(' / '),
      description: saved?.description || p.descriptionEs || '',
      imageUrl: normalizeProductImageUrl(rawImg),
      stockInitial,
      stockSold,
      stockAvailable,
      unitPriceCOP: unitPrice,
      productStatus:
        stockAvailable <= 0
          ? 'AGOTADO'
          : saved?.productStatus === 'EN_ENVIO'
          ? 'EN_ENVIO'
          : 'PRODUCTO_DISPONIBLE',
    };
  });

  // Also include any extra sheet-only rows already loaded
  const seenSheetIds = new Set(rawMerged.map((r) => r.productId));
  for (const extra of existingInventory) {
    const numId = toSheetNumericId(extra.productId);
    if (!seenSheetIds.has(numId) && !seenSheetIds.has(extra.productId)) {
      rawMerged.push({ ...extra, productId: numId });
      seenSheetIds.add(numId);
    }
  }

  const { normalized } = normalizeItemsWithUniqueIds(rawMerged);
  const { sep, ifFn } = getFormulaSyntax(meta.locale);
  const nowLabel = new Date().toISOString().slice(0, 16).replace('T', ' ');

  const extraHeaders = collectCustomColumnHeaders(normalized);
  const allHeaders = [...INVENTORY_HEADERS, ...extraHeaders];

  const inventoryRows: Array<Array<string | number>> = normalized.map((it, idx) => {
    const rowNum = idx + 2;
    return [
      isPureNumericId(it.productId) ? Number(it.productId) : it.productId,
      it.productName,
      it.category,
      it.variantLabel,
      Math.max(0, Math.round(it.unitPriceCOP)),
      Math.max(0, Math.round(it.stockInitial)),
      Math.max(0, Math.round(it.stockSold)),
      buildMaxFormula(rowNum, sep, ifFn),
      it.productStatus === 'EN_ENVIO'
        ? 'En envío'
        : buildStatusFormula(rowNum, sep, ifFn),
      buildStockValueFormula(rowNum, sep, ifFn),
      buildRevenueFormula(rowNum, sep, ifFn),
      nowLabel,
      (it.description || '').trim().slice(0, 1000),
      normalizeProductImageUrl(it.imageUrl),
      it.sku || `ELS-${it.productId}`,
      buildUploadPhotoFormula(rowNum, sep, ifFn),
      buildCategorySkuFormula(rowNum, sep, ifFn),
      (it.extraField || '').trim().slice(0, 240),
      ...extraHeaders.map((h) => String(it.customFields?.[h] ?? '').trim().slice(0, 300)),
    ];
  });

  // Pre-install blank-guarded auto-formulas so new rows typed in Sheets calculate immediately
  const templateRows = buildAutoFormulaTemplateRows(
    inventoryRows.length + 2,
    Math.max(AUTO_FORMULA_LAST_ROW, inventoryRows.length + 1),
    sep,
    ifFn
  );

  // NO TOTALES row
  const inventoryValues: Array<Array<string | number>> = [
    allHeaders,
    ...inventoryRows,
    ...templateRows,
  ];

  const orderRows = buildOrderSheetRows(existingOrders);
  // NO TOTALES row
  const ordersValues: Array<Array<string | number>> = [
    [
      'Código Pedido',
      'Fecha',
      'Cliente',
      'Correo',
      'Teléfono',
      'Tipo de Entrega',
      'Dirección / Ciudad',
      'Productos',
      'Subtotal (COP)',
      'Envío (COP)',
      'Total (COP)',
      'Método Pago',
      'Estado Pago',
      'Estado Envío',
      'Transportadora',
      'Guía Interrapidísimo',
      'Última Actualización',
    ],
    ...orderRows,
  ];

  await ensureSheetGridSize(
    accessToken,
    spreadsheetId,
    meta,
    INVENTORY_TAB_NAME,
    inventoryValues.length,
    allHeaders.length
  );
  const invMeta = meta.sheets.find((s) => s.title === INVENTORY_TAB_NAME);
  const clearInvCol = columnIndexToLetter(Math.max(allHeaders.length, invMeta?.columnCount ?? allHeaders.length) - 1);
  const clearInvRow = Math.max(inventoryValues.length, invMeta?.rowCount ?? inventoryValues.length);
  const writeInvCol = columnIndexToLetter(allHeaders.length - 1);

  await sheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${encodeURIComponent(`'${INVENTORY_TAB_NAME}'!A1:${clearInvCol}${clearInvRow}`)}:clear`,
    accessToken,
    { method: 'POST' }
  );

  await sheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${encodeURIComponent(`'${ORDERS_TAB_NAME}'!A1:Q${Math.max(500, ordersValues.length)}`)}:clear`,
    accessToken,
    { method: 'POST' }
  );

  await sheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values:batchUpdate`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        valueInputOption: 'USER_ENTERED',
        data: [
          { range: `'${INVENTORY_TAB_NAME}'!A1:${writeInvCol}${inventoryValues.length}`, values: inventoryValues },
          { range: `'${ORDERS_TAB_NAME}'!A1:Q${ordersValues.length}`, values: ordersValues },
        ],
      }),
    }
  );

  await ensureFormulasHaveNoError(accessToken, spreadsheetId, normalized, meta.locale);
  await applyInventorySheetValidations(accessToken, spreadsheetId, meta);

  return { inventoryCount: inventoryRows.length, orderCount: orderRows.length };
}

function buildOrderSheetRows(orders: UserOrder[]): Array<Array<string | number>> {
  return orders.map((o, idx) => {
    const rowNum = idx + 2;
    const deliveryLabel =
      o.deliveryMethod === 'nacional'
        ? 'Envío nacional (Interrapidísimo)'
        : o.deliveryMethod === 'bogota'
        ? 'Domicilio Bogotá'
        : 'Recoger en la sede';
    const addressLabel = [o.shippingAddress, o.shippingCity].filter(Boolean).join(' - ') || 'Sede Bogotá';
    const itemsText = o.items.map((i) => `${i.qty}x ${i.name} (${i.variant})`).join('; ');
    const dateShort = String(o.createdAt || '').slice(0, 16).replace('T', ' ');
    const statusLabel = FULFILLMENT_LABELS[o.fulfillmentStatus || 'PREPARANDO'] || 'Preparando';
    return [
      o.orderCode,
      dateShort,
      o.customerName,
      o.customerEmail,
      o.customerPhone,
      deliveryLabel,
      addressLabel,
      itemsText,
      o.subtotalCOP,
      o.shippingCOP,
      `=I${rowNum}+J${rowNum}`,
      o.paymentMethod,
      o.status,
      statusLabel,
      o.carrier || 'Interrapidísimo',
      o.trackingNumber || '',
      new Date().toISOString().slice(0, 16).replace('T', ' '),
    ];
  });
}

function parseCOPNumber(val: unknown): number {
  if (typeof val === 'number' && Number.isFinite(val)) return Math.max(0, Math.round(val));
  const raw = String(val ?? '');
  if (raw.startsWith('#')) return 0;
  const cleaned = raw.replace(/[^0-9-]/g, '');
  const n = Number(cleaned);
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : 0;
}

function collectCustomColumnHeaders(
  items: StoreInventoryItem[],
  preferredHeaders: string[] = []
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const pushHeader = (raw: string) => {
    const clean = String(raw || '').trim().slice(0, 80);
    if (!clean || seen.has(clean)) return;
    if (out.length >= 50) return;
    seen.add(clean);
    out.push(clean);
  };
  for (const h of preferredHeaders) pushHeader(h);
  for (const it of items) {
    if (!it.customFields) continue;
    for (const key of Object.keys(it.customFields)) pushHeader(key);
  }
  return out;
}

export async function readInventoryFromSheet(
  accessToken: string,
  spreadsheetId = DEFAULT_STOCK_SPREADSHEET_ID
): Promise<{
  tabTitle: string;
  locale: string;
  items: StoreInventoryItem[];
  extraHeaders: string[];
  needsInit: boolean;
  assignedIdsCount: number;
  missingFormulasCount: number;
  duplicateWarnings: string[];
}> {
  const meta = await getSpreadsheetMetadata(accessToken, spreadsheetId);
  const invSheet = meta.sheets.find((s) => s.title === INVENTORY_TAB_NAME);
  if (!invSheet) {
    return {
      tabTitle: meta.title,
      locale: meta.locale,
      items: [],
      extraHeaders: [],
      needsInit: true,
      assignedIdsCount: 0,
      missingFormulasCount: 0,
      duplicateWarnings: [],
    };
  }

  const readEndCol = columnIndexToLetter(Math.max(17, (invSheet.columnCount || 26) - 1));
  const readEndRow = Math.max(2, invSheet.rowCount || 1000);
  const res = (await sheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${encodeURIComponent(`'${INVENTORY_TAB_NAME}'!A1:${readEndCol}${readEndRow}`)}?valueRenderOption=UNFORMATTED_VALUE`,
    accessToken
  )) as { values?: unknown[][] };

  const allRows = res.values || [];
  const headerRow = allRows[0] || [];
  const rows = allRows.slice(1);
  const maxColCount = Math.min(
    68,
    rows.reduce((max, r) => Math.max(max, Array.isArray(r) ? r.length : 0), headerRow.length)
  );
  const extraHeaders: string[] = [];
  for (let c = 18; c < maxColCount; c += 1) {
    const h = String(headerRow[c] ?? '').trim().slice(0, 80);
    if (h) {
      extraHeaders.push(h);
    } else if (rows.some((r) => Array.isArray(r) && String(r[c] ?? '').trim() !== '')) {
      extraHeaders.push(`Columna ${columnIndexToLetter(c)}`);
    }
  }

  const rawItems: StoreInventoryItem[] = [];
  let missingFormulasCount = 0;
  for (const row of rows) {
    const rawId = String(row[0] ?? '').trim();
    const rawName = String(row[1] ?? '').trim();
    // Skip blank rows (including pre-installed empty formula rows) and any legacy TOTALES row
    if (!rawId && !rawName) continue;
    if (rawId.toUpperCase() === 'TOTALES' || rawName.toUpperCase() === 'TOTALES') continue;

    const productName = rawName || rawId;
    const category = String(row[2] ?? '').trim() || 'Hogar';
    const variantLabel = String(row[3] ?? '').trim() || 'Estándar';
    const unitPriceCOP = parseCOPNumber(row[4]);
    const stockInitial = parseCOPNumber(row[5]);
    const stockSold = parseCOPNumber(row[6]);
    const rawAvailCell = String(row[7] ?? '').trim();
    const rawStatusCell = String(row[8] ?? '').trim();
    const rawStockValCell = String(row[9] ?? '').trim();
    const rawRevCell = String(row[10] ?? '').trim();
    const rawSkuCell = String(row[14] ?? '').trim();
    const rawUploadLinkCell = String(row[15] ?? '').trim();
    const rawCategorySkuCell = String(row[16] ?? '').trim();
    const extraField = row[17] !== undefined ? String(row[17]).trim().slice(0, 240) : '';

    // Dynamically read any extra columns from Column S (index 18) onward
    const customFields: Record<string, string> = {};
    for (let c = 18; c < maxColCount; c += 1) {
      const val = row[c] !== undefined && row[c] !== null ? String(row[c]).trim().slice(0, 300) : '';
      if (!val) continue;
      const colLabel =
        String(headerRow[c] ?? '').trim().slice(0, 80) || `Columna ${columnIndexToLetter(c)}`;
      customFields[colLabel] = val;
    }

    if (
      !rawAvailCell ||
      !rawStatusCell ||
      !rawStockValCell ||
      !rawRevCell ||
      !rawSkuCell ||
      !rawUploadLinkCell ||
      !rawCategorySkuCell
    ) {
      missingFormulasCount += 1;
    }

    const stockAvailable =
      rawAvailCell !== '' && !rawAvailCell.startsWith('#')
        ? parseCOPNumber(row[7])
        : Math.max(0, stockInitial - stockSold);
    const rawStatus = rawStatusCell.toLowerCase();
    const productStatus: StoreStockStatus =
      stockAvailable <= 0 || rawStatus.includes('agotado')
        ? 'AGOTADO'
        : rawStatus.includes('env')
        ? 'EN_ENVIO'
        : 'PRODUCTO_DISPONIBLE';
    const updatedAt = row[11] ? String(row[11]) : undefined;
    const description = row[12] !== undefined ? String(row[12]).trim().slice(0, 1000) : '';
    const imageUrl = row[13] !== undefined ? normalizeProductImageUrl(String(row[13])) : '';
    const sku = rawSkuCell.slice(0, 40);
    const categorySku = (rawCategorySkuCell || getCategorySkuCode(category)).slice(0, 40);

    rawItems.push({
      productId: rawId,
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
      stockAvailable: Math.max(0, stockAvailable),
      unitPriceCOP,
      productStatus,
      updatedAt,
    });
  }

  const { normalized, assignedIdsCount, duplicateWarnings } = normalizeItemsWithUniqueIds(rawItems);

  return {
    tabTitle: meta.title,
    locale: meta.locale,
    items: normalized,
    extraHeaders,
    needsInit: false,
    assignedIdsCount,
    missingFormulasCount,
    duplicateWarnings,
  };
}

export async function writeInventoryToSheet(
  accessToken: string,
  items: StoreInventoryItem[],
  spreadsheetId = DEFAULT_STOCK_SPREADSHEET_ID,
  preferredExtraHeaders: string[] = []
): Promise<StoreInventoryItem[]> {
  const meta = await getSpreadsheetMetadata(accessToken, spreadsheetId);
  const { sep, ifFn } = getFormulaSyntax(meta.locale);
  const { normalized } = normalizeItemsWithUniqueIds(items);
  const extraHeaders = collectCustomColumnHeaders(normalized, preferredExtraHeaders);
  const allHeaders = [...INVENTORY_HEADERS, ...extraHeaders];
  const nowLabel = new Date().toISOString().slice(0, 16).replace('T', ' ');

  const rows: Array<Array<string | number>> = normalized.map((it, idx) => {
    const rowNum = idx + 2;
    return [
      isPureNumericId(it.productId) ? Number(it.productId) : it.productId,
      it.productName,
      it.category || 'Hogar',
      it.variantLabel || 'Estándar',
      Math.max(0, Math.round(it.unitPriceCOP)),
      Math.max(0, Math.round(it.stockInitial)),
      Math.max(0, Math.round(it.stockSold)),
      buildMaxFormula(rowNum, sep, ifFn),
      it.productStatus === 'EN_ENVIO'
        ? 'En envío'
        : buildStatusFormula(rowNum, sep, ifFn),
      buildStockValueFormula(rowNum, sep, ifFn),
      buildRevenueFormula(rowNum, sep, ifFn),
      nowLabel,
      (it.description || '').trim().slice(0, 1000),
      normalizeProductImageUrl(it.imageUrl),
      it.sku || `ELS-${it.productId}`,
      buildUploadPhotoFormula(rowNum, sep, ifFn),
      buildCategorySkuFormula(rowNum, sep, ifFn),
      (it.extraField || '').trim().slice(0, 240),
      ...extraHeaders.map((h) => String(it.customFields?.[h] ?? '').trim().slice(0, 300)),
    ];
  });

  // Pre-install blank-guarded auto-formulas down to row 200+ for future products typed directly in Sheets
  const templateRows = buildAutoFormulaTemplateRows(
    rows.length + 2,
    Math.max(AUTO_FORMULA_LAST_ROW, rows.length + 50),
    sep,
    ifFn
  );

  // NO TOTALES row
  const values: Array<Array<string | number>> = [allHeaders, ...rows, ...templateRows];

  await ensureSheetGridSize(
    accessToken,
    spreadsheetId,
    meta,
    INVENTORY_TAB_NAME,
    values.length,
    allHeaders.length
  );
  const invMeta = meta.sheets.find((s) => s.title === INVENTORY_TAB_NAME);
  const clearEndCol = columnIndexToLetter(Math.max(allHeaders.length, invMeta?.columnCount ?? allHeaders.length) - 1);
  const clearEndRow = Math.max(values.length, invMeta?.rowCount ?? values.length);
  const writeEndCol = columnIndexToLetter(allHeaders.length - 1);

  // Clear old rows (including any legacy TOTALES row) first
  await sheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${encodeURIComponent(`'${INVENTORY_TAB_NAME}'!A1:${clearEndCol}${clearEndRow}`)}:clear`,
    accessToken,
    { method: 'POST' }
  );

  await sheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${encodeURIComponent(`'${INVENTORY_TAB_NAME}'!A1:${writeEndCol}${values.length}`)}?valueInputOption=USER_ENTERED`,
    accessToken,
    {
      method: 'PUT',
      body: JSON.stringify({ values }),
    }
  );

  await ensureFormulasHaveNoError(accessToken, spreadsheetId, normalized, meta.locale);
  await applyInventorySheetValidations(accessToken, spreadsheetId, meta);

  return normalized;
}

/**
 * Updates only Column N ("Imagen (URL)") and Column P ("Subir Imagen (Link)")
 * for the row matching productId in Google Sheets without touching other rows.
 */
export async function writeProductImageUrlToSheet(
  accessToken: string,
  productId: string,
  imageUrl: string,
  spreadsheetId = DEFAULT_STOCK_SPREADSHEET_ID
): Promise<{ updated: boolean; rowNumber?: number }> {
  const cleanId = String(productId || '').trim();
  const cleanUrl = normalizeProductImageUrl(imageUrl);
  if (!cleanId || !cleanUrl) return { updated: false };

  const meta = await getSpreadsheetMetadata(accessToken, spreadsheetId);
  const { sep, ifFn } = getFormulaSyntax(meta.locale);

  const idRes = (await sheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${encodeURIComponent(`'${INVENTORY_TAB_NAME}'!A2:A300`)}?valueRenderOption=UNFORMATTED_VALUE`,
    accessToken
  )) as { values?: unknown[][] };

  const idRows = idRes.values || [];
  const mappedNum = toSheetNumericId(cleanId);
  const mappedSlug = NUMERIC_TO_BASE_PRODUCT_ID[cleanId] || '';

  let targetRow = -1;
  for (let i = 0; i < idRows.length; i += 1) {
    const cellVal = String(idRows[i]?.[0] ?? '').trim();
    if (cellVal && (cellVal === cleanId || cellVal === mappedNum || (mappedSlug && cellVal === mappedSlug))) {
      targetRow = i + 2;
      break;
    }
  }
  if (targetRow < 2) return { updated: false };

  const nowLabel = new Date().toISOString().slice(0, 16).replace('T', ' ');
  await sheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values:batchUpdate`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        valueInputOption: 'USER_ENTERED',
        data: [
          { range: `'${INVENTORY_TAB_NAME}'!L${targetRow}`, values: [[nowLabel]] },
          { range: `'${INVENTORY_TAB_NAME}'!N${targetRow}`, values: [[cleanUrl]] },
          { range: `'${INVENTORY_TAB_NAME}'!P${targetRow}`, values: [[buildUploadPhotoFormula(targetRow, sep, ifFn)]] },
        ],
      }),
    }
  );

  return { updated: true, rowNumber: targetRow };
}

export async function writeOrdersToSheet(
  accessToken: string,
  orders: UserOrder[],
  spreadsheetId = DEFAULT_STOCK_SPREADSHEET_ID
): Promise<void> {
  const rows = buildOrderSheetRows(orders);
  // NO TOTALES row
  const values: Array<Array<string | number>> = [
    [
      'Código Pedido',
      'Fecha',
      'Cliente',
      'Correo',
      'Teléfono',
      'Tipo de Entrega',
      'Dirección / Ciudad',
      'Productos',
      'Subtotal (COP)',
      'Envío (COP)',
      'Total (COP)',
      'Método Pago',
      'Estado Pago',
      'Estado Envío',
      'Transportadora',
      'Guía Interrapidísimo',
      'Última Actualización',
    ],
    ...rows,
  ];

  await sheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${encodeURIComponent(`'${ORDERS_TAB_NAME}'!A1:Q500`)}:clear`,
    accessToken,
    { method: 'POST' }
  );

  await sheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${encodeURIComponent(`'${ORDERS_TAB_NAME}'!A1:Q${values.length}`)}?valueInputOption=USER_ENTERED`,
    accessToken,
    {
      method: 'PUT',
      body: JSON.stringify({ values }),
    }
  );
}

export async function readOrdersFromSheet(
  accessToken: string,
  spreadsheetId = DEFAULT_STOCK_SPREADSHEET_ID
): Promise<Array<{ orderCode: string; fulfillmentStatus: FulfillmentStatus; carrier: string; trackingNumber: string }>> {
  const meta = await getSpreadsheetMetadata(accessToken, spreadsheetId);
  if (!meta.sheets.some((s) => s.title === ORDERS_TAB_NAME)) return [];

  const res = (await sheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${encodeURIComponent(`'${ORDERS_TAB_NAME}'!A2:Q500`)}`,
    accessToken
  )) as { values?: unknown[][] };

  const updates: Array<{
    orderCode: string;
    fulfillmentStatus: FulfillmentStatus;
    carrier: string;
    trackingNumber: string;
  }> = [];

  for (const row of res.values || []) {
    const orderCode = String(row[0] ?? '').trim();
    if (!orderCode || orderCode.toUpperCase() === 'TOTALES') continue;
    updates.push({
      orderCode,
      fulfillmentStatus: labelToFulfillmentStatus(String(row[13] ?? 'Preparando')),
      carrier: String(row[14] ?? 'Interrapidísimo').trim() || 'Interrapidísimo',
      trackingNumber: String(row[15] ?? '').trim(),
    });
  }
  return updates;
}

export function buildAppsScriptAutoSyncCode(
  webhookUrl: string,
  tabName = INVENTORY_TAB_NAME
): string {
  return `// Auto-sincronización privada: Google Sheets -> Tienda En el Lugar Santísimo
// 1. Pega tu clave secreta (la misma de SHEETS_WEBHOOK_SECRET en Hostinger) abajo:
const WEBHOOK_URL = '${webhookUrl}';
const WEBHOOK_SECRET = 'PEGA_AQUI_TU_SHEETS_WEBHOOK_SECRET';
const INVENTARIO_TAB = '${tabName}';

function detectarSintaxisFormula(sheet, testRow) {
  // Detecta automáticamente la combinación exacta que acepta TU hoja (ej. IF + ";" en Colombia)
  const candidates = [
    { fn: 'IF', sep: ';' },
    { fn: 'IF', sep: ',' },
    { fn: 'SI', sep: ';' },
    { fn: 'SI', sep: ',' },
  ];
  const probeCell = sheet.getRange(testRow, 8);
  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i];
    probeCell.setFormula('=' + c.fn + '(1=1' + c.sep + '123' + c.sep + '0)');
    SpreadsheetApp.flush();
    const disp = String(probeCell.getDisplayValue() || '').trim();
    if (disp.indexOf('123') === 0) {
      return c;
    }
  }
  return candidates[0];
}

function completarFormulasFila(sheet, row, sintaxis) {
  if (row < 2) return;
  const prodId = String(sheet.getRange(row, 1).getValue() || '').trim();
  const prodName = String(sheet.getRange(row, 2).getValue() || '').trim();
  if (!prodId && !prodName) return;

  // Vendidos vacío -> 0
  if (sheet.getRange(row, 7).getValue() === '') {
    sheet.getRange(row, 7).setValue(0);
  }
  const s = sintaxis || detectarSintaxisFormula(sheet, row);
  const fn = s.fn;
  const sep = s.sep;
  sheet.getRange(row, 8).setFormula('=' + fn + '(B' + row + '=""' + sep + '""' + sep + 'MAX(0' + sep + 'F' + row + '-G' + row + '))');
  sheet.getRange(row, 9).setFormula('=' + fn + '(B' + row + '=""' + sep + '""' + sep + fn + '(H' + row + '>0' + sep + '"Producto disponible"' + sep + '"Agotado"))');
  sheet.getRange(row, 10).setFormula('=' + fn + '(B' + row + '=""' + sep + '""' + sep + 'H' + row + '*E' + row + ')');
  sheet.getRange(row, 11).setFormula('=' + fn + '(B' + row + '=""' + sep + '""' + sep + 'G' + row + '*E' + row + ')');
  const nowStr = Utilities.formatDate(new Date(), 'America/Bogota', 'yyyy-MM-dd HH:mm');
  sheet.getRange(row, 12).setValue(nowStr);
  if (prodId && !String(sheet.getRange(row, 15).getValue() || '').trim()) {
    sheet.getRange(row, 15).setValue('ELS-' + prodId);
  }
  // Columna P: link directo para subir o cambiar la foto del producto en la web
  sheet.getRange(row, 16).setFormula('=' + fn + '(A' + row + '=""' + sep + '""' + sep + '"${STORE_UPLOAD_PHOTO_BASE_URL}"&A' + row + ')');
  // Columna Q: SKU Categoría automático según columna C
  sheet.getRange(row, 17).setFormula('=' + fn + '(A' + row + '=""' + sep + '""' + sep + fn + '(C' + row + '="Libros"' + sep + '"CAT-LIB"' + sep + fn + '(C' + row + '="Vestuario"' + sep + '"CAT-VES"' + sep + fn + '(C' + row + '="Papelería"' + sep + '"CAT-PAP"' + sep + '"CAT-HOG"))))');
}

function aplicarValidacionesInventario(sheet) {
  try {
    const maxDataRows = Math.max(199, Math.min(sheet.getMaxRows() - 1, Math.max(200, sheet.getLastRow() + 200)));
    // Columna A: solo números enteros (crece automáticamente con la hoja)
    const idRange = sheet.getRange(2, 1, maxDataRows, 1);
    idRange.setNumberFormat('0');
    const numRule = SpreadsheetApp.newDataValidation()
      .requireNumberGreaterThanOrEqualTo(1)
      .setAllowInvalid(false)
      .setHelpText('Solo números enteros únicos (ej. 1007).')
      .build();
    idRange.setDataValidation(numRule);

    // Columna C: lista desplegable de categorías (crece automáticamente con la hoja)
    const catRange = sheet.getRange(2, 3, maxDataRows, 1);
    const catRule = SpreadsheetApp.newDataValidation()
      .requireValueInList(['Libros', 'Hogar', 'Vestuario', 'Papelería'], true)
      .setAllowInvalid(false)
      .setHelpText('Elige una categoría de la lista.')
      .build();
    catRange.setDataValidation(catRule);
  } catch (err) {
    Logger.log('Aviso validaciones: ' + err);
  }
}

function sincronizarTodoAhora() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(INVENTARIO_TAB);
  if (!sheet) return;
  aplicarValidacionesInventario(sheet);
  const lastRow = Math.max(2, sheet.getLastRow());
  const lastCol = Math.max(18, sheet.getLastColumn());
  let sintaxisCache = null;
  for (let r = 2; r <= lastRow; r++) {
    const idVal = String(sheet.getRange(r, 1).getValue() || '').trim();
    const nameVal = String(sheet.getRange(r, 2).getValue() || '').trim();
    if (!idVal && !nameVal) continue;
    const hFormula = String(sheet.getRange(r, 8).getFormula() || '').trim();
    const pFormula = String(sheet.getRange(r, 16).getFormula() || '').trim();
    const qFormula = String(sheet.getRange(r, 17).getFormula() || '').trim();
    const hDisplay = String(sheet.getRange(r, 8).getDisplayValue() || '').trim();
    const iDisplay = String(sheet.getRange(r, 9).getDisplayValue() || '').trim();
    const jDisplay = String(sheet.getRange(r, 10).getDisplayValue() || '').trim();
    const kDisplay = String(sheet.getRange(r, 11).getDisplayValue() || '').trim();
    const pDisplay = String(sheet.getRange(r, 16).getDisplayValue() || '').trim();
    const qDisplay = String(sheet.getRange(r, 17).getDisplayValue() || '').trim();
    const needsRepair =
      !hFormula ||
      !pFormula ||
      !qFormula ||
      hDisplay.indexOf('#') === 0 ||
      iDisplay.indexOf('#') === 0 ||
      jDisplay.indexOf('#') === 0 ||
      kDisplay.indexOf('#') === 0 ||
      pDisplay.indexOf('#') === 0 ||
      qDisplay.indexOf('#') === 0 ||
      !sheet.getRange(r, 15).getValue();
    if (needsRepair) {
      if (!sintaxisCache) {
        sintaxisCache = detectarSintaxisFormula(sheet, r);
      }
      completarFormulasFila(sheet, r, sintaxisCache);
    }
  }
  SpreadsheetApp.flush();
  // Lee TODAS las filas y TODAS las columnas (A..R y cualquier columna nueva S, T, U...)
  const headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  const rows = sheet.getRange(2, 1, lastRow - 1, lastCol).getValues();
  const res = UrlFetchApp.fetch(WEBHOOK_URL, {
    method: 'post',
    contentType: 'application/json',
    headers: { 'x-sheets-webhook-secret': WEBHOOK_SECRET },
    payload: JSON.stringify({ headers: headers, rows: rows }),
    muteHttpExceptions: true,
  });
  Logger.log('Sync status ' + res.getResponseCode() + ': ' + res.getContentText());
}

// Instala un activador "Al editar" apuntando a alEditarInventario
function alEditarInventario(e) {
  if (!e || !e.range) return;
  const sheet = e.range.getSheet();
  if (sheet.getName() !== INVENTARIO_TAB) return;
  const startRow = Math.max(2, e.range.getRow());
  const numRows = e.range.getNumRows();
  // Ignora cambios solo en columnas de fórmula (H-K), fecha (L), link de subida (P) o SKU Categoría (Q).
  // Cualquier columna desde la R en adelante (R, S, T, U...) SÍ se sincroniza automáticamente.
  const col = e.range.getColumn();
  if ((col >= 8 && col <= 12) || col === 16 || col === 17) return;
  const sintaxis = detectarSintaxisFormula(sheet, startRow);
  for (let r = startRow; r < startRow + numRows; r++) {
    completarFormulasFila(sheet, r, sintaxis);
  }
  sincronizarTodoAhora();
}

// Instala un segundo activador "Al modificar" apuntando a alCambiarInventario
// para que al insertar o eliminar filas/columnas también se sincronice solo en la Tienda.
function alCambiarInventario(e) {
  if (!e) return;
  const type = String(e.changeType || '').toUpperCase();
  if (type === 'REMOVE_ROW' || type === 'INSERT_ROW' || type === 'REMOVE_COLUMN' || type === 'INSERT_COLUMN') {
    sincronizarTodoAhora();
  }
}`;
}

