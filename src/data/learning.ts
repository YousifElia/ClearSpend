import { newId, nowISO } from '../domain/ids';
import type { ISODate } from '../domain/types';
import { db } from './db';

export async function completeLesson(lessonId: string): Promise<void> {
  await db.lessonProgress.put({ lessonId, completedAt: nowISO() });
}

export async function resetLesson(lessonId: string): Promise<void> {
  await db.lessonProgress.delete(lessonId);
}

export async function startChallenge(challengeId: string, periodKey: string): Promise<void> {
  await db.transaction('rw', db.challenges, async () => {
    const existing = await db.challenges.where('[challengeId+periodKey]').equals([challengeId, periodKey]).first();
    if (!existing) await db.challenges.add({ id: newId(), challengeId, periodKey, startedAt: nowISO(), completedAt: null });
  });
}

export async function completeChallenge(challengeId: string, periodKey: string): Promise<void> {
  await db.transaction('rw', db.challenges, async () => {
    const now = nowISO();
    const existing = await db.challenges.where('[challengeId+periodKey]').equals([challengeId, periodKey]).first();
    if (existing) await db.challenges.update(existing.id, { completedAt: now });
    else await db.challenges.add({ id: newId(), challengeId, periodKey, startedAt: now, completedAt: now });
  });
}

export async function resetChallenge(challengeId: string, periodKey: string): Promise<void> {
  await db.challenges.where('[challengeId+periodKey]').equals([challengeId, periodKey]).delete();
}

export async function completeCheckIn(weekStart: ISODate): Promise<void> {
  await db.checkIns.put({ weekStart, completedAt: nowISO() });
}

export async function undoCheckIn(weekStart: ISODate): Promise<void> {
  await db.checkIns.delete(weekStart);
}
