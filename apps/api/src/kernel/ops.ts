import { DomainError } from '../domain/errors';
import { extractTopics, normalizeTopic } from '../domain/topics';
import { Task, TaskDraft } from '../domain/types';
import { SpaceKernel } from './kernel';

/** Нормализация и проверка черновика задания — единая для API, проектов и реакций. */
export function normalizeDraft(kernel: SpaceKernel, draft: TaskDraft) {
  const title = (draft.title ?? '').trim();
  if (!title || title.length > 140) throw new DomainError('VALIDATION', 'title: 1..140 символов');
  if (draft.kind !== 'ORDER' && draft.kind !== 'REPEATABLE') {
    throw new DomainError('VALIDATION', 'kind: ORDER | REPEATABLE');
  }
  if (typeof draft.reward !== 'number' || !Number.isFinite(draft.reward) || draft.reward < 0) {
    throw new DomainError('VALIDATION', 'reward: число >= 0');
  }

  let slots: number | null;
  let repeat: Task['repeat'];
  if (draft.kind === 'ORDER') {
    repeat = 'ONCE';
    slots = Math.max(1, Math.floor(draft.slots ?? 1));
  } else {
    repeat = draft.repeat === 'UNLIMITED' ? 'UNLIMITED' : 'DAILY';
    slots = draft.slots == null ? null : Math.max(1, Math.floor(draft.slots));
  }

  const tags = [...new Set((draft.tags ?? []).map(normalizeTopic).filter(Boolean))];
  for (const t of extractTopics(`${title} ${draft.description ?? ''}`)) if (!tags.includes(t)) tags.push(t);

  return {
    title,
    description: (draft.description ?? '').trim(),
    kind: draft.kind,
    repeat,
    slots,
    reward: draft.reward,
    leaseSec: Math.max(1, Math.floor(draft.leaseSec ?? kernel.config.defaultLeaseSec[draft.kind])),
    review: draft.review ?? (draft.kind === 'ORDER' ? 'MANUAL' : 'AUTO'),
    tags,
  } as const;
}

export interface TaskLink {
  rotationId?: string | null;
  projectId?: string | null;
  projectStepId?: string | null;
}

/** Опубликовать задание на базе (общая операция для команд и flows). */
export function publishTask(kernel: SpaceKernel, baseId: string, draft: TaskDraft, link: TaskLink = {}): Task {
  if (!kernel.world.bases.has(baseId)) throw new DomainError('NOT_FOUND', `База ${baseId} не найдена`);
  const n = normalizeDraft(kernel, draft);
  const task: Task = {
    id: kernel.newId(),
    baseId,
    ...n,
    tags: [...n.tags],
    rotationId: link.rotationId ?? null,
    projectId: link.projectId ?? null,
    projectStepId: link.projectStepId ?? null,
    status: 'OPEN',
    completedCount: 0,
    createdAt: kernel.clock.now(),
  };
  kernel.commit('TASK_PUBLISHED', { task });
  return kernel.world.tasks.get(task.id)!;
}
