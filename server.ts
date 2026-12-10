import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import {
  changeAdminPassword,
  claimInitialPassword,
  getAuthStatus,
  issueSessionToken,
  requireAdmin,
  verifyAdminPassword,
} from './server/auth.ts';
import {
  broadcastToGroups,
  getBotsStatus,
  startOrRestartBots,
  stopBots,
} from './server/bots.ts';
import {
  deleteGroup,
  getAllGroups,
  getBroadcasts,
  getPendingMembers,
  getSettings,
  getStats,
  getSubscribers,
  initDatabase,
  removePendingMember,
  removeSubscriber,
  updateSettings,
  upsertSubscriber,
} from './server/db.ts';

const STARTED_AT = Date.now();

function maskSecret(secret: string): string {
  const trimmed = secret.trim();
  if (!trimmed) return '';
  if (trimmed.length <= 10) return '••••••••';
  return `${trimmed.slice(0, 6)}••••••${trimmed.slice(-4)}`;
}

function formatUptime(totalSeconds: number): string {
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const parts: string[] = [];
  if (days > 0) parts.push(`${days}ي`);
  if (hours > 0 || days > 0) parts.push(`${hours}س`);
  if (minutes > 0 || hours > 0 || days > 0) parts.push(`${minutes}د`);
  parts.push(`${seconds}ث`);
  return parts.join(' ');
}

function isSafePublicHttpUrl(rawUrl: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return false;
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    host === '0.0.0.0' ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return false;
  }
  if (net.isIPv4(host)) {
    const [a, b] = host.split('.').map(Number);
    if (
      a === 10 ||
      a === 127 ||
      a === 0 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168)
    ) {
      return false;
    }
  }
  return true;
}

