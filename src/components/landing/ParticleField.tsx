import { useEffect, useRef } from "react";
import * as THREE from "three";
import { prefersReducedMotion } from "@/lib/utils";

/**
 * A field of particles that covers the whole landing page (fixed, behind all content).
 * Supports two variants:
 * - "rbc" (default): Realistic bloodstream with erythrocytes (RBCs), authentic polymorphonuclear
 *   leukocytes (WBCs with ruffled membrane & multi-lobed nucleus), and platelets flowing smoothly left-to-right.
 * - "classic": The original pinpoint particle field with discrete impulse stirring.
 *
 * Fully reversible via the `variant` prop.
 */

export type ParticleVariant = "rbc" | "classic";

export interface ParticleFieldProps {
  className?: string;
  variant?: ParticleVariant;
}

const TRAIL = 10;

/* ==========================================================================
   REALISTIC BLOODSTREAM SHADERS (RBC, Realistic WBC Leukocytes, Platelets)
   ========================================================================== */

const rbcVertex = /* glsl */ `
  uniform float uTime;
  uniform float uScroll;
  uniform vec2 uView;
  uniform float uPixelRatio;
  uniform vec3 uTrail[${TRAIL}];

  attribute vec3 aSeed;     // x,y in [0,1], z = depth 0 (far) .. 1 (near)
  attribute float aSize;
  attribute float aAngle;   // Rotation angle (0 .. 2pi)
  attribute float aTilt;    // Tilt / aspect ratio (0.65 .. 1.0)
  attribute float aType;    // 0 = RBC, 1 = Realistic WBC (Leukocyte), 2 = Platelet

  varying float vAlpha;
  varying float vDepth;
  varying float vStir;
  varying float vAngle;
  varying float vTilt;
  varying float vType;

  void main() {
    float depth = aSeed.z;

    // Smooth constant left-to-right laminar flow
    // Near cells drift faster, far cells slower — parallax depth
    // Platelets drift slightly faster; large WBCs drift slightly slower
    float typeSpeedMult = (aType > 0.5 && aType < 1.5) ? 0.88 : (aType > 1.5 ? 1.15 : 1.0);
    float flowSpeedX = (32.0 + depth * 46.0) * typeSpeedMult;
    float flowX = uTime * flowSpeedX;

    // Gentle vertical wave drift so flow feels liquid and organic
    float driftY = sin(uTime * 0.18 + aSeed.x * 20.0) * (6.0 + depth * 8.0);

    float spanX = uView.x + 140.0;
    float spanY = uView.y + 140.0;

    // Seamless continuous horizontal flow wrapping
    vec2 p;
    p.x = mod(aSeed.x * uView.x + flowX + 70.0, spanX) - 70.0;
    p.y = mod(aSeed.y * uView.y + driftY - uScroll * (0.12 + depth * 0.45) + 70.0, spanY) - 70.0;

    // Smooth hydrodynamic cursor displacement:
    // Balanced interaction radius with organic parting deflection
    vec2 disp = vec2(0.0);
    float stir = 0.0;
    for (int i = 0; i < ${TRAIL}; i++) {
      vec2 d = p - uTrail[i].xy;
      float r = 68.0 + depth * 38.0;
      float f = exp(-dot(d, d) / (r * r)) * uTrail[i].z;
      vec2 n = normalize(d + 0.0001);
      disp += n * f * (9.0 + depth * 6.0) + vec2(-n.y, n.x) * f * (7.0 + depth * 5.0);
      stir += f;
    }
    p += disp;

    // Pixel space -> clip space (y down)
    vec2 clip = (p / uView) * 2.0 - 1.0;
    gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);

    // Realistic morphological sizing:
    // WBC: large leukocyte (~1.65x)
    // Platelet: tiny fragment (~0.42x)
    // RBC: standard biconcave disc (1.0x)
    float typeScale = (aType > 0.5 && aType < 1.5) ? 1.65 : (aType > 1.5 ? 0.42 : 1.0);

    gl_PointSize = aSize * typeScale * (0.65 + depth * 0.85) * uPixelRatio * (1.0 + stir * 0.08);

    // Steady alpha with high contrast through liquid glass — completely smooth, no heartbeat pulsing
    vAlpha = 0.38 + depth * 0.60;
    vDepth = depth;
    vStir = clamp(stir, 0.0, 1.0);

    // Natural tumbling as cells drift along
    vAngle = aAngle + uTime * (0.15 + depth * 0.2) + stir * 0.8;
    vTilt = aTilt;
    vType = aType;
  }
`;

