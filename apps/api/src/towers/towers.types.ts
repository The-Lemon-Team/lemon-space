export type TowerElement = 'GENESIS' | 'EARTH' | 'WATER' | 'FIRE' | 'AIR';

export interface TowerCatalogEntry {
  element: TowerElement;
  slug: string;
  title: string;
  shortName: string;
  emoji: string;
  subtitle: string;
  defaultCurrency: { code: string; symbol: string; name: string };
  economyAccountId: string;
  tasksBoardId: string;
  timelinesBoardId: string;
  seasonsStreamSlug: string;
  seasonsFeedSlug: string;
}

export const TOWER_CATALOG: TowerCatalogEntry[] = [
  {
    element: 'GENESIS',
    slug: 'genesis',
    title: 'Главный Эмитент (Genesis Core)',
    shortName: 'Эмитент',
    emoji: '🏛️',
    subtitle: 'Первичная эмиссия AP / GAP / FP и общий реестр открытых задач экосистемы',
    defaultCurrency: { code: 'AP', symbol: '🍋', name: 'Ancient Point' },
    economyAccountId: 'acc:emitter',
    tasksBoardId: 'board-tower-genesis',
    timelinesBoardId: 'board-lemon-space',
    seasonsStreamSlug: 'lemon-space',
    seasonsFeedSlug: 'space-tower-genesis',
  },
  {
    element: 'EARTH',
    slug: 'earth',
    title: 'Башня Земли (Earth)',
    shortName: 'Земля',
    emoji: '🜃',
    subtitle: 'Дизайн, уют, природа, арбитраж скоупа и строительный фундамент',
    defaultCurrency: { code: 'CLAY', symbol: '🧱', name: 'Глина' },
    economyAccountId: 'acc:tower:EARTH',
    tasksBoardId: 'board-tower-earth',
    timelinesBoardId: 'board-tower-earth',
    seasonsStreamSlug: 'lemon-space',
    seasonsFeedSlug: 'space-tower-earth',
  },
  {
    element: 'WATER',
    slug: 'water',
    title: 'Башня Воды (Water)',
    shortName: 'Вода',
    emoji: '🜄',
    subtitle: 'Потоки данных, Mediators, реактивная шина, БД и интеграции',
    defaultCurrency: { code: 'DEW', symbol: '💧', name: 'Роса' },
    economyAccountId: 'acc:tower:WATER',
    tasksBoardId: 'board-tower-water',
    timelinesBoardId: 'board-tower-water',
    seasonsStreamSlug: 'lemon-space',
    seasonsFeedSlug: 'space-tower-water',
  },
  {
    element: 'FIRE',
    slug: 'fire',
    title: 'Башня Огня (Fire)',
    shortName: 'Огонь',
    emoji: '🜂',
    subtitle: 'Двигатель системы, фронтенд-витрины, карточки, промо и AI',
    defaultCurrency: { code: 'EMBER', symbol: '🔥', name: 'Искра' },
    economyAccountId: 'acc:tower:FIRE',
    tasksBoardId: 'board-tower-fire',
    timelinesBoardId: 'board-tower-fire',
    seasonsStreamSlug: 'lemon-space',
    seasonsFeedSlug: 'space-tower-fire',
  },
  {
    element: 'AIR',
    slug: 'air',
    title: 'Башня Воздуха (Air)',
    shortName: 'Воздух',
    emoji: '🜁',
    subtitle: 'Архитектура, конструктор потоков, спеки, хроники и точки сбора',
    defaultCurrency: { code: 'BREEZE', symbol: '🌬️', name: 'Бриз' },
    economyAccountId: 'acc:tower:AIR',
    tasksBoardId: 'board-tower-air',
    timelinesBoardId: 'board-tower-air',
    seasonsStreamSlug: 'lemon-space',
    seasonsFeedSlug: 'space-tower-air',
  },
];

export function resolveTowerCatalogEntry(raw?: string | null): TowerCatalogEntry {
  const key = (raw || '').trim().toUpperCase();
  const normalized =
    key === 'WIND' ? 'AIR' : key === 'EMITTER' || key === 'MAIN' ? 'GENESIS' : key;
  return TOWER_CATALOG.find((t) => t.element === normalized) ?? TOWER_CATALOG[0];
}

export interface UpstreamStatus {
  connected: boolean;
  baseUrl: string;
  error?: string;
}

export interface TowerParticipantView {
  actorId: string;
  displayName: string;
  towerElement: TowerElement | null;
  avatarIcon: string | null;
  avatarImageUrl: string | null;
  roleLabel: string | null;
  economyAccountId: string | null;
  tasksAccountId: string | null;
  balances: Record<string, number>;
  sources: Array<'ECONOMY' | 'TASKS' | 'SPACE_KERNEL'>;
}

export interface OpenTowerTaskView {
  id: string;
  source: 'TASKS' | 'ECONOMY' | 'SPACE_KERNEL';
  towerElement?: TowerElement;
  key: string | null;
  title: string;
  description: string | null;
  status: string;
  priority: string;
  rewardAmount: number | null;
  currency: string | null;
  rewards?: Array<{ currency: string; amount: number }>;
  tags: string[];
  performerActorIds: string[];
  todoTotal: number;
  todoCompleted: number;
  openForAnyone: boolean;
  createdAt: string | null;
}

export interface MarketLotView {
  id: string;
  towerElement: TowerElement;
  ownerActorId: string | null;
  title: string;
  description: string | null;
  kind: 'ORDER' | 'SERVICE' | 'ASSET_PACK' | 'BOOST';
  priceAmount: number;
  currency: string;
  status: string;
  createdAt: string | null;
}

export interface TowerSummaryCardView {
  tower: TowerCatalogEntry;
  treasuryBalances: Record<string, number>;
  totalBalances: Record<string, number>;
  openTasksCount: number;
  boardTasksCount: number;
  lotsCount: number;
  participantsCount: number;
  isOpen: boolean;
}

export interface MarketOverviewResponse {
  upstreams: {
    economy: UpstreamStatus;
    tasks: UpstreamStatus;
  };
  towers: TowerSummaryCardView[];
  openTasks: OpenTowerTaskView[];
  lots: MarketLotView[];
}

export interface TowerFeedItemView {
  id: string;
  externalId: string | null;
  title: string;
  content: string;
  summary: string | null;
  type: string;
  author: string | null;
  tags: string[];
  startDate: string | null;
  createdAt: string | null;
}

export interface TowerFeedHistoryView {
  connected: boolean;
  streamSlug: string;
  feedSlug: string;
  total: number;
  limit: number;
  offset: number;
  hasMore: boolean;
  items: TowerFeedItemView[];
  error?: string;
}

export interface TowerSocialView {
  connected: boolean;
  baseUrl: string;
  error?: string;
  tower: Record<string, any> | null;
  heroes: any[];
  achievements: any[];
  assets: any[];
}

export interface TowerWorkspaceResponse {
  tower: TowerCatalogEntry;
  upstreams: {
    economy: UpstreamStatus;
    tasks: UpstreamStatus;
    timelines: UpstreamStatus;
    seasons: UpstreamStatus;
    heroes: UpstreamStatus;
  };
  economy: {
    towerCard: Record<string, any> | null;
    recentTransactions: any[];
  };
  tasksBoard: {
    board: Record<string, any> | null;
    tasks: any[];
    accounts: any[];
  };
  openTasks: OpenTowerTaskView[];
  participants: TowerParticipantView[];
  timeline: {
    board: Record<string, any> | null;
    notes: any[];
  };
  feedHistory: TowerFeedHistoryView;
  social: TowerSocialView;
}
