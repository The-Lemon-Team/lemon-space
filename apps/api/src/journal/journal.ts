import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { DomainEvent, EventType } from '../domain/events';

export interface JournalRecordInput {
  at: number;
  type: EventType;
  data: unknown;
}

/** Append-only журнал фактов. Единственный источник истины. */
export interface Journal {
  append(rec: JournalRecordInput): DomainEvent;
  readAll(): DomainEvent[];
}

export class InMemoryJournal implements Journal {
  private readonly items: DomainEvent[] = [];

  append(rec: JournalRecordInput): DomainEvent {
    const ev = { seq: this.items.length + 1, at: rec.at, type: rec.type, data: rec.data } as DomainEvent;
    this.items.push(ev);
    return ev;
  }

  readAll(): DomainEvent[] {
    return [...this.items];
  }
}

/** JSON Lines на диске: одна строка = одно событие. Синхронная запись даёт атомарность одной команды. */
export class JsonlJournal implements Journal {
  private items: DomainEvent[] = [];

  constructor(private readonly path: string) {
    mkdirSync(dirname(path), { recursive: true });
    if (existsSync(path)) {
      this.items = readFileSync(path, 'utf8')
        .split('\n')
        .filter((l) => l.trim().length > 0)
        .map((l) => JSON.parse(l) as DomainEvent);
    }
  }

  append(rec: JournalRecordInput): DomainEvent {
    const ev = { seq: this.items.length + 1, at: rec.at, type: rec.type, data: rec.data } as DomainEvent;
    appendFileSync(this.path, JSON.stringify(ev) + '\n', 'utf8');
    this.items.push(ev);
    return ev;
  }

  readAll(): DomainEvent[] {
    return [...this.items];
  }
}
