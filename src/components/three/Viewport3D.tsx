import { Component, lazy, Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import { cn, prefersReducedMotion, supportsWebGL } from "@/lib/utils";

/**
 * Lazy 3D viewport. three.js is only downloaded when a scene is about to scroll into view.
 * Falls back to a static illustration when WebGL is unavailable, while loading, or if the scene throws.
 * Rendering pauses when off-screen; under reduced motion the scene renders a still frame.
 */
const scenes = {
  body: lazy(() => import("./Scenes").then((m) => ({ default: m.BodyScene }))),
  module: lazy(() => import("./Scenes").then((m) => ({ default: m.ModuleScene }))),
};

export type SceneName = keyof typeof scenes;

class Boundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

export function Viewport3D({
  scene,
  fallback,
  className,
  label,
  props,
}: {
  scene: SceneName;
  fallback: ReactNode;
  className?: string;
  label: string;
  props?: Record<string, unknown>;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  const [visible, setVisible] = useState(false);
  const [webgl] = useState(() => supportsWebGL());
  const [reduced] = useState(() => prefersReducedMotion());

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(
      ([e]) => {
        if (e!.isIntersecting) setNear(true);
        setVisible(e!.isIntersecting);
      },
      { rootMargin: "200px" },
    );
    io.observe(el);
    const onVis = () => setVisible((v) => (document.hidden ? false : v));
    document.addEventListener("visibilitychange", onVis);
    return () => {
      io.disconnect();
      document.removeEventListener("visibilitychange", onVis);
    };
  }, []);

  const Scene = scenes[scene];
  return (
    <div ref={ref} role="img" aria-label={label} className={cn("relative", className)}>
      {webgl && near ? (
        <Boundary fallback={fallback}>
          <Suspense fallback={fallback}>
            <Scene active={visible} reduced={reduced} {...props} />
          </Suspense>
        </Boundary>
      ) : (
        fallback
      )}
    </div>
  );
}
