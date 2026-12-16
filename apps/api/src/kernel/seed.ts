import { AchievementDef, Epoch } from '../domain/types';
import { ensureIdeaMapSeeded } from './idea-map.seed';
import { ensureProgressionSeeded } from './progression.seed';
import { SpaceKernel } from './kernel';
import { SpaceService } from './space.service';

function ensureEpochsAndAchievementsSeeded(kernel: SpaceKernel): void {
  const now = kernel.clock.now();

  if (kernel.world.epochs.size === 0) {
    const cyberpunkStart = Date.UTC(2026, 11, 1); // 2026-12-01
    const cyberpunkEnd = Date.UTC(2027, 0, 31, 23, 59, 59);
    const newYearStart = Date.UTC(2026, 11, 10); // 2026-12-10
    const newYearEnd = Date.UTC(2027, 0, 15, 23, 59, 59);

    const epochs: Epoch[] = [
      {
        id: 'epoch-cyberpunk',
        slug: 'cyberpunk',
        hashtag: 'cyberpunk',
        title: 'Эпоха Киберпанка',
        description:
          'Неоновые магистрали, нейросети, синтвейв и высокочастотные потоки кода по всей экосистеме.',
        emoji: '🦾',
        startsAt: cyberpunkStart,
        endsAt: cyberpunkEnd,
        status: 'ACTIVE',
        priority: 10,
        themes: ['cyberpunk', 'cosmos'],
        palette: {
          primary: '#22d3ee',
          secondary: '#ec4899',
          accent: '#a855f7',
          glow: 'rgba(34, 211, 238, 0.35)',
        },
        tags: ['cyberpunk', 'neon', 'synth', 'chrome'],
        announcement: 'В сети включён неоновый контур: проекты работают в стилистике Киберпанка.',
        createdBy: 'system',
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'epoch-new-year-2026',
        slug: 'newyear-2026',
        hashtag: 'newyear-2026',
        title: 'Новый Год 2026',
        description:
          'Праздничная зимняя эпоха 2026: кибер-ёлки, снежный эфир, итоги года и сезонные достижения.',
        emoji: '🎄',
        startsAt: newYearStart,
        endsAt: newYearEnd,
        status: 'ACTIVE',
        priority: 20,
        themes: ['newyear'],
        palette: {
          primary: '#facc15',
          secondary: '#34d399',
          accent: '#f43f5e',
          glow: 'rgba(250, 204, 21, 0.32)',
        },
        tags: ['newyear-2026', 'holiday', 'winter', '2026'],
        announcement: 'Наложилась праздничная эпоха «Новый Год 2026»! Собирайте новогодние достижения.',
        createdBy: 'system',
        createdAt: now,
        updatedAt: now,
      },
    ];

    for (const epoch of epochs) {
      kernel.commit('EPOCH_CREATED', { epoch });
    }
  }

  if (kernel.world.achievementDefs.size === 0) {
    const defs: AchievementDef[] = [
      {
        id: 'ach-def-first-signal',
        code: 'first-signal',
        title: 'Первый сигнал в эфир',
        description: 'Отправил первое сообщение в общую космическую шину Lemon Space.',
        icon: '📡',
        rarity: 'COMMON',
        points: 15,
        epochId: null,
        project: 'lemon-space',
        createdAt: now,
      },
      {
        id: 'ach-def-first-quest',
        code: 'first-quest',
        title: 'Покоритель орбиты',
        description: 'Успешно завершил первое задание на одной из атомных баз.',
        icon: '⚔️',
        rarity: 'COMMON',
        points: 25,
        epochId: null,
        project: 'lemon-space',
        createdAt: now,
      },
      {
        id: 'ach-def-base-pioneer',
        code: 'base-pioneer',
        title: 'Хранитель станции',
        description: 'Закрепился участником атомной базы башни.',
        icon: '🏰',
        rarity: 'COMMON',
        points: 30,
        epochId: null,
        project: 'lemon-space',
        createdAt: now,
      },
      {
        id: 'ach-def-cyber-newyear-2026',
        code: 'cyber-newyear-2026',
        title: 'Кибер-Новый Год 2026',
        description: 'Проявил активность во время совмещённых эпох Киберпанка и Нового Года 2026.',
        icon: '🎄',
        rarity: 'RARE',
        points: 50,
        epochId: 'epoch-new-year-2026',
        project: 'lemon-space',
        createdAt: now,
      },
      {
        id: 'ach-def-path-explorer',
        code: 'path-explorer',
        title: 'Первооткрыватель пути',
        description: 'Проложил собственный маршрут по станциям и точкам Героического Пути.',
        icon: '🧭',
        rarity: 'EPIC',
        points: 75,
        epochId: 'epoch-cyberpunk',
        project: 'lemon-space',
        createdAt: now,
      },
      {
        id: 'ach-def-cosmos-creator',
        code: 'cosmos-creator',
        title: 'Сотворитель космоса',
        description: 'Доработал Карту Идей, соединив архитектуру и ритм хаотичных прозрений (2500 AP + 500 GAP).',
        icon: '🌌',
        rarity: 'LEGENDARY',
        points: 200,
        epochId: 'epoch-cyberpunk',
        project: 'lemon-space',
        createdAt: now,
      },
    ];

    for (const definition of defs) {
      kernel.commit('ACHIEVEMENT_DEFINED', { definition });
    }
  }
}

