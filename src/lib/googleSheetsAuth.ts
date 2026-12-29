import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  signInWithPopup,
  GoogleAuthProvider,
  onAuthStateChanged,
  type User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

// Reuse existing Firebase app instance if already initialized
const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
const auth = getAuth(app);

// Least-privilege scope strictly for Google Sheets inventory/order sync
export const GOOGLE_SHEETS_SCOPES = ['https://www.googleapis.com/auth/spreadsheets'] as const;

const provider = new GoogleAuthProvider();
for (const scope of GOOGLE_SHEETS_SCOPES) {
  provider.addScope(scope);
}
provider.setCustomParameters({ prompt: 'select_account' });

let isSigningIn = false;
// Security rule: keep access token strictly in memory (never localStorage/sessionStorage)
let cachedAccessToken: string | null = null;

export const initGoogleSheetsAuth = (
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: () => void
) => {
  return onAuthStateChanged(auth, (user: User | null) => {
    if (user) {
      if (cachedAccessToken) {
        onAuthSuccess?.(user, cachedAccessToken);
      } else if (!isSigningIn) {
        cachedAccessToken = null;
        onAuthFailure?.();
      }
    } else {
      cachedAccessToken = null;
      onAuthFailure?.();
    }
  });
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

  if (rawCode === 'auth/popup-blocked') {
    return new GoogleSheetsAuthError(
      rawCode,
      'El navegador o la vista previa bloqueó la ventana emergente de Google. Permite las ventanas emergentes en la barra de direcciones o abre la tienda en una pestaña nueva e inténtalo de nuevo.'
    );
  }
  if (rawCode === 'auth/popup-closed-by-user') {
    return new GoogleSheetsAuthError(
      rawCode,
      'Cerraste la ventana de inicio de sesión de Google antes de terminar. Pulsa "Sign in with Google" para volver a intentarlo.'
    );
  }
  if (rawCode === 'auth/cancelled-popup-request') {
    return new GoogleSheetsAuthError(
      rawCode,
      'Ya había una ventana de inicio de sesión abierta. Cierra la anterior e inténtalo nuevamente.'
    );
  }
  if (rawCode === 'auth/unauthorized-domain') {
    return new GoogleSheetsAuthError(
      rawCode,
      'Este dominio no está autorizado todavía para iniciar sesión con Google. Abre el proyecto en Firebase Authentication → Authorized domains y agrega este dominio.'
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

export const signInWithGoogleForSheets = async (): Promise<{
  user: User;
  accessToken: string;
}> => {
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new GoogleSheetsAuthError(
        'missing-access-token',
        'No se pudo obtener permiso de acceso a Google Sheets. Asegúrate de aceptar el permiso al iniciar sesión.'
      );
    }
    cachedAccessToken = credential.accessToken;
    return { user: result.user, accessToken: cachedAccessToken };
  } catch (err) {
    throw getFriendlyAuthError(err);
  } finally {
    isSigningIn = false;
  }
};

export const getGoogleSheetsAccessToken = (): string | null => cachedAccessToken;

export const signOutGoogleSheets = async (): Promise<void> => {
  cachedAccessToken = null;
  await auth.signOut().catch(() => {});
};
