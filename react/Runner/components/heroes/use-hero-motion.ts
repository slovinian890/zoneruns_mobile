import { useCallback, useEffect, useMemo } from 'react';
import { useFrameCallback, useReducedMotion, useSharedValue, type FrameInfo } from 'react-native-reanimated';
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets';

import * as Haptics from '@/services/haptics';

/** Distances and speeds below are for a stage this tall, and scale with it. */
const REFERENCE_HEIGHT = 300;
const GRAVITY = 2600;
const TAP_JUMP = 640;
const CHARGE_JUMP = 620;
const IDLE_HOP = 210;
/** Landing slower than this is a soft touch-down: no dust, no thud. */
const HARD_LANDING = 420;
const CHARGE_SECONDS = 1;
const SPIN_SECONDS = 0.55;
/** Lets the last leap finish on screen before a hidden stage stops drawing. */
const PAUSE_DELAY_MS = 700;

interface HeroMotionOptions {
  height: number;
  /** How far above the stage it's still drawn. */
  headroom: number;
  /** False while the stage is off screen, so it costs nothing there. */
  active: boolean;
  /** How squashy this hero is, 1 = normal. */
  bounce: number;
  /** Small unprompted hops now and then, hinting that it can be touched. */
  idleHops: boolean;
}

const approach = (rate: number, dt: number) => {
  'worklet';
  return 1 - Math.exp(-rate * dt);
};

const clamp = (value: number, low: number, high: number) => {
  'worklet';
  return Math.min(Math.max(value, low), high);
};

const landingThud = () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
const tapTick = () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
const powerThump = () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);

/**
 * The hero's body: a tiny physics simulation that runs entirely on the UI
 * thread. It can be carried, thrown, squashed, poked and charged up at any
 * moment, in any order, because every frame simply continues from wherever
 * the last one left it.
 */
