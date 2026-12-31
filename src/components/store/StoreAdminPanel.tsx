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
  Plus,
  Trash2,
  Image as ImageIcon,
  Zap,
  Copy,
  Check,
  Camera,
} from 'lucide-react';
import type {
  FulfillmentStatus,
  StoreInventoryItem,
  StoreStockStatus,
  UserOrder,
} from '../../types';
import {
  GoogleSheetsAuthError,
  type SheetsAdminUser,
  forgetStoreAdminDevice,
  initGoogleSheetsAuth,
  preloadGoogleAuthConfig,
  rememberStoreAdminDevice,
  signInWithGoogleForSheets,
  signOutGoogleSheets,
} from '../../lib/googleSheetsAuth';
import {
  BASE_PRODUCT_NUMERIC_IDS,
  CATEGORY_DROPDOWN_OPTIONS,
  DEFAULT_STOCK_SPREADSHEET_ID,
  DEFAULT_STOCK_SPREADSHEET_URL,
  FULFILLMENT_LABELS,
  INVENTORY_HEADERS,
  INVENTORY_TAB_NAME,
  NUMERIC_TO_BASE_PRODUCT_ID,
  ORDERS_TAB_NAME,
  applyInventorySheetValidations,
  buildAppsScriptAutoSyncCode,
  getCategorySkuCode,
  initializeStoreSpreadsheet,
  isGooglePhotosAlbumOrPageUrl,
  isGooglePhotosShareUrl,
  normalizeCategoryLabel,
  normalizeProductImageUrl,
  readInventoryFromSheet,
  toSheetNumericId,
  writeInventoryToSheet,
  writeProductImageUrlToSheet,
  writeOrdersToSheet,
  readOrdersFromSheet,
} from '../../lib/googleSheetsService';
import { INTERRAPIDISIMO_TRACKING_URL, formatCOP } from '../../data/storeData';
import { useLanguage } from '../../context/LanguageContext';
import { useCart } from '../../context/CartContext';

const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('No se pudo leer el archivo de imagen.'));
    };
    reader.onerror = () => reject(new Error('Error leyendo el archivo de imagen.'));
    reader.readAsDataURL(file);
  });
}

async function compressImageFileToDataUrl(file: File): Promise<string> {
  if (!file.type || !/^image\/(jpeg|jpg|png|webp|gif)$/i.test(file.type)) {
    throw new Error('Selecciona una imagen en formato JPG, PNG, WebP o GIF.');
  }
  if (file.size > 15 * 1024 * 1024) {
    throw new Error('La imagen seleccionada es demasiado pesada (máximo 15 MB).');
  }
  // Preserve GIF animation and keep tiny files untouched
  if (file.type === 'image/gif' || file.size <= 350 * 1024) {
    const direct = await readFileAsDataUrl(file);
    if (file.size > 3 * 1024 * 1024) {
      throw new Error('El GIF debe pesar máximo 3 MB.');
    }
    return direct;
  }

  const rawDataUrl = await readFileAsDataUrl(file);
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('No se pudo procesar la imagen seleccionada.'));
    el.src = rawDataUrl;
  });

  const maxSide = 1200;
  let width = img.naturalWidth || img.width;
  let height = img.naturalHeight || img.height;
  if (width > maxSide || height > maxSide) {
    const scale = maxSide / Math.max(width, height);
    width = Math.max(1, Math.round(width * scale));
    height = Math.max(1, Math.round(height * scale));
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return rawDataUrl;

  const isTransparentCandidate = file.type === 'image/png' || file.type === 'image/webp';
  if (!isTransparentCandidate) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
  }
  ctx.drawImage(img, 0, 0, width, height);

  let out = isTransparentCandidate
    ? canvas.toDataURL('image/webp', 0.86)
    : canvas.toDataURL('image/jpeg', 0.85);
  // Fallback if browser doesn't encode webp
  if (!out.startsWith('data:image/webp') && isTransparentCandidate) {
    out = canvas.toDataURL('image/png');
  }
  // If still above ~2.7 MB decoded, re-encode cleanly as JPEG
  if (out.length > 3.6 * 1024 * 1024) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);
    out = canvas.toDataURL('image/jpeg', 0.78);
  }
  return out;
}

