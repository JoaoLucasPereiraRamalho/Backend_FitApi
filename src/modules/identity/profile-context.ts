/**
 * O que GET /me precisa de módulos acima de identity (vínculo em linking, notificações em
 * notifications). Ligada em app-ports.module, como as outras portas.
 */
export interface ProfileContext {
  activeTrainerOf(studentId: string): Promise<string | null>;
  unreadNotifications(userId: string): Promise<number>;
}

export const PROFILE_CONTEXT = Symbol('PROFILE_CONTEXT');
