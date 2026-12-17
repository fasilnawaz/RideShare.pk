import { Component, inject, signal, AfterViewInit, OnDestroy, ElementRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';

/**
 * Login route in this project is /auth (path: '' under AUTH_ROUTES)
 * Register is /auth/register
 */
@Component({
  selector: 'app-landing',
  standalone: true,
  imports: [CommonModule, RouterLink],
  template: `
    <div class="landing">
      <header class="top">
        <a routerLink="/" class="brand">
          <img src="assets/logo.png" alt="RideShare.pk" style="width:38px;height:38px;border-radius:10px;object-fit:contain;display:block;flex-shrink:0;" />
          <span>
            <strong>RideShare.pk</strong>
            <small>Daily shared rides</small>
          </span>
        </a>
        <nav class="nav">
          <a 
            href="#how" 
            class="nav-link"
            (click)="scrollTo('how', $event)" 
            [class.active]="activeSection() === 'how'">
            How it works
          </a>
          <a 
            href="#features" 
            class="nav-link"
            (click)="scrollTo('features', $event)" 
            [class.active]="activeSection() === 'features'">
            Features
          </a>
          <a 
            href="#safety" 
            class="nav-link"
            (click)="scrollTo('safety', $event)" 
            [class.active]="activeSection() === 'safety'">
            Safety
          </a>
          @if (isLoggedIn()) {
            <a routerLink="/app/dashboard" class="btn primary">Dashboard</a>
          } @else {
            <a routerLink="/auth" class="btn ghost">Sign in</a>
            <a routerLink="/auth/register" class="btn primary nav-register-desktop">Get started</a>
          }
        </nav>
      </header>

      <section class="hero">
        <div class="hero-copy">
          <div class="chips">
            <span class="chip">Pakistan</span>
            <span class="chip">Campus · Office · Factory</span>
          </div>
          <h1>Share your daily route.<br />Save money. Ride safer.</h1>
          <p>
            RideShare.pk matches verified students and employees who travel the
            <strong>same corridor every day</strong> — not random one-off hails. Set home →
            destination once, and the system finds overlapping routes within your time window.
          </p>
          <div class="cta">
            @if (isLoggedIn()) {
              <a routerLink="/app/dashboard" class="btn primary lg">Open dashboard</a>
              <a routerLink="/app/routes" class="btn ghost lg">My routes</a>
            } @else {
              <a routerLink="/auth/register" class="btn primary lg">Sign up free</a>
              <a routerLink="/auth" class="btn ghost lg">Sign in</a>
            }
          </div>
          <ul class="trust">
            <li>✓ Institution verification</li>
            <li>✓ Women-only matching option</li>
            <li>✓ SOS + emergency contacts</li>
            <li>✓ Cash &amp; mock wallet (JazzCash-ready)</li>
          </ul>
        </div>
        <div class="hero-card">
          <div class="mini-card">
            <span class="label">POPULAR ROUTE</span>
            <h3>Alipur Farash → Khanna Pull</h3>
            <p>Mon–Fri · 08:00 · ±15 min</p>
            <div class="pills">
              <span>3 seats left</span>
              <span class="g">Match 92%</span>
            </div>
          </div>
          <div class="mini-card soft">
            <span class="label">LIVE RIDE</span>
            <h3>Driver arriving</h3>
            <p>OTP · Chat · GPS · SOS</p>
            <div class="bar"><i></i></div>
          </div>
        </div>
      </section>

      <section class="section" id="how">
        <h2 class="reveal">How it works</h2>
        <div class="steps">
          <article class="reveal">
            <span class="n">1</span>
            <h3>Publish your route</h3>
            <p>Home, destination, departure time, and weekdays — once.</p>
          </article>
          <article class="reveal stagger-1">
            <span class="n">2</span>
            <h3>Smart matching</h3>
            <p>Matches by route, time, seats, and preferences.</p>
          </article>
          <article class="reveal stagger-2">
            <span class="n">3</span>
            <h3>Safe trips</h3>
            <p>PIN check-in, live tracking, chat, and 24/7 SOS.</p>
          </article>
        </div>
      </section>

      <section class="section alt" id="features">
        <h2 class="reveal">Built for daily Pakistan commutes</h2>
        <div class="feats">
          <div class="feat reveal"><strong>Repeat routes</strong><span>Not one-time Uber-style trips</span></div>
          <div class="feat reveal stagger-1"><strong>Maps &amp; GPS</strong><span>Leaflet · OpenStreetMap (free)</span></div>
          <div class="feat reveal stagger-2"><strong>Real-time</strong><span>SignalR status, chat, locations</span></div>
          <div class="feat reveal"><strong>Wallet</strong><span>PKR mock wallet + cash</span></div>
          <div class="feat reveal stagger-1"><strong>Verification</strong><span>CNIC last-4 · institution ID</span></div>
          <div class="feat reveal stagger-2"><strong>Admin review</strong><span>Approve driver documents</span></div>
        </div>
      </section>

      <section class="section" id="safety">
        <div class="safety reveal">
          <div>
            <span class="chip red">Safety first</span>
            <h2>Women-only rides &amp; 24/7 SOS</h2>
            <p>
              Eligible users can prefer women-only matches. During an active ride,
              SOS stores ride ID, time, and location and notifies emergency contacts.
            </p>
          </div>
          <a routerLink="/auth/register" class="btn primary lg">Join RideShare.pk</a>
        </div>
      </section>

      <footer class="foot">
        <div class="brand">
          <img src="assets/logo.png" alt="RideShare.pk" style="width:28px;height:28px;border-radius:7px;object-fit:contain;display:block;flex-shrink:0;" />
          <strong>RideShare.pk</strong>
        </div>
        <p>Final Year Project · ASP.NET Core 8 · Angular 20 · Ionic / Capacitor ready</p>
      </footer>
    </div>
  `,
  styles: [`
    html {
      scroll-behavior: smooth;
    }
    .landing { min-height: 100vh; background: #f3faf6; color: #0f172a; }
    .top {
      display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between;
      gap: 0.75rem; padding: calc(0.85rem + env(safe-area-inset-top, 0px)) 1.25rem 0.85rem; background: #fff;
      border-bottom: 1px solid #e2e8f0; position: sticky; top: 0; z-index: 20;
    }
    .brand { display: flex; align-items: center; gap: 0.55rem; text-decoration: none; color: inherit; }
    .logo {
      width: 40px; height: 40px; border-radius: 12px; display: grid; place-items: center;
      background: linear-gradient(135deg, #0d9f6e, #14b8a6); font-size: 1.1rem;
    }
    .logo.sm { width: 32px; height: 32px; font-size: 0.95rem; }
    .brand strong { display: block; color: #0d9f6e; font-size: 1.05rem; }
    .brand small { display: block; color: #64748b; font-size: 0.7rem; }
    .nav { display: flex; flex-wrap: wrap; align-items: center; gap: 0.55rem 0.9rem; }
    .nav > a:not(.btn) {
      color: #475569;
      font-weight: 700;
      font-size: 0.88rem;
      text-decoration: none;
      padding: 0.35rem 0.2rem;
      border-bottom: 2px solid transparent;
      transition: color 0.2s ease, border-color 0.2s ease;
    }
    .nav > a:not(.btn):hover {
      color: #12b76a;
    }
    .nav > a:not(.btn).active {
      color: #12b76a !important;
      border-bottom: 2px solid #12b76a !important;
    }
    .btn {
      display: inline-flex; align-items: center; justify-content: center;
      min-height: 42px; padding: 0.45rem 1rem; border-radius: 999px;
      font-weight: 800; font-size: 0.88rem; text-decoration: none; border: none; cursor: pointer;
    }
    .btn.primary { background: #0d9f6e; color: #fff; }
    .btn.ghost { background: #fff; border: 1px solid #e2e8f0; color: #0f172a; }
    .btn.lg { min-height: 48px; padding: 0.55rem 1.25rem; }
    .hero {
      max-width: 1120px; margin: 0 auto; padding: 2.5rem 1.25rem 2rem;
      display: grid; grid-template-columns: 1.2fr 0.9fr; gap: 2rem; align-items: center;
    }
    @media (max-width: 900px) { .hero { grid-template-columns: 1fr; } }
    .chips {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      margin-bottom: 0.85rem;
    }
    .nav-link.active, nav a.active {
      color: #12b76a !important;
      border-bottom: 2px solid #12b76a;
      padding-bottom: 2px;
    }
    .chip {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      font-size: 13px;
      font-weight: 500;
      padding: 4px 14px;
      border-radius: 999px;
      background: #e8f8f1;
      color: #0b7f58;
      border: none;
      box-shadow: none;
      line-height: 1.4;
    }
    .chip.red {
      background: #ffe4e6;
      color: #be123c;
      font-weight: 600;
      font-size: 12px;
      margin-bottom: 0.5rem;
    }
    .hero-copy h1 {
      margin: 0; font-size: clamp(1.75rem, 4vw, 2.6rem); font-weight: 800;
      line-height: 1.15; letter-spacing: -0.02em;
    }
    .hero-copy p {
      margin: 1rem 0 1.25rem; color: #475569; font-size: 1.02rem; line-height: 1.55; max-width: 36rem;
    }
    .cta { display: flex; flex-wrap: wrap; gap: 0.55rem; margin-bottom: 1.25rem; }
    .trust {
      list-style: none; padding: 0; margin: 0;
      display: grid; grid-template-columns: 1fr 1fr; gap: 0.35rem 1rem;
      color: #334155; font-size: 0.88rem; font-weight: 600;
    }
    @media (max-width: 500px) { .trust { grid-template-columns: 1fr; } }
    .hero-card { display: flex; flex-direction: column; gap: 0.85rem; }
    .mini-card {
      background: #fff; border: 1px solid #b7ebc9; border-radius: 18px;
      padding: 1.15rem 1.25rem; box-shadow: 0 12px 28px rgba(15,23,42,0.06);
    }
    .mini-card.soft {
      background: linear-gradient(90deg, #fff 0%, #fff8db 100%); border-color: #f5d76e;
    }
    .label { font-size: 0.7rem; font-weight: 800; letter-spacing: 0.05em; color: #64748b; }
    .mini-card h3 { margin: 0.35rem 0 0.2rem; font-size: 1.1rem; }
    .mini-card p { margin: 0; color: #64748b; font-size: 0.88rem; }
    .pills { display: flex; gap: 0.4rem; margin-top: 0.75rem; }
    .pills span {
      display: inline-flex;
      align-items: center;
      font-size: 12px;
      font-weight: 500;
      padding: 4px 10px;
      border-radius: 999px;
      background: #f1f5f9;
      color: #475569;
      border: none;
      box-shadow: none;
    }
    .pills span.g { background: #e6f4ee; color: #1a7a4a; }
    .bar { margin-top: 0.85rem; height: 8px; border-radius: 999px; background: #f1f5f9; overflow: hidden; }
    .bar i {
      display: block; width: 55%; height: 100%; border-radius: 999px;
      background: linear-gradient(90deg, #0d9f6e, #f5c518);
    }
    .section { max-width: 1120px; margin: 0 auto; padding: 2rem 1.25rem 2.5rem; }
    .section.alt {
      background: #fff; border-top: 1px solid #e8f5ee; border-bottom: 1px solid #e8f5ee;
      max-width: none; padding-left: 0; padding-right: 0;
    }
    .section.alt > * {
      max-width: 1120px; margin-left: auto; margin-right: auto;
      padding-left: 1.25rem; padding-right: 1.25rem;
    }
    .section h2 { margin: 0 0 1.25rem; font-size: 1.45rem; font-weight: 800; text-align: center; }
    .steps { display: grid; grid-template-columns: repeat(3, 1fr); gap: 0.9rem; }
    @media (max-width: 800px) { .steps { grid-template-columns: 1fr; } }
    .steps article {
      background: #fff; border: 1px solid #b7ebc9; border-radius: 16px; padding: 1.2rem;
    }
    .n {
      display: inline-grid; place-items: center; width: 32px; height: 32px;
      border-radius: 10px; background: #0d9f6e; color: #fff; font-weight: 800; margin-bottom: 0.55rem;
    }
    .steps h3 { margin: 0 0 0.35rem; font-size: 1.05rem; }
    .steps p { margin: 0; color: #64748b; font-size: 0.9rem; line-height: 1.45; }
    .feats {
      display: grid; grid-template-columns: repeat(3, 1fr); gap: 0.75rem; padding-bottom: 0.5rem;
    }
    @media (max-width: 800px) { .feats { grid-template-columns: 1fr 1fr; } }
    @media (max-width: 500px) { .feats { grid-template-columns: 1fr; } }
    .feat {
      background: #f3faf6; border: 1px solid #b7ebc9; border-radius: 14px; padding: 1rem;
      display: flex; flex-direction: column; gap: 0.25rem;
    }
    .feat strong { font-size: 0.95rem; }
    .feat span { color: #64748b; font-size: 0.85rem; }
    .safety {
      display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center;
      gap: 1.25rem; background: #fff1f2; border: 1px solid #fecdd3; border-radius: 18px;
      padding: 1.5rem 1.35rem;
    }
    .safety h2 { margin: 0.45rem 0 0.4rem; font-size: 1.25rem; color: #9f1239; }
    .safety p { margin: 0; color: #9f1239; max-width: 36rem; line-height: 1.5; font-size: 0.95rem; }
    .foot {
      text-align: center; padding: 1.75rem 1rem 2.25rem; color: #64748b; font-size: 0.85rem;
      border-top: 1px solid #e8f5ee; background: #fff;
    }
    .foot .brand { justify-content: center; margin-bottom: 0.35rem; }

    /* Scroll reveal animations */
    .reveal, .animate-on-scroll {
      opacity: 0;
      transform: translateY(24px);
      transition: opacity 0.5s ease-out, transform 0.5s ease-out;
      will-change: opacity, transform;
    }
    .reveal.in-view, .animate-on-scroll.visible {
      opacity: 1;
      transform: translateY(0);
    }
    .stagger-1 {
      transition-delay: 100ms;
    }
    .stagger-2 {
      transition-delay: 200ms;
    }

    /* Phase 7 glass landing */
    :host{display:block;min-height:100dvh;background:linear-gradient(160deg,#e8faf3 0%,#e0f2fe 45%,#f0fdf4 100%)}
    .nav,.header{
      background:rgba(255,255,255,.75)!important;backdrop-filter:blur(16px)!important;
      border:1px solid rgba(255,255,255,.85)!important;border-radius:16px!important;
      margin:.75rem auto!important;max-width:1100px;box-shadow:0 8px 28px rgba(15,23,42,.06)!important;
    }
    .btn.primary,.cta .primary{
      background:linear-gradient(180deg,#34d399,#12b76a)!important;color:#fff!important;
      border-radius:999px!important;box-shadow:0 8px 20px rgba(18,183,106,.35)!important;border:none!important;
    }
    .btn.ghost,.cta .ghost{
      background:rgba(255,255,255,.85)!important;border:1px solid rgba(15,23,42,.1)!important;
      border-radius:999px!important;
    }
    .hero-card,.mini-card,.steps article,.section .card{
      background:rgba(255,255,255,.82)!important;backdrop-filter:blur(14px)!important;
      border:1px solid rgba(255,255,255,.9)!important;border-radius:18px!important;
      box-shadow:0 12px 36px rgba(15,23,42,.08)!important;
    }
    @media (max-width: 768px) {
      .top {
        flex-wrap: nowrap;
        padding: calc(0.65rem + env(safe-area-inset-top, 0px)) 1rem 0.65rem;
      }
      .brand {
        flex-shrink: 0;
      }
      .nav {
        margin: 0 !important;
        padding: 0 !important;
        background: transparent !important;
        border: none !important;
        box-shadow: none !important;
        backdrop-filter: none !important;
        flex-wrap: nowrap;
        gap: 0.5rem;
      }
      .nav-link,
      .nav-register-desktop {
        display: none !important;
      }
      .hero {
        padding: 1.5rem 1rem 1.75rem;
        gap: 1.25rem;
      }
    }
  `]
})
export class LandingComponent implements AfterViewInit, OnDestroy {
  private auth = inject(AuthService);
  private el = inject(ElementRef);

  activeSection = signal<string>('');
  private navObserver?: IntersectionObserver;
  private revealObserver?: IntersectionObserver;

  ngAfterViewInit(): void {
    if (typeof window === 'undefined' || typeof IntersectionObserver === 'undefined') return;

    // 1. Scroll-based active nav link detection
    const sectionIds = ['how', 'features', 'safety'];
    const intersecting = new Set<string>();

    this.navObserver = new IntersectionObserver((entries) => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          intersecting.add(entry.target.id);
        } else {
          intersecting.delete(entry.target.id);
        }
      });

      // Pick the active section in view based on scroll order
      let current = '';
      for (let i = sectionIds.length - 1; i >= 0; i--) {
        if (intersecting.has(sectionIds[i])) {
          current = sectionIds[i];
          break;
        }
      }
      this.activeSection.set(current);
    }, {
      rootMargin: '-15% 0px -40% 0px',
      threshold: 0
    });

    sectionIds.forEach(id => {
      const target = document.getElementById(id);
      if (target) this.navObserver?.observe(target);
    });

    // 2. Scroll reveal animations for below-the-fold content
    this.revealObserver = new IntersectionObserver((entries) => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          entry.target.classList.add('in-view');
          entry.target.classList.add('visible');
          this.revealObserver?.unobserve(entry.target);
        }
      });
    }, {
      threshold: 0.15
    });

    const revealElements = this.el.nativeElement.querySelectorAll('.reveal, .animate-on-scroll');
    revealElements.forEach((el: Element) => this.revealObserver?.observe(el));
  }

  ngOnDestroy(): void {
    this.navObserver?.disconnect();
    this.revealObserver?.disconnect();
  }

  scrollTo(id: string, event?: Event): void {
    if (event) event.preventDefault();
    const target = document.getElementById(id);
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  isLoggedIn(): boolean {
    const a: any = this.auth;
    if (typeof a.isAuthenticated === 'function') return !!a.isAuthenticated();
    if (typeof a.isLoggedIn === 'function') return !!a.isLoggedIn();
    const t =
      a.accessToken?.() ??
      a.getAccessToken?.() ??
      localStorage.getItem('access_token') ??
      localStorage.getItem('accessToken') ??
      localStorage.getItem('token');
    return !!t;
  }
}
