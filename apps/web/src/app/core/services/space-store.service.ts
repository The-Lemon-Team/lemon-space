import { Injectable, computed, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import {
  AssignmentItem,
  BaseDetailView,
  BootstrapResponse,
  CharacterView,
  CounterRow,
  MapBaseCard,
  ProfileView,
  SignalItem,
  TaskKind,
  TowerClass,
  TowerSpec,
} from '../models/space.models';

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
  readonly selectedCharacterId = signal<string | null>(null);
  readonly mapBases = signal<MapBaseCard[]>([]);
  readonly baseDetails = signal<Record<string, BaseDetailView>>({});
  readonly signals = signal<SignalItem[]>([]);
  readonly hubTopics = signal<CounterRow[]>([]);
  readonly hubMessagesCount = signal<number>(0);
  readonly impulsesCount = signal<number>(0);

  readonly inspectedBaseId = signal<string | null>(null);
  readonly isProfileModalOpen = signal<boolean>(false);
  readonly isNewBaseModalOpen = signal<boolean>(false);
  readonly pipeTopicFilter = signal<string | null>(null);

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
      if (data.activeProfile && !this.selectedCharacterId()) {
        this.selectedCharacterId.set(data.activeProfile.characters[0]?.id ?? null);
      }
      this.mapBases.set(data.map);
      this.baseDetails.set(data.baseDetails);
      this.signals.set(data.hub.signals.items);
      this.hubTopics.set(data.hub.counters.topics);
      this.hubMessagesCount.set(data.hub.counters.messages);
      this.impulsesCount.set(data.combinator.optimizer.totalImpulsesEmitted);
      this.isConnected.set(true);
    } catch (err: any) {
      this.isConnected.set(false);
      this.notify(err?.error?.message ?? 'Не удалось подключиться к локальному бэкенду');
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
