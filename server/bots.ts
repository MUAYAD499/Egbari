import { Markup, Telegraf } from 'telegraf';
import {
  DEFAULT_SETTINGS,
  addBroadcast,
  deactivateGroup,
  getActiveGroups,
  getSetting,
  getSupportUserByAdminMsgId,
  isSubscriber,
  saveSupportMessage,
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

let bot: Telegraf | null = null;

const runtimeStatus: SingleBotRuntime = {
  status: 'stopped',
  username: '',
  firstName: '',
  lastError: '',
  startedAt: null,
};

// Short-lived caches to minimize repeated Telegram API / DB writes on high-traffic groups
const adminCheckCache = new Map<
  string,
  { isAdmin: boolean; expiresAt: number }
>();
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
    if (msg.includes('parse entities') || msg.includes("can't parse")) {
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
      expiresAt: Date.now() + 15_000,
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
  upsertGroup({
    chatId,
    title,
    type: chat.type,
    isActive: true,
  });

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
      // Keep basic group record even if member count request fails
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
    'forum_topic_created',
    'forum_topic_edited',
    'forum_topic_closed',
    'forum_topic_reopened',
  ];
  return serviceKeys.some((key) => key in msg);
}

export function setupBotHandlers(instance: Telegraf): void {
  instance.catch((err) => {
    console.error('[Bot Error]', err);
  });

  // 1. Track group additions/removals for the bot itself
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

  // 2. Welcome inside group ONLY on join (auto-delete after 30s)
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

    const welcomeTemplate =
      getSetting('welcome_message').trim() || DEFAULT_SETTINGS.welcome_message;
    const rawMsg = ctx.message as unknown as {
      is_topic_message?: boolean;
      message_thread_id?: number;
    };
    const threadExtra =
      rawMsg.is_topic_message && rawMsg.message_thread_id
        ? { message_thread_id: rawMsg.message_thread_id }
        : {};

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
          ctx.telegram.sendMessage(ctx.chat.id, useHtml ? textHtml : textPlain, {
            parse_mode: useHtml ? 'HTML' : undefined,
            ...threadExtra,
          }),
        )) as { message_id?: number };

        if (sent?.message_id) {
          const msgId = sent.message_id;
          setTimeout(() => {
            ctx.telegram.deleteMessage(ctx.chat.id, msgId).catch(() => {});
          }, 30_000);
        }
      } catch (err) {
        console.error('[Bot Welcome Error]', err);
      }
    }
  });

  // 3. Group Force-Subscribe Gatekeeper Middleware (runs before all command/message handlers)
  instance.use(async (ctx, next) => {
    const incomingMsg =
      ctx.message ??
      ('edited_message' in ctx.update ? ctx.update.edited_message : undefined);

    if (!incomingMsg || !ctx.chat) {
      return next();
    }

    if (ctx.chat.type !== 'group' && ctx.chat.type !== 'supergroup') {
      return next();
    }

    const rawMsg = incomingMsg as unknown as Record<string, unknown>;
    const chatId = String(ctx.chat.id);
    const chatTitle =
      'title' in ctx.chat && ctx.chat.title ? ctx.chat.title : `مجموعة ${chatId}`;

    syncGroupOccasionally(ctx.telegram, {
      id: ctx.chat.id,
      type: ctx.chat.type,
      title: chatTitle,
    });

    if (typeof rawMsg.migrate_to_chat_id === 'number') {
      deactivateGroup(chatId);
      upsertGroup({
        chatId: String(rawMsg.migrate_to_chat_id),
        title: chatTitle,
        type: 'supergroup',
        isActive: true,
      });
      return next();
    }

    if (isServiceMessage(rawMsg)) {
      return next();
    }

    if (rawMsg.is_automatic_forward === true) {
      return next();
    }

    const from = incomingMsg.from;
    if (!from || from.is_bot) {
      return next();
    }

    const userId = String(from.id);
    const admin = await isGroupAdmin(ctx.telegram, chatId, from.id);
    if (admin) {
      return next();
    }

    if (isSubscriber(userId)) {
      return next();
    }

    // Unverified member: record as pending, delete message immediately, warn with deep link
    upsertPendingMember({
      userId,
      firstName: from.first_name || '',
      lastName: from.last_name || '',
      username: from.username || '',
      groupId: chatId,
      groupTitle: chatTitle,
    });

    try {
      await ctx.telegram.deleteMessage(ctx.chat.id, incomingMsg.message_id);
    } catch (err) {
      console.error(
        `[ForceSubscribe] Failed to delete message ${incomingMsg.message_id} in ${chatId}:`,
        err,
      );
    }

    const displayName = formatUserName(from);
    const forceTemplate =
      getSetting('force_subscribe_message').trim() ||
      DEFAULT_SETTINGS.force_subscribe_message;
    const textHtml = applyTemplate(forceTemplate, userId, displayName, true);
    const textPlain = applyTemplate(forceTemplate, userId, displayName, false);

    let botUsername = runtimeStatus.username || ctx.botInfo?.username || '';
    if (!botUsername) {
      try {
        const me = await ctx.telegram.getMe();
        botUsername = me.username || '';
        runtimeStatus.username = botUsername;
      } catch {
        // Ignore
      }
    }

    const keyboard = botUsername
      ? Markup.inlineKeyboard([
          [
            Markup.button.url(
              'تفعيل الحساب عبر خاص البوت',
              `https://t.me/${botUsername}?start=verify`,
            ),
          ],
        ])
      : undefined;

    const threadExtra =
      rawMsg.is_topic_message === true && typeof rawMsg.message_thread_id === 'number'
        ? { message_thread_id: rawMsg.message_thread_id }
        : {};

    try {
      const warningMsg = (await safeSendHtml((useHtml) =>
        ctx.telegram.sendMessage(ctx.chat!.id, useHtml ? textHtml : textPlain, {
          parse_mode: useHtml ? 'HTML' : undefined,
          ...threadExtra,
          ...(keyboard ? keyboard : {}),
        }),
      )) as { message_id?: number };

      if (warningMsg?.message_id) {
        const msgId = warningMsg.message_id;
        setTimeout(() => {
          ctx.telegram.deleteMessage(ctx.chat!.id, msgId).catch(() => {});
        }, 15_000);
      }
    } catch (err) {
      console.error('[Bot Warning Error]', err);
    }
  });

  // 4. Private chat /start auto-verification
  instance.start(async (ctx, next) => {
    if (ctx.chat?.type !== 'private' || !ctx.from) return next();

    const userId = String(ctx.from.id);
    const displayName = formatUserName(ctx.from);

    upsertSubscriber({
      userId,
      firstName: ctx.from.first_name || '',
      lastName: ctx.from.last_name || '',
      username: ctx.from.username || '',
    });

    const template =
      getSetting('private_welcome_message').trim() ||
      DEFAULT_SETTINGS.private_welcome_message;
    const textHtml = applyTemplate(template, userId, displayName, false);

    try {
      await safeSendHtml((useHtml) =>
        ctx.reply(
          useHtml ? textHtml : template.replace(/\{name\}/g, displayName),
          {
            parse_mode: useHtml ? 'HTML' : undefined,
          },
        ),
      );
    } catch (err) {
      console.error('[Bot Start Error]', err);
    }
  });

  // 5. Private chat live support forwarding & admin reply routing
  instance.on('message', async (ctx) => {
    if (ctx.chat.type !== 'private' || !ctx.from || ctx.from.is_bot) return;

    const msg = ctx.message as unknown as Record<string, unknown>;
    if (typeof msg.text === 'string' && msg.text.trim().startsWith('/start')) {
      return;
    }

    const senderId = String(ctx.from.id);
    const adminId = getSetting('admin_id').trim();

    // Case A: Admin replying to a forwarded message in private chat
    if (adminId && senderId === adminId) {
      const replyTo =
        'reply_to_message' in ctx.message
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

    // Case B: Member sending message in private chat -> verify & forward to ADMIN_ID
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
      console.error('[Bot Forward Error]', err);
      await ctx.reply(
        'حدث خطأ أثناء توجيه رسالتك للإدارة، يرجى المحاولة لاحقاً.',
      );
    }
  });
}