const rbcFragment = /* glsl */ `
  uniform vec3 uRbcRim;      // Arterial crimson red
  uniform vec3 uRbcCore;     // Darker dimple red
  uniform vec3 uRbcSheen;    // Specular highlight tone
  uniform vec3 uAccent;      // Warm amber excitement reaction

  varying float vAlpha;
  varying float vDepth;
  varying float vStir;
  varying float vAngle;
  varying float vTilt;
  varying float vType;

  void main() {
    vec2 coord = gl_PointCoord * 2.0 - 1.0;

    // Directional lighting from upper-left
    vec3 lightDir = normalize(vec3(-0.35, -0.45, 0.82));
    vec3 halfVec = normalize(lightDir + vec3(0.0, 0.0, 1.0));

    // Rotate coordinates for directional particles
    float cosA = cos(vAngle);
    float sinA = sin(vAngle);
    vec2 rot = vec2(
      coord.x * cosA - coord.y * sinA,
      coord.x * sinA + coord.y * cosA
    );

    // -------------------------------------------------------------
    // TYPE 0: RED BLOOD CELL (Biconcave Erythrocyte)
    // -------------------------------------------------------------
    if (vType < 0.5) {
      rot.y /= vTilt;
      float r = length(rot);
      if (r > 1.0) discard;

      // Smooth antialiased outer membrane boundary
      float edge = smoothstep(1.0, 0.86, r);

      // Biconcave thickness profile: toroidal rim + central dimple
      float r2 = r * r;
      float toroidal = 4.0 * r2 * max(0.0, 1.0 - r2);
      float thickness = 0.30 + 0.70 * toroidal;

      // Surface normal estimation
      vec2 nDir = rot / (r + 0.0001);
      float slope = (0.68 - r) * 1.6;
      vec2 nXY = nDir * slope;
      float nZ = sqrt(max(0.08, 1.0 - dot(nXY, nXY)));
      vec3 normal = normalize(vec3(nXY, nZ));

      float diff = max(0.0, dot(normal, lightDir));
      float spec = pow(max(0.0, dot(normal, halfVec)), 10.0) * smoothstep(0.4, 0.75, r);

      // Arterial oxygenated rim with deep crimson dimple
      vec3 baseColor = mix(uRbcCore, uRbcRim, smoothstep(0.15, 0.72, thickness));
      baseColor = mix(baseColor * 0.75, baseColor, vDepth);
      vec3 col = baseColor * (0.68 + 0.42 * diff) + uRbcSheen * spec * 0.45;
      col = mix(col, uAccent, vStir * 0.28);

      float alpha = edge * vAlpha * (0.65 + thickness * 0.45);
      gl_FragColor = vec4(col, alpha);
      return;
    }

    // -------------------------------------------------------------
    // TYPE 1: REALISTIC WHITE BLOOD CELL (Polymorphonuclear Leukocyte)
    // -------------------------------------------------------------
    if (vType < 1.5) {
      float r = length(coord);

      // Microvilli and ruffled membrane surface folds
      float angle = atan(coord.y, coord.x);
      float ruffles = sin(angle * 7.0 + vAngle * 1.5) * cos(angle * 5.0 - vAngle) * 0.024;
      float microvilli = (sin(coord.x * 22.0) * cos(coord.y * 22.0) + sin((coord.x + coord.y) * 32.0) * 0.5) * 0.032;
      float rMembrane = r + ruffles + microvilli;

      if (rMembrane > 0.98) discard;

      float edge = smoothstep(0.98, 0.90, rMembrane);

      // Spherical 3D surface normal
      float z = sqrt(max(0.01, 1.0 - min(1.0, r * r)));
      vec3 normal = normalize(vec3(coord, z));

      // Microvilli normal perturbation for realistic rough cellular envelope
      normal.xy += vec2(cos(coord.x * 28.0), sin(coord.y * 28.0)) * 0.10;
      normal = normalize(normal);

      float diff = max(0.0, dot(normal, lightDir));
      float spec = pow(max(0.0, dot(normal, halfVec)), 16.0);

      // Pearlescent translucent cytoplasm: alabaster pearl with soft bluish-grey core
      vec3 cytoplasmBase = vec3(0.95, 0.96, 0.99); // Pearl alabaster
      vec3 cytoplasmShade = vec3(0.70, 0.75, 0.84); // Soft refractive cellular tone
      vec3 col = mix(cytoplasmShade, cytoplasmBase, 0.35 + 0.65 * diff);

      // Subsurface granular texture (granulocyte secretory vesicles)
      float granules = fract(sin(dot(coord, vec2(12.9898, 78.233))) * 43758.5453);
      col += (granules - 0.5) * 0.035;

      // Polymorphonuclear (PMN) multi-lobed nucleus visible through translucent cytoplasm:
      // 3 distinct interconnected chromatin lobes characteristic of real neutrophils
      vec2 lobe1 = coord - vec2(-0.16, -0.12);
      vec2 lobe2 = coord - vec2(0.18, -0.08);
      vec2 lobe3 = coord - vec2(0.02, 0.22);
      float dLobe1 = length(lobe1);
      float dLobe2 = length(lobe2);
      float dLobe3 = length(lobe3);
      float nucleusMask = smoothstep(0.24, 0.08, dLobe1) + smoothstep(0.22, 0.06, dLobe2) + smoothstep(0.25, 0.08, dLobe3);
      nucleusMask = clamp(nucleusMask, 0.0, 1.0);

      // Dense chromatin tint (soft blue-violet / deep smoky nucleus)
      vec3 nucleusColor = vec3(0.40, 0.44, 0.58);
      col = mix(col, nucleusColor, nucleusMask * 0.42 * (1.0 - 0.4 * diff));

      // Translucent cellular Fresnel rim glow (membrane scattering)
      float fresnel = pow(1.0 - z, 2.5);
      col += vec3(0.88, 0.92, 1.0) * fresnel * 0.35;

      // Specular sheen
      col += vec3(1.0, 1.0, 1.0) * spec * 0.45;
      col = mix(col, uAccent, vStir * 0.22);

      float alpha = edge * vAlpha * 0.94;
      gl_FragColor = vec4(col, alpha);
      return;
    }

    // -------------------------------------------------------------
    // TYPE 2: PLATELET (Thrombocyte Tiny Cellular Fragment)
    // -------------------------------------------------------------
    {
      // Lenticular, irregular oval fragment
      rot.y /= max(0.45, vTilt * 0.8);
      float r = length(rot);
      if (r > 0.92) discard;

      float edge = smoothstep(0.92, 0.72, r);
      float z = sqrt(max(0.05, 1.0 - r * r));
      vec3 normal = normalize(vec3(rot, z));
      float diff = max(0.0, dot(normal, lightDir));

      // Semi-translucent pale lilac-gold tone
      vec3 platColor = vec3(0.94, 0.95, 0.98);
      vec3 platCore = vec3(0.78, 0.76, 0.88);
      vec3 col = mix(platCore, platColor, diff) * (0.8 + 0.2 * vDepth);
      col = mix(col, uAccent, vStir * 0.22);

      float alpha = edge * vAlpha * 0.75;
      gl_FragColor = vec4(col, alpha);
      return;
    }
  }
`;

