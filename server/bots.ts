import { Markup, Telegraf } from 'telegraf';
import {
  addBroadcast,
  deactivateGroup,
  getActiveGroups,
  getSetting,
  isSubscriber,
  saveSupportMessage,
  getSupportUserByAdminMsgId,
  upsertGroup,
  upsertPendingMember,
  upsertSubscriber,
} from './db.ts';

export type BotRunStatus = 'stopped' | 'starting' | 'running' | 'error';

export interface SingleBotRuntime {
  status: BotRunStatus;
  username: string;
  firstName: string;
  lastError: string;
  startedAt: string | null;
}

export interface BotsRuntimeStatus {
  bot1: SingleBotRuntime;
  bot2: SingleBotRuntime;
}

let bot1: Telegraf | null = null;
let bot2: Telegraf | null = null;

const runtimeStatus: BotsRuntimeStatus = {
  bot1: {
    status: 'stopped',
    username: '',
    firstName: '',
    lastError: '',
    startedAt: null,
  },
  bot2: {
    status: 'stopped',
    username: '',
    firstName: '',
    lastError: '',
    startedAt: null,
  },
};

// Short-lived caches to minimize repeated Telegram API / DB writes on high-traffic groups
const adminCheckCache = new Map<string, { isAdmin: boolean; expiresAt: number }>();
const groupSyncCache = new Map<string, number>();

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatUserName(user: {
  first_name?: string;
  last_name?: string;
  username?: string;
}): string {
  const full = [user.first_name, user.last_name].filter(Boolean).join(' ').trim();
  if (full) return full;
  if (user.username) return `@${user.username}`;
  return 'عضو';
}

function buildMentionHtml(userId: string | number, displayName: string): string {
  return `<a href="tg://user?id=${userId}">${escapeHtml(displayName)}</a>`;
}

function applyTemplate(
  template: string,
  userId: string | number,
  displayName: string,
  mentionUser = true,
): string {
  const replacement = mentionUser
    ? buildMentionHtml(userId, displayName)
    : escapeHtml(displayName);
  if (template.includes('{name}')) {
    return template.replace(/\{name\}/g, replacement);
  }
  return `${replacement}\n${template}`;
}

async function safeSendHtml(
  sendFn: (useHtml: boolean) => Promise<unknown>,
): Promise<unknown> {
  try {
    return await sendFn(true);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('parse entities') || msg.includes('can\'t parse')) {
      return await sendFn(false);
    }
    throw err;
  }
}

async function isGroupAdmin(
  telegram: Telegraf['telegram'],
  chatId: string,
  userId: number,
): Promise<boolean> {
  const globalAdminId = getSetting('admin_id').trim();
  if (globalAdminId && String(userId) === globalAdminId) {
    return true;
  }

  const cacheKey = `${chatId}:${userId}`;
  const cached = adminCheckCache.get(cacheKey);
  if (cached && Date.now() < cached.expiresAt) {
    return cached.isAdmin;
  }

  try {
    const member = await telegram.getChatMember(chatId, userId);
    const isAdmin =
      member.status === 'creator' || member.status === 'administrator';
    adminCheckCache.set(cacheKey, {
      isAdmin,
      expiresAt: Date.now() + 60_000,
    });
    return isAdmin;
  } catch {
    return false;
  }
}

function syncGroupOccasionally(
  telegram: Telegraf['telegram'],
  chat: { id: number; type: string; title?: string },
): void {
  const chatId = String(chat.id);
  const now = Date.now();
  const lastSync = groupSyncCache.get(chatId) || 0;
  if (now - lastSync < 5 * 60_000) return;

  groupSyncCache.set(chatId, now);
  const title = chat.title || `مجموعة ${chatId}`;
  telegram
    .getChatMembersCount(chat.id)
    .then((count) => {
      upsertGroup({
        chatId,
        title,
        type: chat.type,
        memberCount: count,
        isActive: true,
      });
    })
    .catch(() => {
      upsertGroup({
        chatId,
        title,
        type: chat.type,
        isActive: true,
      });
    });
}

