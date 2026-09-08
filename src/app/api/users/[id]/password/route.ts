import { withVendor } from '@/lib/request-context';
import { NextRequest, NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { SignJWT } from 'jose';
import { z } from 'zod';

import { getJwtSecret, BCRYPT_COST } from '@/lib/auth';
import { passwordSchema } from '@/lib/validations';
import { SecurityMiddleware, SecurityHeaders } from '@/lib/security';
import { logger } from '@/lib/logger';

const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Current password is required').max(128),
    newPassword: passwordSchema,
  })
  .refine(data => data.currentPassword !== data.newPassword, {
    message: 'New password must be different from the current one',
    path: ['newPassword'],
  });

/**
 * PATCH /api/users/[id]/password — change your own password.
 *
 * Self-service only. An admin cannot use this to set someone else's password:
 * that is a reset flow, which needs an emailed token rather than knowledge of
 * the current password.
 */
export const PATCH = withVendor(
  { auth: 'required' },
  async (request: NextRequest, { db, vendor, user: authUser }) => {
    try {
      // Password guessing is the attack this endpoint invites, so throttle it
      // harder than an ordinary write.
      const validation = await SecurityMiddleware.validateRequest(request, {
        rateLimit: { maxRequests: 5, windowMs: 15 * 60 * 1000 },
      });

      if (!validation.valid) {
        const response = NextResponse.json(
          { success: false, error: validation.error },
          { status: validation.error === 'Rate limit exceeded' ? 429 : 400 }
        );
        for (const [key, value] of Object.entries(validation.headers ?? {})) {
          response.headers.set(key, value);
        }
        return SecurityHeaders.applyHeaders(response);
      }

      const vendorId = vendor.id;
      if (!vendorId) {
        return SecurityHeaders.applyHeaders(
          NextResponse.json(
            { success: false, error: 'Vendor not found' },
            { status: 404 }
          )
        );
      }

      const url = new URL(request.url);
      const userId = url.pathname.split('/')[3]; // /api/users/[id]/password

      if (userId !== authUser.id) {
        return SecurityHeaders.applyHeaders(
          NextResponse.json(
            { success: false, error: 'You can only change your own password' },
            { status: 403 }
          )
        );
      }

      const body = await request.json();
      const { currentPassword, newPassword } = changePasswordSchema.parse(body);

      const user = await db.user.findFirst({
        where: { id: authUser.id },
        select: {
          id: true,
          email: true,
          role: true,
          vendorId: true,
          passwordHash: true,
        },
      });

      if (!user) {
        return SecurityHeaders.applyHeaders(
          NextResponse.json(
            { success: false, error: 'User not found' },
            { status: 404 }
          )
        );
      }

      const currentIsValid = await bcrypt.compare(
        currentPassword,
        user.passwordHash
      );

      if (!currentIsValid) {
        return SecurityHeaders.applyHeaders(
          NextResponse.json(
            { success: false, error: 'Current password is incorrect' },
            { status: 400 }
          )
        );
      }

      const passwordHash = await bcrypt.hash(newPassword, BCRYPT_COST);
      const passwordChangedAt = new Date();

      await db.user.update({
        where: { id: user.id },
        data: { passwordHash, passwordChangedAt },
      });

      // Every token minted before `passwordChangedAt` is now rejected, including
      // the one that authorised this request — so mint a fresh one and replace
      // the cookie, or the caller would log themselves out by succeeding.
      const token = await new SignJWT({
        userId: user.id,
        email: user.email,
        role: user.role,
        vendorId: user.vendorId,
      })
        .setProtectedHeader({ alg: 'HS256' })
        .setIssuedAt()
        .setExpirationTime('24h')
        .sign(getJwtSecret());

      logger.warn('auth.password_changed', {
        userId: user.id,
        vendorId: user.vendorId,
      });

      const response = NextResponse.json({
        success: true,
        data: { success: true },
        message: 'Password updated. Other devices have been signed out.',
      });

      response.cookies.set('auth-token', token, {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        maxAge: 24 * 60 * 60,
        path: '/',
      });

      return SecurityHeaders.applyHeaders(response);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return SecurityHeaders.applyHeaders(
          NextResponse.json(
            {
              success: false,
              error: 'Validation failed',
              details: error.issues.map(issue => ({
                field: issue.path.join('.'),
                message: issue.message,
              })),
            },
            { status: 400 }
          )
        );
      }

      console.error('Password change error:', error);
      return SecurityHeaders.applyHeaders(
        NextResponse.json(
          { success: false, error: 'Failed to change password' },
          { status: 500 }
        )
      );
    }
  }
);