/* ==========================================================================
   CLASSIC SHADERS (Original Pinpoint Particles)
   ========================================================================== */

const classicVertex = /* glsl */ `
  uniform float uTime;
  uniform float uScroll;
  uniform vec2 uView;
  uniform float uPixelRatio;
  uniform vec3 uTrail[${TRAIL}];
  attribute vec3 aSeed;
  attribute float aSize;
  varying float vAlpha;
  varying float vHue;
  varying float vStir;

  void main() {
    float depth = aSeed.z;
    vec2 p = aSeed.xy * uView;
    p.x += sin(uTime * (0.05 + depth * 0.08) + aSeed.y * 40.0) * (12.0 + depth * 18.0);
    p.y += cos(uTime * (0.04 + depth * 0.07) + aSeed.x * 37.0) * (10.0 + depth * 16.0);
    float span = uView.y + 80.0;
    p.y = mod(p.y - uScroll * (0.15 + depth * 0.55) + 40.0, span) - 40.0;

    vec2 disp = vec2(0.0);
    float stir = 0.0;
    for (int i = 0; i < ${TRAIL}; i++) {
      vec2 d = p - uTrail[i].xy;
      float r = 105.0 + depth * 45.0;
      float f = exp(-dot(d, d) / (r * r)) * uTrail[i].z;
      vec2 n = normalize(d + 0.0001);
      disp += n * f * (18.0 + depth * 14.0) + vec2(-n.y, n.x) * f * (22.0 + depth * 16.0);
      stir += f;
    }
    p += disp;

    vec2 clip = (p / uView) * 2.0 - 1.0;
    gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
    gl_PointSize = aSize * (0.6 + depth * 0.9) * uPixelRatio * (1.0 + stir * 0.2);
    vAlpha = 0.18 + depth * 0.52;
    vHue = fract(aSeed.x * 7.0 + aSeed.y * 13.0);
    vStir = clamp(stir, 0.0, 1.0);
  }
`;

