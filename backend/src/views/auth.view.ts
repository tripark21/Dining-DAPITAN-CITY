import { AccountRole } from '../types/domain';

export interface LoginUserSummary {
  user_id: string;
  role: AccountRole;
  email: string | null;
  mobile_number: string | null;
  first_name: string;
  last_name: string;
  is_active: boolean;
}

export function formatLoginUser(user: LoginUserSummary): LoginUserSummary {
  return {
    user_id: user.user_id,
    role: user.role,
    email: user.email,
    mobile_number: user.mobile_number,
    first_name: user.first_name,
    last_name: user.last_name,
    is_active: user.is_active,
  };
}

export function formatAuthResponse<T extends Record<string, unknown>>(
  user: T,
  accessToken: string,
  refreshToken: string
) {
  return {
    user,
    access_token: accessToken,
    refresh_token: refreshToken,
  };
}

export function formatTokenRefreshResponse(accessToken: string, refreshToken: string) {
  return {
    access_token: accessToken,
    refresh_token: refreshToken,
  };
}

export function formatMeResponse(data: {
  user: Record<string, unknown> | undefined;
  customerProfile: Record<string, unknown> | null;
  latestVerification: Record<string, unknown> | null;
  restaurantMemberships: Array<Record<string, unknown>>;
}) {
  return {
    user: data.user,
    customer_profile: data.customerProfile,
    latest_verification: data.latestVerification,
    restaurant_memberships: data.restaurantMemberships,
  };
}

export function formatProfileUpdateResponse(
  user: Record<string, unknown>,
  customerProfile: Record<string, unknown> | null
) {
  return {
    user,
    customer_profile: customerProfile,
  };
}

export function formatMessageResponse(message: string) {
  return { message };
}
