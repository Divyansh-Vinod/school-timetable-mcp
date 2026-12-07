import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { loadSchool } from '../src/school.ts';
import { findFreeTeachers } from '../src/timetable.ts';
import { createServer } from '../src/server.ts';

const client = new Client({ name: 'test-client', version: '1.0.0' });

before(async () => {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([createServer().connect(serverTransport), client.connect(clientTransport)]);
});

after(() => client.close());

const textOf = (result: Awaited<ReturnType<typeof client.callTool>>): string =>
  (result.content as { type: string; text: string }[]).map((block) => block.text).join('\n');

test('lists exactly the three read-only tools with input and output schemas', async () => {
  const { tools } = await client.listTools();
  assert.deepEqual(
    tools.map((tool) => tool.name).sort(),
    ['find_free_teachers', 'get_timetable', 'list_classes'],
  );
  for (const tool of tools) {
    assert.equal(tool.inputSchema.type, 'object', tool.name);
    assert.equal(tool.outputSchema?.type, 'object', tool.name);
    assert.equal(tool.annotations?.readOnlyHint, true, tool.name);
  }
  const getTimetableTool = tools.find((tool) => tool.name === 'get_timetable');
  assert.deepEqual(getTimetableTool?.inputSchema.required, ['classId', 'day']);
  const findFreeTeachersTool = tools.find((tool) => tool.name === 'find_free_teachers');
  assert.deepEqual(findFreeTeachersTool?.inputSchema.required, ['day', 'period']);
});

test('output schemas declare period as an integer', async () => {
  const { tools } = await client.listTools();
  const outputPropertiesOf = (name: string) =>
    tools.find((tool) => tool.name === name)?.outputSchema?.properties as Record<string, any>;
  assert.equal(outputPropertiesOf('find_free_teachers').period.type, 'integer');
  assert.equal(outputPropertiesOf('get_timetable').periods.items.properties.period.type, 'integer');
});

test('list_classes returns the class ids as structured content and text', async () => {
  const result = await client.callTool({ name: 'list_classes', arguments: {} });
  assert.deepEqual(result.structuredContent, { classIds: ['6A', '6B', '7A', '7B', '8A', '8B'] });
  assert.deepEqual(JSON.parse(textOf(result)), result.structuredContent);
});

test("get_timetable returns 8B's Friday periods for a lower-case class id", async () => {
  const result = await client.callTool({ name: 'get_timetable', arguments: { classId: '8b', day: 'friday' } });
  assert.notEqual(result.isError, true);
  const fridayLessons = loadSchool().classes.find((schoolClass) => schoolClass.id === '8B')!.timetable.friday;
  const structuredContent = result.structuredContent as { classId: string; day: string; periods: { period: number; subject: string; teacherId: string }[] };
  assert.equal(structuredContent.classId, '8B');
  assert.equal(structuredContent.day, 'friday');
  assert.deepEqual(
    structuredContent.periods.map(({ period, subject, teacherId }) => ({ period, subject, teacherId })),
    fridayLessons.map((lesson, index) => ({ period: index + 1, ...lesson })),
  );
  assert.deepEqual(JSON.parse(textOf(result)), result.structuredContent);
});

test('find_free_teachers returns the teachers free in that slot', async () => {
  const result = await client.callTool({ name: 'find_free_teachers', arguments: { day: 'tuesday', period: 3 } });
  assert.notEqual(result.isError, true);
  const expectedTeachers = findFreeTeachers(loadSchool(), 'tuesday', 3);
  assert.ok(expectedTeachers.length > 0);
  assert.deepEqual(result.structuredContent, { day: 'tuesday', period: 3, teachers: expectedTeachers });
  assert.deepEqual(JSON.parse(textOf(result)), result.structuredContent);
});

test('an unknown class is a tool error listing the valid classes', async () => {
  const result = await client.callTool({ name: 'get_timetable', arguments: { classId: '9Z', day: 'monday' } });
  assert.equal(result.isError, true);
  assert.equal(result.structuredContent, undefined);
  assert.match(textOf(result), /9Z/);
  assert.match(textOf(result), /6A, 6B, 7A, 7B, 8A, 8B/);
});

test('a 20-character class id passes input validation and gets the unknown-class error', async () => {
  const result = await client.callTool({ name: 'get_timetable', arguments: { classId: 'A'.repeat(20), day: 'monday' } });
  assert.equal(result.isError, true);
  assert.match(textOf(result), /Unknown class/);
});

test('a class id over 20 characters is rejected by input validation without being echoed', async () => {
  const longClassId = 'A'.repeat(21);
  const result = await client.callTool({ name: 'get_timetable', arguments: { classId: longClassId, day: 'monday' } });
  assert.equal(result.isError, true);
  assert.match(textOf(result), /Input validation error/);
  assert.equal(textOf(result).includes(longClassId), false);
});

test('an unknown day is a tool error listing the weekdays', async () => {
  const result = await client.callTool({ name: 'find_free_teachers', arguments: { day: 'sunday', period: 1 } });
  assert.equal(result.isError, true);
  for (const day of ['monday', 'tuesday', 'wednesday', 'thursday', 'friday']) {
    assert.match(textOf(result), new RegExp(day));
  }
});

test('a period outside 1 to 6 is a tool error naming the range', async () => {
  for (const period of [0, 7, 2.5]) {
    const result = await client.callTool({ name: 'find_free_teachers', arguments: { day: 'monday', period } });
    assert.equal(result.isError, true, `period ${period}`);
    assert.match(textOf(result), /1 to 6/, `period ${period}`);
  }
});
