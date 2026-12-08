export type AccountRole =
  | 'CUSTOMER'
  | 'RESTAURANT_OWNER'
  | 'RESTAURANT_MANAGER'
  | 'RESTAURANT_STAFF'
  | 'SYSTEM_ADMIN';

export type RestaurantMemberRole =
  | 'RESTAURANT_OWNER'
  | 'RESTAURANT_MANAGER'
  | 'RESTAURANT_STAFF';

export type VerificationStatus =
  | 'PENDING'
  | 'APPROVED'
  | 'REJECTED'
  | 'RESUBMISSION_REQUIRED';

export type RestaurantStatus =
  | 'PENDING'
  | 'APPROVED'
  | 'REJECTED'
  | 'SUSPENDED'
  | 'INACTIVE';

export type ReservationStatus =
  | 'PENDING'
  | 'CONFIRMED'
  | 'REJECTED'
  | 'CANCELLED'
  | 'COMPLETED'
  | 'NO_SHOW';

export type OrderType = 'DINE_IN' | 'TAKEOUT';
export type FulfillmentType = 'DINE_IN' | 'PICKUP' | 'DELIVERY';

export type OrderStatus =
  | 'PENDING'
  | 'CONFIRMED'
  | 'PREPARING'
  | 'READY'
  | 'OUT_FOR_DELIVERY'
  | 'COMPLETED'
  | 'REJECTED'
  | 'CANCELLED';

export type PaymentMethodType = 'CASH' | 'ONLINE';

export type PaymentStatus =
  | 'UNPAID'
  | 'AWAITING_VERIFICATION'
  | 'VERIFIED'
  | 'REJECTED'
  | 'CASH_RECEIVED'
  | 'REFUNDED';

export type ProofStatus = 'SUBMITTED' | 'VERIFIED' | 'REJECTED';
export type ReviewStatus = 'VISIBLE' | 'HIDDEN' | 'UNDER_REVIEW';
export type AdminCancellationTarget = 'RESERVATION' | 'ORDER';

export interface AuthenticatedUser {
  userId: string;
  role: AccountRole;
  email: string | null;
  mobileNumber: string | null;
  firstName: string;
  lastName: string;
  tokenVersion?: number;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
      restaurantMembership?: {
        membershipId: string;
        restaurantId: string;
        memberRole: RestaurantMemberRole;
        restaurantStatus?: RestaurantStatus;
      };
    }
  }
}
