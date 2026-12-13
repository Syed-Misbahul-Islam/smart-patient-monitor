/**
 * Shared cardiac-cycle clock for the landing page. The heart drives it; the particle field reads it so the
 * whole page breathes with the same beat. Phases follow a simplified Wiggers diagram:
 *   atrial systole (P wave) → ventricular systole (QRS → T) → diastole.
 */
export const HERO_BPM = 64;

export const cycle = {
  /** 0..1 position in the current beat. */
  phase: 0,
  /** Ventricular contraction 0..1, peaks during ejection. */
  ventricles: 0,
  /** Atrial contraction 0..1, peaks just before ventricular systole. */
  atria: 0,
  /** Arterial distension 0..1, lags ventricular ejection slightly. */
  arteries: 0,
};

const g = (f: number, c: number, w: number) => Math.exp(-Math.pow((f - c) / w, 2));

export function updateCycle(t: number, bpm = HERO_BPM) {
  const ph = (t * bpm) / 60;
  const f = ph - Math.floor(ph);
  cycle.phase = f;
  cycle.atria = g(f, 0.06, 0.05);
  // Fast isovolumetric rise, sustained ejection, slower relaxation.
  cycle.ventricles = f < 0.3 ? g(f, 0.3, 0.12) : g(f, 0.3, 0.16);
  cycle.arteries = g(f, 0.34, 0.1);
  return cycle;
}
