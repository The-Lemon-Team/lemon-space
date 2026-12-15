import type {
  AchievementGrantDto,
  GrantAchievementInput,
  HeroAchievementsResponseDto,
  HeroProgressionDto,
  HeroZonePresenceDto,
  HeroicPathResponseDto,
  IssuePathRewardInput,
  PathRewardDto,
  SpacePresenceMapResponseDto,
  UpsertHeroZoneInput,
} from './types';

export interface SpaceSdkClientOptions {
  /** Base URL of Lemon Space API, e.g. http://localhost:3040/api/space */
  baseUrl: string;
  timeoutMs?: number;
  headers?: Record<string, string>;
}

export class SpaceSdkClient {
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly headers: Record<string, string>;

  constructor(options: SpaceSdkClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, '');
    this.timeoutMs = options.timeoutMs ?? 4000;
    this.headers = options.headers ?? {};
  }

  private async request<T>(path: string, init?: RequestInit): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const res = await fetch(`${this.baseUrl}${path}`, {
        ...init,
        signal: controller.signal,
        headers: {
          'content-type': 'application/json',
          ...this.headers,
          ...(init?.headers ?? {}),
        },
      });
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        throw new Error(`SpaceSdkClient ${res.status} ${path}: ${text.slice(0, 240)}`);
      }
      return (await res.json()) as T;
    } finally {
      clearTimeout(timer);
    }
  }

  getHeroPath(
    actorId: string,
    query?: { epochId?: string; includeHistory?: boolean; includeTest?: boolean },
  ): Promise<HeroicPathResponseDto> {
    const qs = new URLSearchParams();
    if (query?.epochId) qs.set('epochId', query.epochId);
    if (query?.includeHistory !== undefined) qs.set('includeHistory', String(query.includeHistory));
    if (query?.includeTest !== undefined) qs.set('includeTest', String(query.includeTest));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return this.request<HeroicPathResponseDto>(`/heroes/${encodeURIComponent(actorId)}/path${suffix}`);
  }

  getHeroProgression(actorId: string, query?: { limit?: number; includeTest?: boolean }): Promise<HeroProgressionDto> {
    const qs = new URLSearchParams();
    if (query?.limit) qs.set('limit', String(query.limit));
    if (query?.includeTest !== undefined) qs.set('includeTest', String(query.includeTest));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return this.request<HeroProgressionDto>(`/heroes/${encodeURIComponent(actorId)}/progression${suffix}`);
  }

  getHeroAchievements(
    actorId: string,
    query?: { epochId?: string; includeTest?: boolean },
  ): Promise<HeroAchievementsResponseDto> {
    const qs = new URLSearchParams();
    if (query?.epochId) qs.set('epochId', query.epochId);
    if (query?.includeTest !== undefined) qs.set('includeTest', String(query.includeTest));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return this.request<HeroAchievementsResponseDto>(`/heroes/${encodeURIComponent(actorId)}/achievements${suffix}`);
  }

  listHeroZones(actorId: string, query?: { includeTest?: boolean }): Promise<HeroZonePresenceDto[]> {
    const qs = new URLSearchParams();
    if (query?.includeTest !== undefined) qs.set('includeTest', String(query.includeTest));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return this.request<HeroZonePresenceDto[]>(`/heroes/${encodeURIComponent(actorId)}/zones${suffix}`);
  }

  getSpacePresenceMap(query?: {
    zoneId?: string;
    towerElement?: string;
    epochId?: string;
    includeTest?: boolean;
  }): Promise<SpacePresenceMapResponseDto> {
    const qs = new URLSearchParams();
    if (query?.zoneId) qs.set('zoneId', query.zoneId);
    if (query?.towerElement) qs.set('towerElement', query.towerElement);
    if (query?.epochId) qs.set('epochId', query.epochId);
    if (query?.includeTest !== undefined) qs.set('includeTest', String(query.includeTest));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return this.request<SpacePresenceMapResponseDto>(`/heroes/presence${suffix}`);
  }

  upsertHeroZone(actorId: string, input: UpsertHeroZoneInput): Promise<HeroZonePresenceDto[]> {
    return this.request<HeroZonePresenceDto[]>(`/heroes/${encodeURIComponent(actorId)}/zones`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  leaveHeroZone(actorId: string, zoneId: string): Promise<HeroZonePresenceDto[]> {
    return this.request<HeroZonePresenceDto[]>(
      `/heroes/${encodeURIComponent(actorId)}/zones/${encodeURIComponent(zoneId)}`,
      { method: 'DELETE' },
    );
  }

  issuePathReward(input: IssuePathRewardInput): Promise<{ reward: PathRewardDto; grants: AchievementGrantDto[] }> {
    return this.request<{ reward: PathRewardDto; grants: AchievementGrantDto[] }>('/rewards', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  grantAchievement(input: GrantAchievementInput): Promise<AchievementGrantDto> {
    return this.request<AchievementGrantDto>('/achievements/grant', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }
}
