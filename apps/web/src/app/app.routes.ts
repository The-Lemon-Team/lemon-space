import { Routes } from '@angular/router';
import { EpochPageComponent } from './pages/epoch-page/epoch-page.component';
import { MarketPageComponent } from './pages/market-page/market-page.component';
import { MasterLevelPageComponent } from './pages/master-level-page/master-level-page.component';
import { SpaceWorkspaceComponent } from './pages/space-workspace/space-workspace.component';
import { TowerPageComponent } from './pages/tower-page/tower-page.component';

export const routes: Routes = [
  { path: '', pathMatch: 'full', component: SpaceWorkspaceComponent, data: { viewMode: 'CANVAS' }, title: 'Lemon Space — Космос башен' },
  { path: 'idea-map', component: SpaceWorkspaceComponent, data: { viewMode: 'IDEA_MAP', mapMode: 'stations' }, title: 'Карта Идей · Lemon Space' },
  { path: 'idea-map/path', component: SpaceWorkspaceComponent, data: { viewMode: 'IDEA_MAP', mapMode: 'heroic' }, title: 'Героический путь · Карта Идей' },
  { path: 'idea-map/stations/:stationId', component: SpaceWorkspaceComponent, data: { viewMode: 'IDEA_MAP', mapMode: 'stations' }, title: 'Станция · Карта Идей' },
  { path: 'idea-map/waypoints/:waypointId', component: SpaceWorkspaceComponent, data: { viewMode: 'IDEA_MAP', mapMode: 'heroic' }, title: 'Точка пути · Карта Идей' },
  { path: 'master', component: MasterLevelPageComponent, title: 'Мастер Уровень · Lemon Space' },
  { path: 'epochs/:epochId', component: EpochPageComponent, title: 'Эпоха · Lemon Space' },
  { path: 'towers/:tower', component: TowerPageComponent, title: 'Башня · Lemon Space' },
  { path: 'market', component: MarketPageComponent, title: 'Рынок задач · Lemon Space' },
  { path: '**', redirectTo: '' },
];
