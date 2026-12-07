import { readFileSync } from 'node:fs';

export const DAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'] as const;
export const PERIOD_COUNT = 6;

export type Day = (typeof DAYS)[number];

export interface Teacher {
  id: string;
  name: string;
  subject: string;
}

export interface Lesson {
  subject: string;
  teacherId: string;
}

export interface SchoolClass {
  id: string;
  // Each day's lessons in period order: index 0 is period 1.
  timetable: Record<Day, Lesson[]>;
}

export interface School {
  teachers: Teacher[];
  classes: SchoolClass[];
}

export function loadSchool(): School {
  // Resolved from this file so the same path works from src/ (tests) and dist/ (build).
  return JSON.parse(readFileSync(new URL('../data/school.json', import.meta.url), 'utf8'));
}