const classicFragment = /* glsl */ `
  uniform vec3 uInk;
  uniform vec3 uAccent;
  uniform vec3 uWarm;
  varying float vAlpha;
  varying float vHue;
  varying float vStir;

  void main() {
    vec2 c = gl_PointCoord * 2.0 - 1.0;
    float d = dot(c, c);
    if (d > 1.0) discard;
    float soft = smoothstep(1.0, 0.0, d);
    vec3 col = vHue < 0.72 ? uInk : (vHue < 0.93 ? uAccent : uWarm);
    col = mix(col, uAccent, vStir * 0.3);
    gl_FragColor = vec4(col, soft * vAlpha * (1.0 + vStir * 0.35));
  }
`;

/* ==========================================================================
   COMPONENT
   ========================================================================== */

export function ParticleField({ className, variant = "rbc" }: ParticleFieldProps) {
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const reduced = prefersReducedMotion();
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: false, alpha: true, powerPreference: "high-performance" });
    } catch {
      return;
    }
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    renderer.setPixelRatio(dpr);
    renderer.setClearColor(0x000000, 0);
    renderer.domElement.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:block";
    el.appendChild(renderer.domElement);

    const isRbc = variant === "rbc";
    const small = window.innerWidth < 768;
    const count = isRbc ? (small ? 550 : 1300) : (small ? 1600 : 4200);

    const seeds = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const angles = isRbc ? new Float32Array(count) : null;
    const tilts = isRbc ? new Float32Array(count) : null;
    const types = isRbc ? new Float32Array(count) : null;

    for (let i = 0; i < count; i++) {
      seeds[i * 3] = Math.random();
      seeds[i * 3 + 1] = Math.random();
      // Bias towards far layers so near ones feel special
      seeds[i * 3 + 2] = Math.pow(Math.random(), 1.8);

      if (isRbc) {
        // Base size: 10px to 22px
        sizes[i] = 10.0 + Math.random() * 12.0;
        angles![i] = Math.random() * Math.PI * 2;
        // Oblique viewing angle: 0.65 to 1.0
        tilts![i] = 0.65 + Math.random() * 0.35;

        // Cellular composition (no viruses):
        // ~4.5%: Realistic White Blood Cells (granular leukocytes with multi-lobed nucleus)
        // ~5.0%: Platelets (thrombocytes)
        // ~90.5%: Red Blood Cells (biconcave erythrocytes)
        if (i < count * 0.045) {
          types![i] = 1.0; // Realistic White Blood Cell
          seeds[i * 3 + 2] = 0.45 + Math.random() * 0.45; // Well-distributed mid/near depth
        } else if (i < count * 0.095) {
          types![i] = 2.0; // Platelet
        } else {
          types![i] = 0.0; // Red Blood Cell
        }
      } else {
        sizes[i] = 1.6 + Math.random() * 2.6;
      }
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    geometry.setAttribute("aSeed", new THREE.BufferAttribute(seeds, 3));
    geometry.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));
    if (isRbc && angles && tilts && types) {
      geometry.setAttribute("aAngle", new THREE.BufferAttribute(angles, 1));
      geometry.setAttribute("aTilt", new THREE.BufferAttribute(tilts, 1));
      geometry.setAttribute("aType", new THREE.BufferAttribute(types, 1));
    }

    const css = getComputedStyle(el);
    const col = (v: string, fb: string) => new THREE.Color(css.getPropertyValue(v).trim() || fb);
    const trail = Array.from({ length: TRAIL }, () => new THREE.Vector3(-9999, -9999, 0));

    const material = new THREE.ShaderMaterial({
      vertexShader: isRbc ? rbcVertex : classicVertex,
      fragmentShader: isRbc ? rbcFragment : classicFragment,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: isRbc ? THREE.NormalBlending : THREE.AdditiveBlending,
      uniforms: isRbc
        ? {
            uTime: { value: 0 },
            uScroll: { value: window.scrollY },
            uView: { value: new THREE.Vector2(1, 1) },
            uPixelRatio: { value: dpr },
            uTrail: { value: trail },
            uRbcRim: { value: new THREE.Color("#dc2626") },   // Oxygenated arterial red
            uRbcCore: { value: new THREE.Color("#580a10") },  // Darker concave dimple
            uRbcSheen: { value: new THREE.Color("#fca5a5") }, // Specular sheen tone
            uAccent: { value: new THREE.Color("#fbbf24") },   // Warm amber excitement reaction
          }
        : {
            uTime: { value: 0 },
            uScroll: { value: window.scrollY },
            uView: { value: new THREE.Vector2(1, 1) },
            uPixelRatio: { value: dpr },
            uTrail: { value: trail },
            uInk: { value: col("--ink", "#e7efec") },
            uAccent: { value: col("--accent", "#4ff0d2") },
            uWarm: { value: new THREE.Color("#ff7a6e") },
          },
    });

    const points = new THREE.Points(geometry, material);
    points.frustumCulled = false;
    const scene = new THREE.Scene();
    scene.add(points);
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    let w = 0;
    let h = 0;
    const resize = () => {
      w = window.innerWidth;
      h = window.innerHeight;
      renderer.setSize(w, h, false);
      material.uniforms.uView!.value.set(w, h);
    };
    resize();
    window.addEventListener("resize", resize);

    // Motion tracking state
    const targetMouse = { x: -9999, y: -9999 };
    const smoothMouse = { x: -9999, y: -9999 };
    const prevSmoothMouse = { x: -9999, y: -9999 };
    let hasMoved = false;

    // Classic-mode tracking state
    let classicHead = 0;
    let classicLast = { x: -9999, y: -9999 };

    const onMove = (e: PointerEvent) => {
      if (isRbc) {
        targetMouse.x = e.clientX;
        targetMouse.y = e.clientY;
        if (!hasMoved) {
          smoothMouse.x = e.clientX;
          smoothMouse.y = e.clientY;
          prevSmoothMouse.x = e.clientX;
          prevSmoothMouse.y = e.clientY;
          for (let i = 0; i < TRAIL; i++) {
            trail[i].set(e.clientX, e.clientY, 0);
          }
          hasMoved = true;
        }
      } else {
        const dx = e.clientX - classicLast.x;
        const dy = e.clientY - classicLast.y;
        const dist = Math.hypot(dx, dy);
        if (dist < 24) return;
        classicHead = (classicHead + 1) % TRAIL;
        trail[classicHead]!.set(e.clientX, e.clientY, Math.min(0.55, 0.18 + dist / 260));
        classicLast = { x: e.clientX, y: e.clientY };
      }
    };

    if (!reduced) window.addEventListener("pointermove", onMove, { passive: true });
    const onScroll = () => {
      material.uniforms.uScroll!.value = window.scrollY;
      if (reduced) render(0);
    };
    window.addEventListener("scroll", onScroll, { passive: true });

    let raf = 0;
    let t = 0;
    let prev = performance.now();
    const render = (dt: number) => {
      t += dt;
      material.uniforms.uTime!.value = t;

      if (isRbc && hasMoved) {
        // Continuous exponential smoothing (viscous plasma inertia)
        const lerp = 1.0 - Math.exp(-14.0 * dt);
        smoothMouse.x += (targetMouse.x - smoothMouse.x) * lerp;
        smoothMouse.y += (targetMouse.y - smoothMouse.y) * lerp;

        const dx = smoothMouse.x - prevSmoothMouse.x;
        const dy = smoothMouse.y - prevSmoothMouse.y;
        const speed = Math.hypot(dx, dy);
        prevSmoothMouse.x = smoothMouse.x;
        prevSmoothMouse.y = smoothMouse.y;

        // Controlled natural impulse with increased gentle deflection radius
        const impulse = Math.min(0.52, speed * 0.045);
        trail[0].x = smoothMouse.x;
        trail[0].y = smoothMouse.y;
        trail[0].z = Math.max(trail[0].z * Math.pow(0.08, dt), impulse);

        // Wave propagation down the trailing hydrodynamic chain
        for (let i = 1; i < TRAIL; i++) {
          const prevNode = trail[i - 1];
          const currNode = trail[i];
          const lag = 1.0 - Math.exp(-22.0 * dt);
          currNode.x += (prevNode.x - currNode.x) * lag;
          currNode.y += (prevNode.y - currNode.y) * lag;
          currNode.z = prevNode.z * 0.82;
        }
      } else if (!isRbc) {
        for (const p of trail) p.z *= Math.pow(0.02, dt);
      }

      renderer.render(scene, camera);
    };

    const loop = (now: number) => {
      raf = 0;
      if (document.hidden) return;
      const dt = Math.min(0.05, (now - prev) / 1000);
      prev = now;
      render(dt);
      raf = requestAnimationFrame(loop);
    };

    const play = () => {
      if (reduced) return render(0);
      if (!raf && !document.hidden) {
        prev = performance.now();
        raf = requestAnimationFrame(loop);
      }
    };

    const onVis = () => !document.hidden && play();
    document.addEventListener("visibilitychange", onVis);
    play();

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("scroll", onScroll);
      document.removeEventListener("visibilitychange", onVis);
      geometry.dispose();
      material.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [variant]);

  return <div ref={host} aria-hidden className={className} />;
}
