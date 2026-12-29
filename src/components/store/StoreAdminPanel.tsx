import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  X,
  FileSpreadsheet,
  RefreshCw,
  LogOut,
  ExternalLink,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Upload,
  Download,
  Truck,
  Package,
  ShieldCheck,
  Sparkles,
  Save,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import type {
  FulfillmentStatus,
  StoreInventoryItem,
  StoreStockStatus,
  UserOrder,
} from '../../types';
import {
  initGoogleSheetsAuth,
  signInWithGoogleForSheets,
  signOutGoogleSheets,
} from '../../lib/googleSheetsAuth';
import {
  DEFAULT_STOCK_SPREADSHEET_ID,
  DEFAULT_STOCK_SPREADSHEET_URL,
  FULFILLMENT_LABELS,
  INVENTORY_TAB_NAME,
  ORDERS_TAB_NAME,
  initializeStoreSpreadsheet,
  readInventoryFromSheet,
  writeInventoryToSheet,
  writeOrdersToSheet,
  readOrdersFromSheet,
} from '../../lib/googleSheetsService';
import { INTERRAPIDISIMO_TRACKING_URL, STORE_PRODUCTS, formatCOP } from '../../data/storeData';
import { useLanguage } from '../../context/LanguageContext';

const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');

interface StoreAdminPanelProps {
  isOpen: boolean;
  onClose: () => void;
  onInventorySynced: () => Promise<void>;
}

interface PendingConfirm {
  title: string;
  description: string;
  confirmLabel: string;
  action: () => Promise<void>;
}

const FULFILLMENT_OPTIONS: FulfillmentStatus[] = [
  'PREPARANDO',
  'PRODUCTO_DISPONIBLE',
  'AGOTADO',
  'YA_ENVIADO',
  'EN_ENVIO',
  'POR_ENTREGAR',
  'ENTREGADO',
];

const STOCK_STATUS_OPTIONS: Array<{ value: StoreStockStatus; label: string }> = [
  { value: 'PRODUCTO_DISPONIBLE', label: 'Producto disponible' },
  { value: 'AGOTADO', label: 'Agotado' },
  { value: 'EN_ENVIO', label: 'En envío' },
];

const GoogleGIcon: React.FC = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" className="shrink-0">
    <path
      fill="#4285F4"
      d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
    />
    <path
      fill="#34A853"
      d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
    />
    <path
      fill="#FBBC05"
      d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
    />
    <path
      fill="#EA4335"
      d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
    />
  </svg>
);