export async function stopBot(): Promise<SingleBotRuntime> {
  const wasRunning = Boolean(bot);
  if (bot) {
    try {
      bot.stop('restart');
    } catch {
      // Ignore if polling hadn't started
    }
  }
  bot = null;
  runtimeStatus.status = 'stopped';
  runtimeStatus.startedAt = null;
  adminCheckCache.clear();
  if (wasRunning) {
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return getBotStatus();
}

export async function startOrRestartBot(): Promise<SingleBotRuntime> {
  await stopBot();

  const token = getSetting('bot_token').trim();
  if (!token) {
    runtimeStatus.status = 'stopped';
    runtimeStatus.username = '';
    runtimeStatus.firstName = '';
    runtimeStatus.lastError = '';
    runtimeStatus.startedAt = null;
    return getBotStatus();
  }

  runtimeStatus.status = 'starting';
  runtimeStatus.lastError = '';

  const instance = new Telegraf(token);
  setupBotHandlers(instance);

  try {
    const me = await instance.telegram.getMe();
    instance.botInfo = me;
    runtimeStatus.username = me.username || '';
    runtimeStatus.firstName = me.first_name || '';
    runtimeStatus.status = 'running';
    runtimeStatus.startedAt = new Date().toISOString();
    runtimeStatus.lastError = '';
    bot = instance;

    instance
      .launch({
        dropPendingUpdates: false,
        allowedUpdates: ['message', 'edited_message', 'my_chat_member', 'chat_member'],
      })
      .catch((err: unknown) => {
        const message = err instanceof Error ? err.message : String(err);
        if (message.includes('Bot stopped') || message.includes('restart')) {
          return;
        }
        console.error('[Bot Polling Error]', message);
        runtimeStatus.status = 'error';
        runtimeStatus.lastError = message;
        runtimeStatus.startedAt = null;
      });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('[Bot Init Error]', message);
    runtimeStatus.status = 'error';
    runtimeStatus.username = '';
    runtimeStatus.firstName = '';
    runtimeStatus.lastError = message;
    runtimeStatus.startedAt = null;
    bot = null;
  }

  return getBotStatus();
}

export function getBotStatus(): SingleBotRuntime {
  return { ...runtimeStatus };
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
  if (!bot || runtimeStatus.status !== 'running') {
    throw new Error('البوت غير متصل حالياً. يرجى تشغيله أولاً.');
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
          bot!.telegram.sendPhoto(group.chat_id, cleanImage, {
            caption: message,
            parse_mode: useHtml ? 'HTML' : undefined,
          }),
        );
      } else {
        await safeSendHtml((useHtml) =>
          bot!.telegram.sendMessage(group.chat_id, message, {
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
