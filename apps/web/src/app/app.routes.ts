import { Routes } from '@angular/router';
import { MarketPageComponent } from './pages/market-page/market-page.component';
import { SpaceWorkspaceComponent } from './pages/space-workspace/space-workspace.component';
import { TowerPageComponent } from './pages/tower-page/tower-page.component';

export const routes: Routes = [
  { path: '', pathMatch: 'full', component: SpaceWorkspaceComponent, title: 'Lemon Space — Космос башен' },
  { path: 'towers/:tower', component: TowerPageComponent, title: 'Башня · Lemon Space' },
  { path: 'market', component: MarketPageComponent, title: 'Рынок задач · Lemon Space' },
  { path: '**', redirectTo: '' },
];