function isServiceMessage(msg: Record<string, unknown>): boolean {
  const serviceKeys = [
    'new_chat_members',
    'left_chat_member',
    'new_chat_title',
    'new_chat_photo',
    'delete_chat_photo',
    'group_chat_created',
    'supergroup_chat_created',
    'channel_chat_created',
    'migrate_to_chat_id',
    'migrate_from_chat_id',
    'pinned_message',
    'video_chat_started',
    'video_chat_ended',
    'video_chat_participants_invited',
    'video_chat_scheduled',
  ];
  return serviceKeys.some((key) => key in msg);
}

function setupBot1Handlers(instance: Telegraf): void {
  instance.catch((err) => {
    console.error('[Bot 1 Error]', err);
  });

  // Track group additions/removals
  instance.on('my_chat_member', async (ctx) => {
    const chat = ctx.chat;
    if (chat.type !== 'group' && chat.type !== 'supergroup') return;

    const status = ctx.myChatMember.new_chat_member.status;
    const chatId = String(chat.id);
    const title = 'title' in chat && chat.title ? chat.title : `مجموعة ${chatId}`;

    if (
      status === 'administrator' ||
      status === 'member' ||
      status === 'restricted'
    ) {
      let memberCount = 0;
      try {
        memberCount = await ctx.telegram.getChatMembersCount(chat.id);
      } catch {
        memberCount = 0;
      }
      upsertGroup({
        chatId,
        title,
        type: chat.type,
        memberCount,
        isActive: true,
      });
      groupSyncCache.set(chatId, Date.now());
    } else if (status === 'left' || status === 'kicked') {
      deactivateGroup(chatId);
      groupSyncCache.delete(chatId);
    }
  });

  // Function 1: Welcome inside group ONLY on join (auto-delete after 30s)
  instance.on('new_chat_members', async (ctx) => {
    if (ctx.chat.type !== 'group' && ctx.chat.type !== 'supergroup') return;

    const chatId = String(ctx.chat.id);
    const chatTitle =
      'title' in ctx.chat && ctx.chat.title ? ctx.chat.title : `مجموعة ${chatId}`;
    syncGroupOccasionally(ctx.telegram, {
      id: ctx.chat.id,
      type: ctx.chat.type,
      title: chatTitle,
    });

    const welcomeTemplate = getSetting('welcome_message');

    for (const member of ctx.message.new_chat_members) {
      if (member.is_bot) continue;

      const userId = String(member.id);
      const displayName = formatUserName(member);

      if (!isSubscriber(userId)) {
        upsertPendingMember({
          userId,
          firstName: member.first_name || '',
          lastName: member.last_name || '',
          username: member.username || '',
          groupId: chatId,
          groupTitle: chatTitle,
        });
      }

      const textHtml = applyTemplate(welcomeTemplate, userId, displayName, true);
      const textPlain = applyTemplate(welcomeTemplate, userId, displayName, false);

      try {
        const sent = (await safeSendHtml((useHtml) =>
          ctx.reply(useHtml ? textHtml : textPlain, {
            parse_mode: useHtml ? 'HTML' : undefined,
          }),
        )) as { message_id?: number };

        if (sent?.message_id) {
          const msgId = sent.message_id;
          setTimeout(() => {
            ctx.telegram.deleteMessage(ctx.chat.id, msgId).catch(() => {});
          }, 30_000);
        }
      } catch (err) {
        console.error('[Bot 1 Welcome Error]', err);
      }
    }
  });

  // Function 2: Instant message check & enforcement in groups
  instance.on('message', async (ctx) => {
    if (ctx.chat.type !== 'group' && ctx.chat.type !== 'supergroup') return;

    const chatId = String(ctx.chat.id);
    const chatTitle =
      'title' in ctx.chat && ctx.chat.title ? ctx.chat.title : `مجموعة ${chatId}`;
    syncGroupOccasionally(ctx.telegram, {
      id: ctx.chat.id,
      type: ctx.chat.type,
      title: chatTitle,
    });

    if (isServiceMessage(ctx.message as unknown as Record<string, unknown>)) {
      return;
    }

    if (!ctx.from || ctx.from.is_bot || ctx.senderChat) {
      return;
    }

    const userId = String(ctx.from.id);
    const admin = await isGroupAdmin(ctx.telegram, chatId, ctx.from.id);
    if (admin) {
      return;
    }

    if (isSubscriber(userId)) {
      return;
    }

    // Not subscribed: record as pending, delete message immediately, warn for 15s
    upsertPendingMember({
      userId,
      firstName: ctx.from.first_name || '',
      lastName: ctx.from.last_name || '',
      username: ctx.from.username || '',
      groupId: chatId,
      groupTitle: chatTitle,
    });

    await ctx.deleteMessage().catch(() => {});

    const displayName = formatUserName(ctx.from);
    const forceTemplate = getSetting('force_subscribe_message');
    const textHtml = applyTemplate(forceTemplate, userId, displayName, true);
    const textPlain = applyTemplate(forceTemplate, userId, displayName, false);

    let bot2Username = runtimeStatus.bot2.username;
    if (!bot2Username && bot2) {
      try {
        const me2 = await bot2.telegram.getMe();
        bot2Username = me2.username || '';
        runtimeStatus.bot2.username = bot2Username;
      } catch {
        // Ignore if bot2 not available
      }
    }

    const keyboard = bot2Username
      ? Markup.inlineKeyboard([
          [
            Markup.button.url(
              'التفعيل عبر البوت الثاني',
              `https://t.me/${bot2Username}?start=verify`,
            ),
          ],
        ])
      : undefined;

    try {
      const warningMsg = (await safeSendHtml((useHtml) =>
        ctx.reply(useHtml ? textHtml : textPlain, {
          parse_mode: useHtml ? 'HTML' : undefined,
          ...(keyboard ? keyboard : {}),
        }),
      )) as { message_id?: number };

      if (warningMsg?.message_id) {
        const msgId = warningMsg.message_id;
        setTimeout(() => {
          ctx.telegram.deleteMessage(ctx.chat.id, msgId).catch(() => {});
        }, 15_000);
      }
    } catch (err) {
      console.error('[Bot 1 Warning Error]', err);
    }
  });
}

