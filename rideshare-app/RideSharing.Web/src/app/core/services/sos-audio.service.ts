import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { BehaviorSubject, firstValueFrom, of, catchError } from 'rxjs';
import { environment } from '../../../environments/environment';

export type SosAudioPreset = 'voice1' | 'voice2' | 'voice3' | 'custom';

export interface SosAudioConfig {
  preset: SosAudioPreset;
  customAudioUrl: string | null;
}

@Injectable({ providedIn: 'root' })
export class SosAudioService {
  private http = inject(HttpClient);

  private readonly configSubject = new BehaviorSubject<SosAudioConfig>({
    preset: 'voice1',
    customAudioUrl: null
  });
  readonly config$ = this.configSubject.asObservable();

  private activeHtmlAudio: HTMLAudioElement | null = null;

  get currentConfig(): SosAudioConfig {
    return this.configSubject.value;
  }

  applyConfig(preset?: string | null, customUrl?: string | null): void {
    const validPreset: SosAudioPreset =
      preset === 'voice2' || preset === 'voice3' || preset === 'custom' ? preset : 'voice1';
    this.configSubject.next({
      preset: validPreset,
      customAudioUrl: customUrl || null
    });
  }

  async refreshFromAdminSettings(): Promise<SosAudioConfig> {
    try {
      const res: any = await firstValueFrom(
        this.http.get(`${environment.apiUrl}/admin/settings`).pipe(catchError(() => of(null)))
      );
      const d = res?.data ?? res;
      if (d) {
        this.applyConfig(d.sosAudioPreset, d.customSosAudioUrl);
      }
    } catch {
      // keep default
    }
    return this.configSubject.value;
  }

  stopPlayback(): void {
    if (this.activeHtmlAudio) {
      try {
        this.activeHtmlAudio.pause();
        this.activeHtmlAudio.currentTime = 0;
      } catch {
        // ignore
      }
      this.activeHtmlAudio = null;
    }
    try {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    } catch {
      // ignore
    }
  }

  playAlert(presetOverride?: SosAudioPreset, customUrlOverride?: string | null): void {
    const cfg = this.configSubject.value;
    const preset = presetOverride || cfg.preset;
    const customUrl = customUrlOverride !== undefined ? customUrlOverride : cfg.customAudioUrl;

    if (preset === 'custom' && customUrl) {
      try {
        this.stopPlayback();
        const audio = new Audio(customUrl);
        this.activeHtmlAudio = audio;
        void audio.play().catch(() => this.playSynthesized('voice1'));
        return;
      } catch {
        this.playSynthesized('voice1');
        return;
      }
    }

    this.playSynthesized(preset === 'custom' ? 'voice1' : preset);
  }

  private playSynthesized(preset: 'voice1' | 'voice2' | 'voice3'): void {
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();

      if (preset === 'voice1') {
        // Voice 1 — Emergency Dispatch Voice & Chime
        this.playBeep(ctx, 880, 0.18, 0, 'triangle');
        this.playBeep(ctx, 1174, 0.22, 0.2, 'triangle');
        if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
          try {
            window.speechSynthesis.cancel();
            const utter = new SpeechSynthesisUtterance('Emergency SOS alert');
            utter.rate = 1.05;
            utter.pitch = 1.0;
            window.speechSynthesis.speak(utter);
          } catch {
            // fallback to chime only
          }
        }
      } else if (preset === 'voice2') {
        // Voice 2 — Rapid Safety Siren Alert
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(620, ctx.currentTime);
        osc.frequency.exponentialRampToValueAtTime(980, ctx.currentTime + 0.3);
        osc.frequency.exponentialRampToValueAtTime(620, ctx.currentTime + 0.6);
        gain.gain.setValueAtTime(0.32, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.72);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.72);
      } else {
        // Voice 3 — High-Priority Voice Beep
        this.playBeep(ctx, 1046, 0.14, 0, 'sine');
        this.playBeep(ctx, 1046, 0.14, 0.2, 'sine');
        this.playBeep(ctx, 1318, 0.24, 0.4, 'sine');
      }
    } catch {
      // ignore Web Audio errors
    }
  }

  private playBeep(
    ctx: AudioContext,
    freq: number,
    durationSec: number,
    delaySec: number,
    type: OscillatorType
  ): void {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const start = ctx.currentTime + delaySec;
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    gain.gain.setValueAtTime(0.28, start);
    gain.gain.exponentialRampToValueAtTime(0.01, start + durationSec);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + durationSec);
  }
}
