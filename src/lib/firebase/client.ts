/**
 * Cliente Firebase da STORMWATCH — inicialização preguiçosa e segura.
 *
 * O Firebase só é ativado quando as variáveis de ambiente NEXT_PUBLIC_FIREBASE_*
 * estão definidas (desenvolvimento local pode funcionar sem Firebase: a
 * aplicação recorre automaticamente à API interna Prisma como alternativa).
 *
 * Configuração necessária (ver FIREBASE_SETUP.md):
 *   NEXT_PUBLIC_FIREBASE_API_KEY
 *   NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN
 *   NEXT_PUBLIC_FIREBASE_PROJECT_ID
 *   NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET
 *   NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID
 *   NEXT_PUBLIC_FIREBASE_APP_ID
 */
import { getApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import { getAuth, type Auth } from 'firebase/auth';
import { getFirestore, type Firestore } from 'firebase/firestore';

export interface FirebaseBundle {
  app: FirebaseApp;
  auth: Auth;
  db: Firestore;
}

function readConfig(): Record<string, string> {
  return {
    apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY ?? '',
    authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN ?? '',
    projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ?? '',
    storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET ?? '',
    messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID ?? '',
    appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID ?? '',
  };
}

/** true quando a configuração mínima do Firebase está presente no ambiente. */
export function isFirebaseConfigured(): boolean {
  if (typeof window === 'undefined') return false;
  const cfg = readConfig();
  return cfg.apiKey.length > 0 && cfg.projectId.length > 0 && cfg.appId.length > 0;
}

let bundle: FirebaseBundle | null = null;

/** Devolve o trio (app, auth, firestore) já inicializado, ou null sem configuração. */
export function getFirebase(): FirebaseBundle | null {
  if (!isFirebaseConfigured()) return null;
  if (bundle) return bundle;
  const cfg = readConfig();
  const app = getApps().length > 0 ? getApp() : initializeApp(cfg);
  bundle = { app, auth: getAuth(app), db: getFirestore(app) };
  return bundle;
}