/**
 * Стартовое наполнение мира Lemon Space, если журнал ещё пуст.
 * Создаёт игрока-мастера, отряд персонажей, 4 базы башен (Воздух, Земля, Вода, Огонь),
 * проект башни Воздуха на 5 шагов, реакции на #C++, ротации и первые сообщения в трубу.
 */
export function ensureSeeded(svc: SpaceService): void {
  ensureIdeaMapSeeded(svc.kernel);
  ensureEpochsAndAchievementsSeeded(svc.kernel);
  ensureProgressionSeeded(svc.kernel);
  if (svc.kernel.world.players.size > 0) return;

  const master = svc.registerPlayer({
    handle: 'master',
    displayName: 'Командор Лимон',
  });

  const limony = svc.createCharacter(master.id, {
    name: 'Лимоний',
    emoji: '🍋',
    color: '#facc15',
  });
  const aera = svc.createCharacter(master.id, {
    name: 'Аэра',
    emoji: '🌬️',
    color: '#38bdf8',
  });
  const flint = svc.createCharacter(master.id, {
    name: 'Кремень',
    emoji: '🪨',
    color: '#a3a36b',
  });
  svc.createCharacter(master.id, {
    name: 'Искра',
    emoji: '🔥',
    color: '#fb923c',
  });

  // 1. Башня Воздуха
  const air = svc.foundBase({
    tower: 'AIR',
    name: 'Облачная Станция Зефир',
    description: 'Контент, исследования, лендинги и хроники эфира',
    x: -380,
    y: -170,
    interests: ['воздух', 'c++', 'лендинг', 'статьи', 'svg'],
  });

  svc.setReaction(air.id, {
    id: 'air-cpp-articles',
    topic: 'c++',
    cooldownMs: 30 * 60_000,
    template: {
      title: 'Подготовить статьи по программированию на #C++',
      description: 'В ленте участились сигналы по C++ — готовим материалы для путников',
      kind: 'REPEATABLE',
      repeat: 'DAILY',
      reward: 35,
      review: 'AUTO',
      tags: ['c++', 'статьи', 'воздух'],
    },
  });

  svc.publishRotation(air.id, {
    title: 'Эфирная смена: Визуал и Заметки',
    durationSec: 24 * 3600,
    tasks: [
      {
        title: 'Ежедневная сводка воздушных потоков #воздух',
        description: 'Дейлик: короткий отчёт о погоде и идеях в секторе',
        kind: 'REPEATABLE',
        repeat: 'DAILY',
        reward: 15,
        review: 'AUTO',
        tags: ['воздух', 'дейлик'],
      },
      {
        title: 'Лот-заказ: Отрисовать SVG-иллюстрации башен для холста #svg',
        description: 'Аукцион без торгов на 2 исполнителей: улучшить мультяшные векторные карточки башен',
        kind: 'ORDER',
        slots: 2,
        reward: 75,
        review: 'AUTO',
        tags: ['svg', 'воздух'],
      },
    ],
  });

  svc.createProject(air.id, {
    title: 'Флагманский узел Башни Воздуха',
    steps: [
      {
        key: 'landing',
        title: 'Создать лендинг проекта',
        task: {
          title: 'Проект [1/5]: Создать лендинг проекта #лендинг',
          description: 'Стартовый шаг развития экономики и технологии башни Воздуха',
          kind: 'ORDER',
          slots: 1,
          reward: 60,
          review: 'AUTO',
          tags: ['лендинг', 'воздух'],
        },
      },
      {
        key: 'articles',
        title: 'Написать первые статьи по теме воздуха',
        dependsOn: ['landing'],
        completionsRequired: 2,
        task: {
          title: 'Проект [2/5]: Написать первые статьи по теме #воздух',
          description: 'Нужно 2 выполнения (можно разными персонажами)',
          kind: 'REPEATABLE',
          repeat: 'UNLIMITED',
          reward: 25,
          review: 'AUTO',
          tags: ['статьи', 'воздух'],
        },
      },
      {
        key: 'gateway',
        title: 'Создать gateway',
        dependsOn: ['landing'],
        task: {
          title: 'Проект [3/5]: Создать #gateway',
          description: 'Маршрутизация трафика и событий для станции',
          kind: 'ORDER',
          slots: 1,
          reward: 85,
          review: 'AUTO',
          tags: ['gateway', 'воздух'],
        },
      },
      {
        key: 'api',
        title: 'Дописать API генерации',
        dependsOn: ['gateway'],
        task: {
          title: 'Проект [4/5]: Дописать #api генерации',
          description: 'Подключение эндпоинтов генерации контента',
          kind: 'ORDER',
          slots: 1,
          reward: 95,
          review: 'AUTO',
          tags: ['api', 'генерация'],
        },
      },
      {
        key: 'docker',
        title: 'Создать докер-контейнеры',
        dependsOn: ['api', 'articles'],
        task: {
          title: 'Проект [5/5]: Упаковать докер-контейнеры #docker',
          description: 'Финальная сборка и публикация образов станции',
          kind: 'ORDER',
          slots: 1,
          reward: 130,
          review: 'AUTO',
          tags: ['docker', 'воздух'],
        },
      },
    ],
  });

  // 2. Башня Земли
  const earth = svc.foundBase({
    tower: 'EARTH',
    name: 'Цитадель Терра-Базальт',
    description: 'Строительство, фундамент, контейнеры и тяжёлые конструкции',
    x: 380,
    y: -160,
    interests: ['земля', 'стройка', 'docker', 'лендинг'],
  });

  svc.publishRotation(earth.id, {
    title: 'Строительный подряд: Ангар и Опоры',
    durationSec: 24 * 3600,
    tasks: [
      {
        title: 'Дейлик: Укрепить периметр станции #земля',
        description: 'Регулярный обход и мелкий ремонт',
        kind: 'REPEATABLE',
        repeat: 'DAILY',
        reward: 20,
        review: 'AUTO',
        tags: ['земля', 'стройка'],
      },
      {
        title: 'Лот-заказ: Возвести каркас купола (бригада 3 чел.) #стройка',
        description: 'Коллективный заказ работы на 3 слота исполнителей',
        kind: 'ORDER',
        slots: 3,
        reward: 65,
        review: 'AUTO',
        tags: ['стройка', 'земля'],
      },
      {
        title: 'Лот-заказ: Простой лендинг для витрины материалов #лендинг',
        description: 'Базе Земли не нужен сложный gateway — нужен понятный лендинг',
        kind: 'ORDER',
        slots: 1,
        reward: 55,
        review: 'AUTO',
        tags: ['лендинг', 'земля'],
      },
    ],
  });

  // 3. Башня Воды
  const water = svc.foundBase({
    tower: 'WATER',
    name: 'Шлюз Лазурный Прилив',
    description: 'Потоки данных, реактивные шины, интеграции и анализ аномалий',
    x: -350,
    y: 230,
    interests: ['вода', 'потоки', 'gateway', 'api', 'c++'],
  });

  svc.setReaction(water.id, {
    id: 'water-cpp-shift',
    topic: 'c++',
    cooldownMs: 30 * 60_000,
    template: {
      title: 'Лот-аномалия: Переключить акцент потоков на #C++ адаптеры',
      description: 'Замечена аномалия частоты C++ в эфире — разворачиваем быстрые коннекторы',
      kind: 'ORDER',
      slots: 2,
      reward: 90,
      review: 'AUTO',
      tags: ['c++', 'потоки', 'вода'],
    },
  });

  svc.publishRotation(water.id, {
    title: 'Вахта Гидро-Шлюза',
    durationSec: 24 * 3600,
    tasks: [
      {
        title: 'Дейлик: Калибровка счётчиков шины #потоки',
        description: 'Сверка метрик Core Combinator',
        kind: 'REPEATABLE',
        repeat: 'DAILY',
        reward: 18,
        review: 'AUTO',
        tags: ['потоки', 'вода'],
      },
      {
        title: 'Лот-заказ: Спроектировать схему кэширования #api',
        description: 'Заказ на 1 исполнителя с ручной проверкой базы',
        kind: 'ORDER',
        slots: 1,
        reward: 80,
        review: 'MANUAL',
        tags: ['api', 'вода'],
      },
    ],
  });

  // 4. Башня Огня
  const fire = svc.foundBase({
    tower: 'FIRE',
    name: 'Кузница Гелиос-Ядро',
    description: 'Нейронные реакторы, генерация, шейдеры и высокочастотные вычисления',
    x: 360,
    y: 230,
    interests: ['огонь', 'ai', 'генерация', 'c++'],
  });

  svc.publishRotation(fire.id, {
    title: 'Цикл Плазменной Кузницы',
    durationSec: 24 * 3600,
    tasks: [
      {
        title: 'Дейлик: Подбросить промпты в топку #генерация',
        description: 'Поддержание температуры генеративного ядра',
        kind: 'REPEATABLE',
        repeat: 'UNLIMITED',
        reward: 12,
        review: 'AUTO',
        tags: ['генерация', 'огонь'],
      },
      {
        title: 'Лот-заказ: Оптимизировать ядро инференса на #C++',
        description: 'Горячий заказ для двух мастеров',
        kind: 'ORDER',
        slots: 2,
        reward: 110,
        review: 'AUTO',
        tags: ['c++', 'ai', 'огонь'],
      },
    ],
  });

  // Оставим одного участника на базе Земли для наглядности
  svc.station(earth.id, master.id, flint.id, 'HIRED');

  // Первые сообщения в космос
  svc.postMessage(
    { playerId: master.id, characterId: limony.id },
    'Выходим на орбиту Lemon Space! Настраиваем неоновый контур #cyberpunk и поздравляем с #newyear-2026 #воздух #потоки',
  );
  svc.postMessage(
    { playerId: master.id, characterId: aera.id },
    'Кто заметил, как часто в эфире обсуждают шаблоны и аллокаторы #C++? #cyberpunk',
    air.id,
  );
}
