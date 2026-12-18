import "@testing-library/jest-dom/vitest";

if (typeof window !== "undefined" && !window.matchMedia) {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }),
  });
}

if (typeof Element !== "undefined" && !Element.prototype.animate) {
  Element.prototype.animate = () =>
    ({
      finished: Promise.resolve(),
      cancel: () => {},
      play: () => {},
      pause: () => {},
      reverse: () => {},
      finish: () => {},
      onfinish: null,
      oncancel: null,
    }) as unknown as Animation;
}
import { afterEach } from "vitest";
import { cleanup } from "@testing-library/react";

afterEach(() => {
  cleanup();
});

if (typeof globalThis.KeyframeEffect === "undefined") {
  class MockKeyframeEffect {
    target: Element | null;
    keyframes: Keyframe[] | PropertyIndexedKeyframes | null;
    options?: number | KeyframeEffectOptions;

    constructor(
      target: Element | null,
      keyframes: Keyframe[] | PropertyIndexedKeyframes | null,
      options?: number | KeyframeEffectOptions
    ) {
      this.target = target;
      this.keyframes = keyframes;
      this.options = options;
    }

    getTiming() {
      return { duration: 0, delay: 0, iterations: 1 };
    }

    getComputedTiming() {
      return { duration: 0, delay: 0, activeDuration: 0, progress: 1 };
    }
  }
  globalThis.KeyframeEffect = MockKeyframeEffect as unknown as typeof KeyframeEffect;
}

if (typeof globalThis.Animation === "undefined") {
  class MockAnimation {
    effect: KeyframeEffect | null;
    timeline: AnimationTimeline | null;
    currentTime: number | null = 0;
    startTime: number | null = 0;
    playbackRate = 1;
    playState: AnimationPlayState = "finished";
    onfinish: ((this: Animation, ev: AnimationPlaybackEvent) => unknown) | null = null;
    oncancel: ((this: Animation, ev: AnimationPlaybackEvent) => unknown) | null = null;
    finished: Promise<this>;

    constructor(effect: KeyframeEffect | null = null, timeline: AnimationTimeline | null = null) {
      this.effect = effect;
      this.timeline = timeline;
      this.finished = Promise.resolve(this);
    }

    play() {
      this.playState = "finished";
    }
    pause() {
      this.playState = "paused";
    }
    cancel() {
      this.playState = "idle";
    }
    finish() {
      this.playState = "finished";
    }
    commitStyles() {
      /* noop */
    }
    persist() {
      /* noop */
    }
    addEventListener() {
      /* noop */
    }
    removeEventListener() {
      /* noop */
    }
  }
  globalThis.Animation = MockAnimation as unknown as typeof Animation;
}

if (typeof Element !== "undefined" && !Element.prototype.animate) {
  Element.prototype.animate = function animate(
    keyframes: Keyframe[] | PropertyIndexedKeyframes | null,
    options?: number | KeyframeAnimationOptions
  ) {
    const effect = new KeyframeEffect(this, keyframes, options);
    const anim = new Animation(effect);
    anim.play();
    return anim;
  };
}

if (typeof Element !== "undefined" && !Element.prototype.getAnimations) {
  Element.prototype.getAnimations = () => [];
}