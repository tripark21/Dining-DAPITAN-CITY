import { z } from 'zod';
import { paginationSchema } from '../utils/validation';

export const listNotificationsQuery = paginationSchema.extend({
  unread_only: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
});

export type ListNotificationsQuery = z.infer<typeof listNotificationsQuery>;
