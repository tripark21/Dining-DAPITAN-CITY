import { Request, Response } from 'express';
import { withTransaction } from '../db/pool';
import { UserModel } from '../models/user.model';
import {
  hashPassword,
  signAccessToken,
  signRefreshToken,
  verifyPassword,
  verifyRefreshToken,
} from '../services/auth.service';
import { AppError } from '../utils/errors';
import { parseBody } from '../utils/validation';
import {
  changePasswordSchema,
  loginSchema,
  refreshSchema,
  registerSchema,
  updateMeSchema,
} from '../validators/auth.validator';
import {
  formatAuthResponse,
  formatLoginUser,
  formatMeResponse,
  formatMessageResponse,
  formatProfileUpdateResponse,
  formatTokenRefreshResponse,
} from '../views/auth.view';

export const AuthController = {
  async register(req: Request, res: Response): Promise<void> {
    const body = parseBody(registerSchema, req.body);
    const passwordHash = await hashPassword(body.password);

    const created = await withTransaction(null, async (client) => {
      const user = await UserModel.createUser(client, {
        role: body.role,
        email: body.email ? body.email.toLowerCase() : null,
        mobile_number: body.mobile_number ?? null,
        password_hash: passwordHash,
        first_name: body.first_name,
        last_name: body.last_name,
      });

      if (body.role === 'CUSTOMER') {
        await UserModel.createCustomerProfile(client, user.user_id, {
          birth_date: body.birth_date,
          address_line: body.address_line,
          barangay: body.barangay,
          city: body.city,
          province: body.province,
        });
      }

      return user;
    });

    const tokenVersion = created.token_version ?? 1;
    const accessToken = signAccessToken(created.user_id, created.role, tokenVersion);
    const refreshToken = signRefreshToken(created.user_id, created.role, tokenVersion);

    res.status(201).json(
      formatAuthResponse(
        created as unknown as Record<string, unknown>,
        accessToken,
        refreshToken
      )
    );
  },

  async login(req: Request, res: Response): Promise<void> {
    const body = parseBody(loginSchema, req.body);
    const lookup = (body.identifier ?? body.email ?? body.mobile_number ?? '').trim();

    const user = await UserModel.findByLoginIdentifier(lookup);
    if (!user) {
      throw new AppError(401, 'Invalid credentials.', 'INVALID_CREDENTIALS');
    }

    const valid = await verifyPassword(body.password, user.password_hash);
    if (!valid) {
      throw new AppError(401, 'Invalid credentials.', 'INVALID_CREDENTIALS');
    }
    if (!user.is_active) {
      throw new AppError(403, 'Account is deactivated. Contact support.', 'ACCOUNT_INACTIVE');
    }

    await UserModel.touchLastLogin(user.user_id);

    const tokenVersion = user.token_version ?? 1;
    const accessToken = signAccessToken(user.user_id, user.role, tokenVersion);
    const refreshToken = signRefreshToken(user.user_id, user.role, tokenVersion);

    res.json(
      formatAuthResponse(
        formatLoginUser(user) as unknown as Record<string, unknown>,
        accessToken,
        refreshToken
      )
    );
  },

  async refresh(req: Request, res: Response): Promise<void> {
    const body = parseBody(refreshSchema, req.body);
    const payload = verifyRefreshToken(body.refresh_token);

    const user = await UserModel.findActiveRoleById(payload.sub);
    if (!user) {
      throw new AppError(401, 'User account is inactive or no longer exists.', 'UNAUTHORIZED');
    }
    const currentVersion = user.token_version ?? 1;
    if ((payload.tv ?? 1) !== currentVersion) {
      throw new AppError(401, 'Session has been revoked. Please sign in again.', 'TOKEN_REVOKED');
    }

    const accessToken = signAccessToken(user.user_id, user.role, currentVersion);
    const refreshToken = signRefreshToken(user.user_id, user.role, currentVersion);

    res.json(formatTokenRefreshResponse(accessToken, refreshToken));
  },

  async logout(req: Request, res: Response): Promise<void> {
    await UserModel.incrementTokenVersion(req.user!.userId);
    res.json(formatMessageResponse('Logged out and revoked active sessions.'));
  },

  async getMe(req: Request, res: Response): Promise<void> {
    const details = await UserModel.findProfileDetails(req.user!.userId);
    res.json(formatMeResponse(details));
  },

  async updateMe(req: Request, res: Response): Promise<void> {
    const userId = req.user!.userId;
    const body = parseBody(updateMeSchema, req.body);

    const updated = await withTransaction(userId, async (client) => {
      const current = await UserModel.findForUpdate(client, userId);
      if (!current) {
        throw new AppError(404, 'User not found.', 'NOT_FOUND');
      }

      const nextEmail =
        body.email !== undefined ? (body.email ? body.email.toLowerCase() : null) : current.email;
      const nextMobile =
        body.mobile_number !== undefined ? body.mobile_number : current.mobile_number;

      if (!nextEmail && !nextMobile) {
        throw new AppError(400, 'At least one of email or mobile_number must remain set.');
      }

      const updatedUser = await UserModel.updateContactAndName(client, userId, {
        email: nextEmail,
        mobile_number: nextMobile,
        first_name: body.first_name ?? null,
        last_name: body.last_name ?? null,
      });

      let profile: Record<string, unknown> | null = null;
      if (current.role === 'CUSTOMER') {
        const hasProfileFields =
          body.birth_date !== undefined ||
          body.address_line !== undefined ||
          body.barangay !== undefined ||
          body.city !== undefined ||
          body.province !== undefined;

        if (hasProfileFields) {
          profile = await UserModel.upsertCustomerProfile(client, userId, {
            birth_date: body.birth_date ?? null,
            address_line: body.address_line ?? null,
            barangay: body.barangay ?? null,
            city: body.city ?? null,
            province: body.province ?? null,
          });
        }
      }

      return { user: updatedUser, customerProfile: profile };
    });

    res.json(formatProfileUpdateResponse(updated.user, updated.customerProfile));
  },

  async changePassword(req: Request, res: Response): Promise<void> {
    const userId = req.user!.userId;
    const body = parseBody(changePasswordSchema, req.body);

    const currentHash = await UserModel.findPasswordHash(userId);
    if (!currentHash) {
      throw new AppError(404, 'User not found.', 'NOT_FOUND');
    }

    const valid = await verifyPassword(body.current_password, currentHash);
    if (!valid) {
      throw new AppError(400, 'Current password is incorrect.', 'INVALID_PASSWORD');
    }

    const newHash = await hashPassword(body.new_password);
    const nextTokenVersion = await UserModel.updatePasswordHash(userId, newHash);
    const accessToken = signAccessToken(userId, req.user!.role, nextTokenVersion);
    const refreshToken = signRefreshToken(userId, req.user!.role, nextTokenVersion);

    res.json({
      ...formatMessageResponse('Password updated successfully. Other active sessions have been signed out.'),
      ...formatTokenRefreshResponse(accessToken, refreshToken),
    });
  },
};
