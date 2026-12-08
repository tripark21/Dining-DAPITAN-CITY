import bcrypt from 'bcryptjs';
import jwt, { SignOptions } from 'jsonwebtoken';
import crypto from 'crypto';
import { env } from '../config/env';
import { AccountRole } from '../types/domain';
import { AppError } from '../utils/errors';

export interface AccessTokenPayload {
  sub: string;
  role: AccountRole;
  type: 'access';
  tv?: number;
}

export interface RefreshTokenPayload {
  sub: string;
  role: AccountRole;
  type: 'refresh';
  tv?: number;
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, env.bcryptRounds);
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export function hashSensitiveValue(value: string): string {
  return crypto.createHash('sha256').update(value.trim().toLowerCase()).digest('hex');
}

export function signAccessToken(
  userId: string,
  role: AccountRole,
  tokenVersion = 1
): string {
  const payload: AccessTokenPayload = { sub: userId, role, type: 'access', tv: tokenVersion };
  return jwt.sign(payload, env.jwtAccessSecret, {
    expiresIn: env.jwtAccessExpiresIn as SignOptions['expiresIn'],
  });
}

export function signRefreshToken(
  userId: string,
  role: AccountRole,
  tokenVersion = 1
): string {
  const payload: RefreshTokenPayload = { sub: userId, role, type: 'refresh', tv: tokenVersion };
  return jwt.sign(payload, env.jwtRefreshSecret, {
    expiresIn: env.jwtRefreshExpiresIn as SignOptions['expiresIn'],
  });
}

export function verifyAccessToken(token: string): AccessTokenPayload {
  try {
    const decoded = jwt.verify(token, env.jwtAccessSecret) as AccessTokenPayload;
    if (!decoded || decoded.type !== 'access' || !decoded.sub) {
      throw new AppError(401, 'Invalid access token.', 'UNAUTHORIZED');
    }
    return decoded;
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError(401, 'Invalid or expired access token.', 'UNAUTHORIZED');
  }
}

export function verifyRefreshToken(token: string): RefreshTokenPayload {
  try {
    const decoded = jwt.verify(token, env.jwtRefreshSecret) as RefreshTokenPayload;
    if (!decoded || decoded.type !== 'refresh' || !decoded.sub) {
      throw new AppError(401, 'Invalid refresh token.', 'UNAUTHORIZED');
    }
    return decoded;
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError(401, 'Invalid or expired refresh token.', 'UNAUTHORIZED');
  }
}
