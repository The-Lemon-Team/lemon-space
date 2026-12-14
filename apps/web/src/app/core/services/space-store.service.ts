import { Injectable, computed, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import {
  AchievementDefView,
  AchievementRarity,
  ActiveEpochsContext,
  AssignmentItem,
  BaseDetailView,
  BootstrapResponse,
  CharacterPresenceView,
  CharacterView,
  ChronicleEventView,
  CounterRow,
  EpochDetailView,
  EpochStatus,
  EpochThemeDescriptor,
  EpochView,
  IssuedAchievementView,
  MapBaseCard,
  ProfileView,
  SignalItem,
  TaskKind,
  TowerClass,
  TowerSpec,
} from '../models/space.models';
import { SpaceTheme } from '../models/idea-map.models';
import { AchievementGrantView } from '../models/heroic-path.models';

@Injectable({ providedIn: 'root' })
export class SpaceStoreService {
  private readonly http = inject(HttpClient);
  private readonly api = environment.apiBaseUrl;
  private eventSource: EventSource | null = null;
  private refreshTimer: ReturnType<typeof setTimeout> | null = null;

  readonly backendMode = signal(environment.backendMode);
  readonly localBackendTarget = signal(environment.localBackendTarget);
  readonly isConnected = signal<boolean>(false);
  readonly isBusy = signal<boolean>(false);
  readonly toastMessage = signal<string | null>(null);

  readonly towers = signal<Record<TowerClass, TowerSpec> | null>(null);
  readonly profile = signal<ProfileView | null>(null);
  readonly allCharacters = signal<CharacterView[]>([]);
  readonly selectedCharacterId = signal<string | null>(null);
  readonly mapBases = signal<MapBaseCard[]>([]);
  readonly baseDetails = signal<Record<string, BaseDetailView>>({});
  readonly signals = signal<SignalItem[]>([]);
  readonly hubTopics = signal<CounterRow[]>([]);
  readonly hubMessagesCount = signal<number>(0);
  readonly impulsesCount = signal<number>(0);

  readonly epochs = signal<EpochView[]>([]);
  readonly epochsContext = signal<ActiveEpochsContext | null>(null);
  readonly themes = signal<EpochThemeDescriptor[]>([]);
  readonly achievementDefs = signal<AchievementDefView[]>([]);
  readonly issuedAchievements = signal<IssuedAchievementView[]>([]);
  readonly achievementGrants = signal<AchievementGrantView[]>([]);
  readonly chronicle = signal<ChronicleEventView[]>([]);

  readonly inspectedBaseId = signal<string | null>(null);
  readonly isProfileModalOpen = signal<boolean>(false);
  readonly isNewBaseModalOpen = signal<boolean>(false);
  readonly isEcosystemModalOpen = signal<boolean>(false);
  readonly ecosystemTab = signal<'epochs' | 'achievements' | 'chronicle'>('epochs');
  readonly selectedCharacterPresence = signal<CharacterPresenceView | null>(null);
  readonly pathOverlayPresence = signal<CharacterPresenceView | null>(null);
  readonly pipeTopicFilter = signal<string | null>(null);

  readonly activeEpochThemes = computed<SpaceTheme[]>(() => {
    const ctx = this.epochsContext();
    if (ctx && ctx.combinedThemes.length > 0) return ctx.combinedThemes;
    return ['cyberpunk', 'newyear'];
  });

  readonly activeCharacter = computed<CharacterView | null>(() => {
    const prof = this.profile();
    if (!prof || prof.characters.length === 0) return null;
    const id = this.selectedCharacterId();
    return prof.characters.find((c) => c.id === id) ?? prof.characters[0];
  });

  readonly inspectedBaseDetail = computed<BaseDetailView | null>(() => {
    const id = this.inspectedBaseId();
    if (!id) return null;
    return this.baseDetails()[id] ?? null;
  });

  readonly walletByTower = computed(() => {
    const t = this.towers();
    const prof = this.profile();
    if (!t) return [];
    const order: TowerClass[] = ['AIR', 'EARTH', 'WATER', 'FIRE'];
    return order.map((id) => {
      const spec = t[id];
      const entry = prof?.wallet.find((w) => w.code === spec.currency.code);
      return {
        tower: id,
        towerName: spec.name,
        code: spec.currency.code,
        name: spec.currency.name,
        symbol: spec.currency.symbol,
        amount: entry?.amount ?? 0,
      };
    });
  });

  async init(): Promise<void> {
    await this.reload();
    this.connectSse();
  }

  async reload(): Promise<void> {
    try {
      const playerId = this.profile()?.player.id;
      const url = playerId ? `${this.api}/bootstrap?playerId=${playerId}` : `${this.api}/bootstrap`;
      const data = await firstValueFrom(this.http.get<BootstrapResponse>(url));
      this.towers.set(data.towers);
      this.profile.set(data.activeProfile);
      this.allCharacters.set(data.characters ?? data.activeProfile?.characters ?? []);
      if (data.activeProfile && !this.selectedCharacterId()) {
        this.selectedCharacterId.set(data.activeProfile.characters[0]?.id ?? null);
      }
      this.mapBases.set(data.map);
      this.baseDetails.set(data.baseDetails);
      this.signals.set(data.hub.signals.items);
      this.hubTopics.set(data.hub.counters.topics);
      this.hubMessagesCount.set(data.hub.counters.messages);
      this.epochs.set(data.epochs ?? []);
      this.epochsContext.set(data.epochsContext ?? null);
      this.themes.set(data.themes ?? []);
      this.achievementDefs.set(data.achievements?.definitions ?? []);
      this.issuedAchievements.set(data.achievements?.issued ?? []);
      this.chronicle.set(data.chronicle?.items ?? []);
      this.impulsesCount.set(data.combinator.optimizer.totalImpulsesEmitted);
      this.isConnected.set(true);

      void this.loadAchievementGrants();

      const inspectedCharId = this.selectedCharacterPresence()?.character.id;
      if (inspectedCharId) {
        void this.refreshCharacterPresence(inspectedCharId);
      }
      const pathCharId = this.pathOverlayPresence()?.character.id;
      if (pathCharId) {
        void this.refreshPathOverlay(pathCharId);
      }
    } catch (err: any) {
      this.isConnected.set(false);
      this.notify(err?.error?.message ?? 'Не удалось подключиться к локальному бэкенду');
    }
  }

  async loadAchievementGrants(actorId?: string): Promise<void> {
    try {
      const suffix = actorId ? `?actorId=${encodeURIComponent(actorId)}&limit=100` : '?limit=100';
      const res = await firstValueFrom(
        this.http.get<{ grants: AchievementGrantView[] }>(`${this.api}/achievements/grants${suffix}`),
      );
      this.achievementGrants.set(res.grants ?? []);
    } catch {
      // ignore offline
    }
  }

  private connectSse(): void {
    if (typeof EventSource === 'undefined' || this.eventSource) return;
    try {
      this.eventSource = new EventSource(`${this.api}/stream`);
      this.eventSource.addEventListener('impulse', () => {
        if (this.refreshTimer) clearTimeout(this.refreshTimer);
        this.refreshTimer = setTimeout(() => this.reload(), 120);
      });
    } catch {
      // Fallback to reload after commands
    }
  }

  selectCharacter(characterId: string): void {
    this.selectedCharacterId.set(characterId);
  }

  openBaseDetail(baseId: string): void {
    this.inspectedBaseId.set(baseId);
  }

  closeBaseDetail(): void {
    this.inspectedBaseId.set(null);
  }

  notify(text: string): void {
    this.toastMessage.set(text);
    setTimeout(() => {
      if (this.toastMessage() === text) this.toastMessage.set(null);
    }, 4200);
  }

  async claimTask(taskId: string, stay = false): Promise<void> {
    const prof = this.profile();
    const ch = this.activeCharacter();
    if (!prof || !ch) return;
    await this.runAction(async () => {
      await firstValueFrom(
        this.http.post<AssignmentItem>(`${this.api}/tasks/${taskId}/claim`, {
          playerId: prof.player.id,
          characterId: ch.id,
          stay,
        }),
      );
      this.notify(`${ch.emoji} ${ch.name} закрепил задание за собой!`);
    });
  }

  async submitAssignment(assignmentId: string, note = '', stay = false): Promise<void> {
    const prof = this.profile();
    if (!prof) return;
    await this.runAction(async () => {
      await firstValueFrom(
        this.http.post(`${this.api}/assignments/${assignmentId}/submit`, {
          playerId: prof.player.id,
          note,
          stay,
        }),
      );
      this.notify('Работа сдана! Ресурс башни начислен.');
    });
  }

  async releaseAssignment(assignmentId: string): Promise<void> {
    const prof = this.profile();
    if (!prof) return;
    await this.runAction(async () => {
      await firstValueFrom(
        this.http.post(`${this.api}/assignments/${assignmentId}/release`, {
          playerId: prof.player.id,
        }),
      );
      this.notify('Задание возвращено в общий пул базы.');
    });
  }

  async verifyAssignment(assignmentId: string): Promise<void> {
    const prof = this.profile();
    if (!prof) return;
    await this.runAction(async () => {
      await firstValueFrom(
        this.http.post(`${this.api}/assignments/${assignmentId}/verify`, {
          reviewerId: prof.player.id,
        }),
      );
      this.notify('База подтвердила выполнение заказа!');
    });
  }

  async postMessage(text: string, baseId: string | null = null): Promise<void> {
    const prof = this.profile();
    const ch = this.activeCharacter();
    if (!prof || !text.trim()) return;
    await this.runAction(async () => {
      await firstValueFrom(
        this.http.post(`${this.api}/hub/messages`, {
          playerId: prof.player.id,
          characterId: ch?.id ?? null,
          text,
          baseId,
        }),
      );
    });
  }

  async triggerAnalysisTick(): Promise<void> {
    await this.runAction(async () => {
      await firstValueFrom(this.http.post(`${this.api}/hub/tick`, {}));
      this.notify('Шина Core Combinator провела срез счётчиков и проверку аномалий');
    });
  }

  /** Демо-сценарий из описания: всплеск #C++ в ленте → аномалия → базы Воздуха и Воды реагируют! */
  async simulateCppWave(): Promise<void> {
    const prof = this.profile();
    const ch = this.activeCharacter();
    if (!prof) return;
    const phrases = [
      'Разбираем move-семантику и RAII в современном #C++ #код',
      'Кто пишет высокочастотные реактивные пайплайны на #C++20?',
      'Сравнили задержки аллокаторов: #C++ снова в топе обсуждений!',
      'Нужны статьи и туториалы по шаблонам #C++ для новичков башни Воздуха',
      'Поток сигналов #C++ растёт — пора переключать акцент шлюзов!',
    ];
    await this.runAction(async () => {
      for (const text of phrases) {
        await firstValueFrom(
          this.http.post(`${this.api}/hub/messages`, {
            playerId: prof.player.id,
            characterId: ch?.id ?? null,
            text,
          }),
        );
      }
      await firstValueFrom(this.http.post(`${this.api}/hub/tick`, {}));
      this.notify('⚡ Всплеск #C++ зафиксирован! Базы Воздуха и Воды опубликовали новые задания.');
    });
  }

  async moveBase(baseId: string, x: number, y: number): Promise<void> {
    try {
      await firstValueFrom(
        this.http.patch(`${this.api}/bases/${baseId}/position`, {
          x: Math.round(x),
          y: Math.round(y),
        }),
      );
      await this.reload();
    } catch {
      // ignore transient drag errors
    }
  }

  async stationActiveCharacter(baseId: string): Promise<void> {
    const prof = this.profile();
    const ch = this.activeCharacter();
    if (!prof || !ch) return;
    await this.runAction(async () => {
      await firstValueFrom(
        this.http.post(`${this.api}/bases/${baseId}/participants`, {
          playerId: prof.player.id,
          characterId: ch.id,
          source: 'HIRED',
        }),
      );
      this.notify(`${ch.emoji} ${ch.name} теперь участник этой базы`);
    });
  }

  async recallCharacter(characterId: string): Promise<void> {
    const prof = this.profile();
    if (!prof) return;
    await this.runAction(async () => {
      await firstValueFrom(
        this.http.post(`${this.api}/players/${prof.player.id}/characters/${characterId}/recall`, {}),
      );
      this.notify('Персонаж отозван с базы в свободный отряд');
    });
  }

  async createCharacter(name: string, emoji: string, color: string): Promise<void> {
    const prof = this.profile();
    if (!prof || !name.trim()) return;
    await this.runAction(async () => {
      const created = await firstValueFrom(
        this.http.post<CharacterView>(`${this.api}/players/${prof.player.id}/characters`, {
          name,
          emoji,
          color,
        }),
      );
      this.selectedCharacterId.set(created.id);
      this.notify(`Создан персонаж ${created.emoji} ${created.name}`);
    });
  }

  async publishTask(
    baseId: string,
    draft: { title: string; description: string; kind: TaskKind; slots: number; reward: number; tags: string[] },
  ): Promise<void> {
    await this.runAction(async () => {
      await firstValueFrom(this.http.post(`${this.api}/bases/${baseId}/tasks`, draft));
      this.notify(`Опубликовано задание «${draft.title}»`);
    });
  }

  async foundBase(input: {
    tower: TowerClass;
    name: string;
    description: string;
    interests: string[];
  }): Promise<void> {
    const offset = (this.mapBases().length % 4) * 140 - 180;
    await this.runAction(async () => {
      await firstValueFrom(
        this.http.post(`${this.api}/bases`, {
          ...input,
          x: offset,
          y: 20,
        }),
      );
      this.isNewBaseModalOpen.set(false);
      this.notify(`Основана новая атомная база «${input.name}»`);
    });
  }

  openEcosystemModal(tab: 'epochs' | 'achievements' | 'chronicle' = 'epochs'): void {
    this.ecosystemTab.set(tab);
    this.isEcosystemModalOpen.set(true);
  }

  async inspectCharacter(characterId: string): Promise<void> {
    this.selectedCharacterId.set(characterId);
    await this.refreshCharacterPresence(characterId);
  }

  closeCharacterPresence(): void {
    this.selectedCharacterPresence.set(null);
  }

  async refreshCharacterPresence(characterId: string): Promise<void> {
    try {
      const data = await firstValueFrom(
        this.http.get<CharacterPresenceView>(`${this.api}/characters/${encodeURIComponent(characterId)}/presence`),
      );
      this.selectedCharacterPresence.set(data);
    } catch {
      // ignore transient error
    }
  }

  async togglePathOverlay(characterId: string): Promise<void> {
    if (this.pathOverlayPresence()?.character.id === characterId) {
      this.pathOverlayPresence.set(null);
      return;
    }
    await this.refreshPathOverlay(characterId);
  }

  async refreshPathOverlay(characterId: string): Promise<void> {
    try {
      const data = await firstValueFrom(
        this.http.get<CharacterPresenceView>(`${this.api}/characters/${encodeURIComponent(characterId)}/presence`),
      );
      this.pathOverlayPresence.set(data);
    } catch {
      // ignore
    }
  }

  async moveCharacter(
    characterId: string,
    target: { baseId?: string | null; stationId?: string | null; x?: number; y?: number; note?: string },
  ): Promise<void> {
    await this.runAction(async () => {
      const updated = await firstValueFrom(
        this.http.post<CharacterPresenceView>(`${this.api}/characters/${encodeURIComponent(characterId)}/move`, target),
      );
      this.selectedCharacterPresence.set(updated);
      this.notify(`${updated.character.emoji} ${updated.character.name} → ${updated.location.label}`);
    });
  }

  async createEpoch(input: {
    title: string;
    hashtag?: string;
    emoji?: string;
    description?: string;
    themes: SpaceTheme[];
    priority?: number;
    startsAt?: number;
    endsAt?: number | null;
    status?: EpochStatus;
    tags?: string[];
    announcement?: string;
  }): Promise<EpochView | null> {
    let created: EpochView | null = null;
    await this.runAction(async () => {
      created = await firstValueFrom(this.http.post<EpochView>(`${this.api}/epochs`, input));
      this.notify(`Эпоха ${created.emoji} «${created.title}» запущена!`);
    });
    return created;
  }

  async updateEpoch(
    epochId: string,
    patch: Partial<{
      title: string;
      hashtag: string;
      emoji: string;
      description: string;
      announcement: string;
      priority: number;
      startsAt: number;
      endsAt: number | null;
      status: EpochStatus;
      themes: SpaceTheme[];
      tags: string[];
    }>,
  ): Promise<EpochView | null> {
    let updated: EpochView | null = null;
    await this.runAction(async () => {
      updated = await firstValueFrom(
        this.http.patch<EpochView>(`${this.api}/epochs/${encodeURIComponent(epochId)}`, patch),
      );
      this.notify(`Настройки эпохи «${updated.title}» обновлены`);
    });
    return updated;
  }

  async loadEpochView(idOrSlug: string): Promise<EpochDetailView> {
    return firstValueFrom(
      this.http.get<EpochDetailView>(`${this.api}/epochs/${encodeURIComponent(idOrSlug)}`),
    );
  }

  async addEpochFeedEntry(
    idOrSlug: string,
    input: {
      title: string;
      summary?: string;
      characterId?: string | null;
      authorName?: string;
      scope?: 'EPOCH' | 'GLOBAL';
      tags?: string[];
      awardAchievement?: boolean;
    },
  ): Promise<EpochDetailView | null> {
    let view: EpochDetailView | null = null;
    await this.runAction(async () => {
      const res = await firstValueFrom(
        this.http.post<{ view: EpochDetailView }>(`${this.api}/epochs/${encodeURIComponent(idOrSlug)}/feed`, input),
      );
      view = res.view;
      this.notify(
        input.scope === 'GLOBAL'
          ? 'Запись опубликована в общую шину и прикреплена к эпохе!'
          : 'Запись прикреплена к странице эпохи!',
      );
    });
    return view;
  }

  async addEpochParticipant(
    idOrSlug: string,
    input: {
      characterId?: string | null;
      name?: string;
      emoji?: string;
      role?: string | null;
      note?: string | null;
    },
  ): Promise<EpochDetailView | null> {
    let view: EpochDetailView | null = null;
    await this.runAction(async () => {
      view = await firstValueFrom(
        this.http.post<EpochDetailView>(
          `${this.api}/epochs/${encodeURIComponent(idOrSlug)}/participants`,
          input,
        ),
      );
      this.notify('Участник добавлен в список отличившихся эпохи');
    });
    return view;
  }

  async activateEpoch(epochId: string): Promise<void> {
    await this.runAction(async () => {
      const ep = await firstValueFrom(this.http.post<EpochView>(`${this.api}/epochs/${encodeURIComponent(epochId)}/activate`, {}));
      this.notify(`Эпоха ${ep.emoji} «${ep.title}» активирована`);
    });
  }

  async endEpoch(epochId: string): Promise<void> {
    await this.runAction(async () => {
      const ep = await firstValueFrom(this.http.post<EpochView>(`${this.api}/epochs/${encodeURIComponent(epochId)}/end`, {}));
      this.notify(`Эпоха ${ep.emoji} «${ep.title}» завершена`);
    });
  }

  async emitAchievement(input: {
    code?: string;
    title?: string;
    description?: string;
    icon?: string;
    rarity?: AchievementRarity;
    points?: number;
    characterId?: string | null;
    sourceProject?: string;
    reason?: string;
  }): Promise<void> {
    await this.runAction(async () => {
      const ach = await firstValueFrom(this.http.post<IssuedAchievementView>(`${this.api}/achievements/emit`, input));
      this.notify(`🏅 Выдано достижение ${ach.icon} «${ach.title}» → ${ach.recipientName}`);
    });
  }

  async publishChronicleEvent(input: {
    sourceProject: string;
    title: string;
    summary?: string;
    characterId?: string | null;
    tags?: string[];
  }): Promise<void> {
    await this.runAction(async () => {
      await firstValueFrom(
        this.http.post(`${this.api}/bus/events`, {
          sourceProject: input.sourceProject,
          category: 'CUSTOM',
          type: 'PROJECT_EVENT',
          title: input.title,
          summary: input.summary || input.title,
          actor: input.characterId ? { characterId: input.characterId } : null,
          tags: input.tags ?? [input.sourceProject],
        }),
      );
      this.notify(`📡 Событие от ${input.sourceProject} записано в общую шину`);
    });
  }

  private async runAction(fn: () => Promise<void>): Promise<void> {
    this.isBusy.set(true);
    try {
      await fn();
      await this.reload();
    } catch (err: any) {
      this.notify(err?.error?.message ?? 'Ошибка выполнения операции');
    } finally {
      this.isBusy.set(false);
    }
  }
}
