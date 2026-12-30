import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  signInWithPopup,
  GoogleAuthProvider,
  onAuthStateChanged,
  type User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

export interface SheetsAdminUser {
  email: string;
  displayName: string;
}

interface GoogleTokenResponse {
  access_token?: string;
  error?: string;
  error_description?: string;
}

interface GoogleTokenClient {
  requestAccessToken: (overrideConfig?: { prompt?: string }) => void;
}

interface GoogleIdentityGlobal {
  accounts?: {
    id?: {
      initialize: (config: {
        client_id: string;
        callback: (response: { credential?: string }) => void;
        auto_select?: boolean;
        cancel_on_tap_outside?: boolean;
        context?: 'signin' | 'signup' | 'use';
      }) => void;
      prompt: () => void;
      cancel: () => void;
    };
    oauth2?: {
      initTokenClient: (config: {
        client_id: string;
        scope: string;
        callback: (resp: GoogleTokenResponse) => void;
        error_callback?: (err: { type?: string; message?: string }) => void;
      }) => GoogleTokenClient;
      revoke: (token: string, done?: () => void) => void;
    };
  };
}

declare global {
  interface Window {
    google?: GoogleIdentityGlobal;
  }
}

// Reuse existing Firebase app instance if already initialized (used on AI Studio preview domains)
const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
const auth = getAuth(app);

// Least-privilege scope strictly for Google Sheets inventory/order sync + basic identity for admin email verification
export const GOOGLE_SHEETS_SCOPES = ['https://www.googleapis.com/auth/spreadsheets'] as const;
const GIS_SCOPES = 'https://www.googleapis.com/auth/spreadsheets email profile';

const provider = new GoogleAuthProvider();
for (const scope of GOOGLE_SHEETS_SCOPES) {
  provider.addScope(scope);
}
provider.setCustomParameters({ prompt: 'select_account' });

const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');
const ENV_GIS_CLIENT_ID = String(import.meta.env.VITE_GOOGLE_OAUTH_CLIENT_ID || '').trim();

let isSigningIn = false;
let authMode: 'none' | 'firebase' | 'gis' = 'none';
// Security rule: keep access token strictly in memory (never localStorage/sessionStorage)
let cachedAccessToken: string | null = null;
let cachedUser: SheetsAdminUser | null = null;
let resolvedGisClientId: string = ENV_GIS_CLIENT_ID.endsWith('.apps.googleusercontent.com')
  ? ENV_GIS_CLIENT_ID
  : '';
let configLoaded = Boolean(resolvedGisClientId);
let inFlightConfigPromise: Promise<string> | null = null;

async function fetchConfigFromUrl(url: string): Promise<string | null> {
  try {
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) return null;
    const data = (await res.json()) as { oauthClientId?: string };
    if (typeof data !== 'object' || data === null) return null;
    const id = typeof data.oauthClientId === 'string' ? data.oauthClientId.trim() : '';
    return id.endsWith('.apps.googleusercontent.com') ? id : '';
  } catch {
    return null;
  }
}

export const preloadGoogleAuthConfig = async (options?: { force?: boolean }): Promise<string> => {
  if (options?.force) {
    configLoaded = false;
    inFlightConfigPromise = null;
  }
  if (resolvedGisClientId && !options?.force) return resolvedGisClientId;
  if (configLoaded && !options?.force) return resolvedGisClientId;
  if (inFlightConfigPromise) return inFlightConfigPromise;

  inFlightConfigPromise = (async () => {
    try {
      const primaryUrl = `${API_BASE}/api/store/google-auth-config`;
      let fetched = await fetchConfigFromUrl(primaryUrl);
      if (fetched === null && API_BASE) {
        fetched = await fetchConfigFromUrl('/api/store/google-auth-config');
      }
      if (fetched !== null) {
        resolvedGisClientId = fetched;
        configLoaded = true;
      }
    } finally {
      inFlightConfigPromise = null;
    }
    return resolvedGisClientId;
  })();

  return inFlightConfigPromise;
};

export const isUsingDirectGisAuth = (): boolean => Boolean(resolvedGisClientId);

export const waitForGisScript = async (timeoutMs = 3500): Promise<boolean> => {
  if (typeof window === 'undefined') return false;
  if (window.google?.accounts?.oauth2) return true;
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    await new Promise((r) => setTimeout(r, 120));
    if (window.google?.accounts?.oauth2) return true;
  }
  return Boolean(window.google?.accounts?.oauth2);
};

