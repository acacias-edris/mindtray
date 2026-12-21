import "@testing-library/jest-dom/vitest";
import "./indexedDbShim";
import { createElement } from "react";
import { vi } from "vitest";

vi.mock("@number-flow/react", () => ({
  default: ({
    value,
    prefix = "",
    suffix = "",
  }: {
    value: number | string;
    prefix?: string;
    suffix?: string;
  }) => createElement("span", null, `${prefix}${value}${suffix}`),
}));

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

if (typeof globalThis.KeyframeEffect === "undefined") {
  globalThis.KeyframeEffect = class KeyframeEffect {
    target: Element | null = null;
    constructor(target: Element | null) {
      this.target = target;
    }
  } as unknown as typeof KeyframeEffect;
}

if (typeof globalThis.Animation === "undefined") {
  globalThis.Animation = class Animation {
    finished = Promise.resolve(this);
    startTime: number | null = null;
    currentTime: number | null = 0;
    playbackRate = 1;
    playState = "finished" as AnimationPlayState;
    onfinish: ((this: Animation, ev: AnimationPlaybackEvent) => unknown) | null = null;
    oncancel: ((this: Animation, ev: AnimationPlaybackEvent) => unknown) | null = null;
    cancel() {}
    play() {}
    pause() {}
    reverse() {}
    finish() {}
    commitStyles() {}
    persist() {}
    addEventListener() {}
    removeEventListener() {}
    dispatchEvent() {
      return false;
    }
  } as unknown as typeof Animation;
}

if (typeof Element !== "undefined" && !Element.prototype.animate) {
  Element.prototype.animate = () => new globalThis.Animation();
}
