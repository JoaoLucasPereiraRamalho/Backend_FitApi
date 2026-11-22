/** Eventos que a gamificação publica pelo outbox: só ids e fatos. */
export const BADGE_UNLOCKED = 'BadgeUnlocked';

export interface BadgeUnlockedPayload {
  [key: string]: string;
  studentId: string;
  badgeKey: string;
  badgeName: string;
  unlockedAt: string;
}
