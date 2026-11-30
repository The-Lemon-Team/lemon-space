import { Subscription } from 'rxjs';
import { Project } from '../domain/types';
import { Flow, SpaceKernel } from '../kernel/kernel';
import { publishTask } from '../kernel/ops';

/**
 * Scheduled MUTEX flow: у базы одновременно одна «витрина» (ротация заданий).
 * Истекла или заменена → оставшиеся открытые задания уходят в архив, история сохраняется.
 */
export class RotationFlow implements Flow {
  readonly name = 'rotation';
  readonly flowType = 'MUTEX' as const;

  start(kernel: SpaceKernel): Subscription {
    const sub = new Subscription();
    sub.add(
      kernel.bus.ticks$().subscribe((now) => {
        for (const r of [...kernel.world.rotations.values()]) {
          if (r.endedAt === null && r.endsAt !== null && r.endsAt <= now) {
            kernel.commit('ROTATION_ENDED', { rotationId: r.id, baseId: r.baseId, reason: 'EXPIRED' });
          }
        }
      }),
    );
    sub.add(
      kernel.bus.events$('ROTATION_ENDED').subscribe((ev) => {
        if (ev.type !== 'ROTATION_ENDED') return;
        const rotation = kernel.world.rotations.get(ev.data.rotationId);
        for (const id of rotation?.taskIds ?? []) {
          const t = kernel.world.tasks.get(id);
          if (t?.status === 'OPEN') {
            kernel.commit('TASK_ARCHIVED', { taskId: id, baseId: t.baseId, reason: `ROTATION_${ev.data.reason}` });
          }
        }
      }),
    );
    return sub;
  }
}

/**
 * FSM + Activation Gate flow: проект — цепочка шагов. Шаг открывается (получает задание),
 * когда выполнены все его зависимости; проект завершается, когда выполнены все шаги.
 */
export class ProjectFlow implements Flow {
  readonly name = 'project';
  readonly flowType = 'FSM' as const;

  start(kernel: SpaceKernel): Subscription {
    const sub = new Subscription();

    sub.add(
      kernel.bus.events$('PROJECT_CREATED').subscribe((ev) => {
        if (ev.type !== 'PROJECT_CREATED') return;
        this.unlock(kernel, ev.data.project.id);
      }),
    );

    sub.add(
      kernel.bus.events$('ASSIGNMENT_VERIFIED').subscribe((ev) => {
        if (ev.type !== 'ASSIGNMENT_VERIFIED') return;
        const task = kernel.world.tasks.get(ev.data.taskId);
        if (!task?.projectId || !task.projectStepId) return;
        const project = kernel.world.projects.get(task.projectId);
        const step = project?.steps.find((s) => s.id === task.projectStepId);
        if (!project || !step || step.status !== 'OPEN') return;
        if (task.completedCount < step.completionsRequired) return;
        kernel.commit('PROJECT_STEP_DONE', { projectId: project.id, stepId: step.id, baseId: project.baseId });
        if (kernel.world.tasks.get(task.id)?.status === 'OPEN') {
          kernel.commit('TASK_ARCHIVED', { taskId: task.id, baseId: task.baseId, reason: 'STEP_DONE' });
        }
      }),
    );

    sub.add(
      kernel.bus.events$('PROJECT_STEP_DONE').subscribe((ev) => {
        if (ev.type !== 'PROJECT_STEP_DONE') return;
        this.unlock(kernel, ev.data.projectId);
      }),
    );

    return sub;
  }

  private unlock(kernel: SpaceKernel, projectId: string): void {
    const project: Project | undefined = kernel.world.projects.get(projectId);
    if (!project || project.status === 'DONE') return;

    if (project.steps.every((s) => s.status === 'DONE')) {
      kernel.commit('PROJECT_COMPLETED', { projectId, baseId: project.baseId });
      return;
    }
    const done = new Set(project.steps.filter((s) => s.status === 'DONE').map((s) => s.id));
    for (const step of project.steps) {
      if (step.status !== 'LOCKED' || !step.dependsOn.every((d) => done.has(d))) continue;
      publishTask(kernel, project.baseId, step.task, { projectId, projectStepId: step.id });
    }
  }
}
