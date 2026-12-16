import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  NgZone,
  ViewChild,
  computed,
  inject,
  input,
} from '@angular/core';
import { SpaceTheme } from '../../core/models/idea-map.models';

interface StarDot {
  x: number;
  y: number;
  size: number;
  depth: number;
  speed: number;
  color: string;
}

interface FlyingStar {
  x: number;
  y: number;
  vx: number;
  vy: number;
  len: number;
  life: number;
  maxLife: number;
}

const STAR_COLORS = [
  'rgba(255,255,255,0.55)',
  'rgba(186,230,253,0.72)',
  'rgba(255,255,255,0.88)',
  'rgba(253,224,71,0.65)',
  'rgba(221,214,254,0.68)',
];

@Component({
  selector: 'app-idea-map-backdrop',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './idea-map-backdrop.component.html',
  styleUrl: './idea-map-backdrop.component.css',
})
export class IdeaMapBackdropComponent implements AfterViewInit {
  private readonly ngZone = inject(NgZone);
  private readonly destroyRef = inject(DestroyRef);

  readonly theme = input<SpaceTheme>('cosmos');
  readonly overlayThemes = input<SpaceTheme[]>([]);
  readonly soft = input<boolean>(false);
  readonly panX = input<number>(0);
  readonly panY = input<number>(0);

  @ViewChild('starCanvas', { static: true })
  private readonly canvasRef!: ElementRef<HTMLCanvasElement>;

  readonly activeThemes = computed<SpaceTheme[]>(() => {
    const out: SpaceTheme[] = [this.theme()];
    for (const t of this.overlayThemes()) {
      if (!out.includes(t)) out.push(t);
    }
    return out;
  });

  hasTheme(id: SpaceTheme): boolean {
    return this.activeThemes().includes(id);
  }

  ngAfterViewInit(): void {
    const canvas = this.canvasRef.nativeElement;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    let width = Math.max(1, canvas.clientWidth || window.innerWidth);
    let height = Math.max(1, canvas.clientHeight || window.innerHeight);
    canvas.width = width;
    canvas.height = height;

    const stars: StarDot[] = Array.from({ length: 68 }, (_, i) => {
      const layer = i % 3;
      const depth = layer === 0 ? 0.1 : layer === 1 ? 0.22 : 0.38;
      return {
        x: Math.random() * width,
        y: Math.random() * height,
        size: layer === 2 ? 2 : layer === 1 ? 1.5 : 1,
        depth,
        speed: layer === 0 ? 3.5 : layer === 1 ? 8 : 15,
        color: STAR_COLORS[i % STAR_COLORS.length],
      };
    });

    let shootingStar: FlyingStar | null = null;
    let nextShootDelay = 2.5;

    const drawFrame = (dt: number) => {
      ctx.clearRect(0, 0, width, height);
      const px = this.panX();
      const py = this.panY();

      for (let i = 0; i < stars.length; i++) {
        const s = stars[i];
        if (!reducedMotion) {
          s.x -= s.speed * dt;
          s.y += s.speed * 0.32 * dt;
          if (s.x < 0) s.x += width;
          if (s.y >= height) s.y -= height;
        }
        const sx = ((s.x + px * s.depth) % width + width) % width;
        const sy = ((s.y + py * s.depth) % height + height) % height;
        ctx.fillStyle = s.color;
        ctx.fillRect(sx | 0, sy | 0, s.size, s.size);
      }

      if (!reducedMotion) {
        if (!shootingStar) {
          nextShootDelay -= dt;
          if (nextShootDelay <= 0) {
            shootingStar = {
              x: Math.random() * width * 0.4,
              y: Math.random() * height * 0.45,
              vx: 520,
              vy: 210,
              len: 68,
              life: 0,
              maxLife: 1.15,
            };
            nextShootDelay = 4 + Math.random() * 5;
          }
        } else {
          shootingStar.x += shootingStar.vx * dt;
          shootingStar.y += shootingStar.vy * dt;
          shootingStar.life += dt;
          const alpha = Math.max(0, 1 - shootingStar.life / shootingStar.maxLife);
          ctx.strokeStyle = `rgba(186, 230, 253, ${(alpha * 0.85).toFixed(2)})`;
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(shootingStar.x, shootingStar.y);
          ctx.lineTo(shootingStar.x - shootingStar.len, shootingStar.y - shootingStar.len * 0.4);
          ctx.stroke();
          if (shootingStar.life >= shootingStar.maxLife) {
            shootingStar = null;
          }
        }
      }
    };

    const onResize = () => {
      const nextW = Math.max(1, canvas.clientWidth || window.innerWidth);
      const nextH = Math.max(1, canvas.clientHeight || window.innerHeight);
      if (nextW === width && nextH === height) return;
      width = nextW;
      height = nextH;
      canvas.width = width;
      canvas.height = height;
      if (reducedMotion) drawFrame(0);
    };

    this.ngZone.runOutsideAngular(() => {
      window.addEventListener('resize', onResize, { passive: true });

      if (reducedMotion) {
        drawFrame(0);
        this.destroyRef.onDestroy(() => window.removeEventListener('resize', onResize));
        return;
      }

      let rafId = 0;
      let lastTime = performance.now();
      let lastRender = lastTime;
      const frameInterval = 1000 / 24; // 24 FPS cap for minimal CPU/GPU usage

      const tick = (now: number) => {
        rafId = requestAnimationFrame(tick);
        if (document.hidden) {
          lastTime = now;
          return;
        }
        if (now - lastRender < frameInterval) return;
        const dt = Math.min(0.1, (now - lastTime) / 1000);
        lastTime = now;
        lastRender = now;
        drawFrame(dt);
      };

      drawFrame(0);
      rafId = requestAnimationFrame(tick);

      this.destroyRef.onDestroy(() => {
        cancelAnimationFrame(rafId);
        window.removeEventListener('resize', onResize);
      });
    });
  }
}
