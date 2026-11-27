import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import { getApps, initializeApp } from 'firebase/app';
import { doc, getDoc, getFirestore, serverTimestamp, setDoc } from 'firebase/firestore';

dotenv.config();

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';
const SESSION_SECRET =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16
    ? process.env.SESSION_SECRET
    : crypto.randomBytes(32).toString('hex');

const firebaseConfig = {
  apiKey: process.env.VITE_FIREBASE_API_KEY || '',
  authDomain: process.env.VITE_FIREBASE_AUTH_DOMAIN || '',
  projectId: process.env.VITE_FIREBASE_PROJECT_ID || '',
  storageBucket: process.env.VITE_FIREBASE_STORAGE_BUCKET || '',
  messagingSenderId: process.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '',
  appId: process.env.VITE_FIREBASE_APP_ID || '',
};

const isFirebaseConfigured = Boolean(firebaseConfig.apiKey && firebaseConfig.projectId);

const firebaseApp = isFirebaseConfigured
  ? getApps().length > 0
    ? getApps()[0]
    : initializeApp(firebaseConfig)
  : null;
const db = firebaseApp ? getFirestore(firebaseApp) : null;

interface AdminPinDoc {
  hash: string;
  salt: string;
}

async function getStoredAdminPin(): Promise<AdminPinDoc | null> {
  if (!db) return null;
  const snap = await getDoc(doc(db, 'config', 'admin'));
  if (!snap.exists()) return null;
  const data = snap.data();
  if (typeof data.hash === 'string' && typeof data.salt === 'string') {
    return { hash: data.hash, salt: data.salt };
  }
  return null;
}

async function getAdminAuthStatus(): Promise<{
  configured: boolean;
  mode: 'env' | 'claimed' | 'unconfigured';
}> {
  const envPin = process.env.ORGANIZER_PIN?.trim();
  if (envPin) {
    return { configured: true, mode: 'env' };
  }
  const stored = await getStoredAdminPin();
  if (stored) {
    return { configured: true, mode: 'claimed' };
  }
  return { configured: false, mode: 'unconfigured' };
}

function verifySecretEqual(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

async function verifyOrganizerPin(pin: string): Promise<boolean> {
  const envPin = process.env.ORGANIZER_PIN?.trim();
  if (envPin) {
    return verifySecretEqual(pin, envPin);
  }
  const stored = await getStoredAdminPin();
  if (!stored) return false;
  const derived = crypto.scryptSync(pin, stored.salt, 64);
  const saved = Buffer.from(stored.hash, 'hex');
  if (derived.length !== saved.length) return false;
  return crypto.timingSafeEqual(derived, saved);
}

function createAdminToken(): string {
  const payload = Buffer.from(
    JSON.stringify({
      role: 'organizer',
      exp: Date.now() + 24 * 60 * 60 * 1000,
      jti: crypto.randomUUID(),
    }),
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

function verifyAdminToken(token: string): boolean {
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payload, sig] = parts;
  if (!payload || !sig) return false;

  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payload)
    .digest('base64url');

  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length) return false;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return false;

  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      role?: string;
      exp?: number;
    };
    return decoded.role === 'organizer' && typeof decoded.exp === 'number' && decoded.exp > Date.now();
  } catch {
    return false;
  }
}

function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Acesso restrito à organização.' });
    return;
  }
  const token = auth.slice('Bearer '.length).trim();
  if (!verifyAdminToken(token)) {
    res.status(401).json({ error: 'Sessão da organização expirada ou inválida.' });
    return;
  }
  next();
}

const app = express();
app.use(express.json({ limit: '32kb' }));

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, database: 'firebase-firestore' });
});

app.get('/api/admin/auth-status', async (_req, res) => {
  try {
    res.json(await getAdminAuthStatus());
  } catch {
    res.status(500).json({ error: 'Erro ao consultar configuração do PIN no Firestore.' });
  }
});

app.post('/api/admin/claim-pin', async (req, res) => {
  try {
    const envPin = process.env.ORGANIZER_PIN?.trim();
    if (envPin) {
      res.status(403).json({
        error: 'O PIN da organização já está configurado nas variáveis de ambiente.',
      });
      return;
    }

    const existing = await getStoredAdminPin();
    if (existing) {
      res.status(409).json({ error: 'O PIN da organização já foi configurado.' });
      return;
    }

    const pin = typeof req.body?.pin === 'string' ? req.body.pin.trim() : '';
    if (pin.length < 4 || pin.length > 64) {
      res.status(400).json({ error: 'Escolha um PIN ou senha com 4 a 64 caracteres.' });
      return;
    }

    if (!db) {
      res.status(503).json({
        error: 'Configure as variáveis do Firebase (VITE_FIREBASE_*) ou defina ORGANIZER_PIN no ambiente.',
      });
      return;
    }

    const salt = crypto.randomBytes(16).toString('hex');
    const hash = crypto.scryptSync(pin, salt, 64).toString('hex');

    await setDoc(doc(db, 'config', 'admin'), {
      hash,
      salt,
      updatedAt: serverTimestamp(),
    });

    res.status(201).json({ token: createAdminToken() });
  } catch (error) {
    console.error('Failed to claim admin PIN in Firestore:', error);
    res.status(500).json({
      error: 'Não foi possível salvar o PIN no Firestore. Verifique as regras de segurança.',
    });
  }
});

app.post('/api/admin/login', async (req, res) => {
  try {
    const status = await getAdminAuthStatus();
    if (!status.configured) {
      res.status(409).json({ error: 'Configure o PIN inicial da organização primeiro.' });
      return;
    }

    const pin = typeof req.body?.pin === 'string' ? req.body.pin.trim() : '';
    if (!pin || !(await verifyOrganizerPin(pin))) {
      res.status(401).json({ error: 'PIN incorreto. Tente novamente.' });
      return;
    }

    res.json({ token: createAdminToken() });
  } catch (error) {
    console.error('Failed to verify admin PIN:', error);
    res.status(500).json({ error: 'Erro ao validar PIN da organização.' });
  }
});

app.get('/api/admin/verify', requireAdmin, (_req, res) => {
  res.json({ ok: true });
});

const server = http.createServer(app);

async function startServer() {
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build not found');
      }
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Bingo da Alyne server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
