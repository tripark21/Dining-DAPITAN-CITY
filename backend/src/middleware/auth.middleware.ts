import { Request, Response, NextFunction } from 'express';
import { ActiveRestaurantMembership, RestaurantModel } from '../models/restaurant.model';
import { UserModel } from '../models/user.model';
import { verifyAccessToken } from '../services/auth.service';
import { AccountRole, RestaurantMemberRole } from '../types/domain';
import { AppError } from '../utils/errors';
import { parseUuidParam } from '../utils/validation';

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
    const user = await UserModel.findActiveAuthUser(payload.sub);

    if (!user) {
      throw new AppError(401, 'User account is inactive or no longer exists.', 'UNAUTHORIZED');
    }
    if ((payload.tv ?? 1) !== (user.tokenVersion ?? 1)) {
      throw new AppError(401, 'Session has been revoked. Please sign in again.', 'TOKEN_REVOKED');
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
    const user = await UserModel.findActiveAuthUser(payload.sub);
    if (user && (payload.tv ?? 1) === (user.tokenVersion ?? 1)) {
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
): Promise<ActiveRestaurantMembership | null> {
  return RestaurantModel.findActiveMembership(restaurantId, userId, allowedRoles);
}

export function requireRestaurantMember(
  allowedRoles: RestaurantMemberRole[] = [
    'RESTAURANT_OWNER',
    'RESTAURANT_MANAGER',
    'RESTAURANT_STAFF',
  ],
  paramName = 'restaurantId',
  options: { allowWhenSuspended?: boolean } = {}
) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.user) {
        throw new AppError(401, 'Authentication required.', 'UNAUTHORIZED');
      }

      const restaurantId = parseUuidParam(req.params[paramName], 'restaurantId');
      const membership = await RestaurantModel.findActiveMembership(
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

      const isMutating = !['GET', 'HEAD', 'OPTIONS'].includes(req.method.toUpperCase());
      if (
        isMutating &&
        !options.allowWhenSuspended &&
        (membership.restaurantStatus === 'SUSPENDED' || membership.restaurantStatus === 'INACTIVE')
      ) {
        throw new AppError(
          403,
          `This restaurant is currently ${membership.restaurantStatus}. Operational changes are disabled until reactivated by an administrator.`,
          'RESTAURANT_SUSPENDED'
        );
      }

      req.restaurantMembership = membership;
      next();
    } catch (err) {
      next(err);
    }
  };
}
