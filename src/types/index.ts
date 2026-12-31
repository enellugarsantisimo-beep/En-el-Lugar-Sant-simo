export type Language = 'es' | 'en';

export type PageId =
  | 'nosotros'
  | 'apoyo-social'
  | 'grupos-de-vida'
  | 'en-vivo'
  | 'multimedia'
  | 'ruta-de-crecimiento'
  | 'info'
  | 'sos'
  | 'tienda'
  | 'dona'
  | 'cuenta';

export interface UserOrderItem {
  name: string;
  variant: string;
  qty: number;
  unitPriceCOP: number;
}

export type FulfillmentStatus =
  | 'PREPARANDO'
  | 'PRODUCTO_DISPONIBLE'
  | 'AGOTADO'
  | 'YA_ENVIADO'
  | 'EN_ENVIO'
  | 'POR_ENTREGAR'
  | 'ENTREGADO';

export type StoreStockStatus = 'PRODUCTO_DISPONIBLE' | 'AGOTADO' | 'EN_ENVIO';

export interface StoreInventoryItem {
  productId: string;
  sku?: string;
  categorySku?: string;
  extraField?: string;
  customFields?: Record<string, string>;
  productName: string;
  category: string;
  variantLabel: string;
  description?: string;
  imageUrl?: string;
  stockInitial: number;
  stockSold: number;
  stockAvailable: number;
  unitPriceCOP: number;
  productStatus: StoreStockStatus;
  updatedAt?: string;
}

export interface UserOrder {
  id: number;
  orderCode: string;
  wompiReference: string | null;
  txId: string | null;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  deliveryMethod: 'pickup' | 'bogota' | 'nacional';
  shippingAddress: string | null;
  shippingCity: string | null;
  items: UserOrderItem[];
  subtotalCOP: number;
  shippingCOP: number;
  totalCOP: number;
  paymentMethod: 'WOMPI' | 'WHATSAPP';
  status: 'PENDING' | 'APPROVED' | 'DECLINED' | 'VOIDED' | 'ERROR' | 'REQUESTED';
  fulfillmentStatus: FulfillmentStatus;
  carrier: string;
  trackingNumber: string | null;
  createdAt: string;
  updatedAt?: string;
}

export interface UserOneTimeDonation {
  id: number;
  reference: string;
  txId: string | null;
  donationType: string;
  amountCOP: number;
  customerName: string;
  customerEmail: string;
  customerPhone: string | null;
  status: 'PENDING' | 'APPROVED' | 'DECLINED' | 'VOIDED' | 'ERROR';
  paymentMethodType: string | null;
  createdAt: string;
  updatedAt?: string;
}

export type UserActivityType =
  | 'PRAYER_REQUEST'
  | 'LIFE_GROUP'
  | 'PASTORAL_CARE'
  | 'SERVING'
  | 'OTHER';

export type UserActivityStatus = 'RECEIVED' | 'IN_REVIEW' | 'CONNECTED' | 'CLOSED';

export interface UserActivity {
  id: number;
  activityType: UserActivityType;
  title: string;
  detail: string | null;
  category: string | null;
  status: UserActivityStatus;
  contactName: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  isConfidential: boolean;
  createdAt: string;
  updatedAt?: string;
}

export interface MeetingSchedule {
  id: string;
  title: string;
  subtitle: string;
  tag: string;
  day: string;
  time: string;
  modality: 'Presencial y En Vivo' | 'Presencial y Virtual' | 'Virtual vía Google Meet' | 'Presencial';
  locationOrPlatform: string;
  meetLink?: string;
  description: string;
  badgeColor: string;
}

export interface Pillar {
  number: string;
  title: string;
  tagline: string;
  description: string;
  biblicalFoundation: string;
  practicalApplication: string[];
}

export interface Ministry {
  id: string;
  name: string;
  audience: string;
  iconName: string;
  summary: string;
  schedule: string;
  leader: string;
  activities: string[];
}

export interface CellGroup {
  id: string;
  name: string;
  zone: 'Fontibón / Salitre' | 'Calle 24 / Boyacá' | 'Occidente' | 'Norte' | 'Virtual';
  neighborhood: string;
  dayAndTime: string;
  host: string;
  modality: 'Presencial' | 'Virtual';
}

export interface Sermon {
  id: string;
  title: string;
  series: string;
  preacher: string;
  date: string;
  passage: string;
  duration: string;
  youtubeId?: string;
  videoUrl?: string;
  summary: string;
  keyPoints: string[];
  outlineDownloadUrl?: string;
}

export interface Devotional {
  id: string;
  dayOfWeek: string;
  title: string;
  passage: string;
  verseText: string;
  reflection: string;
  practicalChallenge: string;
  prayer: string;
}

export interface EventItem {
  id: string;
  title: string;
  dateStr: string;
  timeStr: string;
  category: 'Servicio' | 'Ayuno' | 'Oración' | 'Jóvenes' | 'Social' | 'Especial';
  location: string;
  description: string;
  isUpcoming: boolean;
  requiresRegistration?: boolean;
}

export interface SocialImpactStory {
  id: string;
  title: string;
  location: string;
  summary: string;
  beneficiaries: string;
  quote: string;
  author: string;
}

export interface DonationTier {
  id: string;
  amountCOP: number;
  label: string;
  impactDescription: string;
  isPopular?: boolean;
}

export interface Testimony {
  id: string;
  author: string;
  area: string;
  excerpt: string;
  fullStory: string;
  timeAgo: string;
}

export interface PastoralCareRequest {
  fullName: string;
  phone: string;
  email?: string;
  reason: 'Oración' | 'Consejería familiar' | 'Duelo / Pérdida' | 'Orientación espiritual' | 'Primera visita';
  message: string;
  preferredContact: 'WhatsApp' | 'Llamada' | 'Reunión Presencial';
  isConfidential: boolean;
}
