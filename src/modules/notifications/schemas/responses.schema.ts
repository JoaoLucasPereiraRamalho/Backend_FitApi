import { z } from 'zod';

const timestamp = z.iso.datetime();

export const notificationResponse = z.object({
  id: z.uuid(),
  type: z.string(),
  title: z.string(),
  body: z.string().nullable(),
  createdAt: timestamp,
  readAt: timestamp.nullable(),
  target: z.object({ screen: z.string(), params: z.record(z.string(), z.string()) }),
});

export const unreadCountResponse = z.object({ unread: z.number().int() });
export const markReadResponse = z.object({ marked: z.number().int() });