async function createServer(): Promise<void> {
  await initDatabase();

  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));

  // Public Health & UptimeRobot Ping Endpoints
  const healthHandler = (_req: express.Request, res: express.Response) => {
    const uptimeSeconds = Math.floor((Date.now() - STARTED_AT) / 1000);
    const bots = getBotsStatus();
    res.status(200).json({
      status: 'ok',
      service: 'telegram-dual-bot-system',
      uptimeSeconds,
      uptimeFormatted: formatUptime(uptimeSeconds),
      timestamp: new Date().toISOString(),
      bots: {
        bot1: {
          status: bots.bot1.status,
          username: bots.bot1.username || null,
        },
        bot2: {
          status: bots.bot2.status,
          username: bots.bot2.username || null,
        },
      },
    });
  };

  app.get('/ping', healthHandler);
  app.get('/health', healthHandler);

  // Auth Endpoints
  app.get('/api/auth/status', (_req, res) => {
    res.json(getAuthStatus());
  });

  app.post('/api/auth/setup', (req, res) => {
    const password =
      typeof req.body?.password === 'string' ? req.body.password : '';
    const result = claimInitialPassword(password);
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    const token = issueSessionToken();
    res.json({ token, authenticated: true });
  });

  app.post('/api/auth/login', (req, res) => {
    const status = getAuthStatus();
    if (status.needsSetup) {
      res.status(400).json({
        error: 'يرجى تعيين كلمة مرور لوحة الإدارة أولاً.',
        needsSetup: true,
      });
      return;
    }
    const password =
      typeof req.body?.password === 'string' ? req.body.password : '';
    if (!verifyAdminPassword(password)) {
      res.status(401).json({ error: 'كلمة المرور غير صحيحة.' });
      return;
    }
    const token = issueSessionToken();
    res.json({ token, authenticated: true });
  });

  app.post('/api/auth/change-password', requireAdmin, (req, res) => {
    const currentPassword =
      typeof req.body?.currentPassword === 'string'
        ? req.body.currentPassword
        : '';
    const newPassword =
      typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
    const result = changeAdminPassword(currentPassword, newPassword);
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json({ ok: true });
  });

  // Dashboard Overview
  app.get('/api/overview', requireAdmin, (_req, res) => {
    const uptimeSeconds = Math.floor((Date.now() - STARTED_AT) / 1000);
    const settings = getSettings();
    res.json({
      stats: getStats(),
      bots: getBotsStatus(),
      uptimeSeconds,
      uptimeFormatted: formatUptime(uptimeSeconds),
      groups: getAllGroups(),
      subscribers: getSubscribers(),
      pendingMembers: getPendingMembers(),
      broadcasts: getBroadcasts(15),
      settings: {
        hasBot1Token: Boolean(settings.bot1_token),
        hasBot2Token: Boolean(settings.bot2_token),
        bot1TokenMasked: maskSecret(settings.bot1_token),
        bot2TokenMasked: maskSecret(settings.bot2_token),
        apiId: settings.api_id,
        hasApiHash: Boolean(settings.api_hash),
        apiHashMasked: maskSecret(settings.api_hash),
        adminId: settings.admin_id,
        welcomeMessage: settings.welcome_message,
        forceSubscribeMessage: settings.force_subscribe_message,
        bot2WelcomeMessage: settings.bot2_welcome_message,
      },
    });
  });

  // Update Connection Settings & Auto-Start/Restart Bots
  app.put('/api/settings/connection', requireAdmin, async (req, res) => {
    const body = req.body || {};
    const updates: Record<string, string> = {};

    if (typeof body.bot1Token === 'string' && body.bot1Token.trim().length > 0) {
      updates.bot1_token = body.bot1Token.trim();
    } else if (body.clearBot1Token === true) {
      updates.bot1_token = '';
    }

    if (typeof body.bot2Token === 'string' && body.bot2Token.trim().length > 0) {
      updates.bot2_token = body.bot2Token.trim();
    } else if (body.clearBot2Token === true) {
      updates.bot2_token = '';
    }

    if (typeof body.apiId === 'string') {
      updates.api_id = body.apiId.trim();
    }
    if (typeof body.apiHash === 'string' && body.apiHash.trim().length > 0) {
      updates.api_hash = body.apiHash.trim();
    } else if (body.clearApiHash === true) {
      updates.api_hash = '';
    }

    if (typeof body.adminId === 'string') {
      updates.admin_id = body.adminId.trim();
    }

    const updated = updateSettings(updates);
    const shouldStart = body.autoStart !== false;
    const bots = shouldStart ? await startOrRestartBots() : getBotsStatus();

    res.json({
      ok: true,
      bots,
      settings: {
        hasBot1Token: Boolean(updated.bot1_token),
        hasBot2Token: Boolean(updated.bot2_token),
        bot1TokenMasked: maskSecret(updated.bot1_token),
        bot2TokenMasked: maskSecret(updated.bot2_token),
        apiId: updated.api_id,
        hasApiHash: Boolean(updated.api_hash),
        apiHashMasked: maskSecret(updated.api_hash),
        adminId: updated.admin_id,
      },
    });
  });

  // Update Messages Templates
  app.put('/api/settings/messages', requireAdmin, (req, res) => {
    const body = req.body || {};
    const updates: Record<string, string> = {};

    if (typeof body.welcomeMessage === 'string') {
      updates.welcome_message = body.welcomeMessage.trim();
    }
    if (typeof body.forceSubscribeMessage === 'string') {
      updates.force_subscribe_message = body.forceSubscribeMessage.trim();
    }
    if (typeof body.bot2WelcomeMessage === 'string') {
      updates.bot2_welcome_message = body.bot2WelcomeMessage.trim();
    }

    const updated = updateSettings(updates);
    res.json({
      ok: true,
      messages: {
        welcomeMessage: updated.welcome_message,
        forceSubscribeMessage: updated.force_subscribe_message,
        bot2WelcomeMessage: updated.bot2_welcome_message,
      },
    });
  });

  // Bot Controls
  app.post('/api/bots/restart', requireAdmin, async (_req, res) => {
    const bots = await startOrRestartBots();
    res.json({ ok: true, bots });
  });

  app.post('/api/bots/stop', requireAdmin, async (_req, res) => {
    const bots = await stopBots();
    res.json({ ok: true, bots });
  });

  // Broadcast to Groups
  app.post('/api/broadcast', requireAdmin, async (req, res) => {
    const message =
      typeof req.body?.message === 'string' ? req.body.message.trim() : '';
    const imageUrl =
      typeof req.body?.imageUrl === 'string' ? req.body.imageUrl.trim() : '';

    if (!message) {
      res.status(400).json({ error: 'يرجى كتابة نص الرسالة قبل الإرسال.' });
      return;
    }

    if (imageUrl && !isSafePublicHttpUrl(imageUrl)) {
      res.status(400).json({
        error: 'رابط الصورة غير صالح. يجب أن يبدأ بـ https:// أو http:// ولا يشير لعنوان داخلي.',
      });
      return;
    }

    try {
      const result = await broadcastToGroups(message, imageUrl);
      res.json({
        ok: true,
        ...result,
        broadcasts: getBroadcasts(15),
        groups: getAllGroups(),
        stats: getStats(),
      });
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : String(err);
      res.status(400).json({ error: errMsg });
    }
  });

  // Groups Management
  app.delete('/api/groups/:chatId', requireAdmin, (req, res) => {
    const chatId = String(req.params.chatId || '').trim();
    if (!chatId) {
      res.status(400).json({ error: 'معرف المجموعة مطلوب.' });
      return;
    }
    deleteGroup(chatId);
    res.json({
      ok: true,
      groups: getAllGroups(),
      stats: getStats(),
    });
  });

  // Subscribers & Pending Management
  app.post('/api/subscribers/:userId/verify', requireAdmin, (req, res) => {
    const userId = String(req.params.userId || '').trim();
    if (!userId) {
      res.status(400).json({ error: 'معرف العضو مطلوب.' });
      return;
    }
    const pending = getPendingMembers().find((m) => m.user_id === userId);
    upsertSubscriber({
      userId,
      firstName: pending?.first_name || req.body?.firstName || '',
      lastName: pending?.last_name || req.body?.lastName || '',
      username: pending?.username || req.body?.username || '',
    });
    res.json({
      ok: true,
      subscribers: getSubscribers(),
      pendingMembers: getPendingMembers(),
      stats: getStats(),
    });
  });

  app.delete('/api/subscribers/:userId', requireAdmin, (req, res) => {
    const userId = String(req.params.userId || '').trim();
    if (!userId) {
      res.status(400).json({ error: 'معرف العضو مطلوب.' });
      return;
    }
    removeSubscriber(userId);
    removePendingMember(userId);
    res.json({
      ok: true,
      subscribers: getSubscribers(),
      pendingMembers: getPendingMembers(),
      stats: getStats(),
    });
  });

  // Frontend Serving (Vite Dev Middleware in development, dist/ in production)
  const isProd = process.env.NODE_ENV === 'production';
  const distDir = path.resolve(process.cwd(), 'dist');

  if (!isProd && process.env.VITEST !== 'true') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${port}`);
    // Auto-start bots if tokens are configured in DB / env
    startOrRestartBots().catch((err) => {
      console.error('Failed initial bot launch:', err);
    });
  });

  // Graceful shutdown for Render / Docker restarts
  const shutdown = async () => {
    await stopBots();
    process.exit(0);
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

createServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
