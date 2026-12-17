import type { NotificationType } from '@modaragna/contracts';
import type { ServiceClient } from './client.js';

export type NotifyInput = {
  /** Explicit recipients, or every active user holding one of these roles. */
  userIds?: string[];
  roles?: string[];
  type: NotificationType;
  /** Translation key plus parameters, so each user reads it in their own language. */
  titleKey: string;
  bodyKey: string;
  params?: Record<string, string | number>;
  link?: string;
  /** Prevents duplicates: the same key is delivered at most once per user. */
  dedupeKey?: string;
};

export function notify(call: ServiceClient, input: NotifyInput) {
  return call('notification', '/internal/notify', { body: input });
}
