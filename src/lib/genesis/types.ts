/** Shapes returned by the Genesis /oms API. */

export type InvoiceSummary = {
  order_id: string;
  issued: boolean;
  number: string | null;
  issued_at: string | null;
  issued_by: string | null;
  sent_at: string | null;
  sent_count: number;
  file_name: string | null;
  can_issue: boolean;
  missing_config: string[];
  gst_rate: number;
  totals: Record<"taxable" | "cgst" | "sgst" | "igst" | "tax" | "discount" | "total", Money>;
};

export type Money = { paise: number; display: string };

export type Me = {
  id: string;
  email: string;
  name: string;
  role: string;
  role_label: string;
  tenant_id: string;
  /** Missing on Genesis versions that serve a single business. */
  business?: { id: string; name: string };
  permissions: string[];
  /** 'crm' when signed in through the CRM account, with no Genesis password. */
  via?: 'crm' | 'password';
};

export type OrderRow = {
  id: string;
  channel: string;
  external_order_id: string | null;
  customer: { name: string | null; phone: string };
  lines: number;
  total: Money;
  oms_status: string;
  payment_status: string;
  external_status: string | null;
  assigned_to: string | null;
  created_at: string;
};

export type OrderList = { page: number; page_size: number; total: number; orders: OrderRow[] };

export type TimelineEntry = {
  from_status: string | null;
  to_status: string;
  external_status: string | null;
  source: string;
  actor: string | null;
  note: string | null;
  at: string;
};

export type Shipment = {
  courier: string | null;
  courier_name: string | null;
  tracking_id: string | null;
  tracking_url: string | null;
  custom_tracking_url: string | null;
  shipped_at: string | null;
};

export type Courier = { code: string; name: string; track_url: string };

export type OrderDetail = {
  shipment?: Shipment;
  id: string;
  channel: string;
  external_order_id: string | null;
  external_status: string | null;
  oms_status: string;
  payment_status: string;
  assigned_to: string | null;
  created_at: string;
  paid_at: string | null;
  next_statuses: string[];
  customer: { id: string | null; name: string | null; phone: string | null };
  shipping_address: { name: string; line1: string; line2: string | null; city: string; pincode: string } | null;
  items: { sku: string; product: string | null; size: string | null; qty: number; unit_price: Money; line_total: Money }[];
  totals: { subtotal: Money; shipping: Money; total: Money; discount?: Money };
  created_by?: string | null;
  reserved_until?: string | null;
  payments: {
    id: string;
    kind: string;
    status: string;
    amount: Money;
    method?: string | null;
    reference?: string | null;
    recorded_by?: string | null;
    expires_at?: string | null;
    short_url: string | null;
    gateway_payment_id: string | null;
    gateway_link_id: string | null;
    created_at: string;
  }[];
  timeline: TimelineEntry[];
  notes: { id: number; author: string; text: string; at: string }[];
};

export type Dashboard = {
  kpis: {
    total_orders: number;
    orders_today: number;
    awaiting_payment: number;
    to_process: number;
    ready_to_dispatch: number;
    in_shipping: number;
    delivered: number;
    cancelled: number;
    returns: number;
    sales: Money;
  };
  by_channel: { channel: string; orders: number; sales: Money }[];
  by_status: Record<string, number>;
  recent_activity: (TimelineEntry & { order_id: string; channel: string })[];
};

export type Channel = {
  code: string;
  name: string;
  enabled: boolean;
  orders: number;
  last_sync_at: string | null;
  last_error: string | null;
  sync_info: Record<string, unknown> | null;
};

export type Staff = {
  id: string;
  email: string;
  name: string;
  role: string;
  role_label: string;
  is_active: boolean;
  last_login_at: string | null;
};

export type Chat = {
  id: string;
  customer: {
    id: string;
    name: string | null;
    phone: string;
    phone_raw?: string | null;
    wa_id?: string | null;
  };
  reason: string;
  reason_label: string;
  context?: string | null;
  status: "open" | "resolved";
  paused: boolean;
  cart: string | null;
  resolved_by: string | null;
  created_at: string;
  updated_at: string;
};

export type CatalogueItem = {
  sku: string;
  product: string;
  category: string;
  size: string;
  active: boolean;
  price: Money;
  on_hand: number;
  reserved: number;
  available: number;
  stock_updated_at: string | null;
};

export type Catalogue = {
  master: "website" | "oms";
  website_admin_url: string;
  website_sync: { mode: string; every_minutes: number; last_sync_at: string | null; last_error: string | null };
  can_edit_stock: boolean;
  can_edit_price: boolean;
  items: CatalogueItem[];
};

export type QuoteLine = {
  sku: string;
  product: string;
  size: string;
  qty: number;
  available: number;
  unit_price: Money;
  line_total: Money;
};

export type Quote = {
  ok: boolean;
  lines: QuoteLine[];
  problems: { sku: string; code: string; message: string; available?: number }[];
  subtotal: Money;
  discount: Money;
  shipping: Money;
  total: Money;
};

export type PaymentLinkResult = {
  order_id?: string;
  short_url?: string;
  expires_at?: string | null;
  sent: boolean;
  mocked?: boolean;
  send_error?: string;
};

export type CreatedOrder = { id: string; total: Money; payment_link: PaymentLinkResult | null };
