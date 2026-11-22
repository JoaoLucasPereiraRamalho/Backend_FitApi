/** Fuso do aluno (identity), para a data local de início da ficha. Ligada em app-ports. */
export interface StudentCalendar {
  timezoneOf(studentId: string): Promise<string>;
}

export const STUDENT_CALENDAR = Symbol('STUDENT_CALENDAR');
