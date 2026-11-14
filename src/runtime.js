export const FIXED_STEP = 1 / 60;

// Cap catch-up after suspended tabs; never send a huge delta into the physics world.
export function fixedSteps(accumulator, elapsed, run) {
  accumulator += Math.min(0.1, Math.max(0, elapsed));
  let steps = 0;
  while (accumulator >= FIXED_STEP - 1e-10 && steps < 6) {
    run(FIXED_STEP);
    accumulator -= FIXED_STEP;
    steps++;
  }
  return { accumulator: Math.max(0, accumulator), steps };
}
