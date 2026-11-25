import { repo } from './db';
import { examScore, mistakesFrom } from './exam';
import type { ExamResult } from './types';

/** Save grading and its mistakes together before announcing a completed exam. */
export async function saveExam(result: ExamResult) {
  const updated = { ...result, score: examScore(result.marks) };
  await repo.putExam(updated);
  const mistakes = await repo.listMistakes();
  for (const m of mistakesFrom(updated, new Map(mistakes.map(m => [m.id, m])), Date.now())) {
    await repo.putMistake(m);
  }
  const set = await repo.getSet(updated.setId);
  if (set) await repo.putSet({ ...set, lastScore: updated.score });
  return updated;
}
