import type {
  BillingCycle,
  UserRole,
  VendorPlan,
  VendorStatus,
} from '@prisma/client';

// Core Data Models for Food Ordering Platform

// Vendor Model (Multi-Vendor/White-Label Support)
export interface Vendor {
  id: string;
  name: string; // Restaurant name
  subdomain: string; // e.g., "jollofhub"
  customDomain?: string; // Optional custom domain

  // Branding
  logo?: string;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;

  // Business Info
  businessEmail: string;
  businessPhone: string;
  description?: string;
  /** ISO 4217 for the storefront. See `src/lib/money.ts`. */
  currency: string;

  // Features & Billing
  plan: VendorPlan;
  status: VendorStatus;
  trialEndsAt?: Date;
  billingCycle: BillingCycle;

  /// Signup and onboarding.
  ownerId?: string;
  /** Where the setup wizard left off; absent once finished or skipped. */
  onboardingStep?: string;
  /** When the storefront first became publicly reachable. */
  publishedAt?: Date;
  suspendedAt?: Date;
  suspendedReason?: string;

  // Settings
  settings: VendorSettings;

  // Counts (for super admin stats)
  _count?: {
    users?: number;
    orders?: number;
    menuItems?: number;
    packages?: number;
  };

  createdAt: Date;
  updatedAt: Date;
}

export type { VendorPlan, VendorStatus, BillingCycle };

/**
 * What a vendor looks like to a browser on a public page.
 *
 * `GET /api/vendor/current` serves exactly this, and the root layout seeds
 * exactly this. It is a separate type rather than a `Partial<Vendor>` so the
 * compiler refuses the mistake that disabled three features at once: client
 * code typed its payload as `Vendor`, read `plan` and `status` off it, and got
 * `undefined` — with no error, because the type promised they were there.
 *
 * Anything needing plan, status or billing is an admin surface and should ask
 * the capability-gated `/api/admin/vendor`.
 */
export interface PublicVendor {
  id: string;
  name: string;
  subdomain: string;
  customDomain: string | null;
  logo?: string;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  businessEmail: string;
  businessPhone: string;
  description?: string;
  /**
   * ISO 4217 for the storefront.
   *
   * Public on purpose, unlike plan and status: a diner cannot read a price
   * without it, and it is already visible in every amount on the page.
   */
  currency: string;
}

export interface VendorSettings {
  /** Storefront hero copy, set by the vendor on /admin/settings. */
  tagline?: string;
  headline?: string;
  heroImage?: string;
  /** The vendor's own words, rendered on /about. */
  story?: string;

  allowCustomDomain?: boolean;
  maxMenuItems?: number;
  maxOrders?: number;
  enableAnalytics?: boolean;
  enableMarketingTools?: boolean;
  customCss?: string;

  /**
   * Optional public-profile data used for search-engine structured data.
   *
   * Everything here is omitted from the emitted schema when absent — a store
   * that has not entered an address must not inherit another store's.
   */
  address?: {
    streetAddress: string;
    addressLocality: string;
    addressRegion: string;
    postalCode: string;
    addressCountry: string;
  };
  geo?: { latitude: number; longitude: number };
  /** Schema.org format, e.g. ['Mo-Th 11:00-22:00']. */
  openingHours?: string[];
  servesCuisine?: string[];
  priceRange?: string;
  /** Social profile URLs, emitted as schema.org `sameAs`. */
  socialLinks?: string[];

  [key: string]: unknown; // Allow additional settings
}

// User and Authentication Models
export interface User {
  id: string;
  email: string;
  name: string;
  phone?: string;
  role: UserRole;
  vendorId?: string; // Optional for backwards compatibility
  vendor?: Vendor; // Populated vendor data
  addresses: Address[];
  createdAt: Date;
  updatedAt: Date;
}

export interface Address {
  id: string;
  street: string;
  unit?: string;
  city: string;
  province: string;
  postalCode: string;
  isDefault: boolean;
  createdAt: Date;
  updatedAt: Date;
}

// Menu and Product Models
export interface MenuItem {
  id: string;
  name: string;
  description: string;
  basePrice: number;
  category: MenuCategory;
  image: string;
  images?: string[]; // Multiple product images for gallery
  slug?: string; // SEO-friendly URL slug
  seoTitle?: string; // Custom page title
  seoDescription?: string; // Meta description
  chefNotes?: string; // Chef's recommendations
  preparationTime?: number; // Estimated prep time in minutes
  allergens?: string[]; // Allergen information
  status: 'active' | 'inactive' | 'sold_out' | 'low_stock';
  customizations: Customization[];
  tags: string[];
  relatedItemIds?: string[]; // Related product IDs
  vendorId: string; // Multi-vendor support
  createdAt: Date;
  updatedAt: Date;
}

export interface MenuCategory {
  id: string;
  name: string;
  description: string;
  displayOrder: number;
  isActive: boolean;
  vendorId: string; // Multi-vendor support
}

export interface Customization {
  id: string;
  name: string;
  type: 'radio' | 'checkbox' | 'text';
  options: CustomizationOption[];
  required: boolean;
  maxSelections?: number;
}

export interface CustomizationOption {
  id: string;
  name: string;
  priceModifier: number;
  isAvailable: boolean;
}

