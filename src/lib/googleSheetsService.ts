import type { FulfillmentStatus, StoreInventoryItem, StoreStockStatus, UserOrder } from '../types';
import { STORE_PRODUCTS, type StoreProduct } from '../data/storeData';

// Spreadsheet ID from the user's shared screenshot: "Stock actualizado En el Lugar Santísimo"
export const DEFAULT_STOCK_SPREADSHEET_ID = '1-wnc9Pr6aV5Q0ctrcFdQQOgAsFWL_NGrPH6BBkJHw6s';
export const DEFAULT_STOCK_SPREADSHEET_URL = `https://docs.google.com/spreadsheets/d/${DEFAULT_STOCK_SPREADSHEET_ID}/edit`;

export const INVENTORY_TAB_NAME = 'Inventario';
export const ORDERS_TAB_NAME = 'Pedidos_Envios';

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
  sheets: Array<{ sheetId: number; title: string }>;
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
    )}?fields=spreadsheetId,properties.title,sheets.properties(sheetId,title)`,
    accessToken
  )) as {
    spreadsheetId: string;
    properties?: { title?: string };
    sheets?: Array<{ properties?: { sheetId?: number; title?: string } }>;
  };

  return {
    spreadsheetId: data.spreadsheetId,
    title: data.properties?.title || 'Stock actualizado En el Lugar Santísimo',
    sheets: (data.sheets || []).map((s) => ({
      sheetId: Number(s.properties?.sheetId ?? 0),
      title: String(s.properties?.title || ''),
    })),
  };
}

/**
 * Ensures the spreadsheet has both tabs ("Inventario" and "Pedidos_Envios")
 * with headers, live formulas (stock available, status, totals), and current catalog items.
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
    byId.set(item.productId, item);
  }

  const catalogList = allProducts.length > 0 ? allProducts : STORE_PRODUCTS;
  const inventoryRows: Array<Array<string | number>> = catalogList.map((p, idx) => {
    const rowNum = idx + 2;
    const saved = byId.get(p.id);
    const stockInitial = saved ? saved.stockInitial : 20;
    const stockSold = saved ? saved.stockSold : 0;
    const unitPrice = saved ? saved.unitPriceCOP : p.priceCOP;
    const nowLabel = new Date().toISOString().slice(0, 16).replace('T', ' ');
    return [
      p.id,
      saved?.productName || p.nameEs,
      saved?.category || p.categoryLabelEs,
      saved?.variantLabel || p.variants.map((v) => v.labelEs).join(' / '),
      unitPrice,
      stockInitial,
      stockSold,
      `=MAX(0,F${rowNum}-G${rowNum})`,
      `=IF(H${rowNum}>0,"Producto disponible","Agotado")`,
      `=H${rowNum}*E${rowNum}`,
      `=G${rowNum}*E${rowNum}`,
      nowLabel,
      saved?.description || p.descriptionEs || '',
    ];
  });

  const lastInvRow = inventoryRows.length + 1;
  const inventoryValues: Array<Array<string | number>> = [
    [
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
    ],
    ...inventoryRows,
    [
      'TOTALES',
      '',
      '',
      '',
      '',
      `=SUM(F2:F${lastInvRow})`,
      `=SUM(G2:G${lastInvRow})`,
      `=SUM(H2:H${lastInvRow})`,
      '',
      `=SUM(J2:J${lastInvRow})`,
      `=SUM(K2:K${lastInvRow})`,
      new Date().toISOString().slice(0, 16).replace('T', ' '),
      '',
    ],
  ];

  const orderRows = buildOrderSheetRows(existingOrders);
  const lastOrdRow = Math.max(2, orderRows.length + 1);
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
    ...(orderRows.length > 0
      ? [
          [
            'TOTALES',
            '',
            '',
            '',
            '',
            '',
            '',
            '',
            `=SUM(I2:I${lastOrdRow})`,
            `=SUM(J2:J${lastOrdRow})`,
            `=SUM(K2:K${lastOrdRow})`,
            '',
            '',
            '',
            '',
            '',
            new Date().toISOString().slice(0, 16).replace('T', ' '),
          ],
        ]
      : []),
  ];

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
          { range: `'${INVENTORY_TAB_NAME}'!A1:M${inventoryValues.length}`, values: inventoryValues },
          { range: `'${ORDERS_TAB_NAME}'!A1:Q${ordersValues.length}`, values: ordersValues },
        ],
      }),
    }
  );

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
  const cleaned = String(val ?? '').replace(/[^0-9-]/g, '');
  const n = Number(cleaned);
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : 0;
}

export async function readInventoryFromSheet(
  accessToken: string,
  spreadsheetId = DEFAULT_STOCK_SPREADSHEET_ID
): Promise<{ tabTitle: string; items: StoreInventoryItem[]; needsInit: boolean }> {
  const meta = await getSpreadsheetMetadata(accessToken, spreadsheetId);
  const invSheet = meta.sheets.find((s) => s.title === INVENTORY_TAB_NAME);
  if (!invSheet) {
    return { tabTitle: meta.title, items: [], needsInit: true };
  }

  const res = (await sheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${encodeURIComponent(`'${INVENTORY_TAB_NAME}'!A2:M200`)}?valueRenderOption=UNFORMATTED_VALUE`,
    accessToken
  )) as { values?: unknown[][] };

  const rows = res.values || [];
  const items: StoreInventoryItem[] = [];
  for (const row of rows) {
    const productId = String(row[0] ?? '').trim();
    if (!productId || productId.toUpperCase() === 'TOTALES') continue;
    const productName = String(row[1] ?? '').trim() || productId;
    const category = String(row[2] ?? '').trim();
    const variantLabel = String(row[3] ?? '').trim();
    const unitPriceCOP = parseCOPNumber(row[4]);
    const stockInitial = parseCOPNumber(row[5]);
    const stockSold = parseCOPNumber(row[6]);
    const rawAvail = row[7] !== undefined && row[7] !== '' ? parseCOPNumber(row[7]) : Math.max(0, stockInitial - stockSold);
    const stockAvailable = Math.max(0, rawAvail);
    const rawStatus = String(row[8] ?? '').toLowerCase();
    const productStatus: StoreStockStatus =
      stockAvailable <= 0 || rawStatus.includes('agotado')
        ? 'AGOTADO'
        : rawStatus.includes('env')
        ? 'EN_ENVIO'
        : 'PRODUCTO_DISPONIBLE';
    const updatedAt = row[11] ? String(row[11]) : undefined;
    const description = row[12] !== undefined ? String(row[12]).trim().slice(0, 1000) : '';

    items.push({
      productId,
      productName,
      category,
      variantLabel,
      description,
      stockInitial,
      stockSold,
      stockAvailable,
      unitPriceCOP,
      productStatus,
      updatedAt,
    });
  }

  return { tabTitle: meta.title, items, needsInit: false };
}

