import assert from 'node:assert/strict';
import test from 'node:test';
import { applyTaipeiSchedule, readScheduleFields, readScheduleValue, schedulePresentation, serializeTaipeiSchedule } from './scheduling';

test('new CMS schedules are serialized with an explicit Taipei offset', () => {
  assert.equal(serializeTaipeiSchedule('2026-10-15', '09:00'), '2026-10-15T09:00:00+08:00');
  assert.throws(() => serializeTaipeiSchedule('2026-02-30', '09:00'), /INVALID_PUBLICATION_TIME/);
});

test('schedule editor changes only the canonical publishedAt frontmatter value', () => {
  const source = '---\ntitle: Example\npublishedAt: 2026-10-15\nstatus: published\n---\nBody\n';
  assert.equal(
    applyTaipeiSchedule(source, '2026-10-15', '09:00'),
    '---\ntitle: Example\npublishedAt: 2026-10-15T09:00:00+08:00\nstatus: published\n---\nBody\n',
  );
});

test('presentation separates scheduled, due-awaiting-build, and post-instant deployment', () => {
  const publishedAt = '2026-10-15T09:00:00+08:00';
  assert.equal(schedulePresentation(publishedAt, undefined, new Date('2026-10-15T00:59:59Z')).state, 'scheduled');
  assert.equal(schedulePresentation(publishedAt, { state: 'building', completedAt: undefined }, new Date('2026-10-15T01:00:00Z')).state, 'due-awaiting-build');
  assert.equal(schedulePresentation(publishedAt, { state: 'deployed', completedAt: '2026-10-15T00:59:59Z' }, new Date('2026-10-15T01:05:00Z')).state, 'due-awaiting-build');
  assert.equal(schedulePresentation(publishedAt, { state: 'deployed', completedAt: '2026-10-15T01:02:00Z' }, new Date('2026-10-15T01:05:00Z')).state, 'deployed-visible');
});

const examples = [
  ['legacy','2026-10-15','2026-10-15','00:00','2026-10-14T16:00:00Z'],
  ['local','2026-10-15T09:00:00+08:00','2026-10-15','09:00','2026-10-15T01:00:00Z'],
  ['utc','2026-10-15T01:00:00Z','2026-10-15','09:00','2026-10-15T01:00:00Z'],
  ['utc-next','2026-10-14T16:15:00Z','2026-10-15','00:15','2026-10-14T16:15:00Z'],
  ['east-previous','2026-10-15T03:00:00+14:00','2026-10-14','21:00','2026-10-14T13:00:00Z'],
  ['west-next','2026-12-31T10:30:00-07:00','2027-01-01','01:30','2026-12-31T17:30:00Z'],
] as const;
for (const [key, value, date, time, at] of examples) test('read and reapply Taipei time: '+key, () => {
  const source = '---\ntitle: Example\npublishedAt: "' + value + '"\nstatus: published\n---\nBody\n';
  const fields = readScheduleFields(source)!;
  const updated = applyTaipeiSchedule(source,fields.date,fields.time);
  const stamp = updated.split('\n')[2]!.split(': ')[1]!;
  const before = schedulePresentation(stamp,undefined,new Date(Date.parse(at)-1000)).state;
  const due = schedulePresentation(stamp,undefined,new Date(at)).state;
  const delta = (Date.parse(stamp)-Date.parse(at))/60000;
  console.log('result',key,fields.date,fields.time,delta,before,due);
  assert.deepEqual({fields,delta,before,due},{fields:{date,time},delta:0,before:'scheduled',due:'due-awaiting-build'});
});
for (const [value,canonical] of [
  ['2026-10-15T09:00:31+08:00','2026-10-15T09:00:31+08:00'],
  ['2026-10-15T01:00:00.500Z','2026-10-15T09:00:00.500+08:00'],
] as const) test('existing sub-minute instant survives unchanged fields: '+value, () => {
  const source = '---\npublishedAt: '+value+'\n---\nBody\n';
  const fields=readScheduleFields(source)!;
  const stamp = readScheduleValue(source)!;
  assert.equal(schedulePresentation(stamp,undefined,new Date(Date.parse(value)-1)).state,'scheduled');
  assert.equal(schedulePresentation(stamp,undefined,new Date(Date.parse(value))).state,'due-awaiting-build');
  const result=applyTaipeiSchedule(source,fields.date,fields.time);
  assert.equal(result,'---\npublishedAt: '+canonical+'\n---\nBody\n');
  assert.equal(applyTaipeiSchedule(source,'2026-10-15','09:01'),'---\npublishedAt: 2026-10-15T09:01:00+08:00\n---\nBody\n');
});
test('an invalid calendar date cannot roll into another day when read',()=>{
  assert.equal(readScheduleFields('---\npublishedAt: 2026-02-29T09:00:00+08:00\n---\n'),undefined);
});
test('a date example in body text is not the article schedule',()=>{
  assert.equal(readScheduleFields('---\ntitle: Demo\n---\nBody\npublishedAt: 2026-10-15\n'),undefined);
});

test('existing CRLF frontmatter is still readable', () => {
  const source = '---\r\npublishedAt: 2026-10-15T09:00:00+08:00\r\n---\r\nBody\r\n';
  assert.deepEqual(readScheduleFields(source), { date: '2026-10-15', time: '09:00' });
});
