import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import { getFirestore, doc, getDocFromServer, type Firestore } from 'firebase/firestore';

export const firebaseConfig = {
  apiKey: import.meta.env?.VITE_FIREBASE_API_KEY || 'AIzaSyB0-jZ7M_Y6nTQEGNIjWt5jLY769Yry1ZA',
  authDomain: import.meta.env?.VITE_FIREBASE_AUTH_DOMAIN || 'brincadeiras-92244.firebaseapp.com',
  projectId: import.meta.env?.VITE_FIREBASE_PROJECT_ID || 'brincadeiras-92244',
  storageBucket:
    import.meta.env?.VITE_FIREBASE_STORAGE_BUCKET || 'brincadeiras-92244.firebasestorage.app',
  messagingSenderId: import.meta.env?.VITE_FIREBASE_MESSAGING_SENDER_ID || '685311919323',
  appId: import.meta.env?.VITE_FIREBASE_APP_ID || '1:685311919323:web:ba3cafdfc99cc900e4b8fe',
};

export const firebaseApp: FirebaseApp =
  getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);

export const db: Firestore = getFirestore(firebaseApp);

let connectionChecked = false;

export async function testFirestoreConnection(): Promise<void> {
  if (connectionChecked || typeof window === 'undefined') return;
  connectionChecked = true;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Verifique a configuração do Firebase ou a conexão com a internet.');
    }
  }
}
