import { TowerClass, TowerSpec } from './types';

/** Четыре стартовые башни. Валюта привязана к башне; полученная награда и есть «ресурс». */
export const TOWERS: Record<TowerClass, TowerSpec> = {
  AIR: {
    id: 'AIR',
    name: 'Воздух',
    emoji: '🜁',
    domain: 'Контент, коммуникации, статьи, лендинги',
    currency: { code: 'BREEZE', name: 'Бриз', symbol: '🌬️' },
    theme: { primary: '#7dd3fc', secondary: '#e0f2fe' },
  },
  EARTH: {
    id: 'EARTH',
    name: 'Земля',
    emoji: '🜃',
    domain: 'Стройка, инфраструктура, контейнеры',
    currency: { code: 'CLAY', name: 'Глина', symbol: '🧱' },
    theme: { primary: '#a3a36b', secondary: '#f1f0d8' },
  },
  WATER: {
    id: 'WATER',
    name: 'Вода',
    emoji: '🜄',
    domain: 'Данные, потоки, интеграции, gateway/API',
    currency: { code: 'DEW', name: 'Роса', symbol: '💧' },
    theme: { primary: '#60a5fa', secondary: '#dbeafe' },
  },
  FIRE: {
    id: 'FIRE',
    name: 'Огонь',
    emoji: '🜂',
    domain: 'Вычисления, генерация, AI',
    currency: { code: 'EMBER', name: 'Искра', symbol: '🔥' },
    theme: { primary: '#fb923c', secondary: '#ffedd5' },
  },
};

export const TOWER_IDS = Object.keys(TOWERS) as TowerClass[];

export function currencyOf(tower: TowerClass): string {
  return TOWERS[tower].currency.code;
}
