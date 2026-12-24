/**
 * تنبيه صوتي مميز عند وصول طلب جديد — Delivery Hub new-order chime.
 * نغمتان صاعدتان (Web Audio API) — لا يحتاج ملف صوتي خارجي.
 */

let sharedCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  try {
    const Ctor =
      window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    if (!sharedCtx || sharedCtx.state === "closed") {
      sharedCtx = new Ctor();
    }
    return sharedCtx;
  } catch {
    return null;
  }
}

export async function resumeDeliveryHubAudio(): Promise<void> {
  const ctx = getAudioContext();
  if (ctx?.state === "suspended") {
    await ctx.resume().catch(() => undefined);
  }
}

/** نغمة تنبيه واضحة لطلب جديد (دينغ-دونغ) - صوت أقوى */
export function playNewOrderChime(): void {
  void (async () => {
    await resumeDeliveryHubAudio();
    const ctx = getAudioContext();
    if (!ctx) return;
    const master = ctx.createGain();
    master.gain.value = 0.8; // زيادة الحجم من 0.5 إلى 0.8
    master.connect(ctx.destination);

    const notes: [number, number, number][] = [
      [0, 0.25, 880],
      [0.2, 0.3, 1174.66],
      [0.4, 0.35, 1567.98],
    ];
    for (const [start, dur, freq] of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, ctx.currentTime + start);
      gain.gain.exponentialRampToValueAtTime(0.8, ctx.currentTime + start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + start + dur);
      osc.connect(gain);
      gain.connect(master);
      osc.start(ctx.currentTime + start);
      osc.stop(ctx.currentTime + start + dur + 0.05);
    }
  })();
}

/** نغمة تنبيه عند تغيير حالة الطلب */
export function playOrderStatusChime(): void {
  void (async () => {
    await resumeDeliveryHubAudio();
    const ctx = getAudioContext();
    if (!ctx) return;
    const master = ctx.createGain();
    master.gain.value = 0.6;
    master.connect(ctx.destination);

    const notes: [number, number, number][] = [
      [0, 0.2, 523.25], // C5
      [0.15, 0.2, 659.25], // E5
    ];
    for (const [start, dur, freq] of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, ctx.currentTime + start);
      gain.gain.exponentialRampToValueAtTime(0.6, ctx.currentTime + start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + start + dur);
      osc.connect(gain);
      gain.connect(master);
      osc.start(ctx.currentTime + start);
      osc.stop(ctx.currentTime + start + dur + 0.05);
    }
  })();
}
