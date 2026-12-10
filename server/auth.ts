import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { getSetting, updateSettings } from './db.ts';

const EPHEMERAL_SESSION_SECRET = crypto.randomBytes(32).toString('hex');
const SESSION_TTL_MS = 24 * 60 * 60 * 1000;

function getSessionSecret(): string {
  const envSecret = process.env.SESSION_SECRET?.trim();
  return envSecret && envSecret.length >= 16
    ? envSecret
    : EPHEMERAL_SESSION_SECRET;
}

export function isEnvPasswordConfigured(): boolean {
  const envPass = process.env.ADMIN_PASSWORD;
  return typeof envPass === 'string' && envPass.trim().length > 0;
}

export function getAuthStatus(): {
  needsSetup: boolean;
  envManaged: boolean;
} {
  const envManaged = isEnvPasswordConfigured();
  const savedHash = getSetting('admin_password_hash');
  return {
    needsSetup: !envManaged && (!savedHash || savedHash.trim().length === 0),
    envManaged,
  };
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyScryptHash(password: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function claimInitialPassword(password: string): {
  ok: boolean;
  error?: string;
} {
  const status = getAuthStatus();
  if (!status.needsSetup) {
    return {
      ok: false,
      error: 'تم تعيين كلمة مرور الإدارة مسبقاً.',
    };
  }
  if (typeof password !== 'string' || password.trim().length < 6) {
    return {
      ok: false,
      error: 'يجب أن تتكون كلمة المرور من 6 أحرف على الأقل.',
    };
  }
  const hashed = hashPassword(password);
  updateSettings({ admin_password_hash: hashed });
  return { ok: true };
}

export function verifyAdminPassword(password: string): boolean {
  if (typeof password !== 'string' || password.length === 0) {
    return false;
  }
  if (isEnvPasswordConfigured()) {
    const envPass = process.env.ADMIN_PASSWORD!.trim();
    const inputDigest = crypto.createHash('sha256').update(password).digest();
    const expectedDigest = crypto.createHash('sha256').update(envPass).digest();
    return crypto.timingSafeEqual(inputDigest, expectedDigest);
  }

  const savedHash = getSetting('admin_password_hash');
  if (!savedHash) return false;
  return verifyScryptHash(password, savedHash);
}

export function changeAdminPassword(
  currentPassword: string,
  newPassword: string,
): { ok: boolean; error?: string } {
  if (isEnvPasswordConfigured()) {
    return {
      ok: false,
      error:
        'كلمة المرور مُدارة عبر متغير البيئة ADMIN_PASSWORD ولا يمكن تغييرها من الواجهة.',
    };
  }
  if (!verifyAdminPassword(currentPassword)) {
    return { ok: false, error: 'كلمة المرور الحالية غير صحيحة.' };
  }
  if (typeof newPassword !== 'string' || newPassword.trim().length < 6) {
    return {
      ok: false,
      error: 'يجب أن تتكون كلمة المرور الجديدة من 6 أحرف على الأقل.',
    };
  }
  updateSettings({ admin_password_hash: hashPassword(newPassword) });
  return { ok: true };
}

interface SessionPayload {
  role: 'admin';
  iat: number;
  exp: number;
}

export function issueSessionToken(): string {
  const now = Date.now();
  const payload: SessionPayload = {
    role: 'admin',
    iat: now,
    exp: now + SESSION_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString(
    'base64url',
  );
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string): boolean {
  if (typeof token !== 'string' || !token.includes('.')) return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return false;

  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');

  const sigBuf = Buffer.from(sig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length) return false;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return false;

  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8'),
    ) as SessionPayload;
    if (parsed.role !== 'admin') return false;
    if (typeof parsed.exp !== 'number' || Date.now() > parsed.exp) return false;
    return true;
  } catch {
    return false;
  }
}

export function requireAdmin(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'غير مصرح. يرجى تسجيل الدخول.' });
    return;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  if (!verifySessionToken(token)) {
    res.status(401).json({ error: 'انتهت الجلسة. يرجى تسجيل الدخول مجدداً.' });
    return;
  }
  next();
}
