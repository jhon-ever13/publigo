import type { AdCategory, AdStatus, AdType, AyacuchoDistrict, UserRole } from './constants.js';

export interface UserDTO {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  district: AyacuchoDistrict;
  avatarUrl?: string;
  createdAt: string;
}

export interface AdDTO {
  id: string;
  userId: string;
  authorName?: string;
  type: AdType;
  title: string;
  description: string;
  category: AdCategory;
  district: AyacuchoDistrict;
  pricePen: number;
  status: AdStatus;
  startsAt: string;
  expiresAt: string;
  moderationStatus: 'pending' | 'approved' | 'rejected';
  rejectionReason?: string;
  isFeatured: boolean;
  mediaKeys: string[];
  mediaUrls: string[];
  createdAt: string;
  updatedAt?: string;
  similarityScore?: number;
  closedByOwner?: boolean;
  sold?: boolean;
  locationReference?: string;
  locationLat?: number | null;
  locationLng?: number | null;
  mapsUrl?: string;
}

export interface AdDraftDTO {
  type: AdType;
  title: string;
  description: string;
  category: AdCategory;
  district: AyacuchoDistrict;
  pricePen: number;
  durationDays: number;
  locationReference: string;
  suggestedTags: string[];
  engine: 'workers_ai' | 'local_fallback';
}

export interface MarketOrder {
  id: string;
  adId: string;
  title: string;
  sellerId: string;
  seller: string;
  buyer: string;
  kind: 'purchase' | 'service';
  method: 'agency' | 'meet' | 'service';
  details: string;
  deliveryNote: string;
  amountPen: number;
  status: 'pending' | 'unpaid' | 'accepted' | 'rejected' | 'cancelled' | 'completed';
}

export interface AdMatchDTO {
  id: string;
  sourceAdId: string;
  matchedAdId: string;
  score: number;
  notified: boolean;
  createdAt: string;
  matchedAd?: AdDTO;
}

export interface CampaignDTO {
  id: string;
  adId: string;
  workflowInstanceId: string | null;
  daysDuration: 3 | 7 | 15;
  amountPen: number;
  paymentStatus: 'pending' | 'paid' | 'failed';
  startsAt: string | null;
  expiresAt: string | null;
  createdAt: string;
}

export interface AdAnalyticsDTO {
  adId: string;
  impressions: number;
  clicks: number;
  contacts: number;
  ctr: number;
  periodDays: number;
  source: 'analytics_engine' | 'local_fallback';
}

export interface ModerationLogDTO {
  revision: number;
  id: string;
  adId: string;
  adTitle?: string;
  adDescription?: string;
  adDistrict?: string;
  verdict: 'approved' | 'rejected' | 'flagged';
  reason: string;
  aiConfidence: number;
  reviewedBy: string | null;
  createdAt: string;
}

export interface ChatMessageDTO {
  id: string;
  adId: string;
  senderId: string;
  senderName: string;
  body: string;
  createdAt: string;
}

export interface MatchAlertDTO {
  id: string;
  type: 'match_found' | 'admin_pending_offer' | 'admin_new_ad';
  sourceAdId: string;
  matchedAdId: string;
  matchedTitle: string;
  matchedType: AdType;
  district: AyacuchoDistrict;
  pricePen: number;
  score: number;
  authorName?: string;
  message?: string;
  createdAt: string;
}

export interface AdQueueEvent {
  adId: string;
  revision?: number;
  userId: string;
  type: AdType;
  title: string;
  description: string;
  category: AdCategory;
  district: AyacuchoDistrict;
  pricePen: number;
}

export interface AdReportDTO {
  id: string;
  adId: string;
  adTitle: string;
  adDistrict: string;
  adStatus: AdStatus;
  reporterId: string;
  reporterName: string;
  reporterEmail: string;
  reason: 'fraud' | 'inappropriate' | 'duplicate' | 'other';
  details: string;
  status: 'open' | 'resolved' | 'dismissed';
  resolutionNote: string;
  resolvedBy: string | null;
  createdAt: string;
  resolvedAt: string | null;
}

export interface ChatThreadDTO {
  id: string;
  adId: string;
  adTitle: string;
  adDistrict: string;
  adPricePen: number;
  ownerId: string;
  ownerName: string;
  buyerId: string;
  buyerName: string;
  peerId: string;
  peerName: string;
  lastMessageAt: string;
}