// Package Models
export interface Package {
  id: string;
  name: string;
  description: string;
  type: 'daily' | 'weekly' | 'monthly';
  price: number;
  includedItems: PackageItem[];
  image: string;
  images?: string[]; // Multiple product images for gallery
  slug?: string; // SEO-friendly URL slug
  seoTitle?: string; // Custom page title
  seoDescription?: string; // Meta description
  savingsAmount?: number; // Calculated savings
  originalPrice?: number; // Sum of individual items
  isActive: boolean;
  features: string[];
  relatedPackageIds?: string[]; // Related package IDs
  vendorId: string; // Multi-vendor support
  createdAt?: Date;
  updatedAt?: Date;
}

export interface PackageItem {
  menuItemId: string;
  quantity: number;
  includedCustomizations: string[];
}

// Cart and Order Models
export interface CartItem {
  id: string;
  menuItemId: string;
  name: string; // Menu item name for display
  image?: string; // Menu item image for display
  quantity: number;
  selectedCustomizations: SelectedCustomization[];
  specialInstructions?: string;
  unitPrice: number;
  totalPrice: number;
}

export interface SelectedCustomization {
  customizationId: string;
  customizationName?: string; // Add the actual name for display
  optionIds: string[];
  optionNames?: string[]; // Add the actual option names for display
  textValue?: string;
}

export interface Order {
  id: string;
  orderNumber: string;
  customerId: string;
  customer?: {
    id: string;
    name: string;
    email: string;
    phone?: string;
  };
  items: OrderItem[];
  subtotal: number;
  tax: number;
  deliveryFee: number;
  tip: number;
  total: number;
  /**
   * What this order was priced in, captured when it was placed.
   *
   * Render amounts with this, not the vendor's current currency — otherwise a
   * vendor switching currency reprices every receipt in every customer's
   * order history.
   */
  currency: string;
  status: OrderStatus;
  deliveryType: 'delivery' | 'pickup';
  deliveryAddress?: Address;
  scheduledFor?: Date;
  estimatedDelivery?: Date;
  paymentStatus: PaymentStatus;
  specialInstructions?: string;
  vendorId: string; // Multi-vendor support
  createdAt: Date;
  updatedAt: Date;
}

export interface OrderItem {
  id: string;
  menuItemId: string;
  quantity: number;
  unitPrice: number;
  customizations: SelectedCustomization[];
  specialInstructions?: string;
  totalPrice: number;
  menuItem?: {
    id: string;
    name: string;
    image?: string;
  };
}

export type OrderStatus =
  | 'pending'
  | 'confirmed'
  | 'preparing'
  | 'ready'
  | 'out_for_delivery'
  | 'delivered'
  | 'cancelled';

export type PaymentStatus =
  | 'pending'
  | 'processing'
  | 'completed'
  | 'failed'
  | 'refunded';

// API Response Types
export interface APIResponse<T> {
  data: T;
  success: boolean;
  message?: string;
}

export interface APIError {
  code: string;
  message: string;
  details?: Record<string, unknown>;
  timestamp: Date;
  path: string;
  requestId: string;
}

export type ErrorCode =
  | 'NETWORK_ERROR'
  | 'VALIDATION_ERROR'
  | 'AUTHENTICATION_ERROR'
  | 'AUTHORIZATION_ERROR'
  | 'NOT_FOUND'
  | 'SERVER_ERROR'
  | 'PAYMENT_ERROR';

// Form Types
export interface LoginForm {
  email: string;
  password: string;
}

export interface RegisterForm {
  name: string;
  email: string;
  password: string;
  confirmPassword: string;
}

export interface CheckoutForm {
  deliveryType: 'delivery' | 'pickup';
  deliveryAddress?: Address;
  scheduledFor?: Date;
  specialInstructions?: string;
  paymentMethod: string;
}

// State Management Interfaces
export interface CartStore {
  items: CartItem[];
  isOpen: boolean;
  addItem: (item: CartItem) => void;
  removeItem: (itemId: string) => void;
  updateQuantity: (itemId: string, quantity: number) => void;
  updateCustomizations: (
    itemId: string,
    customizations: SelectedCustomization[]
  ) => void;
  clearCart: () => void;
  toggleCart: () => void;
  getTotalItems: () => number;
  getSubtotal: () => number;
  getTotal: () => number;
}

export interface UserStore {
  user: User | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => void;
  updateProfile: (updates: Partial<User>) => Promise<void>;
  addAddress: (address: Omit<Address, 'id'>) => Promise<void>;
  setDefaultAddress: (addressId: string) => Promise<void>;
}

export interface AdminFilters {
  status?: OrderStatus[];
  dateRange?: {
    start: Date;
    end: Date;
  };
  searchQuery?: string;
  category?: string;
}

export interface AdminStore {
  selectedOrders: string[];
  filters: AdminFilters;
  setFilters: (filters: Partial<AdminFilters>) => void;
  selectOrder: (orderId: string) => void;
  deselectOrder: (orderId: string) => void;
  selectAllOrders: (orderIds: string[]) => void;
  clearSelection: () => void;
  bulkUpdateStatus: (status: OrderStatus) => Promise<void>;
}

// Utility Types
export interface PaginationParams {
  page: number;
  limit: number;
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
}

export interface PaginatedResponse<T> {
  data: T[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export interface SearchParams {
  query?: string;
  category?: string;
  status?: string;
  dateFrom?: string;
  dateTo?: string;
}

// Action Result Types
export interface ActionResult<T = unknown> {
  success: boolean;
  data?: T;
  error?: string;
  errors?: Record<string, string[]>;
}
