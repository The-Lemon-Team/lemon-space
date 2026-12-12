import { Routes } from '@angular/router';
import { EpochPageComponent } from './pages/epoch-page/epoch-page.component';
import { MarketPageComponent } from './pages/market-page/market-page.component';
import { MasterLevelPageComponent } from './pages/master-level-page/master-level-page.component';
import { SpaceWorkspaceComponent } from './pages/space-workspace/space-workspace.component';
import { TowerPageComponent } from './pages/tower-page/tower-page.component';

export const routes: Routes = [
  { path: '', pathMatch: 'full', component: SpaceWorkspaceComponent, title: 'Lemon Space — Космос башен' },
  { path: 'master', component: MasterLevelPageComponent, title: 'Мастер Уровень · Lemon Space' },
  { path: 'epochs/:epochId', component: EpochPageComponent, title: 'Эпоха · Lemon Space' },
  { path: 'towers/:tower', component: TowerPageComponent, title: 'Башня · Lemon Space' },
  { path: 'market', component: MarketPageComponent, title: 'Рынок задач · Lemon Space' },
  { path: '**', redirectTo: '' },
];
