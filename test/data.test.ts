import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DAYS, PERIOD_COUNT, loadSchool } from '../src/school.ts';

const school = loadSchool();

test('has classes 6A to 8B and 10 teachers', () => {
  assert.deepEqual(
    school.classes.map((schoolClass) => schoolClass.id),
    ['6A', '6B', '7A', '7B', '8A', '8B'],
  );
  assert.equal(school.teachers.length, 10);
});

test('every class has 6 lessons on each weekday', () => {
  for (const schoolClass of school.classes) {
    assert.deepEqual(Object.keys(schoolClass.timetable), [...DAYS], schoolClass.id);
    for (const day of DAYS) {
      assert.equal(schoolClass.timetable[day].length, PERIOD_COUNT, `${schoolClass.id} ${day}`);
    }
  }
});

test('every lesson names an existing teacher of that subject', () => {
  const teachersById = new Map(school.teachers.map((teacher) => [teacher.id, teacher]));
  for (const schoolClass of school.classes) {
    for (const day of DAYS) {
      for (const lesson of schoolClass.timetable[day]) {
        assert.equal(teachersById.get(lesson.teacherId)?.subject, lesson.subject, `${schoolClass.id} ${day} ${lesson.teacherId}`);
      }
    }
  }
});

test('no teacher is booked in two classes in the same slot', () => {
  for (const day of DAYS) {
    for (let periodIndex = 0; periodIndex < PERIOD_COUNT; periodIndex++) {
      const teacherIds = school.classes.map((schoolClass) => schoolClass.timetable[day][periodIndex].teacherId);
      assert.equal(new Set(teacherIds).size, teacherIds.length, `${day} period ${periodIndex + 1}`);
    }
  }
});
