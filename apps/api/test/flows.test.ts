import { describe, expect, it } from 'vitest';
import { InMemoryJournal } from '../src/journal/journal';
import { createSpace } from '../src/kernel/create-space';
import { HOUR, MIN, daily, makeSpace, order, seedWorld } from './helpers';

describe('шина, счётчики, аномалия C++ и реакции базы', () => {
  it('база считает только свои темы, а хаб — все; всплеск #C++ поднимает аномалию и рождает задание', () => {
    const s = makeSpace();
    const w = seedWorld(s);

    // Настраиваем реакцию базы Воздуха на тему c++
    s.svc.setReaction(w.air.id, {
      topic: 'c++',
      template: {
        title: 'Статья: умные указатели в #C++',
        description: 'Появился спрос на материалы по C++',
        kind: 'REPEATABLE',
        repeat: 'DAILY',
        reward: 15,
        tags: ['c++', 'статья'],
      },
    });

    // Сообщения по разным темам
    for (let i = 0; i < 6; i++) {
      s.svc.postMessage({ playerId: w.master.id, characterId: w.lemon.id }, `Разбираем шаблоны #C++ шаг ${i}`);
    }
    s.svc.postMessage({ playerId: w.master.id }, 'Строим стены #бетон');

    const hub = s.svc.hubCounters();
    expect(hub.messages).toBe(7);
    expect(hub.topics.find((t) => t.key === 'topic:c++')?.current).toBe(6);
    expect(hub.topics.find((t) => t.key === 'topic:бетон')?.current).toBe(1);

    // У базы Воздуха в интересах только ['c++', 'воздух'], поэтому #бетон она не считает
    const airTopics = s.svc.baseView(w.air.id).counters.topics;
    expect(airTopics.find((t) => t.key === 'topic:c++')?.current).toBe(6);
    expect(airTopics.find((t) => t.key === 'topic:бетон')).toBeUndefined();

    // Тик планировщика: AnomalyFlow замечает всплеск #c++ → SIGNAL_POSTED(ANOMALY) → ReactionFlow публикует задание
    s.svc.tick();

    const anomalies = s.svc.listSignals({ kind: 'ANOMALY' }).items;
    expect(anomalies).toHaveLength(1);
    expect(anomalies[0].topics).toEqual(['c++']);

    const openTasks = s.svc.baseView(w.air.id).tasks.open;
    expect(openTasks.some((t) => t.title.includes('умные указатели'))).toBe(true);

    // Повторный тик внутри cooldown не плодит дубликатов
    s.svc.tick();
    expect(s.svc.listSignals({ kind: 'ANOMALY' }).items).toHaveLength(1);
  });
});

describe('витрина заданий (ротации) и история', () => {
  it('смена и истечение витрины архивируют незавершённые задания, сохраняя историю', () => {
    const s = makeSpace();
    const w = seedWorld(s);

    const r1 = s.svc.publishRotation(w.air.id, {
      title: 'Утренний эфир',
      durationSec: 1800,
      tasks: [daily({ title: 'Утренняя сводка' }), order({ title: 'Репортаж' })],
    });
    expect(s.svc.baseView(w.air.id).tasks.open).toHaveLength(2);

    // Смена витрины вручную
    const r2 = s.svc.publishRotation(w.air.id, {
      title: 'Вечерний эфир',
      durationSec: 600,
      tasks: [daily({ title: 'Вечерний дайджест' })],
    });

    const view1 = s.svc.baseView(w.air.id);
    expect(view1.tasks.open.map((t) => t.title)).toEqual(['Вечерний дайджест']);
    expect(view1.rotations.find((r) => r.id === r1.id)?.endReason).toBe('REPLACED');

    // Истечение второй витрины по таймеру
    s.clock.advance(15 * MIN);
    s.svc.tick();

    const view2 = s.svc.baseView(w.air.id);
    expect(view2.tasks.open).toHaveLength(0);
    expect(view2.rotations.find((r) => r.id === r2.id)?.endReason).toBe('EXPIRED');
    expect(view2.rotations).toHaveLength(2);
  });
});

