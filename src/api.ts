import type {
  AuthStatusResponse,
  BroadcastRecord,
  BroadcastResultDetail,
  GroupRecord,
  OverviewResponse,
  PendingMemberRecord,
  SingleBotRuntime,
  SubscriberRecord,
} from './types';

async function request<T>(
  url: string,
  options: RequestInit = {},
  token?: string | null,
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(url, {
    ...options,
    headers,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(
      typeof data?.error === 'string' ? data.error : 'حدث خطأ غير متوقع.',
    ) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }

  return data as T;
}

export const api = {
  getAuthStatus: () => request<AuthStatusResponse>('/api/auth/status'),

  setupPassword: (password: string) =>
    request<{ token: string; authenticated: boolean }>('/api/auth/setup', {
      method: 'POST',
      body: JSON.stringify({ password }),
    }),

  login: (password: string) =>
    request<{ token: string; authenticated: boolean }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ password }),
    }),

  changePassword: (
    token: string,
    currentPassword: string,
    newPassword: string,
  ) =>
    request<{ ok: boolean }>(
      '/api/auth/change-password',
      {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      },
      token,
    ),

  getOverview: (token: string) =>
    request<OverviewResponse>('/api/overview', { method: 'GET' }, token),

  saveConnectionSettings: (
    token: string,
    payload: {
      botToken?: string;
      clearBotToken?: boolean;
      apiId?: string;
      apiHash?: string;
      clearApiHash?: boolean;
      adminId?: string;
      autoStart?: boolean;
    },
  ) =>
    request<{ ok: boolean; bot: SingleBotRuntime }>(
      '/api/settings/connection',
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      },
      token,
    ),

  saveMessages: (
    token: string,
    payload: {
      welcomeMessage: string;
      forceSubscribeMessage: string;
      privateWelcomeMessage: string;
    },
  ) =>
    request<{ ok: boolean }>(
      '/api/settings/messages',
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      },
      token,
    ),

  restartBot: (token: string) =>
    request<{ ok: boolean; bot: SingleBotRuntime }>(
      '/api/bots/restart',
      { method: 'POST' },
      token,
    ),

  stopBot: (token: string) =>
    request<{ ok: boolean; bot: SingleBotRuntime }>(
      '/api/bots/stop',
      { method: 'POST' },
      token,
    ),

  sendBroadcast: (
    token: string,
    payload: { message: string; imageUrl?: string },
  ) =>
    request<{
      ok: boolean;
      totalGroups: number;
      successCount: number;
      failedCount: number;
      details: BroadcastResultDetail[];
      broadcasts: BroadcastRecord[];
      groups: GroupRecord[];
    }>(
      '/api/broadcast',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      token,
    ),

  deleteGroup: (token: string, chatId: string) =>
    request<{ ok: boolean; groups: GroupRecord[] }>(
      `/api/groups/${encodeURIComponent(chatId)}`,
      { method: 'DELETE' },
      token,
    ),

  verifyPendingMember: (token: string, userId: string) =>
    request<{
      ok: boolean;
      subscribers: SubscriberRecord[];
      pendingMembers: PendingMemberRecord[];
    }>(
      `/api/subscribers/${encodeURIComponent(userId)}/verify`,
      { method: 'POST' },
      token,
    ),

  removeMember: (token: string, userId: string) =>
    request<{
      ok: boolean;
      subscribers: SubscriberRecord[];
      pendingMembers: PendingMemberRecord[];
    }>(
      `/api/subscribers/${encodeURIComponent(userId)}`,
      { method: 'DELETE' },
      token,
    ),
};
