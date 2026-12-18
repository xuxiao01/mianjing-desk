export type PenguinState = 'idle' | 'running' | 'paused' | 'finished';

const lapSeconds = 48;
const translate = (x: number, y: number) => 'translate(' + x + ' ' + y + ')';
const scale = (x: number, y = x) => 'scale(' + x + ' ' + y + ')';
const turn = (a: number, x: number, y: number) => 'rotate(' + a + ' ' + x + ' ' + y + ')';
const clamp = (x: number) => Math.max(0, Math.min(1, x));
const smooth = (x: number) => clamp(x) ** 2 * (3 - 2 * clamp(x));
const bump = (x: number, a: number, b: number) => Math.sin(Math.PI * clamp((x - a) / (b - a)));

// SVG transforms are local to the illustration. Never write back into the focus clock.
export function createPenguinScene(svg: SVGSVGElement, pet: HTMLButtonElement) {
  const pieces = Object.fromEntries(
    Array.from(svg.querySelectorAll<SVGElement>('[data-part]'), (node) => [
      node.dataset.part!,
      node,
    ]),
  );
  const move = (key: string, value: string) => pieces[key].setAttribute('transform', value);
  const show = (key: string, value: number) => pieces[key].setAttribute('opacity', String(value));
  const prints = Array.from(pieces.prints.children);
  const motion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  let w = 620,
    step = 7;
  const y = 133;
  let state: PenguinState = 'idle';
  let anchorMs = 0,
    sampledAt = 0,
    petted = -Infinity,
    frame = 0,
    lastFrame = -Infinity;
  function resize() {
    w = Math.max(390, Math.min(805, ((svg.clientWidth || 580) * 115) / 108));
    step = (w - 139 - 58) / 57;
    svg.setAttribute('viewBox', '0 0 ' + w + ' 158');
    pieces.line.setAttribute('d', 'M0 134H' + w);
    prints.forEach((node, i) =>
      node.setAttribute(
        'transform',
        translate(58 + i * step, 140 + (i % 2) * 6) +
          turn(i % 2 ? 18 : -18, 0, 0) +
          scale(Math.min(1.13, step / 6)),
      ),
    );
    draw(performance.now());
  }

  function draw(now: number) {
    const still = motion?.matches;
    const rest = state === 'paused';
    // Interpolate between the timer's 250 ms updates; pause, reload and cloud sync re-anchor the phase.
    const elapsed = (anchorMs + (state === 'running' ? Math.max(0, now - sampledAt) : 0)) / 1000;
    // The last three beats of the 60-beat choreography are reserved for the reunion.
    const s =
      state === 'finished'
        ? 58
        : still || state === 'idle'
          ? 14
          : ((elapsed % lapSeconds) * 60) / lapSeconds;
    const stride = (s * 72) / 57;
    const k = Math.floor(stride),
      u = stride - k,
      sign = k % 2 === 0 ? 1 : -1;
    const walk = state !== 'running' || still ? 0 : 1 - smooth((s - 55.8) / 1.2);
    const phase = 0.42 * u + 0.58 * smooth(u);
    const lift = bump(u, 0.02, 0.93) * walk;
    const sway = (1 - 2 * phase) * sign * walk;
    const reach = smooth((s - 55.9) / 1.5),
      pat = smooth((s - 57.1) / 0.58),
      hello = smooth((s - 56) / 0.95);
    const petTime = (now - petted) / 1000;
    const play = rest || s > 55.9 || still ? 0 : 1 - smooth((petTime - 0.81) / 0.46);

    const jump = 17 * play * bump(petTime, 0.13, 0.64) ** 0.86;
    const press =
      play *
      (0.13 * bump(petTime, 0, 0.16) +
        0.12 * bump(petTime, 0.61, 0.82) -
        0.036 * bump(petTime, 0.78, 1.01));
    const bob = lift * 4.3;
    const x = 58 + (Math.min(72, k + phase) * step * 57) / 72;
    const big = w - 58;
    pet.style.left = (x / w) * 100 + '%';

    const fade =
      still || rest || elapsed < 1 ? 1 : smooth(s / 0.36) * (1 - smooth((s - 59.55) / 0.45));
    const nod = still || rest ? 0 : Math.sin((s - 57.6) * 6) * pat;
    const blink = (v: number, delay: number) =>
      still || state !== 'running' ? 1 : 1 - 0.95 * bump((v + delay) % 4.61, 4.36, 4.58);
    const chirp = state !== 'running' || still ? 0 : bump(s % 11, 7.3, 9.5) * (1 - hello);
    const happy = Math.max(hello, play, chirp);
    const breath = state !== 'running' || still ? 0 : Math.sin(elapsed * 2.3);
    move('grown', translate(big, y));
    move(
      'lean',
      turn(-4 * reach - 0.6 * breath - 0.85 * nod, 0, -1) + scale(1, 1 + 0.004 * breath),
    );
    move('big-face', translate(-0.45 * (1 - hello), 1.1 * (1 - hello) + nod));
    show('stare', 1 - hello);
    show('proud', hello);
    move(
      'stare',
      translate(0, -66) + scale(1, blink(elapsed, 0.9)) + translate(0, 66) + turn(6, -6, -68),
    );
    const arm = smooth((s - 54.9) / 1.85) * (still ? 1 : fade);
    show('pat', 1 - arm);
    const hx = big - 42 - 32 * arm,
      hy = y - 36 - 49 * arm + 2 * nod;
    pieces.flipper.setAttribute(
      'd',
      [
        `M${big - 34} ${y - 62}`,
        `Q${big - 55} ${hy - 13} ${hx - 6} ${hy - 4}`,
        'q-10 8 4 13',
        `Q${big - 54} ${hy + 7} ${big - 31} ${y - 44}Z`,
      ].join(' '),
    );
    show('flipper', arm);
    move('child', translate(x, y) + scale(0.91));
    show('child', fade);
    move('shadow', scale(1 - jump * 0.016 - lift * 0.11, 1 - jump * 0.009));
    move('hop', translate(0, -jump));
    const snooze = rest ? 1 : 0;
    const stepX = (step * 57) / 72 / 0.91;
    for (const side of [-1, 1]) {
      const front = sign === side;
      const fx = side * 12 + (front ? phase - 0.5 : 0.5 - phase) * stepX * walk;
      const up = front ? lift : 0;
      move(
        side === -1 ? 'left' : 'right',
        translate(fx + side * up * 14, -2.15 - 6 * up) +
          turn(-side * 50 * up + jump * side * 0.75, 0, 0),
      );
    }
    const squash = press + 0.09 * snooze + 0.025 * pat + 0.012 * nod;
    move(
      'rock',
      translate(0.78 * sway, -bob) +
        turn(3.5 * sway + 3 * walk + 3.5 * hello - 4 * chirp - 5 * play - 5 * snooze, 0, -8) +
        scale(1 + squash * 0.53, 1 - squash + 0.004 * breath),
    );
    move('curl', turn(6 * sway - 7 * lift + 10 * play, 0, -75));
    move('tails', turn(9 * lift + 5 * sway - 24 * snooze, -27, -34));
    move('near', turn(20 * sway - 21 * happy + 49 * snooze, -26, -29));
    move('wing-far', turn(-20 * sway - 14 * happy + 64 * snooze, 29, -32));
    move('face', translate(0.65 * sway, 1.3 * snooze - 1 * happy) + turn(-8 * walk, 8, -48));
    show('eyes', rest ? 0 : 1 - smooth(happy * 1.8));
    move('eyes', translate(0, -51) + scale(1, blink(elapsed, 0)) + translate(0, 51));
    show('smile', rest ? 0 : smooth(happy * 1.8));
    show('sleep', snooze);
    move('beak', translate(0, -45) + scale(1, rest ? 0.4 : 1 + 0.09 * happy) + translate(0, 45));
    show('z', snooze * (1 - hello));
    show('joy', Math.max(play, chirp) * fade);
    move('joy', translate(0, -jump - 3 * chirp) + scale(1 + 0.06 * play));
    show('love', pat * fade);
    move(
      'love',
      translate(big - 69, y - 101 - 11 * smooth((s - 57.15) / 1.25)) +
        scale(0.25 + 0.62 * pat + 0.08 * nod),
    );
    prints.forEach((node, i) => {
      const age = s - i;
      if (age <= 1.5 || age >= 18) {
        if (node.getAttribute('opacity') !== '0') node.setAttribute('opacity', '0');
        return;
      }
      node.setAttribute(
        'opacity',
        String(fade * 0.72 * smooth((age - 1.5) / 0.6) * (1 - smooth((age - 3) / 15))),
      );
    });
  }

  function animate(now: number) {
    frame = 0;
    if (now - lastFrame >= 1000 / 32) {
      draw(now);
      lastFrame = now;
    }
    if (state === 'running' || now - petted < 1350) frame = requestAnimationFrame(animate);
  }
  function refresh() {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    draw(performance.now());
    if (
      !motion?.matches &&
      !document.hidden &&
      (state === 'running' || performance.now() - petted < 1350)
    ) {
      frame = requestAnimationFrame(animate);
    }
  }
  // Changing the viewBox also changes the SVG's height. React only to width
  // changes, outside the current ResizeObserver delivery cycle.
  let resizeFrame = 0;
  let width = svg.clientWidth;
  function scheduleResize() {
    if (resizeFrame || svg.clientWidth === width) return;
    resizeFrame = requestAnimationFrame(() => {
      resizeFrame = 0;
      width = svg.clientWidth;
      resize();
    });
  }
  const observer =
    typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(scheduleResize);
  observer?.observe(svg);
  resize();
  motion?.addEventListener?.('change', refresh);
  document.addEventListener('visibilitychange', refresh);
  return {
    sync(ms: number, next: PenguinState) {
      anchorMs = ms;
      sampledAt = performance.now();
      if (next === state && (frame || document.hidden || motion?.matches)) return;
      if (next !== state) petted = -Infinity;
      state = next;
      refresh();
    },
    jump() {
      petted = performance.now();
      refresh();
    },
    dispose() {
      if (frame) cancelAnimationFrame(frame);
      if (resizeFrame) cancelAnimationFrame(resizeFrame);
      observer?.disconnect();
      motion?.removeEventListener?.('change', refresh);
      document.removeEventListener('visibilitychange', refresh);
    },
  };
}