export function useHeroMotion({ height, headroom, active, bounce, idleHops }: HeroMotionOptions) {
  const reducedMotion = useReducedMotion();
  const unit = Math.max(height, 1) / REFERENCE_HEIGHT;

  const time = useSharedValue(0);
  // Offset from standing on the podium; negative y is up in the air.
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const speedX = useSharedValue(0);
  const speedY = useSharedValue(0);
  const tilt = useSharedValue(0);
  /** Above 0 is flattened, below 0 is stretched tall. */
  const squash = useSharedValue(0);
  const squashSpeed = useSharedValue(0);

  const held = useSharedValue(false);
  const fingerX = useSharedValue(0);
  const fingerY = useSharedValue(0);
  const pressed = useSharedValue(false);
  const away = useSharedValue(false);
  const thudOnLanding = useSharedValue(false);
  const nextIdleHop = useSharedValue(3);

  const charging = useSharedValue(false);
  const charge = useSharedValue(0);
  const flash = useSharedValue(0);
  const spinStart = useSharedValue(-10);
  const burstStart = useSharedValue(-10);
  const burstPower = useSharedValue(0);
  const ringStart = useSharedValue(-10);
  const ringPower = useSharedValue(0);
  const pokes = useSharedValue(0);

  const step = useCallback(
    (frame: FrameInfo) => {
      'worklet';
      const dt = Math.min(frame.timeSincePreviousFrame ?? 16, 40) / 1000;
      const now = time.get() + dt;
      time.set(now);
      flash.set(flash.get() * Math.exp(-dt * 6));

      if (charging.get()) charge.set(Math.min(1, charge.get() + dt / CHARGE_SECONDS));
      else charge.set(Math.max(0, charge.get() - dt * 5));

      if (reducedMotion) return;

      if (away.get()) {
        y.set(Math.max(y.get() + speedY.get() * dt, -height * 2));
        return;
      }

      if (held.get()) {
        const follow = approach(24, dt);
        const nextX = x.get() + (fingerX.get() - x.get()) * follow;
        const nextY = y.get() + (Math.min(fingerY.get(), 0) - y.get()) * follow;
        speedX.set((nextX - x.get()) / dt);
        speedY.set((nextY - y.get()) / dt);
        x.set(nextX);
        y.set(nextY);
        // Pushed into the ground it flattens; swung around it stretches.
        const target =
          fingerY.get() > 0
            ? Math.min(0.36, fingerY.get() / (300 * unit))
            : -Math.min(0.12, Math.abs(speedY.get()) / (11000 * unit));
        squash.set(squash.get() + (target - squash.get()) * follow);
        squashSpeed.set(0);
        nextIdleHop.set(now + 5);
      } else {
        speedX.set(speedX.get() + (-170 * x.get() - 20 * speedX.get()) * dt);
        x.set(x.get() + speedX.get() * dt);

        if (y.get() < 0 || speedY.get() < 0) {
          speedY.set(speedY.get() + GRAVITY * unit * dt);
          y.set(y.get() + speedY.get() * dt);
          if (y.get() >= 0) {
            const impact = speedY.get() / unit;
            y.set(0);
            speedY.set(impact > 950 ? -impact * 0.3 * unit : 0);
            squashSpeed.set(squashSpeed.get() + impact * 0.0072 * bounce);
            if (impact > HARD_LANDING) {
              ringStart.set(now);
              ringPower.set(clamp(impact / 1200, 0.35, 1));
              if (thudOnLanding.get()) scheduleOnRN(landingThud);
            }
            thudOnLanding.set(false);
          }
        } else if (idleHops && !charging.get() && !pressed.get() && now > nextIdleHop.get()) {
          speedY.set(-IDLE_HOP * unit);
          nextIdleHop.set(now + 5 + Math.random() * 5);
        }

        const rest = pressed.get() ? 0.13 : charge.get() * 0.12;
        const pull = -480 * (squash.get() - rest) - 17 * squashSpeed.get();
        squashSpeed.set(squashSpeed.get() + pull * dt);
        squash.set(clamp(squash.get() + squashSpeed.get() * dt, -0.24, 0.4));
      }

      const lean = clamp(speedX.get() / (2400 * unit), -0.42, 0.42);
      tilt.set(tilt.get() + (lean - tilt.get()) * approach(13, dt));
    },
    [
      away, bounce, charge, charging, fingerX, fingerY, flash, height, held, idleHops, nextIdleHop, pressed, reducedMotion, ringPower, ringStart, speedX, speedY, squash, squashSpeed, thudOnLanding,
      tilt, time, unit, x, y,
    ],
  );

  const frameLoop = useFrameCallback(step, false);
  useEffect(() => {
    if (active) {
      frameLoop.setActive(true);
      return;
    }
    const timer = setTimeout(() => frameLoop.setActive(false), PAUSE_DELAY_MS);
    return () => clearTimeout(timer);
    // `step` re-registers the loop, which has to be switched on again.
  }, [active, frameLoop, step]);

  const commands = useMemo(() => {
    const burst = (power: number) => {
      'worklet';
      burstStart.set(time.get());
      burstPower.set(reducedMotion ? 0 : power);
    };

    /** A tap: jump, with a spin or a bigger blast thrown in as you keep going. */
    const poke = () => {
      'worklet';
      if (away.get()) return;
      const count = pokes.get() + 1;
      pokes.set(count);
      nextIdleHop.set(time.get() + 6);
      flash.set(0.35);
      burst(count % 5 === 0 ? 1 : 0.55);
      scheduleOnRN(tapTick);
      if (reducedMotion) return;
      speedY.set(-TAP_JUMP * unit * (count % 5 === 0 ? 1.25 : 1));
      y.set(Math.min(y.get(), -0.01));
      if (count % 2 === 0) spinStart.set(time.get());
    };

    const grab = () => {
      'worklet';
      held.set(true);
      pressed.set(false);
      charging.set(false);
    };

    /** Finger offset from where it first touched, with rubber-band give at the stage's edges. */
    const drag = (toX: number, toY: number, width: number) => {
      'worklet';
      const limitX = width * 0.36;
      fingerX.set(limitX * Math.tanh(toX / limitX));
      const limitY = height * 0.5;
      fingerY.set(toY > 0 ? toY : limitY * Math.tanh(toY / limitY));
    };

    /** Lets go. Pulled down first, it springs up like a slingshot. */
    const drop = (velocityX: number, velocityY: number) => {
      'worklet';
      if (!held.get()) return;
      held.set(false);
      thudOnLanding.set(true);
      const isLaunch = fingerY.get() > 24 * unit;
      const throwLimit = 1100 * unit;
      speedX.set(clamp(velocityX, -throwLimit, throwLimit));
      speedY.set(
        isLaunch
          ? -Math.min(1050, 380 + (fingerY.get() / unit) * 5) * unit
          : clamp(velocityY, -throwLimit, throwLimit),
      );
      if (isLaunch) burst(0.6);
    };

    const startCharge = () => {
      'worklet';
      if (away.get()) return;
      charging.set(true);
    };

    /** The power-up lets go: shockwave, sparks and a leap, sized by how long it was held. */
    const release = (withHaptic: boolean) => {
      'worklet';
      if (!charging.get()) return;
      charging.set(false);
      const power = charge.get();
      if (power < 0.15) return;
      flash.set(power * 0.9);
      burst(0.6 + power * 0.7);
      ringStart.set(time.get());
      ringPower.set(0.5 + power * 0.5);
      if (withHaptic) scheduleOnRN(powerThump);
      if (reducedMotion) return;
      speedY.set(-CHARGE_JUMP * unit * (0.5 + power * 0.7));
      y.set(-0.01);
      if (power > 0.9) spinStart.set(time.get());
    };

    const calm = () => {
      'worklet';
      charging.set(false);
    };

    /** Drops in from above, for a hero that has just been picked. */
    const enter = () => {
      'worklet';
      away.set(false);
      held.set(false);
      charging.set(false);
      x.set(0);
      speedX.set(0);
      squash.set(-0.1);
      if (reducedMotion) return;
      y.set(-height - headroom);
      speedY.set(200 * unit);
      nextIdleHop.set(time.get() + 4);
    };

    /** Shoots up and out of the stage, on its way to another screen. */
    const leave = () => {
      'worklet';
      pressed.set(false);
      burst(0.8);
      scheduleOnRN(tapTick);
      if (reducedMotion) return;
      away.set(true);
      speedY.set(-1500 * unit);
      squash.set(-0.22);
    };

    /** The same hero in a new form: white-out, blast and a leap. */
    const transform = () => {
      'worklet';
      charging.set(false);
      flash.set(1);
      burst(1.3);
      ringStart.set(time.get());
      ringPower.set(1);
      if (reducedMotion) return;
      speedY.set(-CHARGE_JUMP * unit * 1.1);
      y.set(-0.01);
    };

    // Runs from gestures on the UI thread and from a Pressable on the RN one.
    const setPressed = (isPressed: boolean) => {
      'worklet';
      pressed.set(isPressed);
    };

    return {
      poke, grab, drag, drop, startCharge, release, setPressed,
      charge: () => scheduleOnUI(startCharge),
      calm: () => scheduleOnUI(calm),
      enter: () => scheduleOnUI(enter),
      leave: () => scheduleOnUI(leave),
      transform: () => scheduleOnUI(transform),
    };
  }, [
    away, burstPower, burstStart, charge, charging, fingerX, fingerY, flash, headroom, height, held, nextIdleHop, pokes, pressed,
    reducedMotion, ringPower, ringStart, speedX, speedY, spinStart, squash, thudOnLanding, time, unit, x, y,
  ]);

  return {
    commands,
    reducedMotion,
    unit,
    time, x, y, tilt, squash, held, charge, flash, spinStart, burstStart, burstPower, ringStart, ringPower,
  };
}

export type HeroMotionState = ReturnType<typeof useHeroMotion>;
export { SPIN_SECONDS };
