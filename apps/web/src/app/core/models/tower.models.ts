export type TowerElement = 'GENESIS' | 'EARTH' | 'WATER' | 'FIRE' | 'AIR';
export type EconomyRealm = 'live' | 'sandbox';
export type TowerPageTab = 'WORKSPACE' | 'OPEN_TASKS' | 'BOARD' | 'TIMELINE' | 'ECONOMY' | 'FEED' | 'SOCIAL';

export interface TowerDirectoryEntry {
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
  accentClass: string;
}

export const TOWER_DIRECTORY: TowerDirectoryEntry[] = [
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
    accentClass: 'border-amber-400/70 bg-amber-500/10 text-amber-400',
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
    accentClass: 'border-lime-400/70 bg-lime-500/10 text-lime-400',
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
    accentClass: 'border-blue-400/70 bg-blue-500/10 text-blue-400',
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
    accentClass: 'border-orange-400/70 bg-orange-500/10 text-orange-400',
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
    accentClass: 'border-sky-400/70 bg-sky-500/10 text-sky-400',
  },
];

export function resolveTowerByParam(raw?: string | null): TowerDirectoryEntry {
  const key = (raw || '').trim().toLowerCase();
  const normalized = key === 'wind' ? 'air' : key === 'emitter' ? 'genesis' : key;
  return TOWER_DIRECTORY.find((t) => t.slug === normalized) ?? TOWER_DIRECTORY[0];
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

export type MarketLotKind = 'ORDER' | 'SERVICE' | 'ASSET_PACK' | 'BOOST';

export interface MarketLotView {
  id: string;
  towerElement: TowerElement;
  ownerActorId: string | null;
  title: string;
  description: string | null;
  kind: MarketLotKind;
  priceAmount: number;
  currency: string;
  status: string;
  createdAt: string | null;
}

export interface TowerSummaryCardView {
  tower: TowerDirectoryEntry;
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

export interface TowerBoardColumn {
  id: string;
  title: string;
  color: string;
  order: number;
}

export interface TowerBoardTodoItem {
  id: string;
  title: string;
  completed: boolean;
  priority?: string;
  isReactive?: boolean;
  triggerType?: string;
}

export interface TowerBoardPerformer {
  accountId: string;
  actorId: string | null;
  displayName?: string;
  avatarIcon?: string | null;
  role?: string;
}

export interface TowerBoardComment {
  id: string;
  authorName: string;
  authorAvatar?: string | null;
  body: string;
  createdAt: string;
}

export interface TowerBoardTask {
  id: string;
  boardId: string;
  key: string;
  title: string;
  description: string | null;
  status: string;
  priority: string;
  taskKind?: string;
  tags: string[];
  todoItems: TowerBoardTodoItem[];
  performers: TowerBoardPerformer[];
  comments?: TowerBoardComment[];
  commentsCount?: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface TowerTransactionItem {
  id: string;
  parentTxId?: string | null;
  rootTxId?: string;
  treePath?: string;
  kind: string;
  currency: string;
  amount: number;
  towerElement?: TowerElement | null;
  taskId?: string | null;
  issuer?: string;
  reason?: string | null;
  participants?: Array<{ actorId: string; actorName?: string; amount?: number }>;
  createdAt: string;
}

export interface TowerTimelineNote {
  id: string;
  boardId: string;
  dateKey?: string;
  time?: string;
  type?: string;
  actorId?: string;
  actorName?: string;
  actorAvatar?: string;
  title?: string | null;
  text: string;
  tags?: string[];
  createdAt?: string;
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

export interface TowerEconomyCardData {
  towerElement: TowerElement;
  title?: string;
  isOpen?: boolean;
  tasksBoardId?: string;
  timelinesBoardId?: string;
  towerAccount?: {
    id: string;
    displayName: string;
    balances: Record<string, number>;
  } | null;
  ownBalances?: Record<string, number>;
  membersBalances?: Record<string, number>;
  totalBalances?: Record<string, number>;
  lots?: any[];
}

export interface TowerSocialRecipient {
  heroId: string;
  heroName: string;
  heroHandle: string;
  heroAvatarIcon: string;
  heroAvatarImageUrl: string | null;
  role: string;
}

export interface TowerSocialAchievement {
  id: string;
  towerElement: string | null;
  title: string;
  description: string;
  imageUrl: string;
  badgeIcon: string | null;
  rarity: string;
  awardedByName: string;
  recipients: TowerSocialRecipient[];
  createdAt: string;
}

export interface TowerSocialAsset {
  id: string;
  towerElement: string;
  title: string;
  description: string | null;
  kind: string;
  url: string;
  thumbnailUrl: string | null;
  mediaAssetId: string | null;
  tags: string[];
  createdAt: string;
}

export interface TowerSocialHero {
  id: string;
  handle: string;
  name: string;
  title: string;
  avatarIcon: string;
  avatarImageUrl: string | null;
  rankLabel: string;
  tower?: string;
}

export interface TowerSocialView {
  connected: boolean;
  baseUrl: string;
  error?: string;
  tower: Record<string, any> | null;
  heroes: TowerSocialHero[];
  achievements: TowerSocialAchievement[];
  assets: TowerSocialAsset[];
}

export interface TowerWorkspaceResponse {
  tower: TowerDirectoryEntry;
  upstreams: {
    economy: UpstreamStatus;
    tasks: UpstreamStatus;
    timelines: UpstreamStatus;
    seasons: UpstreamStatus;
    heroes: UpstreamStatus;
  };
  economy: {
    towerCard: TowerEconomyCardData | null;
    recentTransactions: TowerTransactionItem[];
  };
  tasksBoard: {
    board: {
      id: string;
      slug: string;
      title: string;
      keyPrefix?: string;
      columns: TowerBoardColumn[];
    } | null;
    tasks: TowerBoardTask[];
    accounts: any[];
  };
  openTasks: OpenTowerTaskView[];
  participants: TowerParticipantView[];
  timeline: {
    board: Record<string, any> | null;
    notes: TowerTimelineNote[];
  };
  feedHistory: TowerFeedHistoryView;
  social: TowerSocialView;
}
