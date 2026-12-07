import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { DAYS, PERIOD_COUNT, loadSchool } from './school.ts';
import { findFreeTeachers, getTimetable, listClasses } from './timetable.ts';

const school = loadSchool();

const PERIOD_RANGE_MESSAGE = `period must be a whole number from 1 to ${PERIOD_COUNT}`;

const dayInput = z.enum(DAYS).describe('Weekday in lower case, for example "tuesday"');
const periodInput = z
  .int(PERIOD_RANGE_MESSAGE)
  .min(1, PERIOD_RANGE_MESSAGE)
  .max(PERIOD_COUNT, PERIOD_RANGE_MESSAGE)
  .describe(`Period number, 1 to ${PERIOD_COUNT}`);

// Clients that ignore structuredContent still get the same JSON as text.
function toToolResult<StructuredContent extends Record<string, unknown>>(structuredContent: StructuredContent) {
  return { content: [{ type: 'text' as const, text: JSON.stringify(structuredContent) }], structuredContent };
}

export function createServer(): McpServer {
  const server = new McpServer({ name: 'school-timetable', version: '1.0.0' });

  server.registerTool(
    'list_classes',
    {
      title: 'List classes',
      description: 'List the ids of every class in the school, such as 6A or 8B.',
      outputSchema: { classIds: z.array(z.string()) },
      annotations: { readOnlyHint: true },
    },
    async () => toToolResult({ classIds: listClasses(school) }),
  );

  server.registerTool(
    'get_timetable',
    {
      title: 'Get a class timetable',
      description: "Get one class's lessons for one weekday: each period's subject and teacher.",
      inputSchema: {
        classId: z.string().max(20).describe('Class id such as "8B"; case and surrounding spaces are ignored'),
        day: dayInput,
      },
      outputSchema: {
        classId: z.string(),
        day: z.enum(DAYS),
        periods: z.array(
          z.object({ period: z.int(), subject: z.string(), teacherId: z.string(), teacherName: z.string() }),
        ),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ classId, day }) => {
      const timetable = getTimetable(school, classId, day);
      if (!timetable.isFound) {
        return {
          content: [
            {
              type: 'text' as const,
              text: `Unknown class "${classId}". Valid classes: ${timetable.validClassIds.join(', ')}.`,
            },
          ],
          isError: true,
        };
      }
      return toToolResult({ classId: timetable.classId, day: timetable.day, periods: timetable.periods });
    },
  );

  server.registerTool(
    'find_free_teachers',
    {
      title: 'Find free teachers',
      description: 'Find the teachers who have no lesson in a given period on a given weekday.',
      inputSchema: { day: dayInput, period: periodInput },
      outputSchema: {
        day: z.enum(DAYS),
        period: z.int(),
        teachers: z.array(z.object({ id: z.string(), name: z.string(), subject: z.string() })),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ day, period }) =>
      toToolResult({
        day,
        period,
        teachers: findFreeTeachers(school, day, period).map(({ id, name, subject }) => ({ id, name, subject })),
      }),
  );

  return server;
}