export const checkStoreAdminCookieSession = async (): Promise<{
  isAdmin: boolean;
  email: string | null;
}> => {
  try {
    const res = await fetch(`${API_BASE}/api/store/admin/session`, {
      cache: 'no-store',
      credentials: 'include',
    });
    if (!res.ok) return { isAdmin: false, email: null };
    const data = (await res.json()) as { isAdmin?: boolean; email?: string | null };
    return {
      isAdmin: Boolean(data?.isAdmin),
      email: typeof data?.email === 'string' ? data.email : null,
    };
  } catch {
    return { isAdmin: false, email: null };
  }
};

export const rememberStoreAdminDevice = async (accessToken: string): Promise<boolean> => {
  try {
    const res = await fetch(`${API_BASE}/api/store/admin/identify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ accessToken }),
    });
    if (!res.ok) return false;
    const data = (await res.json()) as { isAdmin?: boolean };
    return Boolean(data?.isAdmin);
  } catch {
    return false;
  }
};

export const forgetStoreAdminDevice = async (): Promise<void> => {
  try {
    await fetch(`${API_BASE}/api/store/admin/logout-device`, {
      method: 'POST',
      credentials: 'include',
    });
  } catch {
    // Ignore network error
  }
};

export const startGoogleAdminOneTap = async (
  onRecognized: (email: string) => void
): Promise<() => void> => {
  let cancelled = false;
  const clientId = await preloadGoogleAuthConfig();
  if (cancelled || !clientId) return () => {};
  const loaded = await waitForGisScript(4000);
  if (cancelled || !loaded || !window.google?.accounts?.id) return () => {};

  try {
    window.google.accounts.id.initialize({
      client_id: clientId,
      auto_select: true,
      cancel_on_tap_outside: true,
      context: 'signin',
      callback: async (response) => {
        if (cancelled || !response?.credential) return;
        try {
          const res = await fetch(`${API_BASE}/api/store/admin/identify`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify({ idToken: response.credential }),
          });
          if (!res.ok) return;
          const data = (await res.json()) as { isAdmin?: boolean; email?: string };
          if (data?.isAdmin && data?.email && !cancelled) {
            onRecognized(data.email);
          }
        } catch {
          // Silent ignore for non-admin visitors
        }
      },
    });
    window.google.accounts.id.prompt();
  } catch {
    // Silent fallback
  }

  return () => {
    cancelled = true;
    try {
      window.google?.accounts?.id?.cancel();
    } catch {
      // Ignore cancel errors
    }
  };
};

export class GoogleSheetsAuthError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'GoogleSheetsAuthError';
    this.code = code;
  }
}

function getFriendlyAuthError(err: unknown): GoogleSheetsAuthError {
  const rawCode =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';

  if (rawCode === 'auth/popup-blocked' || rawCode === 'popup_failed_to_open') {
    return new GoogleSheetsAuthError(
      'auth/popup-blocked',
      'El navegador o la vista previa bloqueó la ventana emergente de Google. Permite las ventanas emergentes en la barra de direcciones o abre la tienda en una pestaña nueva e inténtalo de nuevo.'
    );
  }
  if (rawCode === 'auth/popup-closed-by-user' || rawCode === 'popup_closed') {
    return new GoogleSheetsAuthError(
      'auth/popup-closed-by-user',
      'Cerraste la ventana de inicio de sesión de Google antes de terminar. Pulsa "Sign in with Google" para volver a intentarlo.'
    );
  }
  if (rawCode === 'auth/cancelled-popup-request') {
    return new GoogleSheetsAuthError(
      rawCode,
      'Ya había una ventana de inicio de sesión abierta. Cierra la anterior e inténtalo nuevamente.'
    );
  }
  if (rawCode === 'access_denied') {
    return new GoogleSheetsAuthError(
      rawCode,
      'Cancelaste o no aceptaste el permiso para Google Sheets. Vuelve a intentarlo y acepta el permiso.'
    );
  }
  if (rawCode === 'auth/unauthorized-domain') {
    return new GoogleSheetsAuthError(
      rawCode,
      'Este dominio necesita su propio ID de cliente OAuth gratuito de Google Cloud (variable GOOGLE_OAUTH_CLIENT_ID en Hostinger) porque el proyecto inicial de AI Studio no permite agregar dominios personalizados.'
    );
  }
  if (rawCode === 'auth/network-request-failed') {
    return new GoogleSheetsAuthError(
      rawCode,
      'Error de red al conectar con Google. Verifica tu conexión a internet e inténtalo nuevamente.'
    );
  }

  const fallback =
    err instanceof Error && err.message
      ? err.message
      : 'No fue posible iniciar sesión con Google.';
  return new GoogleSheetsAuthError(rawCode || 'unknown', fallback);
}

export const initGoogleSheetsAuth = (
  onAuthSuccess?: (user: SheetsAdminUser, token: string) => void,
  onAuthFailure?: () => void
) => {
  return onAuthStateChanged(auth, (user: User | null) => {
    if (authMode === 'gis') {
      if (cachedAccessToken && cachedUser) {
        onAuthSuccess?.(cachedUser, cachedAccessToken);
      }
      return;
    }
    if (user) {
      if (cachedAccessToken) {
        const mapped: SheetsAdminUser = {
          email: user.email || '',
          displayName: user.displayName || user.email || 'Administrador',
        };
        cachedUser = mapped;
        onAuthSuccess?.(mapped, cachedAccessToken);
      } else if (!isSigningIn) {
        cachedAccessToken = null;
        cachedUser = null;
        onAuthFailure?.();
      }
    } else {
      cachedAccessToken = null;
      cachedUser = null;
      onAuthFailure?.();
    }
  });
};

const signInWithGisPopup = (clientId: string): Promise<{ user: SheetsAdminUser; accessToken: string }> => {
  const oauth2 = window.google?.accounts?.oauth2;
  if (!oauth2) {
    return Promise.reject(
      new GoogleSheetsAuthError(
        'gis-not-ready',
        'El servicio de inicio de sesión de Google aún se está cargando. Espera 2 segundos y vuelve a pulsar "Sign in with Google".'
      )
    );
  }

  return new Promise((resolve, reject) => {
    let settled = false;
    const tokenClient = oauth2.initTokenClient({
      client_id: clientId,
      scope: GIS_SCOPES,
      callback: async (resp: GoogleTokenResponse) => {
        if (settled) return;
        settled = true;
        if (resp.error || !resp.access_token) {
          reject(
            getFriendlyAuthError({
              code: resp.error || 'access_denied',
              message: resp.error_description || 'No se pudo obtener permiso de acceso a Google Sheets.',
            })
          );
          return;
        }
        const token = resp.access_token;
        let email = '';
        let displayName = 'Administrador';
        try {
          const profileRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
            headers: { Authorization: `Bearer ${token}` },
          });
          if (profileRes.ok) {
            const profile = (await profileRes.json()) as { email?: string; name?: string };
            email = String(profile.email || '').trim();
            displayName = String(profile.name || email || 'Administrador').trim();
          }
        } catch {
          // Non-fatal: backend still verifies email & spreadsheet access via tokeninfo
        }
        authMode = 'gis';
        cachedAccessToken = token;
        cachedUser = { email, displayName };
        resolve({ user: cachedUser, accessToken: token });
      },
      error_callback: (err) => {
        if (settled) return;
        settled = true;
        reject(getFriendlyAuthError({ code: err?.type || 'popup_closed', message: err?.message }));
      },
    });

    // Must run synchronously inside the button click handler to prevent popup blocking
    tokenClient.requestAccessToken({ prompt: 'select_account' });
  });
};

export const signInWithGoogleForSheets = async (): Promise<{
  user: SheetsAdminUser;
  accessToken: string;
}> => {
  try {
    isSigningIn = true;
    // Prefer direct Google Identity Services when custom domain Client ID is configured
    if (resolvedGisClientId) {
      return await signInWithGisPopup(resolvedGisClientId);
    }
    // Otherwise use Firebase Auth popup (works cleanly inside AI Studio authorized preview domains)
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new GoogleSheetsAuthError(
        'missing-access-token',
        'No se pudo obtener permiso de acceso a Google Sheets. Asegúrate de aceptar el permiso al iniciar sesión.'
      );
    }
    const mapped: SheetsAdminUser = {
      email: result.user.email || '',
      displayName: result.user.displayName || result.user.email || 'Administrador',
    };
    authMode = 'firebase';
    cachedAccessToken = credential.accessToken;
    cachedUser = mapped;
    return { user: mapped, accessToken: cachedAccessToken };
  } catch (err) {
    throw getFriendlyAuthError(err);
  } finally {
    isSigningIn = false;
  }
};

export const getGoogleSheetsAccessToken = (): string | null => cachedAccessToken;

export const signOutGoogleSheets = async (): Promise<void> => {
  const tokenToRevoke = cachedAccessToken;
  const previousMode = authMode;
  cachedAccessToken = null;
  cachedUser = null;
  authMode = 'none';
  if (previousMode === 'gis' && tokenToRevoke && window.google?.accounts?.oauth2?.revoke) {
    window.google.accounts.oauth2.revoke(tokenToRevoke, () => {});
  } else {
    await auth.signOut().catch(() => {});
  }
};