function setupBot2Handlers(instance: Telegraf): void {
  instance.catch((err) => {
    console.error('[Bot 2 Error]', err);
  });

  // Auto-verification on /start
  instance.start(async (ctx) => {
    if (ctx.chat?.type !== 'private' || !ctx.from) return;

    const userId = String(ctx.from.id);
    const displayName = formatUserName(ctx.from);

    upsertSubscriber({
      userId,
      firstName: ctx.from.first_name || '',
      lastName: ctx.from.last_name || '',
      username: ctx.from.username || '',
    });

    const template = getSetting('bot2_welcome_message');
    const textHtml = applyTemplate(template, userId, displayName, false);

    try {
      await safeSendHtml((useHtml) =>
        ctx.reply(useHtml ? textHtml : template.replace(/\{name\}/g, displayName), {
          parse_mode: useHtml ? 'HTML' : undefined,
        }),
      );
    } catch (err) {
      console.error('[Bot 2 Start Error]', err);
    }
  });

  // Live Chat / Support Forwarding & Reply Routing
  instance.on('message', async (ctx) => {
    if (ctx.chat?.type !== 'private' || !ctx.from || ctx.from.is_bot) return;

    const msg = ctx.message as unknown as Record<string, unknown>;
    if (typeof msg.text === 'string' && msg.text.trim().startsWith('/start')) {
      return;
    }

    const senderId = String(ctx.from.id);
    const adminId = getSetting('admin_id').trim();

    // Case A: Admin replying to a forwarded message in private chat
    if (adminId && senderId === adminId) {
      const replyTo = 'reply_to_message' in ctx.message
        ? ctx.message.reply_to_message
        : undefined;

      if (!replyTo) {
        await ctx.reply(
          'للرد على أحد المشتركين، قم بعمل رد (Reply) على الرسالة المحوّلة من المشترك.',
        );
        return;
      }

      let targetUserId = getSupportUserByAdminMsgId(replyTo.message_id);
      if (!targetUserId) {
        const replyRecord = replyTo as unknown as {
          text?: string;
          caption?: string;
        };
        const sourceText = replyRecord.text || replyRecord.caption || '';
        const match = sourceText.match(/#ID:(\d+)/);
        if (match?.[1]) {
          targetUserId = match[1];
        }
      }

      if (!targetUserId) {
        await ctx.reply(
          'تعذر تحديد المشترك من هذه الرسالة. يرجى الرد على رسالة محوّلة تحتوي على بيانات المشترك.',
        );
        return;
      }

      try {
        if ('text' in ctx.message && typeof ctx.message.text === 'string') {
          await ctx.telegram.sendMessage(targetUserId, ctx.message.text);
        } else {
          await ctx.telegram.copyMessage(
            targetUserId,
            ctx.chat.id,
            ctx.message.message_id,
          );
        }
        await ctx.reply(`تم إرسال ردك إلى المشترك (${targetUserId}).`, {
          reply_parameters: { message_id: ctx.message.message_id },
        });
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : String(err);
        await ctx.reply(`تعذر إرسال الرد للمشترك (${targetUserId}): ${errMsg}`);
      }
      return;
    }

    // Case B: Subscriber sending message to Bot 2 -> forward/copy to ADMIN_ID
    upsertSubscriber({
      userId: senderId,
      firstName: ctx.from.first_name || '',
      lastName: ctx.from.last_name || '',
      username: ctx.from.username || '',
    });

    if (!adminId) {
      await ctx.reply(
        'تم حفظ رسالتك، ولكن لم يتم ضبط معرف المشرف (ADMIN_ID) في لوحة الإدارة بعد.',
      );
      return;
    }

    const displayName = formatUserName(ctx.from);
    const usernamePart = ctx.from.username
      ? ` (@${escapeHtml(ctx.from.username)})`
      : '';
    const headerHtml =
      `📩 <b>رسالة جديدة من مشترك</b>\n` +
      `الاسم: <b>${escapeHtml(displayName)}</b>${usernamePart}\n` +
      `المعرف: <code>${senderId}</code>\n` +
      `#ID:${senderId}`;

    try {
      if ('text' in ctx.message && typeof ctx.message.text === 'string') {
        const fullTextHtml = `${headerHtml}\n\n${escapeHtml(ctx.message.text)}`;
        const sent = await ctx.telegram.sendMessage(adminId, fullTextHtml, {
          parse_mode: 'HTML',
        });
        saveSupportMessage(sent.message_id, senderId);
      } else {
        const headerSent = await ctx.telegram.sendMessage(adminId, headerHtml, {
          parse_mode: 'HTML',
        });
        saveSupportMessage(headerSent.message_id, senderId);

        const copied = await ctx.telegram.copyMessage(
          adminId,
          ctx.chat.id,
          ctx.message.message_id,
          {
            reply_parameters: { message_id: headerSent.message_id },
          },
        );
        saveSupportMessage(copied.message_id, senderId);
      }

      await ctx.reply('تم استلام رسالتك وإرسالها للإدارة، سيتم الرد عليك هنا.');
    } catch (err) {
      console.error('[Bot 2 Forward Error]', err);
      await ctx.reply('حدث خطأ أثناء توجيه رسالتك للإدارة، يرجى المحاولة لاحقاً.');
    }
  });
}

async function stopSingleBot(
  instance: Telegraf | null,
  state: SingleBotRuntime,
): Promise<void> {
  if (instance) {
    try {
      instance.stop('restart');
    } catch {
      // Ignore if polling hadn't started
    }
  }
  state.status = 'stopped';
  state.startedAt = null;
}

export async function stopBots(): Promise<BotsRuntimeStatus> {
  const wasRunning = Boolean(bot1 || bot2);
  await Promise.all([
    stopSingleBot(bot1, runtimeStatus.bot1),
    stopSingleBot(bot2, runtimeStatus.bot2),
  ]);
  bot1 = null;
  bot2 = null;
  adminCheckCache.clear();
  if (wasRunning) {
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return getBotsStatus();
}

async function launchSingleBot(
  token: string,
  state: SingleBotRuntime,
  setupFn: (instance: Telegraf) => void,
  label: string,
): Promise<Telegraf | null> {
  const trimmed = token.trim();
  if (!trimmed) {
    state.status = 'stopped';
    state.username = '';
    state.firstName = '';
    state.lastError = '';
    state.startedAt = null;
    return null;
  }

  state.status = 'starting';
  state.lastError = '';

  const instance = new Telegraf(trimmed);
  setupFn(instance);

  try {
    const me = await instance.telegram.getMe();
    instance.botInfo = me;
    state.username = me.username || '';
    state.firstName = me.first_name || '';
    state.status = 'running';
    state.startedAt = new Date().toISOString();
    state.lastError = '';

    instance.launch({ dropPendingUpdates: false }).catch((err: unknown) => {
      const message = err instanceof Error ? err.message : String(err);
      // Ignore intentional stop error
      if (message.includes('Bot stopped') || message.includes('restart')) {
        return;
      }
      console.error(`[${label} Polling Error]`, message);
      state.status = 'error';
      state.lastError = message;
      state.startedAt = null;
    });

    return instance;
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[${label} Init Error]`, message);
    state.status = 'error';
    state.username = '';
    state.firstName = '';
    state.lastError = message;
    state.startedAt = null;
    return null;
  }
}

export async function startOrRestartBots(): Promise<BotsRuntimeStatus> {
  await stopBots();

  const token1 = getSetting('bot1_token');
  const token2 = getSetting('bot2_token');

  const [b1, b2] = await Promise.all([
    launchSingleBot(token1, runtimeStatus.bot1, setupBot1Handlers, 'Bot 1'),
    launchSingleBot(token2, runtimeStatus.bot2, setupBot2Handlers, 'Bot 2'),
  ]);

  bot1 = b1;
  bot2 = b2;
  return getBotsStatus();
}

export function getBotsStatus(): BotsRuntimeStatus {
  return {
    bot1: { ...runtimeStatus.bot1 },
    bot2: { ...runtimeStatus.bot2 },
  };
}

export interface BroadcastDetail {
  chatId: string;
  title: string;
  ok: boolean;
  error?: string;
}

export async function broadcastToGroups(
  message: string,
  imageUrl?: string,
): Promise<{
  totalGroups: number;
  successCount: number;
  failedCount: number;
  details: BroadcastDetail[];
}> {
  if (!bot1 || runtimeStatus.bot1.status !== 'running') {
    throw new Error('البوت الأول غير متصل حالياً. يرجى تشغيله أولاً.');
  }

  const groups = getActiveGroups();
  const details: BroadcastDetail[] = [];
  let successCount = 0;
  let failedCount = 0;
  const cleanImage = imageUrl?.trim() || '';

  for (const group of groups) {
    try {
      if (cleanImage) {
        await safeSendHtml((useHtml) =>
          bot1!.telegram.sendPhoto(group.chat_id, cleanImage, {
            caption: message,
            parse_mode: useHtml ? 'HTML' : undefined,
          }),
        );
      } else {
        await safeSendHtml((useHtml) =>
          bot1!.telegram.sendMessage(group.chat_id, message, {
            parse_mode: useHtml ? 'HTML' : undefined,
          }),
        );
      }
      successCount += 1;
      details.push({
        chatId: group.chat_id,
        title: group.title,
        ok: true,
      });
    } catch (err: unknown) {
      failedCount += 1;
      const errMsg = err instanceof Error ? err.message : String(err);
      if (
        errMsg.includes('kicked') ||
        errMsg.includes('chat not found') ||
        errMsg.includes('bot is not a member')
      ) {
        deactivateGroup(group.chat_id);
      }
      details.push({
        chatId: group.chat_id,
        title: group.title,
        ok: false,
        error: errMsg,
      });
    }
  }

  addBroadcast({
    message,
    imageUrl: cleanImage,
    totalGroups: groups.length,
    successCount,
    failedCount,
  });

  return {
    totalGroups: groups.length,
    successCount,
    failedCount,
    details,
  };
}
