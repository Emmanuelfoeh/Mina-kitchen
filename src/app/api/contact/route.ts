import { NextRequest, NextResponse, after } from 'next/server';
import { z } from 'zod';

import { db } from '@/lib/db';
import { contactFormSchema } from '@/lib/validations';
import { SecurityMiddleware, SecurityHeaders } from '@/lib/security';
import { getCurrentTenant } from '@/lib/tenant-context';
import { NotificationService } from '@/lib/notifications';

/**
 * POST /api/contact — receive a customer enquiry.
 *
 * The enquiry is stored first and emailed after the response. Storing it is the
 * part that must not fail: mail delivery is best-effort, and this route used to
 * log a subject line, discard the message, and tell the customer "we will get
 * back to you within 24 hours".
 */
export async function POST(request: NextRequest) {
  try {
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

    const tenant = await getCurrentTenant();
    if (!tenant) {
      return SecurityHeaders.applyHeaders(
        NextResponse.json(
          { success: false, error: 'Store not found' },
          { status: 404 }
        )
      );
    }

    const body = await request.json();
    const data = contactFormSchema.parse(body);

    // The previous "suspicious pattern" filter is gone: it rejected any message
    // containing the substring "script" — blocking legitimate mail — while its
    // checks for `<tags>` could never match, because sanitizeString had already
    // stripped angle brackets. Zod plus sanitisation is the real defence, and
    // the content is only ever rendered as escaped text.
    const inquiry = await db.inquiry.create({
      data: {
        tenantId: tenant.id,
        name: data.name,
        email: data.email,
        phone: data.phone,
        subject: data.subject,
        message: data.message,
      },
    });

    // Notify the store after responding — the customer should not wait on an
    // SMTP round trip, and a failed send must not lose a stored enquiry.
    after(async () => {
      const sent = await NotificationService.sendInquiryNotification({
        to: tenant.businessEmail,
        inquiry: {
          id: inquiry.id,
          name: data.name,
          email: data.email,
          phone: data.phone,
          subject: data.subject,
          message: data.message,
        },
      });

      if (!sent) {
        console.error(
          JSON.stringify({
            level: 'error',
            msg: 'inquiry.notification_failed',
            inquiryId: inquiry.id,
            tenantId: tenant.id,
          })
        );
      }
    });

    return SecurityHeaders.applyHeaders(
      NextResponse.json(
        {
          success: true,
          data: { id: inquiry.id },
          message:
            'Your inquiry has been submitted successfully. We will get back to you within 24 hours.',
        },
        { status: 201 }
      )
    );
  } catch (error) {
    if (error instanceof z.ZodError) {
      return SecurityHeaders.applyHeaders(
        NextResponse.json(
          {
            success: false,
            error: 'Invalid input data',
            details: error.issues.map(issue => ({
              field: issue.path.join('.'),
              message: issue.message,
            })),
          },
          { status: 400 }
        )
      );
    }

    console.error('Error processing contact form:', error);

    return SecurityHeaders.applyHeaders(
      NextResponse.json(
        {
          success: false,
          error: 'Internal server error. Please try again later.',
        },
        { status: 500 }
      )
    );
  }
}
