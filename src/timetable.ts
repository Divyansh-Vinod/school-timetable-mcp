import type { Day, School, Teacher } from './school.ts';

export interface TimetablePeriod {
  period: number;
  subject: string;
  teacherId: string;
  teacherName: string;
}

export type TimetableResult =
  | { isFound: true; classId: string; day: Day; periods: TimetablePeriod[] }
  | { isFound: false; validClassIds: string[] };

export function listClasses(school: School): string[] {
  return school.classes.map((schoolClass) => schoolClass.id);
}

export function getTimetable(school: School, classId: string, day: Day): TimetableResult {
  const normalisedClassId = classId.trim().toUpperCase();
  const schoolClass = school.classes.find((candidate) => candidate.id === normalisedClassId);
  if (!schoolClass) {
    return { isFound: false, validClassIds: listClasses(school) };
  }
  const teacherNamesById = new Map(school.teachers.map((teacher) => [teacher.id, teacher.name]));
  const periods = schoolClass.timetable[day].map((lesson, index) => ({
    period: index + 1,
    subject: lesson.subject,
    teacherId: lesson.teacherId,
    teacherName: teacherNamesById.get(lesson.teacherId)!,
  }));
  return { isFound: true, classId: normalisedClassId, day, periods };
}

export function findFreeTeachers(school: School, day: Day, period: number): Teacher[] {
  const busyTeacherIds = new Set(
    school.classes.map((schoolClass) => schoolClass.timetable[day][period - 1].teacherId),
  );
  return school.teachers.filter((teacher) => !busyTeacherIds.has(teacher.id));
}