interface StoreAdminPanelProps {
  isOpen: boolean;
  onClose: () => void;
  onInventorySynced: () => Promise<void>;
  onAdminRecognized?: () => void;
  onAdminForgotten?: () => void;
  focusPhotoProductId?: string;
  onClearFocusPhoto?: () => void;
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

const CATEGORY_OPTIONS: Array<{ value: 'libros' | 'hogar' | 'vestuario' | 'papeleria'; label: string }> = [
  { value: 'libros', label: 'Libros' },
  { value: 'hogar', label: 'Hogar' },
  { value: 'vestuario', label: 'Vestuario' },
  { value: 'papeleria', label: 'Papelería' },
];

const SHEET_COLUMNS_PREVIEW = INVENTORY_HEADERS;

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
  onAdminRecognized,
  onAdminForgotten,
  focusPhotoProductId = '',
  onClearFocusPhoto,
}) => {
  const { t } = useLanguage();
  const { allProducts, customProductIds } = useCart();

  const [googleUser, setGoogleUser] = useState<SheetsAdminUser | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [authConfigReady, setAuthConfigReady] = useState(false);
  const [popupBlocked, setPopupBlocked] = useState(false);
  const [unauthorizedDomain, setUnauthorizedDomain] = useState(false);
  const [protectedSalesCount, setProtectedSalesCount] = useState(0);

  const isInIframe = useMemo(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.self !== window.top;
    } catch {
      return true;
    }
  }, []);

  const currentPageUrl = useMemo(() => {
    if (typeof window === 'undefined') return '';
    return window.location.href;
  }, []);

  const [activeTab, setActiveTab] = useState<'inventory' | 'add-product' | 'orders' | 'autosync'>('inventory');
  const [webhookStatus, setWebhookStatus] = useState<{ configured: boolean; webhookUrl: string }>({
    configured: false,
    webhookUrl: 'https://nuevapagweb.enellugarsantisimo.com/api/store/webhook/sheets-sync',
  });
  const [copiedScript, setCopiedScript] = useState(false);
  const [copiedKey, setCopiedKey] = useState(false);
  const [generatedKey, setGeneratedKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);
  const [sheetTitle, setSheetTitle] = useState<string>('Stock actualizado En el Lugar Santísimo');
  const [needsInit, setNeedsInit] = useState(false);

  const [inventoryRows, setInventoryRows] = useState<StoreInventoryItem[]>([]);
  const [extraSheetHeaders, setExtraSheetHeaders] = useState<string[]>([]);
  const [orders, setOrders] = useState<UserOrder[]>([]);
  const [orderEdits, setOrderEdits] = useState<
    Record<string, { fulfillmentStatus: FulfillmentStatus; carrier: string; trackingNumber: string }>
  >({});
  const [savingOrderCode, setSavingOrderCode] = useState<string | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null);

  // Add new product form state
  const [newName, setNewName] = useState('');
  const [newCategory, setNewCategory] = useState<'libros' | 'hogar' | 'vestuario' | 'papeleria'>('hogar');
  const [newSubtitle, setNewSubtitle] = useState('');
  const [newVariants, setNewVariants] = useState('Estándar');
  const [newDescription, setNewDescription] = useState('');
  const [newPrice, setNewPrice] = useState('');
  const [newStock, setNewStock] = useState('20');
  const [newStatus, setNewStatus] = useState<StoreStockStatus>('PRODUCTO_DISPONIBLE');
  const [newImageUrl, setNewImageUrl] = useState('');
  const [newExtraField, setNewExtraField] = useState('');

  const [thumbFailed, setThumbFailed] = useState<Record<string, boolean>>({});
  const [uploadingProductId, setUploadingProductId] = useState<string | null>(null);
  const [uploadingNewImage, setUploadingNewImage] = useState(false);
  const customIdSet = useMemo(() => new Set(customProductIds), [customProductIds]);

  const focusedRow = useMemo(() => {
    const target = focusPhotoProductId.trim();
    if (!target) return null;
    const mappedNum = toSheetNumericId(target);
    const mappedSlug = NUMERIC_TO_BASE_PRODUCT_ID[target] || '';
    return (
      inventoryRows.find(
        (r) => r.productId === target || r.productId === mappedNum || (mappedSlug && r.productId === mappedSlug)
      ) || null
    );
  }, [focusPhotoProductId, inventoryRows]);

  useEffect(() => {
    if (!isOpen || !focusPhotoProductId || !focusedRow) return;
    setActiveTab('inventory');
    const timer = window.setTimeout(() => {
      const el = document.getElementById(`inv-row-${focusedRow.productId}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, 150);
    return () => window.clearTimeout(timer);
  }, [isOpen, focusPhotoProductId, focusedRow]);

  // Preload OAuth Client ID as soon as Store mounts so clicking Sign in with Google stays synchronous
  useEffect(() => {
    let active = true;
    void preloadGoogleAuthConfig().finally(() => {
      if (active) setAuthConfigReady(true);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    void preloadGoogleAuthConfig().finally(() => {
      if (active) setAuthConfigReady(true);
    });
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
    return () => {
      active = false;
      unsub();
    };
  }, [isOpen]);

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
    async (
      token: string,
      items: StoreInventoryItem[]
    ): Promise<{ removedCount: number; resolvedItems: StoreInventoryItem[] }> => {
      const res = await fetch(`${API_BASE}/api/store/admin/sync-inventory`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ items, pruneRemoved: true }),
      });
      if (res.status === 401) {
        throw new Error('GOOGLE_AUTH_EXPIRED');
      }
      const data = await res.json().catch(() => ({}));
      if (res.status === 403) {
        throw new Error(`GOOGLE_ADMIN_DENIED:${data?.error || 'Solo la cuenta administradora autorizada puede acceder a Administrar stock.'}`);
      }
      if (!res.ok) {
        throw new Error(data?.error || 'No se pudo sincronizar el inventario con la tienda.');
      }
      await onInventorySynced();
      const resolvedItems = Array.isArray(data?.items)
        ? (data.items as StoreInventoryItem[])
        : items;
      return {
        removedCount: typeof data?.removedCount === 'number' ? data.removedCount : 0,
        resolvedItems,
      };
    },
    [onInventorySynced]
  );

  const loadOrdersFromBackend = useCallback(async (token: string) => {
    const res = await fetch(`${API_BASE}/api/store/admin/orders`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
    });
    if (res.status === 401) {
      throw new Error('GOOGLE_AUTH_EXPIRED');
    }
    const data = await res.json().catch(() => ({}));
    if (res.status === 403) {
      throw new Error(`GOOGLE_ADMIN_DENIED:${data?.error || 'Solo la cuenta administradora autorizada puede acceder a Administrar stock.'}`);
    }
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
  }, []);

  const loadFromGoogleSheets = useCallback(
    async (token: string) => {
      setBusy(true);
      setFeedback(null);
      setProtectedSalesCount(0);
      try {
        // Verify admin orders access first so non-admin Google accounts cannot even read/sync
        await loadOrdersFromBackend(token);
        // Check automatic webhook configuration status in Hostinger
        try {
          const whRes = await fetch(`${API_BASE}/api/store/admin/webhook-status`, {
            headers: { Authorization: `Bearer ${token}` },
            cache: 'no-store',
          });
          if (whRes.ok) {
            const whData = (await whRes.json()) as { configured?: boolean; webhookUrl?: string };
            setWebhookStatus({
              configured: Boolean(whData.configured),
              webhookUrl:
                whData.webhookUrl ||
                'https://nuevapagweb.enellugarsantisimo.com/api/store/webhook/sheets-sync',
            });
          }
        } catch {
          // Non-fatal status check
        }
        // Remember this verified admin browser via HttpOnly cookie for 30 days
        void rememberStoreAdminDevice(token).then((ok) => {
          if (ok) onAdminRecognized?.();
        });

        // Fetch current backend inventory so real web sales are NEVER overwritten by stale Sheet rows
        const dbInventoryById = new Map<string, StoreInventoryItem>();
        try {
          const invRes = await fetch(`${API_BASE}/api/store/inventory`, { cache: 'no-store' });
          if (invRes.ok) {
            const invData = (await invRes.json()) as { items?: StoreInventoryItem[] };
            if (Array.isArray(invData.items)) {
              for (const dbItem of invData.items) {
                dbInventoryById.set(dbItem.productId, dbItem);
                dbInventoryById.set(toSheetNumericId(dbItem.productId), dbItem);
              }
            }
          }
        } catch {
          // Proceed with Sheet values if backend inventory fetch fails
        }

        const result = await readInventoryFromSheet(token, DEFAULT_STOCK_SPREADSHEET_ID);
        setSheetTitle(result.tabTitle);
        setNeedsInit(result.needsInit);
        setExtraSheetHeaders(result.extraHeaders || []);
        if (!result.needsInit) {
          // Non-destructive: adds numeric ID validation & Category dropdown without touching formulas
          void applyInventorySheetValidations(token, DEFAULT_STOCK_SPREADSHEET_ID);
        }

        if (result.needsInit) {
          setInventoryRows([]);
          setFeedback({
            type: 'info',
            text: t(
              `Tu hoja "${result.tabTitle}" todavía está vacía. Pulsa "Cargar productos y fórmulas en Google Sheets" para llenarla automáticamente con todos los productos, imágenes, IDs únicos y fórmulas sin errores (;).`,
              `Your sheet "${result.tabTitle}" is still empty. Click "Load products & formulas into Google Sheets" to populate it automatically.`
            ),
          });
        } else {
          const catalogById = new Map<string, (typeof allProducts)[number]>();
          for (const p of allProducts) {
            catalogById.set(p.id, p);
            catalogById.set(toSheetNumericId(p.id), p);
          }
          let protectedCount = 0;
          const mergedItems: StoreInventoryItem[] = result.items.map((sheetItem) => {
            const mappedBase = NUMERIC_TO_BASE_PRODUCT_ID[sheetItem.productId];
            const dbItem =
              dbInventoryById.get(sheetItem.productId) ||
              (mappedBase ? dbInventoryById.get(mappedBase) : undefined);
            const catItem =
              catalogById.get(sheetItem.productId) ||
              (mappedBase ? catalogById.get(mappedBase) : undefined);
            const dbSold = dbItem ? dbItem.stockSold : 0;
            const mergedSold = Math.max(sheetItem.stockSold, dbSold);
            if (dbSold > sheetItem.stockSold) {
              protectedCount += 1;
            }
            const mergedAvail = Math.max(0, sheetItem.stockInitial - mergedSold);
            const mergedStatus: StoreStockStatus =
              mergedAvail <= 0
                ? 'AGOTADO'
                : sheetItem.productStatus === 'EN_ENVIO'
                ? 'EN_ENVIO'
                : 'PRODUCTO_DISPONIBLE';
            const mergedDescription =
              sheetItem.description?.trim() ||
              dbItem?.description?.trim() ||
              catItem?.descriptionEs ||
              '';
            const mergedImage =
              normalizeProductImageUrl(sheetItem.imageUrl) ||
              normalizeProductImageUrl(dbItem?.imageUrl) ||
              (catItem?.image ? normalizeProductImageUrl(catItem.image) : '');
            return {
              ...sheetItem,
              description: mergedDescription,
              imageUrl: mergedImage,
              stockSold: mergedSold,
              stockAvailable: mergedAvail,
              productStatus: mergedStatus,
            };
          });

          setInventoryRows(mergedItems);
          setProtectedSalesCount(protectedCount);
          let removedCount = 0;
          let importedPhotosCount = 0;
          if (mergedItems.length > 0) {
            const syncRes = await syncInventoryToBackend(token, mergedItems);
            removedCount = syncRes.removedCount;
            // If any Google Photos share link was auto-converted to a permanent URL, update UI & Sheets Column N
            const resolvedById = new Map(syncRes.resolvedItems.map((it) => [it.productId, it]));
            const updatedRows = mergedItems.map((row) => {
              const resItem = resolvedById.get(row.productId);
              if (
                resItem &&
                isGooglePhotosShareUrl(row.imageUrl) &&
                resItem.imageUrl &&
                !isGooglePhotosShareUrl(resItem.imageUrl)
              ) {
                importedPhotosCount += 1;
                void writeProductImageUrlToSheet(
                  token,
                  row.productId,
                  resItem.imageUrl,
                  DEFAULT_STOCK_SPREADSHEET_ID
                );
                return { ...row, imageUrl: resItem.imageUrl };
              }
              return row;
            });
            if (importedPhotosCount > 0) {
              setInventoryRows(updatedRows);
            }
          }

          const notes: string[] = [];
          if (importedPhotosCount > 0) {
            notes.push(
              `Se importaron ${importedPhotosCount} foto(s) desde Google Fotos y se guardaron con link permanente en la columna N.`
            );
          }
          if (removedCount > 0) {
            notes.push(
              `Se quitaron de la Tienda ${removedCount} producto(s) que ya no estaban en Google Sheets.`
            );
          }
          if (protectedCount > 0) {
            notes.push(
              `Protegimos las ventas reales de la web en ${protectedCount} producto(s).`
            );
          }
          if (result.assignedIdsCount > 0) {
            notes.push(
              `Se normalizaron ${result.assignedIdsCount} ID(s) numéricos únicos.`
            );
          }
          if (result.missingFormulasCount > 0) {
            notes.push(
              `Detectamos ${result.missingFormulasCount} fila(s) nueva(s) sin fórmulas/SKU en Google Sheets (ya se publicaron en la Tienda).`
            );
          }
          if (result.duplicateWarnings.length > 0) {
            notes.push(result.duplicateWarnings.join(' '));
          }

          if (notes.length > 0) {
            const needsSheetWrite = result.missingFormulasCount > 0 || result.assignedIdsCount > 0;
            setFeedback({
              type: needsSheetWrite ? 'info' : 'success',
              text: needsSheetWrite
                ? `${notes.join(' ')} ${t(
                    'Pulsa "Guardar en Sheets y sincronizar Tienda" para completar sus fórmulas/SKU y dejar el autocompletado activo hasta la fila 200.',
                    'Click "Save to Sheets & sync Store" to complete their formulas/SKUs and enable auto-formulas down to row 200.'
                  )}`
                : notes.join(' '),
            });
          } else {
            setFeedback({
              type: 'success',
              text: t(
                `Leído desde Google Sheets y publicado en la Tienda (${mergedItems.length} productos, incluyendo nuevos productos, imágenes, nombres, precios y descripciones).`,
                `Loaded from Google Sheets and published to the Store (${mergedItems.length} products, including new products, images, names, prices, and descriptions).`
              ),
            });
          }
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Error leyendo Google Sheets.';
        if (msg === 'GOOGLE_AUTH_EXPIRED') {
          handleAuthExpired();
        } else if (msg.startsWith('GOOGLE_ADMIN_DENIED:')) {
          const clean = msg.replace('GOOGLE_ADMIN_DENIED:', '').trim();
          await forgetStoreAdminDevice();
          onAdminForgotten?.();
          await signOutGoogleSheets();
          setGoogleUser(null);
          setAccessToken(null);
          setInventoryRows([]);
          setOrders([]);
          setOrderEdits({});
          setFeedback({ type: 'error', text: clean });
        } else {
          setFeedback({ type: 'error', text: msg });
        }
      } finally {
        setBusy(false);
      }
    },
    [t, allProducts, syncInventoryToBackend, loadOrdersFromBackend, handleAuthExpired, onAdminRecognized, onAdminForgotten]
  );

  const handleSignIn = async () => {
    setSigningIn(true);
    setFeedback(null);
    setPopupBlocked(false);
    setUnauthorizedDomain(false);
    try {
      const { user, accessToken: token } = await signInWithGoogleForSheets();
      setGoogleUser(user);
      setAccessToken(token);
      setPopupBlocked(false);
      setUnauthorizedDomain(false);
      await loadFromGoogleSheets(token);
    } catch (err) {
      if (err instanceof GoogleSheetsAuthError) {
        if (err.code === 'auth/popup-blocked') setPopupBlocked(true);
        if (err.code === 'auth/unauthorized-domain') setUnauthorizedDomain(true);
      }
      const msg =
        err instanceof Error
          ? err.message
          : t('No fue posible iniciar sesión con Google.', 'Could not sign in with Google.');
      setFeedback({ type: 'error', text: msg });
    } finally {
      setSigningIn(false);
    }
  };

  const handleRetryConfig = async () => {
    setAuthConfigReady(false);
    setFeedback(null);
    setUnauthorizedDomain(false);
    await preloadGoogleAuthConfig({ force: true });
    setAuthConfigReady(true);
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

  const handleForgetDevice = async () => {
    await forgetStoreAdminDevice();
    await handleSignOut();
    onAdminForgotten?.();
    onClose();
  };

  const updateCustomField = (productId: string, headerLabel: string, value: string) => {
    setInventoryRows((prev) =>
      prev.map((row) => {
        if (row.productId !== productId) return row;
        const nextFields = { ...(row.customFields || {}) };
        const cleanVal = value.slice(0, 300);
        if (cleanVal.trim()) nextFields[headerLabel] = cleanVal;
        else delete nextFields[headerLabel];
        return { ...row, customFields: nextFields };
      })
    );
  };

  const updateRowField = (
    productId: string,
    field:
      | 'productName'
      | 'category'
      | 'description'
      | 'imageUrl'
      | 'sku'
      | 'extraField'
      | 'stockInitial'
      | 'stockSold'
      | 'unitPriceCOP'
      | 'productStatus',
    value: number | string | StoreStockStatus
  ) => {
    setInventoryRows((prev) =>
      prev.map((row) => {
        if (row.productId !== productId) return row;
        const next: StoreInventoryItem = { ...row };
        if (field === 'productName') {
          next.productName = String(value).slice(0, 160);
          return next;
        }
        if (field === 'category') {
          const normalizedCat = normalizeCategoryLabel(value);
          next.category = normalizedCat;
          next.categorySku = getCategorySkuCode(normalizedCat);
          return next;
        }
        if (field === 'description') {
          next.description = String(value).slice(0, 1000);
          return next;
        }
        if (field === 'imageUrl') {
          next.imageUrl = String(value).slice(0, 500);
          return next;
        }
        if (field === 'sku') {
          next.sku = String(value).toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 40);
          return next;
        }
        if (field === 'extraField') {
          next.extraField = String(value).slice(0, 240);
          return next;
        }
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

  const uploadPhotoFileToServer = useCallback(
    async (file: File, productId: string): Promise<string> => {
      if (!accessToken) throw new Error('GOOGLE_AUTH_EXPIRED');
      const dataUrl = await compressImageFileToDataUrl(file);
      const res = await fetch(`${API_BASE}/api/store/admin/upload-image`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ dataUrl, productId }),
      });
      if (res.status === 401) throw new Error('GOOGLE_AUTH_EXPIRED');
      const data = (await res.json().catch(() => ({}))) as { imageUrl?: string; error?: string };
      if (!res.ok || !data.imageUrl) {
        throw new Error(data.error || 'No se pudo subir la imagen.');
      }
      return data.imageUrl;
    },
    [accessToken]
  );

  const handleUploadImageForRow = async (row: StoreInventoryItem, file: File) => {
    if (!accessToken) return;
    setUploadingProductId(row.productId);
    setFeedback(null);
    try {
      const imageUrl = await uploadPhotoFileToServer(file, row.productId);
      setInventoryRows((prev) =>
        prev.map((r) => (r.productId === row.productId ? { ...r, imageUrl } : r))
      );
      setThumbFailed((prev) => {
        const next = { ...prev };
        delete next[`${row.productId}::${imageUrl}`];
        return next;
      });
      const sheetUpdate = await writeProductImageUrlToSheet(
        accessToken,
        row.productId,
        imageUrl,
        DEFAULT_STOCK_SPREADSHEET_ID
      );
      await onInventorySynced();
      if (focusPhotoProductId && focusedRow?.productId === row.productId) {
        onClearFocusPhoto?.();
      }
      setFeedback({
        type: 'success',
        text: sheetUpdate.updated
          ? t(
              `Foto subida y guardada en "${row.productName}" (columna N, fila ${sheetUpdate.rowNumber} de Google Sheets) y ya visible en la Tienda.`,
              `Photo uploaded for "${row.productName}" (Google Sheets column N, row ${sheetUpdate.rowNumber}) and live on the Store.`
            )
          : t(
              `Foto subida para "${row.productName}" y publicada en la Tienda. Pulsa "Guardar en Sheets y sincronizar Tienda" para escribirla también en tu hoja.`,
              `Photo uploaded for "${row.productName}" and live on the Store. Click "Save to Sheets & sync Store" to write it to your sheet.`
            ),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Error subiendo la imagen.';
      if (msg === 'GOOGLE_AUTH_EXPIRED') handleAuthExpired();
      else setFeedback({ type: 'error', text: msg });
    } finally {
      setUploadingProductId(null);
    }
  };

  const handleImportGooglePhotosLinkForRow = async (row: StoreInventoryItem) => {
    if (!accessToken || !isGooglePhotosShareUrl(row.imageUrl)) return;
    setUploadingProductId(row.productId);
    setFeedback(null);
    try {
      const res = await fetch(`${API_BASE}/api/store/admin/resolve-image-url`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ url: row.imageUrl, productId: row.productId }),
      });
      if (res.status === 401) {
        handleAuthExpired();
        return;
      }
      const data = (await res.json().catch(() => ({}))) as { imageUrl?: string; error?: string };
      if (!res.ok || !data.imageUrl) {
        throw new Error(data.error || 'No se pudo importar la foto desde ese enlace.');
      }
      const imageUrl = data.imageUrl;
      setInventoryRows((prev) =>
        prev.map((r) => (r.productId === row.productId ? { ...r, imageUrl } : r))
      );
      await writeProductImageUrlToSheet(
        accessToken,
        row.productId,
        imageUrl,
        DEFAULT_STOCK_SPREADSHEET_ID
      );
      await onInventorySynced();
      setFeedback({
        type: 'success',
        text: t(
          `Foto importada desde Google Fotos para "${row.productName}", guardada permanentemente en la columna N y ya visible en la Tienda.`,
          `Photo imported from Google Photos for "${row.productName}", saved permanently in column N, and live on the Store.`
        ),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Error importando imagen.';
      setFeedback({ type: 'error', text: msg });
    } finally {
      setUploadingProductId(null);
    }
  };

  const handleImportGooglePhotosLinkForNew = async () => {
    if (!accessToken || !isGooglePhotosShareUrl(newImageUrl)) return;
    setUploadingNewImage(true);
    setFeedback(null);
    try {
      const res = await fetch(`${API_BASE}/api/store/admin/resolve-image-url`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ url: newImageUrl, productId: '' }),
      });
      if (res.status === 401) {
        handleAuthExpired();
        return;
      }
      const data = (await res.json().catch(() => ({}))) as { imageUrl?: string; error?: string };
      if (!res.ok || !data.imageUrl) {
        throw new Error(data.error || 'No se pudo importar la foto desde ese enlace.');
      }
      setNewImageUrl(data.imageUrl);
      setFeedback({
        type: 'success',
        text: t(
          'Foto importada desde Google Fotos y lista para guardar en la columna N.',
          'Photo imported from Google Photos and ready to save in column N.'
        ),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Error importando imagen.';
      setFeedback({ type: 'error', text: msg });
    } finally {
      setUploadingNewImage(false);
    }
  };

  const handleUploadNewProductImage = async (file: File) => {
    if (!accessToken) return;
    setUploadingNewImage(true);
    setFeedback(null);
    try {
      const imageUrl = await uploadPhotoFileToServer(file, '');
      setNewImageUrl(imageUrl);
      setFeedback({
        type: 'success',
        text: t(
          'Foto lista. Al pulsar "Agregar a la Tienda y Google Sheets" se guardará en el producto y en la columna N de Sheets.',
          'Photo ready. It will be saved to the product and column N in Google Sheets when you add the product.'
        ),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Error subiendo la imagen.';
      if (msg === 'GOOGLE_AUTH_EXPIRED') handleAuthExpired();
      else setFeedback({ type: 'error', text: msg });
    } finally {
      setUploadingNewImage(false);
    }
  };

  const requestInitializeSheet = () => {
    if (!accessToken) return;
    setPendingConfirm({
      title: t('Cargar productos y fórmulas en Google Sheets', 'Load products & formulas into Google Sheets'),
      description: t(
        `Se actualizarán las pestañas "${INVENTORY_TAB_NAME}" y "${ORDERS_TAB_NAME}" en "${sheetTitle}" con todos los productos, IDs numéricos únicos, Códigos SKU únicos, columna de Imagen (URL), fórmulas corregidas con ";" y sin fila TOTALES.`,
        `This will update "${INVENTORY_TAB_NAME}" and "${ORDERS_TAB_NAME}" in "${sheetTitle}" with all products, unique numeric IDs, unique SKUs, Image URL column, semicolon formulas, and no TOTALS row.`
      ),
      confirmLabel: t('Sí, actualizar Google Sheets', 'Yes, update Sheet'),
      action: async () => {
        setBusy(true);
        setFeedback(null);
        try {
          const { inventoryCount, orderCount } = await initializeStoreSpreadsheet(
            accessToken,
            inventoryRows,
            orders,
            DEFAULT_STOCK_SPREADSHEET_ID,
            allProducts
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
              `¡Listo! Se actualizaron ${inventoryCount} producto(s) con fórmulas sin errores (;), IDs numéricos únicos, SKU único y columna Imagen (URL), más ${orderCount} pedido(s) sin fila TOTALES.`,
              `Done! Updated ${inventoryCount} product(s) with clean formulas, unique numeric IDs, unique SKUs, and Image URL column.`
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
    // Validate unique IDs, SKUs, and product names before saving
    const seenNames = new Set<string>();
    const seenIds = new Set<string>();
    const seenSkus = new Set<string>();
    for (const row of inventoryRows) {
      const cleanName = row.productName.trim().toLowerCase();
      if (!cleanName) {
        setFeedback({ type: 'error', text: t('Todos los productos deben tener un nombre.', 'Every product must have a name.') });
        return;
      }
      if (seenNames.has(cleanName)) {
        setFeedback({
          type: 'error',
          text: t(`Nombre de producto repetido: "${row.productName}". Cada producto debe ser único.`, `Duplicate product name: "${row.productName}".`),
        });
        return;
      }
      seenNames.add(cleanName);
      if (seenIds.has(row.productId)) {
        setFeedback({
          type: 'error',
          text: t(`ID Producto repetido: ${row.productId}. Cada ID debe ser único.`, `Duplicate product ID: ${row.productId}.`),
        });
        return;
      }
      seenIds.add(row.productId);
      const skuKey = (row.sku || '').trim().toUpperCase();
      if (skuKey && seenSkus.has(skuKey)) {
        setFeedback({
          type: 'error',
          text: t(`Código Único (SKU) repetido: ${skuKey}.`, `Duplicate SKU: ${skuKey}.`),
        });
        return;
      }
      if (skuKey) seenSkus.add(skuKey);
    }

    setPendingConfirm({
      title: t('Guardar en Google Sheets y sincronizar Tienda', 'Save to Google Sheets & sync Store'),
      description: t(
        `Se actualizará la pestaña "${INVENTORY_TAB_NAME}" con ${inventoryRows.length} producto(s), sus imágenes, IDs numéricos únicos, SKUs únicos, fórmulas corregidas con ";" y sin fila TOTALES. Los cambios se verán de inmediato en la Tienda.`,
        `This updates "${INVENTORY_TAB_NAME}" with ${inventoryRows.length} product(s), images, unique numeric IDs, SKUs, semicolon formulas, and no TOTALS row.`
      ),
      confirmLabel: t('Guardar y sincronizar', 'Save & sync'),
      action: async () => {
        setBusy(true);
        setFeedback(null);
        try {
          const normalizedRows = await writeInventoryToSheet(
            accessToken,
            inventoryRows,
            DEFAULT_STOCK_SPREADSHEET_ID,
            extraSheetHeaders
          );
          await syncInventoryToBackend(accessToken, normalizedRows);
          setInventoryRows(normalizedRows);
          setProtectedSalesCount(0);
          setFeedback({
            type: 'success',
            text: t(
              'Inventario guardado en Google Sheets (fórmulas sin errores con ";", sin TOTALES, IDs/SKUs únicos e imágenes) y publicado en la Tienda.',
              'Inventory saved to Google Sheets (clean formulas, no totals, unique IDs/SKUs, images) and published to the Store.'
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

  const handleCreateProductSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken) return;
    const cleanName = newName.trim();
    const parsedPrice = Math.round(Number(newPrice.replace(/\D/g, '')) || 0);
    const parsedStock = Math.max(0, Math.round(Number(newStock) || 0));
    if (cleanName.length < 2) {
      setFeedback({ type: 'error', text: t('Escribe el nombre del producto.', 'Enter a product name.') });
      return;
    }
    if (parsedPrice < 1500) {
      setFeedback({
        type: 'error',
        text: t('El precio mínimo del producto es $1.500 COP.', 'Minimum product price is $1,500 COP.'),
      });
      return;
    }

    setPendingConfirm({
      title: t(`Agregar "${cleanName}" a la Tienda y Sheets`, `Add "${cleanName}" to Store & Sheets`),
      description: t(
        `Se publicará "${cleanName}" por ${formatCOP(parsedPrice)} COP (stock inicial: ${parsedStock} und.) en el catálogo de la Tienda y se agregará automáticamente a la pestaña "${INVENTORY_TAB_NAME}" de Google Sheets con sus fórmulas.`,
        `This publishes "${cleanName}" at ${formatCOP(parsedPrice)} COP (initial stock: ${parsedStock}) in the Store catalog and writes it to the "${INVENTORY_TAB_NAME}" Google Sheet tab with formulas.`
      ),
      confirmLabel: t('Agregar y sincronizar', 'Add & sync'),
      action: async () => {
        setBusy(true);
        setFeedback(null);
        try {
          const res = await fetch(`${API_BASE}/api/store/admin/products`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${accessToken}`,
            },
            body: JSON.stringify({
              nameEs: cleanName,
              category: newCategory,
              subtitleEs: newSubtitle.trim(),
              variantsText: newVariants.trim() || 'Estándar',
              descriptionEs: newDescription.trim(),
              priceCOP: parsedPrice,
              stockInitial: parsedStock,
              productStatus: parsedStock <= 0 ? 'AGOTADO' : newStatus,
              imageUrl: normalizeProductImageUrl(newImageUrl),
              extraField: newExtraField.trim().slice(0, 240),
            }),
          });
          if (res.status === 401) {
            handleAuthExpired();
            return;
          }
          const data = await res.json().catch(() => ({}));
          if (!res.ok || !data?.inventoryItem) {
            throw new Error(data?.error || 'No se pudo crear el producto.');
          }

          const createdInv = data.inventoryItem as StoreInventoryItem;
          const baseRows: StoreInventoryItem[] =
            inventoryRows.length > 0
              ? inventoryRows
              : allProducts.map((p) => {
                  const numId = toSheetNumericId(p.id);
                  return {
                    productId: numId,
                    sku: `ELS-${numId}`,
                    categorySku: getCategorySkuCode(p.categoryLabelEs),
                    extraField: '',
                    productName: p.nameEs,
                    category: p.categoryLabelEs,
                    variantLabel: p.variants.map((v) => v.labelEs).join(' / '),
                    description: p.descriptionEs || '',
                    imageUrl: normalizeProductImageUrl(p.image),
                    stockInitial: 20,
                    stockSold: 0,
                    stockAvailable: 20,
                    unitPriceCOP: p.priceCOP,
                    productStatus: 'PRODUCTO_DISPONIBLE' as StoreStockStatus,
                  };
                });
          const updatedRows = [...baseRows, createdInv];

          let writtenRows: StoreInventoryItem[];
          if (needsInit) {
            await initializeStoreSpreadsheet(
              accessToken,
              updatedRows,
              orders,
              DEFAULT_STOCK_SPREADSHEET_ID,
              [...allProducts]
            );
            writtenRows = await writeInventoryToSheet(
              accessToken,
              updatedRows,
              DEFAULT_STOCK_SPREADSHEET_ID,
              extraSheetHeaders
            );
            setNeedsInit(false);
          } else {
            writtenRows = await writeInventoryToSheet(
              accessToken,
              updatedRows,
              DEFAULT_STOCK_SPREADSHEET_ID,
              extraSheetHeaders
            );
          }

          await syncInventoryToBackend(accessToken, writtenRows);
          setInventoryRows(writtenRows);

          // Reset form
          setNewName('');
          setNewSubtitle('');
          setNewVariants('Estándar');
          setNewDescription('');
          setNewPrice('');
          setNewStock('20');
          setNewImageUrl('');
          setNewExtraField('');
          setActiveTab('inventory');
          setFeedback({
            type: 'success',
            text: t(
              `Producto "${cleanName}" agregado a la Tienda y escrito en Google Sheets con fórmulas automáticas.`,
              `Product "${cleanName}" added to Store and written to Google Sheets with formulas.`
            ),
          });
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Error agregando producto.';
          if (msg === 'GOOGLE_AUTH_EXPIRED') handleAuthExpired();
          else setFeedback({ type: 'error', text: msg });
        } finally {
          setBusy(false);
        }
      },
    });
  };

  const requestDeleteCustomProduct = (row: StoreInventoryItem) => {
    if (!accessToken) return;
    setPendingConfirm({
      title: t(`Eliminar "${row.productName}"`, `Delete "${row.productName}"`),
      description: t(
        `Se eliminará "${row.productName}" del catálogo de la Tienda y de la pestaña "${INVENTORY_TAB_NAME}" de Google Sheets.`,
        `This removes "${row.productName}" from the Store catalog and the "${INVENTORY_TAB_NAME}" Google Sheet tab.`
      ),
      confirmLabel: t('Sí, eliminar', 'Yes, delete'),
      action: async () => {
        setBusy(true);
        setFeedback(null);
        try {
          const res = await fetch(
            `${API_BASE}/api/store/admin/products/${encodeURIComponent(row.productId)}`,
            {
              method: 'DELETE',
              headers: { Authorization: `Bearer ${accessToken}` },
            }
          );
          if (res.status === 401) {
            handleAuthExpired();
            return;
          }
          if (!res.ok) {
            const data = await res.json().catch(() => ({}));
            throw new Error(data?.error || 'No se pudo eliminar el producto.');
          }
          const nextRows = inventoryRows.filter((r) => r.productId !== row.productId);
          setInventoryRows(nextRows);
          if (!needsInit) {
            await writeInventoryToSheet(
              accessToken,
              nextRows,
              DEFAULT_STOCK_SPREADSHEET_ID,
              extraSheetHeaders
            );
          }
          await onInventorySynced();
          setFeedback({
            type: 'success',
            text: t(`Producto "${row.productName}" eliminado de la Tienda y de Sheets.`, `Product removed from Store and Sheets.`),
          });
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Error eliminando producto.';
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
      aria-label={t('Administración de Tienda, Stock y Envíos (Google Sheets)', 'Store, Stock & Shipping Admin (Google Sheets)')}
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
                {t('Administrar Tienda · Google Sheets', 'Manage Store · Google Sheets')}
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
                <span>{t('Abrir Google Sheets', 'Open Google Sheets')}</span>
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
            <div className="max-w-2xl mx-auto py-4 sm:py-6 text-center space-y-4">
              <div className="w-12 h-12 rounded-2xl bg-[#f0f6fd] text-[#306692] flex items-center justify-center mx-auto border border-[#306692]/15">
                <ShieldCheck className="w-6 h-6" />
              </div>
              <div className="space-y-1.5">
                <h3 className="text-lg sm:text-xl font-bold font-display text-slate-900">
                  {t('Conecta tu cuenta de Google para llenar y administrar la hoja', 'Connect your Google account to populate & manage the sheet')}
                </h3>
                <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                  {t(
                    'Por seguridad, tu hoja "Stock actualizado En el Lugar Santísimo" solo se llena cuando inicias sesión con tu cuenta administradora de Google. Desde aquí podrás cargar automáticamente los productos y fórmulas, agregar nuevos productos a la Tienda y gestionar guías de Interrapidísimo.',
                    'For security, your "Stock actualizado En el Lugar Santísimo" sheet is only populated after you sign in with Google. From here you can initialize products and formulas, add new Store products, and manage Interrapidísimo tracking.'
                  )}
                </p>
              </div>

              {feedback && (
                <div
                  className={`p-3.5 rounded-xl border text-xs flex flex-col gap-2.5 text-left ${
                    popupBlocked || unauthorizedDomain
                      ? 'bg-amber-50 border-amber-200 text-amber-950'
                      : 'bg-rose-50 border-rose-200 text-rose-800'
                  }`}
                >
                  <div className="flex items-start gap-2">
                    <AlertCircle
                      className={`w-4 h-4 shrink-0 mt-0.5 ${
                        popupBlocked || unauthorizedDomain ? 'text-amber-600' : 'text-rose-600'
                      }`}
                    />
                    <span className="leading-relaxed">{feedback.text}</span>
                  </div>
                  {popupBlocked && (
                    <div className="pl-6 space-y-2 text-[11px] text-amber-900">
                      <ul className="list-disc pl-4 space-y-1">
                        <li>
                          {t(
                            'Opción 1: Haz clic en el ícono de ventana bloqueada en la barra de direcciones del navegador y elige "Permitir siempre ventanas emergentes".',
                            'Option 1: Click the blocked pop-up icon in your browser address bar and select "Always allow pop-ups".'
                          )}
                        </li>
                        <li>
                          {t(
                            'Opción 2: Si estás en la vista previa integrada, abre la tienda en una pestaña nueva y vuelve a pulsar "Sign in with Google".',
                            'Option 2: If viewing inside an embedded preview, open the store in a new tab and click "Sign in with Google" again.'
                          )}
                        </li>
                      </ul>
                    </div>
                  )}
                  {unauthorizedDomain && (
                    <div className="pl-6 space-y-1.5 text-[11px] text-amber-900">
                      <ol className="list-decimal pl-4 space-y-1">
                        <li>
                          {t(
                            'Crea un ID de cliente OAuth web en Google Cloud Console (gratis) con la API de Google Sheets habilitada.',
                            'Create a free Web OAuth Client ID in Google Cloud Console with the Google Sheets API enabled.'
                          )}
                        </li>
                        <li>
                          {t(
                            `En "Orígenes autorizados de JavaScript" agrega: ${typeof window !== 'undefined' ? window.location.origin : 'https://nuevapagweb.enellugarsantisimo.com'}`,
                            `Under "Authorized JavaScript origins" add: ${typeof window !== 'undefined' ? window.location.origin : 'https://nuevapagweb.enellugarsantisimo.com'}`
                          )}
                        </li>
                        <li>
                          {t(
                            'Copia el ID (*.apps.googleusercontent.com) en la variable GOOGLE_OAUTH_CLIENT_ID en Hostinger y reinicia la app.',
                            'Paste the Client ID (*.apps.googleusercontent.com) into GOOGLE_OAUTH_CLIENT_ID in Hostinger and restart.'
                          )}
                        </li>
                      </ol>
                      <button
                        type="button"
                        onClick={() => void handleRetryConfig()}
                        className="mt-1 inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#306692] hover:underline cursor-pointer"
                      >
                        <RefreshCw className="w-3 h-3" />
                        <span>{t('Volver a verificar configuración', 'Re-check configuration')}</span>
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Official-style Sign in with Google button */}
              <div className="flex flex-col items-center gap-3 pt-1">
                <div className="flex flex-wrap items-center justify-center gap-2.5">
                  <button
                    type="button"
                    onClick={handleSignIn}
                    disabled={signingIn || !authConfigReady}
                    className="inline-flex items-center justify-center gap-3 h-11 px-6 rounded-md bg-white hover:bg-[#f8f9fa] border border-[#747775] text-[#1f1f1f] text-sm font-medium shadow-xs transition-colors cursor-pointer disabled:opacity-60"
                  >
                    {signingIn || !authConfigReady ? (
                      <Loader2 className="w-4 h-4 animate-spin text-[#306692]" />
                    ) : (
                      <GoogleGIcon />
                    )}
                    <span>
                      {!authConfigReady
                        ? t('Preparando acceso...', 'Preparing sign-in...')
                        : signingIn
                        ? t('Conectando con Google...', 'Connecting with Google...')
                        : 'Sign in with Google'}
                    </span>
                  </button>

                  {(popupBlocked || isInIframe) && currentPageUrl && (
                    <a
                      href={currentPageUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center justify-center gap-2 h-11 px-4 rounded-md bg-[#306692] hover:bg-[#245075] text-white text-xs sm:text-sm font-semibold transition-colors"
                    >
                      <span>{t('Abrir en pestaña nueva', 'Open in new tab')}</span>
                      <ExternalLink className="w-4 h-4" />
                    </a>
                  )}
                </div>
                <p className="text-[11px] text-slate-500 max-w-md leading-relaxed">
                  {t(
                    'Paso 1: Inicia sesión con Google · Paso 2: Pulsa "Cargar productos y fórmulas en Google Sheets" para ver las columnas y precios al instante.',
                    'Step 1: Sign in with Google · Step 2: Click "Load products & formulas into Google Sheets" to populate columns and prices immediately.'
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
                  <button
                    type="button"
                    onClick={() => void handleForgetDevice()}
                    title={t('Ocultar el botón Administrar stock en este navegador', 'Hide Manage stock button on this browser')}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-transparent border border-transparent text-[11px] font-medium text-slate-500 hover:text-rose-700 hover:bg-rose-50 cursor-pointer"
                  >
                    <span>{t('Ocultar en este equipo', 'Hide on this device')}</span>
                  </button>
                </div>
              </div>

              {/* Tabs */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
                <div className="flex flex-wrap items-center gap-2">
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
                    onClick={() => setActiveTab('add-product')}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                      activeTab === 'add-product'
                        ? 'bg-[#306692] text-white'
                        : 'bg-white border border-slate-200 text-slate-700 hover:bg-[#f0f6fd]'
                    }`}
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{t('Agregar producto', 'Add product')}</span>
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
                      {t('Pedidos y Guías', 'Orders & Tracking')} ({orders.length})
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('autosync')}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                      activeTab === 'autosync'
                        ? 'bg-[#306692] text-white'
                        : 'bg-white border border-slate-200 text-slate-700 hover:bg-[#f0f6fd]'
                    }`}
                  >
                    <Zap className="w-3.5 h-3.5" />
                    <span>{t('Auto-sync en vivo', 'Live Auto-sync')}</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={requestInitializeSheet}
                  disabled={busy}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#f0f6fd] border border-[#306692]/25 text-xs font-semibold text-[#306692] hover:bg-[#e1edf9] cursor-pointer disabled:opacity-60"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{t('Cargar catálogo a Sheets', 'Sync catalog to Sheets')}</span>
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
                    <div className="rounded-xl border-2 border-dashed border-[#306692]/35 bg-[#f0f6fd]/60 p-6 sm:p-8 text-center space-y-4">
                      <FileSpreadsheet className="w-9 h-9 text-[#306692] mx-auto" />
                      <div className="space-y-1.5">
                        <p className="text-base font-bold text-slate-900">
                          {needsInit
                            ? t('Tu hoja de Google Sheets aún no tiene columnas ni productos', 'Your Google Sheet does not have columns or products yet')
                            : t('No hay productos cargados todavía.', 'No inventory rows loaded yet.')}
                        </p>
                        <p className="text-xs text-slate-600 max-w-xl mx-auto leading-relaxed">
                          {t(
                            `Al pulsar el botón abajo se crearán automáticamente las pestañas "${INVENTORY_TAB_NAME}" y "${ORDERS_TAB_NAME}" con tus ${allProducts.length} productos de la Tienda, sus valores en COP y fórmulas automáticas:`,
                            `Click below to automatically create "${INVENTORY_TAB_NAME}" and "${ORDERS_TAB_NAME}" with your ${allProducts.length} Store products, COP prices, and live formulas:`
                          )}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center justify-center gap-1.5 max-w-2xl mx-auto">
                        {SHEET_COLUMNS_PREVIEW.map((col) => (
                          <span
                            key={col}
                            className="px-2.5 py-1 rounded-md bg-white border border-[#306692]/20 text-[11px] font-medium text-slate-700"
                          >
                            {col}
                          </span>
                        ))}
                      </div>

                      <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                        <button
                          type="button"
                          onClick={requestInitializeSheet}
                          disabled={busy}
                          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#306692] hover:bg-[#245075] text-white text-xs sm:text-sm font-bold cursor-pointer disabled:opacity-60"
                        >
                          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                          <span>
                            {t('Cargar productos y fórmulas en Google Sheets', 'Load products & formulas into Google Sheets')}
                          </span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      {focusPhotoProductId && focusedRow && (
                        <div className="p-3.5 rounded-xl bg-[#f0f6fd] border border-[#306692]/30 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs text-[#245075]">
                          <div className="flex items-start gap-2">
                            <Camera className="w-4 h-4 shrink-0 mt-0.5 text-[#306692]" />
                            <span>
                              {t(
                                `Sube la foto para "${focusedRow.productName}" (ID ${focusedRow.productId}) usando el botón «Subir foto» en la fila resaltada abajo.`,
                                `Upload the photo for "${focusedRow.productName}" (ID ${focusedRow.productId}) using the «Upload photo» button in the highlighted row below.`
                              )}
                            </span>
                          </div>
                          {onClearFocusPhoto && (
                            <button
                              type="button"
                              onClick={onClearFocusPhoto}
                              className="text-[11px] font-semibold text-[#306692] hover:underline shrink-0 self-end sm:self-center cursor-pointer"
                            >
                              {t('Entendido', 'Dismiss')}
                            </button>
                          )}
                        </div>
                      )}
                      {protectedSalesCount > 0 && (
                        <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-amber-950">
                          <div className="flex items-start gap-2">
                            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
                            <span>
                              {t(
                                `Hay ventas reales nuevas en la página web (${protectedSalesCount} producto(s)). Se conservaron automáticamente para que no se pierdan.`,
                                `New real web sales detected for ${protectedSalesCount} product(s). Preserved automatically.`
                              )}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={requestSaveInventory}
                            disabled={busy}
                            className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold shrink-0 cursor-pointer disabled:opacity-60"
                          >
                            <Upload className="w-3.5 h-3.5" />
                            <span>{t('Actualizar ventas en Sheets', 'Push sales to Sheets')}</span>
                          </button>
                        </div>
                      )}
                      <div className="overflow-x-auto rounded-xl border border-slate-200">
                        <table className="w-full text-xs text-left">
                          <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
                            <tr>
                              <th className="px-3.5 py-3">{t('Producto y Descripción', 'Product & Description')}</th>
                              <th className="px-3 py-3 text-right">{t('Precio (COP)', 'Price (COP)')}</th>
                              <th className="px-3 py-3 text-right">{t('Stock Inicial', 'Initial')}</th>
                              <th className="px-3 py-3 text-right">{t('Vendidos', 'Sold')}</th>
                              <th className="px-3 py-3 text-right">{t('Disponible', 'Available')}</th>
                              <th className="px-3 py-3">{t('Estado', 'Status')}</th>
                              <th className="px-3 py-3 text-right">{t('Valor Stock', 'Stock Value')}</th>
                              <th className="px-3 py-3 text-right">{t('Ingresos Est.', 'Est. Revenue')}</th>
                              <th className="px-3 py-3" />
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {inventoryRows.map((row) => {
                              const avail = Math.max(0, row.stockInitial - row.stockSold);
                              const stockVal = avail * row.unitPriceCOP;
                              const revVal = row.stockSold * row.unitPriceCOP;
                              const isBaseProduct = Boolean(
                                BASE_PRODUCT_NUMERIC_IDS[row.productId] ||
                                  NUMERIC_TO_BASE_PRODUCT_ID[row.productId]
                              );
                              const isCustom = !isBaseProduct || customIdSet.has(row.productId);
                              const normalizedThumb = normalizeProductImageUrl(row.imageUrl);
                              const thumbKey = `${row.productId}::${normalizedThumb}`;
                              const isFocusedRow = focusedRow?.productId === row.productId;
                              const isUploadingThisRow = uploadingProductId === row.productId;
                              return (
                                <tr
                                  key={row.productId}
                                  id={`inv-row-${row.productId}`}
                                  className={`align-top transition-colors ${
                                    isFocusedRow
                                      ? 'bg-[#f0f6fd]/80 ring-2 ring-inset ring-[#306692]'
                                      : 'hover:bg-slate-50/70'
                                  }`}
                                >
                                  <td className="px-3.5 py-2.5 min-w-[290px] space-y-1.5">
                                    <div className="flex items-start gap-2.5">
                                      <div className="w-12 h-12 rounded-lg border border-slate-200 bg-slate-50 flex items-center justify-center overflow-hidden shrink-0">
                                        {normalizedThumb &&
                                        !isGooglePhotosShareUrl(normalizedThumb) &&
                                        !thumbFailed[thumbKey] ? (
                                          <img
                                            src={normalizedThumb}
                                            alt={row.productName}
                                            referrerPolicy="no-referrer"
                                            onError={() =>
                                              setThumbFailed((prev) => ({ ...prev, [thumbKey]: true }))
                                            }
                                            className="w-full h-full object-cover"
                                          />
                                        ) : (
                                          <ImageIcon className="w-4 h-4 text-slate-400" />
                                        )}
                                      </div>
                                      <div className="flex-1 min-w-0 space-y-1">
                                        <input
                                          type="text"
                                          value={row.productName}
                                          onChange={(e) =>
                                            updateRowField(row.productId, 'productName', e.target.value)
                                          }
                                          aria-label={t('Nombre del producto', 'Product name')}
                                          className="w-full px-2 py-1 text-xs font-semibold text-slate-900 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#306692]"
                                        />
                                        <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                                          <span className="px-1.5 py-0.5 rounded bg-[#f0f6fd] text-[#245075] font-mono font-semibold border border-[#306692]/20">
                                            ID: {row.productId}
                                          </span>
                                          <input
                                            type="text"
                                            value={row.sku || `ELS-${row.productId}`}
                                            onChange={(e) =>
                                              updateRowField(row.productId, 'sku', e.target.value)
                                            }
                                            aria-label={t('Código único SKU por producto', 'Unique Product SKU')}
                                            title={t('SKU Producto (Columna O)', 'Product SKU (Column O)')}
                                            className="w-24 px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-mono font-medium border border-slate-200 focus:outline-none focus:ring-1 focus:ring-[#306692]"
                                          />
                                          <span
                                            title={t('SKU Categoría automático (Columna Q)', 'Automatic Category SKU (Column Q)')}
                                            className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-800 font-mono font-semibold border border-emerald-200"
                                          >
                                            {row.categorySku || getCategorySkuCode(row.category)}
                                          </span>
                                          <select
                                            value={normalizeCategoryLabel(row.category)}
                                            onChange={(e) =>
                                              updateRowField(row.productId, 'category', e.target.value)
                                            }
                                            aria-label={t('Categoría', 'Category')}
                                            className="px-1.5 py-0.5 rounded bg-white text-slate-700 font-medium border border-slate-200 focus:outline-none focus:ring-1 focus:ring-[#306692] cursor-pointer"
                                          >
                                            {CATEGORY_DROPDOWN_OPTIONS.map((cat) => (
                                              <option key={cat} value={cat}>
                                                {cat}
                                              </option>
                                            ))}
                                          </select>
                                        </div>
                                      </div>
                                    </div>
                                    <textarea
                                      rows={2}
                                      value={row.description || ''}
                                      onChange={(e) =>
                                        updateRowField(row.productId, 'description', e.target.value)
                                      }
                                      placeholder={t('Descripción visible en la Tienda y Sheets...', 'Description shown in Store and Sheets...')}
                                      aria-label={t('Descripción del producto', 'Product description')}
                                      className="w-full px-2 py-1 text-[11px] text-slate-600 border border-slate-200 rounded-lg resize-none focus:outline-none focus:ring-2 focus:ring-[#306692]"
                                    />
                                    <input
                                      type="text"
                                      value={row.extraField || ''}
                                      onChange={(e) =>
                                        updateRowField(row.productId, 'extraField', e.target.value)
                                      }
                                      maxLength={240}
                                      placeholder={t('Campo extra (Col. R: ej. Edición limitada, Material, Autor...)', 'Custom field (Col. R: e.g. Limited edition, Material, Author...)')}
                                      aria-label={t('Campo extra del producto', 'Product custom field')}
                                      className="w-full px-2 py-1 text-[11px] text-slate-700 bg-slate-50/70 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#306692]"
                                    />
                                    {extraSheetHeaders.length > 0 && (
                                      <div className="grid grid-cols-1 gap-1 pt-0.5">
                                        {extraSheetHeaders.map((header) => (
                                          <div key={header} className="flex items-center gap-1.5">
                                            <span className="text-[10px] font-semibold text-slate-500 shrink-0 max-w-[96px] truncate" title={header}>
                                              {header}:
                                            </span>
                                            <input
                                              type="text"
                                              value={row.customFields?.[header] || ''}
                                              onChange={(e) =>
                                                updateCustomField(row.productId, header, e.target.value)
                                              }
                                              maxLength={300}
                                              aria-label={header}
                                              className="flex-1 min-w-0 px-2 py-0.5 text-[10px] text-slate-700 bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-1 focus:ring-[#306692]"
                                            />
                                          </div>
                                        ))}
                                      </div>
                                    )}
                                    <div className="flex items-center gap-1.5">
                                      <input
                                        type="text"
                                        value={row.imageUrl || ''}
                                        onChange={(e) =>
                                          updateRowField(row.productId, 'imageUrl', e.target.value)
                                        }
                                        placeholder={t('Link de imagen (HTTPS o Google Drive)', 'Image link (HTTPS or Google Drive)')}
                                        aria-label={t('URL de imagen', 'Image URL')}
                                        className="flex-1 min-w-0 px-2 py-1 text-[11px] text-slate-700 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#306692]"
                                      />
                                      <label
                                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                                          isFocusedRow
                                            ? 'bg-[#306692] hover:bg-[#245075] text-white shadow-xs'
                                            : 'bg-[#f0f6fd] hover:bg-[#dcebfb] text-[#245075] border border-[#306692]/25'
                                        } ${isUploadingThisRow ? 'opacity-60 pointer-events-none' : ''}`}
                                      >
                                        {isUploadingThisRow ? (
                                          <Loader2 className="w-3 h-3 animate-spin" />
                                        ) : (
                                          <Camera className="w-3 h-3" />
                                        )}
                                        <span>
                                          {isUploadingThisRow
                                            ? t('Subiendo...', 'Uploading...')
                                            : t('Subir foto', 'Upload photo')}
                                        </span>
                                        <input
                                          type="file"
                                          accept="image/jpeg,image/png,image/webp,image/gif"
                                          className="hidden"
                                          disabled={isUploadingThisRow}
                                          onChange={(e) => {
                                            const file = e.target.files?.[0];
                                            e.target.value = '';
                                            if (file) void handleUploadImageForRow(row, file);
                                          }}
                                        />
                                      </label>
                                    </div>
                                    {isGooglePhotosShareUrl(row.imageUrl) && (
                                      <div className="flex items-center justify-between gap-2 text-[10px] text-[#245075] bg-[#f0f6fd] border border-[#306692]/25 rounded-md px-2 py-1">
                                        <span className="leading-snug">
                                          {t(
                                            'Enlace de Google Fotos detectado.',
                                            'Google Photos share link detected.'
                                          )}
                                        </span>
                                        <button
                                          type="button"
                                          disabled={isUploadingThisRow}
                                          onClick={() => void handleImportGooglePhotosLinkForRow(row)}
                                          className="px-2 py-0.5 rounded bg-[#306692] hover:bg-[#245075] text-white font-semibold whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
                                        >
                                          {isUploadingThisRow
                                            ? t('Importando...', 'Importing...')
                                            : t('Importar foto', 'Import photo')}
                                        </button>
                                      </div>
                                    )}
                                    {isGooglePhotosAlbumOrPageUrl(row.imageUrl) && (
                                      <p className="text-[10px] text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-2 py-1 leading-snug">
                                        {t(
                                          'Ese link es un álbum completo de Google Fotos. Comparte UNA sola foto (copia el link https://photos.app.goo.gl/...) o usa «Subir foto».',
                                          'That link is a full Google Photos album. Share a SINGLE photo (https://photos.app.goo.gl/...) or click «Upload photo».'
                                        )}
                                      </p>
                                    )}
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
                                  <td className="px-2 py-3 text-right">
                                    {isCustom && !isBaseProduct && (
                                      <button
                                        type="button"
                                        onClick={() => requestDeleteCustomProduct(row)}
                                        aria-label={t('Eliminar producto', 'Delete product')}
                                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    )}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <p className="text-[11px] text-slate-500">
                          {t(
                            'Sin límite de filas ni columnas: cualquier columna nueva desde la S en adelante se lee y muestra automáticamente en la Tienda.',
                            'Unlimited rows & columns: any new column from S onward is synced and displayed automatically on the Store.'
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

              {/* ADD PRODUCT TAB */}
              {activeTab === 'add-product' && (
                <form onSubmit={handleCreateProductSubmit} className="space-y-4">
                  <div className="space-y-1">
                    <h3 className="text-base font-bold font-display text-slate-900">
                      {t('Agregar nuevo producto a la Tienda', 'Add new product to the Store')}
                    </h3>
                    <p className="text-xs text-slate-600">
                      {t(
                        'Al guardar, el producto se publica inmediatamente en la Tienda y se registra automáticamente en la pestaña "Inventario" de Google Sheets con sus fórmulas.',
                        'When saved, the product is published immediately to the Store and added to the "Inventario" tab in Google Sheets with live formulas.'
                      )}
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                    <div className="sm:col-span-2 lg:col-span-2">
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        {t('Nombre del producto', 'Product name')} *
                      </label>
                      <input
                        type="text"
                        required
                        value={newName}
                        onChange={(e) => setNewName(e.target.value)}
                        placeholder={t('Ej. Termo Salvavidas 500ml', 'E.g. Salvavidas Bottle 500ml')}
                        className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#306692]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        {t('Categoría', 'Category')} *
                      </label>
                      <select
                        value={newCategory}
                        onChange={(e) =>
                          setNewCategory(e.target.value as 'libros' | 'hogar' | 'vestuario' | 'papeleria')
                        }
                        className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-[#306692]"
                      >
                        {CATEGORY_OPTIONS.map((c) => (
                          <option key={c.value} value={c.value}>
                            {c.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        {t('Precio unitario (COP)', 'Unit price (COP)')} *
                      </label>
                      <input
                        type="text"
                        inputMode="numeric"
                        required
                        value={newPrice}
                        onChange={(e) => setNewPrice(e.target.value.replace(/\D/g, ''))}
                        placeholder="35000"
                        className="w-full px-3.5 py-2 text-sm tabular-nums border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#306692]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        {t('Stock inicial', 'Initial stock')} *
                      </label>
                      <input
                        type="number"
                        min={0}
                        required
                        value={newStock}
                        onChange={(e) => setNewStock(e.target.value)}
                        className="w-full px-3.5 py-2 text-sm tabular-nums border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#306692]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        {t('Estado inicial', 'Initial status')}
                      </label>
                      <select
                        value={newStatus}
                        onChange={(e) => setNewStatus(e.target.value as StoreStockStatus)}
                        className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-[#306692]"
                      >
                        {STOCK_STATUS_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        {t('Subtítulo corto', 'Short subtitle')}
                      </label>
                      <input
                        type="text"
                        value={newSubtitle}
                        onChange={(e) => setNewSubtitle(e.target.value)}
                        placeholder={t('Ej. Acero inoxidable', 'E.g. Stainless steel')}
                        className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#306692]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        {t('Variantes (separadas por /)', 'Variants (separated by /)')}
                      </label>
                      <input
                        type="text"
                        value={newVariants}
                        onChange={(e) => setNewVariants(e.target.value)}
                        placeholder="Azul / Blanco / Negro"
                        className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#306692]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        {t('Imagen del producto (subir foto o URL)', 'Product image (upload or URL)')}
                      </label>
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={newImageUrl}
                          onChange={(e) => setNewImageUrl(e.target.value)}
                          placeholder="https://... o sube una foto"
                          className="flex-1 min-w-0 px-3 py-2 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#306692]"
                        />
                        <label
                          className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer bg-[#f0f6fd] hover:bg-[#dcebfb] text-[#245075] border border-[#306692]/25 ${
                            uploadingNewImage ? 'opacity-60 pointer-events-none' : ''
                          }`}
                        >
                          {uploadingNewImage ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Camera className="w-3.5 h-3.5" />
                          )}
                          <span>{uploadingNewImage ? t('Subiendo...', 'Uploading...') : t('Subir foto', 'Upload photo')}</span>
                          <input
                            type="file"
                            accept="image/jpeg,image/png,image/webp,image/gif"
                            className="hidden"
                            disabled={uploadingNewImage}
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              e.target.value = '';
                              if (file) void handleUploadNewProductImage(file);
                            }}
                          />
                        </label>
                        {normalizeProductImageUrl(newImageUrl) && !isGooglePhotosShareUrl(newImageUrl) && (
                          <img
                            src={normalizeProductImageUrl(newImageUrl)}
                            alt={newName || 'Vista previa'}
                            referrerPolicy="no-referrer"
                            className="w-10 h-10 rounded-lg border border-slate-200 object-cover shrink-0 bg-slate-50"
                          />
                        )}
                      </div>
                      {isGooglePhotosShareUrl(newImageUrl) && (
                        <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] text-[#245075] bg-[#f0f6fd] border border-[#306692]/25 rounded-lg px-2.5 py-1.5">
                          <span>
                            {t(
                              'Enlace de Google Fotos detectado: se importará de forma permanente.',
                              'Google Photos share link detected: will import permanently.'
                            )}
                          </span>
                          <button
                            type="button"
                            disabled={uploadingNewImage}
                            onClick={() => void handleImportGooglePhotosLinkForNew()}
                            className="px-2.5 py-1 rounded-md bg-[#306692] hover:bg-[#245075] text-white font-semibold whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
                          >
                            {uploadingNewImage ? t('Importando...', 'Importing...') : t('Importar foto', 'Import photo')}
                          </button>
                        </div>
                      )}
                      {isGooglePhotosAlbumOrPageUrl(newImageUrl) && (
                        <p className="mt-1.5 text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5 leading-snug">
                          {t(
                            'Ese link es un álbum completo de Google Fotos. Comparte UNA sola foto (https://photos.app.goo.gl/...) o pulsa «Subir foto».',
                            'That link is a full Google Photos album. Share a SINGLE photo (https://photos.app.goo.gl/...) or click «Upload photo».'
                          )}
                        </p>
                      )}
                    </div>
                    <div className="sm:col-span-2 lg:col-span-3">
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        {t('Campo extra (Columna R en Sheets · opcional)', 'Custom field (Column R in Sheets · optional)')}
                      </label>
                      <input
                        type="text"
                        maxLength={240}
                        value={newExtraField}
                        onChange={(e) => setNewExtraField(e.target.value)}
                        placeholder={t(
                          'Ej. Edición limitada, 100% algodón, Autor: ..., Envío gratis',
                          'E.g. Limited edition, 100% cotton, Author: ..., Free shipping'
                        )}
                        className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#306692]"
                      />
                    </div>
                    <div className="sm:col-span-2 lg:col-span-3">
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        {t('Descripción', 'Description')}
                      </label>
                      <textarea
                        rows={3}
                        value={newDescription}
                        onChange={(e) => setNewDescription(e.target.value)}
                        placeholder={t(
                          'Describe brevemente el producto para quienes visitan la Tienda.',
                          'Briefly describe this product for shoppers.'
                        )}
                        className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#306692]"
                      />
                    </div>
                  </div>

                  <div className="flex justify-end pt-2 border-t border-slate-100">
                    <button
                      type="submit"
                      disabled={busy}
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#306692] hover:bg-[#245075] disabled:opacity-60 text-white text-xs sm:text-sm font-bold cursor-pointer"
                    >
                      {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                      <span>{t('Agregar a la Tienda y Google Sheets', 'Add to Store & Google Sheets')}</span>
                    </button>
                  </div>
                </form>
              )}

              {/* AUTO-SYNC LIVE (PRIVATE APPS SCRIPT WEBHOOK) */}
              {activeTab === 'autosync' && (
                <div className="space-y-4">
                  <div className="rounded-xl border border-slate-200 bg-[#f8fafc] p-4 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-sm sm:text-base font-bold font-display text-slate-900">
                        {t('Sincronización automática instantánea (Google Sheets privado)', 'Instant private Google Sheets auto-sync')}
                      </h3>
                      <span
                        className={`px-2.5 py-1 rounded-full text-[11px] font-semibold ${
                          webhookStatus.configured
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-amber-100 text-amber-900'
                        }`}
                      >
                        {webhookStatus.configured
                          ? t('Clave lista en Hostinger', 'Key configured on Hostinger')
                          : t('Falta SHEETS_WEBHOOK_SECRET en Hostinger', 'Needs SHEETS_WEBHOOK_SECRET on Hostinger')}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      {t(
                        'Tu hoja sigue siendo 100% privada (protege los datos de clientes en Pedidos_Envios). Con este script gratuito de Google Sheets, cada vez que agregues o edites un producto (como Chaqueta), Google Sheets completa solo las fórmulas con ";" y publica el cambio en tu página web en 2 segundos.',
                        'Your sheet stays 100% private (protecting customer info in Pedidos_Envios). With this free Google Apps Script, every new/edited row fills its formulas automatically and pushes directly to the live Store in ~2 seconds.'
                      )}
                    </p>
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
                    <p className="text-xs font-bold text-slate-900">
                      {t('Paso 1: Genera una clave secreta y agrégala en Hostinger como SHEETS_WEBHOOK_SECRET', 'Step 1: Generate a secret key and add it in Hostinger as SHEETS_WEBHOOK_SECRET')}
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          const bytes = new Uint8Array(24);
                          window.crypto.getRandomValues(bytes);
                          const hex = Array.from(bytes)
                            .map((b) => b.toString(16).padStart(2, '0'))
                            .join('');
                          setGeneratedKey(hex);
                          setCopiedKey(false);
                        }}
                        className="px-3.5 py-2 rounded-lg bg-[#306692] hover:bg-[#245075] text-white text-xs font-semibold cursor-pointer"
                      >
                        {t('Generar clave segura', 'Generate secure key')}
                      </button>
                      {generatedKey && (
                        <>
                          <code className="px-2.5 py-1.5 rounded-lg bg-slate-100 border border-slate-200 text-[11px] font-mono text-slate-800 break-all">
                            {generatedKey}
                          </code>
                          <button
                            type="button"
                            onClick={() => {
                              void navigator.clipboard.writeText(generatedKey);
                              setCopiedKey(true);
                              window.setTimeout(() => setCopiedKey(false), 2000);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                          >
                            {copiedKey ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                            <span>{copiedKey ? t('Copiada', 'Copied') : t('Copiar clave', 'Copy key')}</span>
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-bold text-slate-900">
                        {t('Paso 2: En Google Sheets ve a Extensiones → Apps Script y pega este código', 'Step 2: In Google Sheets go to Extensions → Apps Script and paste this code')}
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          const code = buildAppsScriptAutoSyncCode(webhookStatus.webhookUrl, INVENTORY_TAB_NAME);
                          void navigator.clipboard.writeText(code);
                          setCopiedScript(true);
                          window.setTimeout(() => setCopiedScript(false), 2200);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#f0f6fd] border border-[#306692]/25 text-xs font-semibold text-[#306692] hover:bg-[#e1edf9] cursor-pointer"
                      >
                        {copiedScript ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                        <span>{copiedScript ? t('Código copiado', 'Code copied') : t('Copiar código Apps Script', 'Copy Apps Script code')}</span>
                      </button>
                    </div>
                    <pre className="p-3 rounded-lg bg-slate-950 text-slate-100 text-[11px] font-mono overflow-x-auto max-h-60 leading-relaxed">
                      {buildAppsScriptAutoSyncCode(webhookStatus.webhookUrl, INVENTORY_TAB_NAME)}
                    </pre>
                    <ol className="list-decimal pl-5 space-y-1 text-xs text-slate-600">
                      <li>{t('Reemplaza PEGA_AQUI_TU_SHEETS_WEBHOOK_SECRET por la misma clave que guardaste en Hostinger.', 'Replace PEGA_AQUI_TU_SHEETS_WEBHOOK_SECRET with the same key saved in Hostinger.')}</li>
                      <li>{t('Pulsa Guardar y ejecuta una vez la función "sincronizarTodoAhora" (autoriza permisos cuando Google te lo pida).', 'Save and run "sincronizarTodoAhora" once (grant permissions when prompted).')}</li>
                      <li>{t('En el menú izquierdo (reloj Activadores), añade un activador: función "alEditarInventario", evento "Al editar".', 'In Triggers (clock icon), add trigger: function "alEditarInventario", event "On edit".')}</li>
                      <li>{t('Añade un segundo activador: función "alCambiarInventario", evento "Al modificar" (así al insertar o eliminar filas/columnas también se actualiza sola la Tienda). ¡Listo!', 'Add a second trigger: function "alCambiarInventario", event "On change" (so inserting or deleting rows/columns also updates the Store). Done!')}</li>
                    </ol>
                  </div>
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
