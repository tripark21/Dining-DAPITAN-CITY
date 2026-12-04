import { Request, Response, NextFunction } from 'express';
import { query } from '../db/pool';
import { verifyAccessToken } from '../services/auth.service';
import { AccountRole, AuthenticatedUser, RestaurantMemberRole } from '../types/domain';
import { AppError } from '../utils/errors';
import { parseUuidParam } from '../utils/validation';

async function loadActiveUser(userId: string): Promise<AuthenticatedUser | null> {
  const result = await query<{
    user_id: string;
    role: AccountRole;
    email: string | null;
    mobile_number: string | null;
    first_name: string;
    last_name: string;
  }>(
    `SELECT user_id, role, email, mobile_number, first_name, last_name
     FROM users
     WHERE user_id = $1 AND is_active = true AND deleted_at IS NULL`,
    [userId]
  );

  const row = result.rows[0];
  if (!row) return null;

  return {
    userId: row.user_id,
    role: row.role,
    email: row.email,
    mobileNumber: row.mobile_number,
    firstName: row.first_name,
    lastName: row.last_name,
  };
}

export async function authenticate(
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new AppError(401, 'Authentication required.', 'UNAUTHORIZED');
    }

    const token = authHeader.slice(7).trim();
    const payload = verifyAccessToken(token);
    const user = await loadActiveUser(payload.sub);

    if (!user) {
      throw new AppError(401, 'User account is inactive or no longer exists.', 'UNAUTHORIZED');
    }

    req.user = user;
    next();
  } catch (err) {
    next(err);
  }
}

export async function optionalAuth(
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return next();
    }

    const token = authHeader.slice(7).trim();
    const payload = verifyAccessToken(token);
    const user = await loadActiveUser(payload.sub);
    if (user) {
      req.user = user;
    }
    next();
  } catch {
    // Ignore invalid optional token and continue as unauthenticated
    next();
  }
}

export function requireRole(...roles: AccountRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      return next(new AppError(401, 'Authentication required.', 'UNAUTHORIZED'));
    }
    if (!roles.includes(req.user.role)) {
      return next(
        new AppError(403, 'You do not have permission to perform this action.', 'FORBIDDEN')
      );
    }
    next();
  };
}

export async function findActiveRestaurantMembership(
  restaurantId: string,
  userId: string,
  allowedRoles?: RestaurantMemberRole[]
): Promise<{
  membershipId: string;
  restaurantId: string;
  memberRole: RestaurantMemberRole;
} | null> {
  const result = await query<{
    membership_id: string;
    restaurant_id: string;
    member_role: RestaurantMemberRole;
  }>(
    `SELECT rm.membership_id, rm.restaurant_id, rm.member_role
     FROM restaurant_memberships rm
     JOIN users u ON u.user_id = rm.user_id
     WHERE rm.restaurant_id = $1
       AND rm.user_id = $2
       AND rm.is_active = true
       AND u.is_active = true
       AND u.deleted_at IS NULL
       AND u.role = rm.member_role`,
    [restaurantId, userId]
  );

  const row = result.rows[0];
  if (!row) return null;
  if (allowedRoles && !allowedRoles.includes(row.member_role)) return null;

  return {
    membershipId: row.membership_id,
    restaurantId: row.restaurant_id,
    memberRole: row.member_role,
  };
}

export function requireRestaurantMember(
  allowedRoles: RestaurantMemberRole[] = [
    'RESTAURANT_OWNER',
    'RESTAURANT_MANAGER',
    'RESTAURANT_STAFF',
  ],
  paramName = 'restaurantId'
) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.user) {
        throw new AppError(401, 'Authentication required.', 'UNAUTHORIZED');
      }

      const restaurantId = parseUuidParam(req.params[paramName], 'restaurantId');
      const membership = await findActiveRestaurantMembership(
        restaurantId,
        req.user.userId,
        allowedRoles
      );

      if (!membership) {
        throw new AppError(
          403,
          'Active authorized membership for this restaurant is required.',
          'FORBIDDEN'
        );
      }

      req.restaurantMembership = membership;
      next();
    } catch (err) {
      next(err);
    }
  };
}
