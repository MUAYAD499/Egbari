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

export interface GroupRecord {
  chat_id: string;
  title: string;
  type: string;
  member_count: number;
  is_active: number;
  added_at: string;
  updated_at: string;
}

export interface SubscriberRecord {
  user_id: string;
  first_name: string;
  last_name: string;
  username: string;
  subscribed_at: string;
  last_active_at: string;
}

export interface PendingMemberRecord {
  user_id: string;
  first_name: string;
  last_name: string;
  username: string;
  group_id: string;
  group_title: string;
  first_seen_at: string;
  last_seen_at: string;
}

export interface BroadcastRecord {
  id: number;
  message: string;
  image_url: string;
  total_groups: number;
  success_count: number;
  failed_count: number;
  created_at: string;
}

export interface DashboardSettings {
  hasBot1Token: boolean;
  hasBot2Token: boolean;
  bot1TokenMasked: string;
  bot2TokenMasked: string;
  apiId: string;
  hasApiHash: boolean;
  apiHashMasked: string;
  adminId: string;
  welcomeMessage: string;
  forceSubscribeMessage: string;
  bot2WelcomeMessage: string;
}

export interface OverviewResponse {
  stats: {
    totalGroups: number;
    totalSubscribers: number;
    totalPending: number;
    totalBroadcasts: number;
  };
  bots: BotsRuntimeStatus;
  uptimeSeconds: number;
  uptimeFormatted: string;
  groups: GroupRecord[];
  subscribers: SubscriberRecord[];
  pendingMembers: PendingMemberRecord[];
  broadcasts: BroadcastRecord[];
  settings: DashboardSettings;
}

export interface AuthStatusResponse {
  needsSetup: boolean;
  envManaged: boolean;
}

export interface BroadcastResultDetail {
  chatId: string;
  title: string;
  ok: boolean;
  error?: string;
}
