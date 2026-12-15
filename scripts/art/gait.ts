/** Offline gait curves in model units. The linear stance cancels world travel exactly. */
export function plantedStep(phase: number, stance: number, excursion: number, height: number) {
  const t = phase - Math.floor(phase);
  if (t <= stance) return { fore: (.5 - t / stance) * excursion, lift: 0 };
  // Hermite end slopes match the stance velocity on both sides of the loop.
  // The small overshoot is the toe rolling off and then reaching ahead for contact.
  const u = (t - stance) / (1 - stance);
  const ease = u * u * (3 - 2 * u);
  const fore = ease - .5 - (1 - stance) / stance * (u - ease);
  return { fore: fore * excursion, lift: height * Math.sin(Math.PI * u) ** 2 };
}
