import { z } from 'zod';

export const uploadIdentitySchema = z.object({
  document_type: z.string().trim().min(2).max(100),
  document_number: z.string().trim().min(3).max(120).optional().nullable(),
});

export type UploadIdentityInput = z.infer<typeof uploadIdentitySchema>;