export async function writeInventoryToSheet(
  accessToken: string,
  items: StoreInventoryItem[],
  spreadsheetId = DEFAULT_STOCK_SPREADSHEET_ID
): Promise<void> {
  const nowLabel = new Date().toISOString().slice(0, 16).replace('T', ' ');
  const rows: Array<Array<string | number>> = items.map((it, idx) => {
    const rowNum = idx + 2;
    return [
      it.productId,
      it.productName,
      it.category,
      it.variantLabel,
      Math.max(0, Math.round(it.unitPriceCOP)),
      Math.max(0, Math.round(it.stockInitial)),
      Math.max(0, Math.round(it.stockSold)),
      `=MAX(0,F${rowNum}-G${rowNum})`,
      it.productStatus === 'EN_ENVIO'
        ? 'En envío'
        : `=IF(H${rowNum}>0,"Producto disponible","Agotado")`,
      `=H${rowNum}*E${rowNum}`,
      `=G${rowNum}*E${rowNum}`,
      nowLabel,
      (it.description || '').trim().slice(0, 1000),
    ];
  });

  const lastRow = rows.length + 1;
  const values: Array<Array<string | number>> = [
    [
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
    ],
    ...rows,
    [
      'TOTALES',
      '',
      '',
      '',
      '',
      `=SUM(F2:F${lastRow})`,
      `=SUM(G2:G${lastRow})`,
      `=SUM(H2:H${lastRow})`,
      '',
      `=SUM(J2:J${lastRow})`,
      `=SUM(K2:K${lastRow})`,
      nowLabel,
      '',
    ],
  ];

  // Clear old rows first to avoid stale trailing lines
  await sheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${encodeURIComponent(`'${INVENTORY_TAB_NAME}'!A1:M200`)}:clear`,
    accessToken,
    { method: 'POST' }
  );

  await sheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${encodeURIComponent(`'${INVENTORY_TAB_NAME}'!A1:M${values.length}`)}?valueInputOption=USER_ENTERED`,
    accessToken,
    {
      method: 'PUT',
      body: JSON.stringify({ values }),
    }
  );
}

export async function writeOrdersToSheet(
  accessToken: string,
  orders: UserOrder[],
  spreadsheetId = DEFAULT_STOCK_SPREADSHEET_ID
): Promise<void> {
  const rows = buildOrderSheetRows(orders);
  const lastRow = Math.max(2, rows.length + 1);
  const nowLabel = new Date().toISOString().slice(0, 16).replace('T', ' ');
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
    ...(rows.length > 0
      ? [
          [
            'TOTALES',
            '',
            '',
            '',
            '',
            '',
            '',
            '',
            `=SUM(I2:I${lastRow})`,
            `=SUM(J2:J${lastRow})`,
            `=SUM(K2:K${lastRow})`,
            '',
            '',
            '',
            '',
            '',
            nowLabel,
          ],
        ]
      : []),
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