describe('проекты башни (FSM + Activation Gate)', () => {
  it('шаги открываются по цепочке зависимостей до полного завершения проекта', () => {
    const s = makeSpace();
    const w = seedWorld(s);

    const project = s.svc.createProject(w.air.id, {
      title: 'Запуск узла Воздуха',
      steps: [
        {
          key: 'landing',
          title: 'Создать лендинг проекта',
          task: order({ title: 'Лендинг проекта', reward: 40, review: 'AUTO' }),
        },
        {
          key: 'articles',
          title: 'Написать первые статьи по теме воздуха',
          dependsOn: ['landing'],
          completionsRequired: 2,
          task: daily({ title: 'Статья о воздухе', repeat: 'UNLIMITED', reward: 10 }),
        },
        {
          key: 'gateway',
          title: 'Создать gateway',
          dependsOn: ['landing'],
          task: order({ title: 'Gateway сервис', reward: 60, review: 'AUTO' }),
        },
        {
          key: 'api',
          title: 'Дописать API генерации',
          dependsOn: ['gateway'],
          task: order({ title: 'API генерации', reward: 80, review: 'AUTO' }),
        },
        {
          key: 'docker',
          title: 'Создать докер-контейнеры',
          dependsOn: ['api', 'articles'],
          task: order({ title: 'Упаковка в Docker', reward: 100, review: 'AUTO' }),
        },
      ],
    });

    // На старте открыт только шаг без зависимостей — landing
    let open = s.svc.baseView(w.air.id).tasks.open;
    expect(open.map((t) => t.title)).toEqual(['Лендинг проекта']);

    // Выполняем landing → открываются articles и gateway
    const aLanding = s.svc.claim(open[0].id, w.master.id, w.lemon.id);
    s.svc.submit(aLanding.id, w.master.id);

    open = s.svc.baseView(w.air.id).tasks.open;
    expect(open.map((t) => t.title).sort()).toEqual(['Gateway сервис', 'Статья о воздухе']);

    // Выполняем gateway → открывается api (но docker ещё ждёт articles и api)
    const gwTask = open.find((t) => t.title === 'Gateway сервис')!;
    s.svc.submit(s.svc.claim(gwTask.id, w.master.id, w.lemon.id).id, w.master.id);

    open = s.svc.baseView(w.air.id).tasks.open;
    expect(open.map((t) => t.title).sort()).toEqual(['API генерации', 'Статья о воздухе']);

    // Выполняем api и 2 статьи → открывается финальный шаг docker
    const apiTask = open.find((t) => t.title === 'API генерации')!;
    s.svc.submit(s.svc.claim(apiTask.id, w.master.id, w.lemon.id).id, w.master.id);

    const artTask = open.find((t) => t.title === 'Статья о воздухе')!;
    s.svc.submit(s.svc.claim(artTask.id, w.master.id, w.lemon.id).id, w.master.id);
    s.svc.submit(s.svc.claim(artTask.id, w.master.id, w.mint.id).id, w.master.id);

    open = s.svc.baseView(w.air.id).tasks.open;
    expect(open.map((t) => t.title)).toEqual(['Упаковка в Docker']);

    // Завершаем docker → весь проект DONE
    s.svc.submit(s.svc.claim(open[0].id, w.master.id, w.lemon.id).id, w.master.id);
    expect(s.kernel.world.projects.get(project.id)!.status).toBe('DONE');
  });
});

describe('восстановление мира из журнала (event sourcing replay)', () => {
  it('повторная сборка на том же журнале даёт идентичное состояние и счётчики без дублирования реакций', () => {
    const journal = new InMemoryJournal();
    const s1 = makeSpace({}, journal);
    const w = seedWorld(s1);
    const t = s1.svc.publishTask(w.air.id, daily({ reward: 12 }));
    s1.svc.postMessage({ playerId: w.master.id, characterId: w.lemon.id }, 'Привет #воздух');
    const a = s1.svc.claim(t.id, w.master.id, w.lemon.id, { stay: true });
    s1.svc.submit(a.id, w.master.id);

    const lenBefore = journal.readAll().length;

    const s2 = createSpace({ journal, clock: s1.clock, config: { tickMs: 0 } });
    expect(journal.readAll().length).toBe(lenBefore);
    expect(s2.kernel.world.balance(`player:${w.master.id}`, 'BREEZE')).toBe(12);
    expect(s2.kernel.world.participantsOf(w.air.id)).toHaveLength(1);
    expect(s2.service.hubCounters().messages).toBe(1);
  });
});