export const StoreAdminPanel: React.FC<StoreAdminPanelProps> = ({
  isOpen,
  onClose,
  onInventorySynced,
}) => {
  const { t } = useLanguage();

  const [googleUser, setGoogleUser] = useState<User | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);

  const [activeTab, setActiveTab] = useState<'inventory' | 'orders'>('inventory');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);
  const [sheetTitle, setSheetTitle] = useState<string>('Stock actualizado En el Lugar Santísimo');
  const [needsInit, setNeedsInit] = useState(false);

  const [inventoryRows, setInventoryRows] = useState<StoreInventoryItem[]>([]);
  const [orders, setOrders] = useState<UserOrder[]>([]);
  const [orderEdits, setOrderEdits] = useState<
    Record<string, { fulfillmentStatus: FulfillmentStatus; carrier: string; trackingNumber: string }>
  >({});
  const [savingOrderCode, setSavingOrderCode] = useState<string | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null);

  useEffect(() => {
    const unsub = initGoogleSheetsAuth(
      (user, token) => {
        setGoogleUser(user);
        setAccessToken(token);
      },
      () => {
        setGoogleUser(null);
        setAccessToken(null);
        setInventoryRows([]);
        setOrders([]);
        setOrderEdits({});
      }
    );
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (pendingConfirm) {
          setPendingConfirm(null);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose, pendingConfirm]);

  const handleAuthExpired = useCallback(() => {
    void signOutGoogleSheets();
    setGoogleUser(null);
    setAccessToken(null);
    setInventoryRows([]);
    setOrders([]);
    setFeedback({
      type: 'error',
      text: t(
        'Tu sesión de Google expiró. Vuelve a iniciar sesión con Google para continuar.',
        'Your Google session expired. Please sign in with Google again.'
      ),
    });
  }, [t]);

  const syncInventoryToBackend = useCallback(
    async (token: string, items: StoreInventoryItem[]) => {
      const res = await fetch(`${API_BASE}/api/store/admin/sync-inventory`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ items }),
      });
      if (res.status === 401) {
        throw new Error('GOOGLE_AUTH_EXPIRED');
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || 'No se pudo sincronizar el inventario con la tienda.');
      }
      await onInventorySynced();
    },
    [onInventorySynced]
  );

  const loadOrdersFromBackend = useCallback(
    async (token: string) => {
      const res = await fetch(`${API_BASE}/api/store/admin/orders`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      if (res.status === 401) {
        throw new Error('GOOGLE_AUTH_EXPIRED');
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || 'No se pudieron cargar los pedidos.');
      }
      const fetched = Array.isArray(data.orders) ? (data.orders as UserOrder[]) : [];
      setOrders(fetched);
      const nextEdits: Record<
        string,
        { fulfillmentStatus: FulfillmentStatus; carrier: string; trackingNumber: string }
      > = {};
      for (const o of fetched) {
        nextEdits[o.orderCode] = {
          fulfillmentStatus: o.fulfillmentStatus || 'PREPARANDO',
          carrier: o.carrier || 'Interrapidísimo',
          trackingNumber: o.trackingNumber || '',
        };
      }
      setOrderEdits(nextEdits);
      return fetched;
    },
    []
  );

  const loadFromGoogleSheets = useCallback(
    async (token: string) => {
      setBusy(true);
      setFeedback(null);
      try {
        const result = await readInventoryFromSheet(token, DEFAULT_STOCK_SPREADSHEET_ID);
        setSheetTitle(result.tabTitle);
        setNeedsInit(result.needsInit);

        if (result.needsInit) {
          setInventoryRows([]);
          setFeedback({
            type: 'info',
            text: t(
              `La hoja "${result.tabTitle}" aún no tiene las pestañas "${INVENTORY_TAB_NAME}" y "${ORDERS_TAB_NAME}". Pulsa "Inicializar hoja en Google Sheets" para crear la estructura con fórmulas automáticas.`,
              `The sheet "${result.tabTitle}" does not have the "${INVENTORY_TAB_NAME}" and "${ORDERS_TAB_NAME}" tabs yet. Click "Initialize sheet" to create them with live formulas.`
            ),
          });
        } else {
          setInventoryRows(result.items);
          if (result.items.length > 0) {
            await syncInventoryToBackend(token, result.items);
          }
          setFeedback({
            type: 'success',
            text: t(
              `Leído desde Google Sheets y sincronizado con la Tienda (${result.items.length} productos).`,
              `Loaded from Google Sheets and synced to the Store (${result.items.length} products).`
            ),
          });
        }

        await loadOrdersFromBackend(token);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Error leyendo Google Sheets.';
        if (msg === 'GOOGLE_AUTH_EXPIRED') {
          handleAuthExpired();
        } else {
          setFeedback({ type: 'error', text: msg });
        }
      } finally {
        setBusy(false);
      }
    },
    [t, syncInventoryToBackend, loadOrdersFromBackend, handleAuthExpired]
  );

  const handleSignIn = async () => {
    setSigningIn(true);
    setFeedback(null);
    try {
      const { user, accessToken: token } = await signInWithGoogleForSheets();
      setGoogleUser(user);
      setAccessToken(token);
      await loadFromGoogleSheets(token);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : t('No fue posible iniciar sesión con Google.', 'Could not sign in with Google.');
      setFeedback({ type: 'error', text: msg });
    } finally {
      setSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    await signOutGoogleSheets();
    setGoogleUser(null);
    setAccessToken(null);
    setInventoryRows([]);
    setOrders([]);
    setOrderEdits({});
    setFeedback(null);
    setNeedsInit(false);
  };

  const updateRowField = (
    productId: string,
    field: 'stockInitial' | 'stockSold' | 'unitPriceCOP' | 'productStatus',
    value: number | StoreStockStatus
  ) => {
    setInventoryRows((prev) =>
      prev.map((row) => {
        if (row.productId !== productId) return row;
        const next: StoreInventoryItem = { ...row };
        if (field === 'stockInitial') next.stockInitial = Math.max(0, Math.round(Number(value) || 0));
        if (field === 'stockSold') next.stockSold = Math.max(0, Math.round(Number(value) || 0));
        if (field === 'unitPriceCOP') next.unitPriceCOP = Math.max(0, Math.round(Number(value) || 0));
        next.stockAvailable = Math.max(0, next.stockInitial - next.stockSold);
        if (field === 'productStatus') {
          next.productStatus = next.stockAvailable <= 0 ? 'AGOTADO' : (value as StoreStockStatus);
        } else {
          next.productStatus =
            next.stockAvailable <= 0
              ? 'AGOTADO'
              : next.productStatus === 'EN_ENVIO'
              ? 'EN_ENVIO'
              : 'PRODUCTO_DISPONIBLE';
        }
        return next;
      })
    );
  };

  const totals = useMemo(() => {
    let initial = 0;
    let sold = 0;
    let available = 0;
    let stockValue = 0;
    let estRevenue = 0;
    for (const r of inventoryRows) {
      const avail = Math.max(0, r.stockInitial - r.stockSold);
      initial += r.stockInitial;
      sold += r.stockSold;
      available += avail;
      stockValue += avail * r.unitPriceCOP;
      estRevenue += r.stockSold * r.unitPriceCOP;
    }
    return { initial, sold, available, stockValue, estRevenue };
  }, [inventoryRows]);

  const requestInitializeSheet = () => {
    if (!accessToken) return;
    setPendingConfirm({
      title: t('Inicializar hoja en Google Sheets', 'Initialize Google Sheet'),
      description: t(
        `Se crearán/actualizarán las pestañas "${INVENTORY_TAB_NAME}" y "${ORDERS_TAB_NAME}" en tu hoja "${sheetTitle}" con los ${STORE_PRODUCTS.length} productos del catálogo, fórmulas automáticas de stock y totales.`,
        `This will create/update "${INVENTORY_TAB_NAME}" and "${ORDERS_TAB_NAME}" tabs in "${sheetTitle}" with ${STORE_PRODUCTS.length} catalog items, live stock formulas, and totals.`
      ),
      confirmLabel: t('Sí, inicializar hoja', 'Yes, initialize'),
      action: async () => {
        setBusy(true);
        setFeedback(null);
        try {
          const { inventoryCount, orderCount } = await initializeStoreSpreadsheet(
            accessToken,
            inventoryRows,
            orders,
            DEFAULT_STOCK_SPREADSHEET_ID
          );
          setNeedsInit(false);
          const refreshed = await readInventoryFromSheet(accessToken, DEFAULT_STOCK_SPREADSHEET_ID);
          setInventoryRows(refreshed.items);
          if (refreshed.items.length > 0) {
            await syncInventoryToBackend(accessToken, refreshed.items);
          }
          setFeedback({
            type: 'success',
            text: t(
              `Hoja inicializada correctamente: ${inventoryCount} productos con fórmulas y ${orderCount} pedidos.`,
              `Sheet initialized: ${inventoryCount} products with formulas and ${orderCount} orders.`
            ),
          });
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Error inicializando la hoja.';
          if (msg === 'GOOGLE_AUTH_EXPIRED') handleAuthExpired();
          else setFeedback({ type: 'error', text: msg });
        } finally {
          setBusy(false);
        }
      },
    });
  };

  const requestSaveInventory = () => {
    if (!accessToken || inventoryRows.length === 0) return;
    setPendingConfirm({
      title: t('Guardar en Google Sheets y sincronizar Tienda', 'Save to Google Sheets & sync Store'),
      description: t(
        `Se sobrescribirá la pestaña "${INVENTORY_TAB_NAME}" en Google Sheets con los valores actuales (${inventoryRows.length} productos, fórmulas de stock disponible, estado, valor de inventario y totales) y se actualizarán los límites reales de compra en la Tienda.`,
        `This will update the "${INVENTORY_TAB_NAME}" tab in Google Sheets (${inventoryRows.length} products with formulas and totals) and sync live purchase limits to the Store.`
      ),
      confirmLabel: t('Guardar y sincronizar', 'Save & sync'),
      action: async () => {
        setBusy(true);
        setFeedback(null);
        try {
          await writeInventoryToSheet(accessToken, inventoryRows, DEFAULT_STOCK_SPREADSHEET_ID);
          await syncInventoryToBackend(accessToken, inventoryRows);
          setFeedback({
            type: 'success',
            text: t(
              'Inventario guardado en Google Sheets (con fórmulas recalculadas) y aplicado a la Tienda.',
              'Inventory saved to Google Sheets (with formulas) and synced to the Store.'
            ),
          });
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Error guardando inventario.';
          if (msg === 'GOOGLE_AUTH_EXPIRED') handleAuthExpired();
          else setFeedback({ type: 'error', text: msg });
        } finally {
          setBusy(false);
        }
      },
    });
  };

  const requestSaveSingleOrder = (order: UserOrder) => {
    if (!accessToken) return;
    const edit = orderEdits[order.orderCode];
    if (!edit) return;
    setPendingConfirm({
      title: t(`Actualizar envío de ${order.orderCode}`, `Update shipping for ${order.orderCode}`),
      description: t(
        `Se actualizará el estado a "${FULFILLMENT_LABELS[edit.fulfillmentStatus]}" con transportadora "${edit.carrier}"${
          edit.trackingNumber ? ` y guía "${edit.trackingNumber}"` : ''
        } en la base de datos y en la pestaña "${ORDERS_TAB_NAME}" de Google Sheets.`,
        `This will update the status to "${FULFILLMENT_LABELS[edit.fulfillmentStatus]}" via "${edit.carrier}"${
          edit.trackingNumber ? ` with tracking "${edit.trackingNumber}"` : ''
        } and update the "${ORDERS_TAB_NAME}" Google Sheet tab.`
      ),
      confirmLabel: t('Confirmar actualización', 'Confirm update'),
      action: async () => {
        setSavingOrderCode(order.orderCode);
        setFeedback(null);
        try {
          const res = await fetch(
            `${API_BASE}/api/store/admin/orders/${encodeURIComponent(order.orderCode)}/fulfillment`,
            {
              method: 'PUT',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${accessToken}`,
              },
              body: JSON.stringify(edit),
            }
          );
          if (res.status === 401) {
            handleAuthExpired();
            return;
          }
          const data = await res.json().catch(() => ({}));
          if (!res.ok) {
            throw new Error(data?.error || 'No se pudo actualizar el pedido.');
          }
          const updatedList = await loadOrdersFromBackend(accessToken);
          await writeOrdersToSheet(accessToken, updatedList, DEFAULT_STOCK_SPREADSHEET_ID);
          setFeedback({
            type: 'success',
            text: t(
              `Pedido ${order.orderCode} actualizado y reflejado en Google Sheets.`,
              `Order ${order.orderCode} updated and synced to Google Sheets.`
            ),
          });
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Error actualizando pedido.';
          if (msg === 'GOOGLE_AUTH_EXPIRED') handleAuthExpired();
          else setFeedback({ type: 'error', text: msg });
        } finally {
          setSavingOrderCode(null);
        }
      },
    });
  };

  const requestPushAllOrdersToSheet = () => {
    if (!accessToken) return;
    setPendingConfirm({
      title: t('Exportar pedidos a Google Sheets', 'Export orders to Google Sheets'),
      description: t(
        `Se actualizará la pestaña "${ORDERS_TAB_NAME}" con ${orders.length} pedido(s), incluyendo fórmulas de total, estados de envío y números de guía de Interrapidísimo.`,
        `This will update "${ORDERS_TAB_NAME}" with ${orders.length} order(s), including total formulas, shipping statuses, and Interrapidísimo tracking numbers.`
      ),
      confirmLabel: t('Exportar a Sheets', 'Export to Sheets'),
      action: async () => {
        setBusy(true);
        setFeedback(null);
        try {
          await writeOrdersToSheet(accessToken, orders, DEFAULT_STOCK_SPREADSHEET_ID);
          setFeedback({
            type: 'success',
            text: t(
              `${orders.length} pedido(s) exportados correctamente a "${ORDERS_TAB_NAME}".`,
              `${orders.length} order(s) exported to "${ORDERS_TAB_NAME}".`
            ),
          });
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Error exportando pedidos.';
          if (msg === 'GOOGLE_AUTH_EXPIRED') handleAuthExpired();
          else setFeedback({ type: 'error', text: msg });
        } finally {
          setBusy(false);
        }
      },
    });
  };

  const requestPullOrdersFromSheet = () => {
    if (!accessToken) return;
    setPendingConfirm({
      title: t('Importar estados y guías desde Sheets', 'Import statuses & guides from Sheets'),
      description: t(
        `Se leerán los estados de envío y guías de Interrapidísimo editados en la pestaña "${ORDERS_TAB_NAME}" de Google Sheets y se aplicarán a los pedidos visibles en "Mi Cuenta".`,
        `This will read fulfillment statuses and Interrapidísimo tracking numbers edited in "${ORDERS_TAB_NAME}" and apply them to customer orders.`
      ),
      confirmLabel: t('Importar y aplicar', 'Import & apply'),
      action: async () => {
        setBusy(true);
        setFeedback(null);
        try {
          const sheetUpdates = await readOrdersFromSheet(accessToken, DEFAULT_STOCK_SPREADSHEET_ID);
          let applied = 0;
          for (const upd of sheetUpdates) {
            const res = await fetch(
              `${API_BASE}/api/store/admin/orders/${encodeURIComponent(upd.orderCode)}/fulfillment`,
              {
                method: 'PUT',
                headers: {
                  'Content-Type': 'application/json',
                  Authorization: `Bearer ${accessToken}`,
                },
                body: JSON.stringify({
                  fulfillmentStatus: upd.fulfillmentStatus,
                  carrier: upd.carrier,
                  trackingNumber: upd.trackingNumber,
                }),
              }
            );
            if (res.status === 401) {
              handleAuthExpired();
              return;
            }
            if (res.ok) applied += 1;
          }
          await loadOrdersFromBackend(accessToken);
          setFeedback({
            type: 'success',
            text: t(
              `Se actualizaron ${applied} pedido(s) desde Google Sheets.`,
              `Updated ${applied} order(s) from Google Sheets.`
            ),
          });
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Error importando desde Sheets.';
          if (msg === 'GOOGLE_AUTH_EXPIRED') handleAuthExpired();
          else setFeedback({ type: 'error', text: msg });
        } finally {
          setBusy(false);
        }
      },
    });
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-slate-950/60 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={t('Administración de Stock y Envíos (Google Sheets)', 'Stock & Shipping Admin (Google Sheets)')}
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-6xl max-h-[92vh] bg-white rounded-2xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 sm:px-6 py-4 bg-[#f0f6fd] border-b border-[#306692]/15 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[#306692] text-white flex items-center justify-center shrink-0">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-bold font-display text-slate-900 truncate">
                {t('Stock y Envíos · Google Sheets', 'Stock & Shipping · Google Sheets')}
              </h2>
              <p className="text-xs text-slate-600 truncate">{sheetTitle}</p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {accessToken && (
              <a
                href={DEFAULT_STOCK_SPREADSHEET_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-[#306692]/25 text-xs font-semibold text-[#306692] hover:bg-[#e7f1fb] transition-colors"
              >
                <span>{t('Abrir hoja', 'Open sheet')}</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label={t('Cerrar panel', 'Close panel')}
              className="w-9 h-9 rounded-lg text-slate-600 hover:bg-white/80 flex items-center justify-center cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5">
          {!googleUser || !accessToken ? (
            /* Signed-out state: NO fake/mocked Workspace data */
            <div className="max-w-xl mx-auto py-8 sm:py-12 text-center space-y-5">
              <div className="w-14 h-14 rounded-2xl bg-[#f0f6fd] text-[#306692] flex items-center justify-center mx-auto border border-[#306692]/15">
                <ShieldCheck className="w-7 h-7" />
              </div>
              <div className="space-y-2">
                <h3 className="text-xl font-bold font-display text-slate-900">
                  {t('Conecta tu cuenta administradora de Google Sheets', 'Connect your admin Google Sheets account')}
                </h3>
                <p className="text-sm text-slate-600 leading-relaxed">
                  {t(
                    'Al iniciar sesión con Google podrás leer y actualizar en tiempo real tu hoja "Stock actualizado En el Lugar Santísimo" con cálculos automáticos, controlar los límites reales de compra en la Tienda y asignar guías de seguimiento de Interrapidísimo.',
                    'Sign in with Google to read and update your "Stock actualizado En el Lugar Santísimo" spreadsheet in real time, enforce store purchase limits, and assign Interrapidísimo tracking guides.'
                  )}
                </p>
              </div>

              {feedback && (
                <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-start gap-2 text-left">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                  <span>{feedback.text}</span>
                </div>
              )}

              {/* Official-style Sign in with Google button */}
              <div className="flex flex-col items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={handleSignIn}
                  disabled={signingIn}
                  className="inline-flex items-center justify-center gap-3 h-11 px-6 rounded-md bg-white hover:bg-[#f8f9fa] border border-[#747775] text-[#1f1f1f] text-sm font-medium shadow-xs transition-colors cursor-pointer disabled:opacity-60"
                >
                  {signingIn ? <Loader2 className="w-4 h-4 animate-spin text-[#306692]" /> : <GoogleGIcon />}
                  <span>
                    {signingIn
                      ? t('Conectando con Google...', 'Connecting with Google...')
                      : 'Sign in with Google'}
                  </span>
                </button>
                <p className="text-[11px] text-slate-500 max-w-md">
                  {t(
                    'Solo se solicita permiso para Google Sheets y la sesión se mantiene únicamente en memoria mientras mantengas esta pestaña abierta.',
                    'Only Google Sheets permission is requested and the token stays strictly in memory while this tab is open.'
                  )}
                </p>
              </div>
            </div>
          ) : (
            <>
              {/* Connected bar */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                <div className="flex items-center gap-2.5 min-w-0 text-xs">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 shrink-0" />
                  <span className="text-slate-600 truncate">
                    {t('Conectado como:', 'Signed in as:')}{' '}
                    <strong className="text-slate-900">{googleUser.email || googleUser.displayName}</strong>
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => void loadFromGoogleSheets(accessToken)}
                    disabled={busy}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer disabled:opacity-60"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
                    <span>{t('Leer de Sheets', 'Read from Sheets')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleSignOut}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>{t('Desconectar', 'Sign out')}</span>
                  </button>
                </div>
              </div>

              {/* Tabs */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setActiveTab('inventory')}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                      activeTab === 'inventory'
                        ? 'bg-[#306692] text-white'
                        : 'bg-white border border-slate-200 text-slate-700 hover:bg-[#f0f6fd]'
                    }`}
                  >
                    <Package className="w-3.5 h-3.5" />
                    <span>
                      {t('Inventario', 'Inventory')} ({inventoryRows.length})
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('orders')}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                      activeTab === 'orders'
                        ? 'bg-[#306692] text-white'
                        : 'bg-white border border-slate-200 text-slate-700 hover:bg-[#f0f6fd]'
                    }`}
                  >
                    <Truck className="w-3.5 h-3.5" />
                    <span>
                      {t('Pedidos y Guías Interrapidísimo', 'Orders & Tracking')} ({orders.length})
                    </span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={requestInitializeSheet}
                  disabled={busy}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#f0f6fd] border border-[#306692]/25 text-xs font-semibold text-[#306692] hover:bg-[#e1edf9] cursor-pointer disabled:opacity-60"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{t('Inicializar hoja en Google Sheets', 'Initialize Google Sheet')}</span>
                </button>
              </div>

              {feedback && (
                <div
                  className={`p-3.5 rounded-xl border text-xs flex items-start gap-2 ${
                    feedback.type === 'success'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : feedback.type === 'info'
                      ? 'bg-[#f0f6fd] border-[#306692]/25 text-[#245075]'
                      : 'bg-rose-50 border-rose-200 text-rose-800'
                  }`}
                >
                  {feedback.type === 'success' ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
                  ) : (
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  )}
                  <span>{feedback.text}</span>
                </div>
              )}

              {/* INVENTORY TAB */}
              {activeTab === 'inventory' && (
                <div className="space-y-4">
                  {inventoryRows.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/70 p-8 text-center space-y-3">
                      <FileSpreadsheet className="w-8 h-8 text-[#306692] mx-auto" />
                      <p className="text-sm font-semibold text-slate-800">
                        {needsInit
                          ? t('Tu hoja de Google Sheets aún está vacía.', 'Your Google Sheet is empty.')
                          : t('No hay productos cargados todavía.', 'No inventory rows loaded yet.')}
                      </p>
                      <p className="text-xs text-slate-600 max-w-md mx-auto">
                        {t(
                          'Pulsa "Inicializar hoja en Google Sheets" para crear automáticamente las pestañas Inventario y Pedidos_Envios con fórmulas de stock disponible, valor de inventario y totales.',
                          'Click "Initialize Google Sheet" to create the Inventory and Orders tabs with automatic stock formulas and totals.'
                        )}
                      </p>
                      <button
                        type="button"
                        onClick={requestInitializeSheet}
                        disabled={busy}
                        className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#306692] hover:bg-[#245075] text-white text-xs font-bold cursor-pointer disabled:opacity-60"
                      >
                        <Sparkles className="w-4 h-4" />
                        <span>{t('Inicializar hoja en Google Sheets', 'Initialize Google Sheet')}</span>
                      </button>
                    </div>
                  ) : (
                    <>
                      <div className="overflow-x-auto rounded-xl border border-slate-200">
                        <table className="w-full text-xs text-left">
                          <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
                            <tr>
                              <th className="px-3.5 py-3">{t('Producto', 'Product')}</th>
                              <th className="px-3 py-3 text-right">{t('Precio (COP)', 'Price (COP)')}</th>
                              <th className="px-3 py-3 text-right">{t('Stock Inicial', 'Initial')}</th>
                              <th className="px-3 py-3 text-right">{t('Vendidos', 'Sold')}</th>
                              <th className="px-3 py-3 text-right">{t('Disponible', 'Available')}</th>
                              <th className="px-3 py-3">{t('Estado', 'Status')}</th>
                              <th className="px-3 py-3 text-right">{t('Valor Stock', 'Stock Value')}</th>
                              <th className="px-3 py-3 text-right">{t('Ingresos Est.', 'Est. Revenue')}</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {inventoryRows.map((row) => {
                              const avail = Math.max(0, row.stockInitial - row.stockSold);
                              const stockVal = avail * row.unitPriceCOP;
                              const revVal = row.stockSold * row.unitPriceCOP;
                              return (
                                <tr key={row.productId} className="hover:bg-slate-50/70">
                                  <td className="px-3.5 py-3">
                                    <p className="font-semibold text-slate-900">{row.productName}</p>
                                    <p className="text-[11px] text-slate-500">{row.category}</p>
                                  </td>
                                  <td className="px-3 py-2 text-right">
                                    <input
                                      type="number"
                                      min={0}
                                      value={row.unitPriceCOP}
                                      onChange={(e) =>
                                        updateRowField(row.productId, 'unitPriceCOP', Number(e.target.value))
                                      }
                                      className="w-24 text-right px-2 py-1.5 border border-slate-200 rounded-lg tabular-nums focus:outline-none focus:ring-2 focus:ring-[#306692]"
                                    />
                                  </td>
                                  <td className="px-3 py-2 text-right">
                                    <input
                                      type="number"
                                      min={0}
                                      value={row.stockInitial}
                                      onChange={(e) =>
                                        updateRowField(row.productId, 'stockInitial', Number(e.target.value))
                                      }
                                      className="w-20 text-right px-2 py-1.5 border border-slate-200 rounded-lg tabular-nums focus:outline-none focus:ring-2 focus:ring-[#306692]"
                                    />
                                  </td>
                                  <td className="px-3 py-2 text-right">
                                    <input
                                      type="number"
                                      min={0}
                                      value={row.stockSold}
                                      onChange={(e) =>
                                        updateRowField(row.productId, 'stockSold', Number(e.target.value))
                                      }
                                      className="w-20 text-right px-2 py-1.5 border border-slate-200 rounded-lg tabular-nums focus:outline-none focus:ring-2 focus:ring-[#306692]"
                                    />
                                  </td>
                                  <td className="px-3 py-3 text-right font-bold tabular-nums">
                                    <span className={avail > 0 ? 'text-emerald-700' : 'text-rose-700'}>
                                      {avail}
                                    </span>
                                  </td>
                                  <td className="px-3 py-2">
                                    <select
                                      value={avail <= 0 ? 'AGOTADO' : row.productStatus}
                                      disabled={avail <= 0}
                                      onChange={(e) =>
                                        updateRowField(
                                          row.productId,
                                          'productStatus',
                                          e.target.value as StoreStockStatus
                                        )
                                      }
                                      className="px-2 py-1.5 border border-slate-200 rounded-lg bg-white text-xs disabled:bg-rose-50 disabled:text-rose-700"
                                    >
                                      {STOCK_STATUS_OPTIONS.map((opt) => (
                                        <option key={opt.value} value={opt.value}>
                                          {opt.label}
                                        </option>
                                      ))}
                                    </select>
                                  </td>
                                  <td className="px-3 py-3 text-right tabular-nums text-slate-700">
                                    {formatCOP(stockVal)}
                                  </td>
                                  <td className="px-3 py-3 text-right tabular-nums text-slate-700">
                                    {formatCOP(revVal)}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                          <tfoot className="bg-[#f0f6fd] font-bold text-slate-900 border-t border-[#306692]/20">
                            <tr>
                              <td className="px-3.5 py-3">TOTALES</td>
                              <td className="px-3 py-3 text-right">—</td>
                              <td className="px-3 py-3 text-right tabular-nums">{totals.initial}</td>
                              <td className="px-3 py-3 text-right tabular-nums">{totals.sold}</td>
                              <td className="px-3 py-3 text-right tabular-nums text-[#306692]">
                                {totals.available}
                              </td>
                              <td className="px-3 py-3" />
                              <td className="px-3 py-3 text-right tabular-nums">
                                {formatCOP(totals.stockValue)}
                              </td>
                              <td className="px-3 py-3 text-right tabular-nums">
                                {formatCOP(totals.estRevenue)}
                              </td>
                            </tr>
                          </tfoot>
                        </table>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <p className="text-[11px] text-slate-500">
                          {t(
                            'Las columnas Stock Disponible, Estado, Valor Stock, Ingresos Estimados y TOTALES se guardan como fórmulas vivas en Google Sheets.',
                            'Available Stock, Status, Stock Value, Estimated Revenue, and TOTALS are written as live formulas in Google Sheets.'
                          )}
                        </p>
                        <button
                          type="button"
                          onClick={requestSaveInventory}
                          disabled={busy}
                          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#306692] hover:bg-[#245075] disabled:opacity-60 text-white text-xs sm:text-sm font-bold cursor-pointer"
                        >
                          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                          <span>{t('Guardar en Sheets y sincronizar Tienda', 'Save to Sheets & sync Store')}</span>
                        </button>
                      </div>
                    </>
                  )}
                </div>
              )}

              {/* ORDERS & INTERRAPIDÍSIMO TAB */}
              {activeTab === 'orders' && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs text-slate-600">
                      {t(
                        'Actualiza el estado del envío y el número de guía de Interrapidísimo. El cliente lo verá de inmediato en "Mi Cuenta".',
                        'Update fulfillment status and Interrapidísimo tracking number. Customers see it immediately in "My Account".'
                      )}
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={requestPullOrdersFromSheet}
                        disabled={busy}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer disabled:opacity-60"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>{t('Importar de Sheets', 'Import from Sheets')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={requestPushAllOrdersToSheet}
                        disabled={busy || orders.length === 0}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#306692] hover:bg-[#245075] text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span>{t('Exportar a Sheets', 'Export to Sheets')}</span>
                      </button>
                    </div>
                  </div>

                  {orders.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/70 p-8 text-center text-sm text-slate-600">
                      {t('Aún no hay pedidos registrados.', 'No orders recorded yet.')}
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {orders.map((order) => {
                        const edit = orderEdits[order.orderCode] || {
                          fulfillmentStatus: order.fulfillmentStatus || 'PREPARANDO',
                          carrier: order.carrier || 'Interrapidísimo',
                          trackingNumber: order.trackingNumber || '',
                        };
                        return (
                          <div
                            key={order.orderCode}
                            className="rounded-xl border border-slate-200 bg-white p-4 space-y-3"
                          >
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div>
                                <p className="text-sm font-bold font-mono text-slate-900">
                                  {order.orderCode} · <span className="font-sans font-semibold">{order.customerName}</span>
                                </p>
                                <p className="text-xs text-slate-500">
                                  {order.customerEmail} · {order.customerPhone} ·{' '}
                                  {order.deliveryMethod === 'nacional'
                                    ? 'Envío nacional (Interrapidísimo)'
                                    : order.deliveryMethod === 'bogota'
                                    ? 'Domicilio Bogotá'
                                    : 'Retiro en sede'}
                                </p>
                                {order.items.length > 0 && (
                                  <p className="text-xs text-slate-600 mt-1">
                                    {order.items.map((i) => `${i.qty}x ${i.name} (${i.variant})`).join(' · ')}
                                  </p>
                                )}
                              </div>
                              <div className="text-right">
                                <p className="text-sm font-bold text-slate-900 tabular-nums">
                                  {formatCOP(order.totalCOP)} COP
                                </p>
                                <p className="text-[11px] text-slate-500">
                                  {order.paymentMethod} · {order.status}
                                </p>
                              </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 pt-2 border-t border-slate-100 items-end">
                              <div className="sm:col-span-4">
                                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                                  {t('Estado del envío', 'Fulfillment status')}
                                </label>
                                <select
                                  value={edit.fulfillmentStatus}
                                  onChange={(e) =>
                                    setOrderEdits((prev) => ({
                                      ...prev,
                                      [order.orderCode]: {
                                        ...edit,
                                        fulfillmentStatus: e.target.value as FulfillmentStatus,
                                      },
                                    }))
                                  }
                                  className="w-full px-2.5 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                                >
                                  {FULFILLMENT_OPTIONS.map((status) => (
                                    <option key={status} value={status}>
                                      {FULFILLMENT_LABELS[status]}
                                    </option>
                                  ))}
                                </select>
                              </div>
                              <div className="sm:col-span-3">
                                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                                  {t('Transportadora', 'Carrier')}
                                </label>
                                <input
                                  type="text"
                                  value={edit.carrier}
                                  onChange={(e) =>
                                    setOrderEdits((prev) => ({
                                      ...prev,
                                      [order.orderCode]: { ...edit, carrier: e.target.value },
                                    }))
                                  }
                                  className="w-full px-2.5 py-2 text-xs border border-slate-200 rounded-lg"
                                />
                              </div>
                              <div className="sm:col-span-3">
                                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                                  {t('Guía Interrapidísimo', 'Tracking guide')}
                                </label>
                                <input
                                  type="text"
                                  value={edit.trackingNumber}
                                  onChange={(e) =>
                                    setOrderEdits((prev) => ({
                                      ...prev,
                                      [order.orderCode]: { ...edit, trackingNumber: e.target.value },
                                    }))
                                  }
                                  placeholder="Ej. 700123456789"
                                  className="w-full px-2.5 py-2 text-xs font-mono border border-slate-200 rounded-lg"
                                />
                              </div>
                              <div className="sm:col-span-2 flex justify-end">
                                <button
                                  type="button"
                                  disabled={savingOrderCode === order.orderCode}
                                  onClick={() => requestSaveSingleOrder(order)}
                                  className="w-full h-[34px] px-3 rounded-lg bg-[#306692] hover:bg-[#245075] disabled:opacity-60 text-white text-xs font-semibold cursor-pointer inline-flex items-center justify-center gap-1"
                                >
                                  {savingOrderCode === order.orderCode ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  ) : (
                                    <Save className="w-3.5 h-3.5" />
                                  )}
                                  <span>{t('Guardar', 'Save')}</span>
                                </button>
                              </div>
                            </div>
                            {edit.trackingNumber && (
                              <a
                                href={INTERRAPIDISIMO_TRACKING_URL}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#306692] hover:underline"
                              >
                                <span>{t('Verificar guía en Interrapidísimo', 'Verify tracking on Interrapidísimo')}</span>
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {/* Explicit In-App Confirmation Modal before any mutating Google Sheets write */}
        {pendingConfirm && (
          <div
            className="absolute inset-0 z-20 flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-[1px]"
            role="alertdialog"
            aria-modal="true"
            onClick={() => setPendingConfirm(null)}
          >
            <div
              className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-2xl p-6 space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="space-y-1.5">
                <h3 className="text-base font-bold font-display text-slate-900">
                  {pendingConfirm.title}
                </h3>
                <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                  {pendingConfirm.description}
                </p>
              </div>
              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setPendingConfirm(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  {t('Cancelar', 'Cancel')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const run = pendingConfirm.action;
                    setPendingConfirm(null);
                    void run();
                  }}
                  className="px-4 py-2 rounded-xl bg-[#306692] hover:bg-[#245075] text-white text-xs font-bold cursor-pointer"
                >
                  {pendingConfirm.confirmLabel}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
