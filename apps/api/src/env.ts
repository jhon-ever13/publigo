import type { AdQueueEvent, AyacuchoDistrict, UserRole } from '@anunciaedge/shared';
import type { AdChatRoom } from './durable/AdChatRoom.js';
import type { UserAlertHub } from './durable/UserAlertHub.js';
import type { CampaignWorkflowParams } from './workflows/CampaignLifecycleWorkflow.js';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  district: AyacuchoDistrict;
}

export interface Bindings {
  DB: D1Database;
  MEDIA_BUCKET: R2Bucket;
  CATALOG_KV: KVNamespace;
  AD_VECTORS?: VectorizeIndex;
  AI?: Ai;
  CHAT_ROOM: DurableObjectNamespace<AdChatRoom>;
  ALERT_HUB: DurableObjectNamespace<UserAlertHub>;
  AD_EVENTS_QUEUE: Queue<AdQueueEvent>;
  CAMPAIGN_WORKFLOW: Workflow<CampaignWorkflowParams>;
  AD_METRICS?: AnalyticsEngineDataset;

  ENVIRONMENT: 'dev' | 'staging' | 'production' | 'test';
  CORS_ORIGIN: string;
  AI_MODE?: 'cloudflare' | 'local_fallback';
  JWT_SECRET?: string;
  TURNSTILE_SITE_KEY?: string;
  TURNSTILE_SECRET_KEY?: string;
  GOOGLE_CLIENT_ID?: string;
  WEBHOOK_SECRET?: string;
  CLOUDFLARE_ACCOUNT_ID?: string;
  CLOUDFLARE_API_TOKEN?: string;
  CF_ACCESS_TEAM_DOMAIN?: string;
  CF_ACCESS_AUD?: string;
}

export interface AppVariables {
  user?: AuthUser;
  requestId: string;
}

export type AppEnv = {
  Bindings: Bindings;
  Variables: AppVariables;
};
