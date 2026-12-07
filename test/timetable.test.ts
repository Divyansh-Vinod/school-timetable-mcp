import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Day, Lesson, School } from '../src/school.ts';
import { findFreeTeachers, getTimetable, listClasses } from '../src/timetable.ts';

const weekOf = (lessons: Lesson[]): Record<Day, Lesson[]> => ({
  monday: lessons,
  tuesday: lessons,
  wednesday: lessons,
  thursday: lessons,
  friday: lessons,
});

const maths = { subject: 'Maths', teacherId: 'T1' };
const english = { subject: 'English', teacherId: 'T2' };
const science = { subject: 'Science', teacherId: 'T3' };

const fixture: School = {
  teachers: [
    { id: 'T1', name: 'Ada Maths', subject: 'Maths' },
    { id: 'T2', name: 'Ben English', subject: 'English' },
    { id: 'T3', name: 'Cy Science', subject: 'Science' },
  ],
  classes: [
    { id: '1A', timetable: weekOf([maths, english]) },
    { id: '1B', timetable: weekOf([english, science]) },
  ],
};

test('listClasses returns every class id in order', () => {
  assert.deepEqual(listClasses(fixture), ['1A', '1B']);
});

test('getTimetable returns numbered periods with teacher names', () => {
  assert.deepEqual(getTimetable(fixture, '1A', 'tuesday'), {
    isFound: true,
    classId: '1A',
    day: 'tuesday',
    periods: [
      { period: 1, subject: 'Maths', teacherId: 'T1', teacherName: 'Ada Maths' },
      { period: 2, subject: 'English', teacherId: 'T2', teacherName: 'Ben English' },
    ],
  });
});

test('getTimetable trims and upper-cases the class id', () => {
  const result = getTimetable(fixture, ' 1b ', 'monday');
  assert.equal(result.isFound, true);
  assert.equal(result.isFound && result.classId, '1B');
});

test('getTimetable lists the valid class ids for an unknown class', () => {
  assert.deepEqual(getTimetable(fixture, '9Z', 'monday'), {
    isFound: false,
    validClassIds: ['1A', '1B'],
  });
});

test('findFreeTeachers returns teachers with no lesson in that slot', () => {
  assert.deepEqual(findFreeTeachers(fixture, 'monday', 1), [
    { id: 'T3', name: 'Cy Science', subject: 'Science' },
  ]);
  assert.deepEqual(findFreeTeachers(fixture, 'friday', 2), [
    { id: 'T1', name: 'Ada Maths', subject: 'Maths' },
  ]);
});

test('findFreeTeachers returns an empty list when every teacher is booked', () => {
  const fullyBookedSchool: School = { ...fixture, teachers: fixture.teachers.slice(0, 2) };
  assert.deepEqual(findFreeTeachers(fullyBookedSchool, 'monday', 1), []);
});
