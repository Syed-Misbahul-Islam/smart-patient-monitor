import { Suspense, useEffect, useMemo, useRef } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Environment, Lightformer, useGLTF } from "@react-three/drei";
import * as THREE from "three";
import { cycle, HERO_BPM, updateCycle } from "./cardiacCycle";

/**
 * Anatomical human heart built from BodyParts3D meshes (CT-derived, CC BY-SA 2.1 JP, © DBCLS),
 * grouped by tissue and coloured like a fresh specimen. Each group deforms with its own phase of the
 * cardiac cycle: atria contract first, then the ventricles, while the great arteries distend.
 */

const MODEL_URL = "/models/heart.glb";

type Group =
  | "ventricles"
  | "atria"
  | "auricles"
  | "aorta"
  | "pulmonary_trunk"
  | "coronary_arteries"
  | "coronary_veins";

const LOOK: Record<Group, { color: string; roughness: number; clearcoat: number; sheen?: string; drive: "v" | "a" | "art" }> = {
  // Myocardium: deep, slightly brownish red with a wet epicardial sheen.
  ventricles: { color: "#7a2420", roughness: 0.5, clearcoat: 0.4, sheen: "#e8857a", drive: "v" },
  // Atria are thinner-walled and look darker, more purple.
  atria: { color: "#5c1c26", roughness: 0.5, clearcoat: 0.4, sheen: "#c66b77", drive: "a" },
  auricles: { color: "#8a302d", roughness: 0.48, clearcoat: 0.45, sheen: "#f09a8c", drive: "a" },
  // Great arteries: pale, fibrous, pinkish cream.
  aorta: { color: "#d9b3a4", roughness: 0.55, clearcoat: 0.3, drive: "art" },
  pulmonary_trunk: { color: "#cfa59b", roughness: 0.55, clearcoat: 0.3, drive: "art" },
  // Surface vessels follow the ventricles they run over.
  coronary_arteries: { color: "#b8232b", roughness: 0.35, clearcoat: 0.7, drive: "v" },
  coronary_veins: { color: "#3f2a52", roughness: 0.38, clearcoat: 0.65, drive: "v" },
};

const AMPLITUDE = { v: 0.07, a: 0.06, art: -0.045 } as const;

const NOISE_GLSL = `
float h3(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float vnoise(vec3 x) {
  vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h3(i), h3(i + vec3(1,0,0)), f.x), mix(h3(i + vec3(0,1,0)), h3(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(h3(i + vec3(0,0,1)), h3(i + vec3(1,0,1)), f.x), mix(h3(i + vec3(0,1,1)), h3(i + vec3(1,1,1)), f.x), f.y), f.z);
}
`;

function useHeartMaterials(scene: THREE.Group) {
  return useMemo(() => {
    const uniforms: { mat: THREE.MeshPhysicalMaterial; u: { value: number }; drive: "v" | "a" | "art" }[] = [];
    // One contraction centre for the ventricular mass, one for the atria, one for the arterial roots.
    const centres: Record<"v" | "a" | "art", THREE.Vector3> = {
      v: new THREE.Vector3(),
      a: new THREE.Vector3(),
      art: new THREE.Vector3(),
    };
    const boxes: Record<"v" | "a" | "art", THREE.Box3> = { v: new THREE.Box3(), a: new THREE.Box3(), art: new THREE.Box3() };
    scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const look = LOOK[m.name as Group];
      if (!look) return;
      m.geometry.computeBoundingBox();
      boxes[look.drive].union(m.geometry.boundingBox!);
    });
    (Object.keys(centres) as ("v" | "a" | "art")[]).forEach((k) => boxes[k].getCenter(centres[k]));

    scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const look = LOOK[m.name as Group];
      if (!look) return;
      // Normals are dropped at build time; smooth them here across welded segments.
      m.geometry.computeVertexNormals();
      const mat = new THREE.MeshPhysicalMaterial({
        color: look.color,
        roughness: look.roughness,
        clearcoat: look.clearcoat,
        clearcoatRoughness: 0.28,
        sheen: look.sheen ? 0.45 : 0,
        sheenColor: new THREE.Color(look.sheen ?? "#000000"),
        sheenRoughness: 0.6,
      });
      const u = { value: 0 };
      const centre = centres[look.drive];
      mat.onBeforeCompile = (shader) => {
        shader.uniforms.uContract = u;
        shader.uniforms.uCentre = { value: centre };
        shader.vertexShader = shader.vertexShader
          .replace("#include <common>", "#include <common>\nuniform float uContract;\nuniform vec3 uCentre;\nvarying vec3 vObj;")
          .replace(
            "#include <begin_vertex>",
            // Contract towards the chamber centre, a little more along the apex-base axis than sideways.
            "vec3 transformed = position;\nvec3 d = position - uCentre;\ntransformed -= d * uContract * vec3(1.0, 1.15, 1.0);\nvObj = position;",
          );
        // Tissue mottling: low-frequency colour variation and patchy gloss so it reads as tissue, not plastic.
        shader.fragmentShader = shader.fragmentShader
          .replace("#include <common>", "#include <common>\nvarying vec3 vObj;\n" + NOISE_GLSL)
          .replace(
            "#include <color_fragment>",
            "#include <color_fragment>\nfloat n1 = vnoise(vObj * 6.0);\nfloat n2 = vnoise(vObj * 19.0 + 3.1);\ndiffuseColor.rgb *= 0.82 + 0.26 * n1 + 0.08 * (n2 - 0.5);\ndiffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.92, 0.82, 0.95), smoothstep(0.55, 0.9, n2) * 0.5);",
          )
          .replace(
            "#include <roughnessmap_fragment>",
            "#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor + (vnoise(vObj * 11.0) - 0.5) * 0.35, 0.18, 0.9);",
          );
      };
      m.material = mat;
      m.castShadow = true;
      uniforms.push({ mat, u, drive: look.drive });
    });
    return uniforms;
  }, [scene]);
}

function HeartModel({ reduced, onBeat }: { reduced: boolean; onBeat?: (b: number) => void }) {
  const { scene } = useGLTF(MODEL_URL, false, true);
  const model = useMemo(() => scene.clone(true), [scene]);
  const mats = useHeartMaterials(model);
  const group = useRef<THREE.Group>(null);
  const pointer = useRef({ x: 0, y: 0 });
  const t0 = useRef(performance.now());

  useEffect(() => {
    const on = (e: PointerEvent) => {
      pointer.current.x = (e.clientX / window.innerWidth) * 2 - 1;
      pointer.current.y = (e.clientY / window.innerHeight) * 2 - 1;
    };
    window.addEventListener("pointermove", on, { passive: true });
    return () => window.removeEventListener("pointermove", on);
  }, []);

  useFrame((_, dt) => {
    const t = (performance.now() - t0.current) / 1000;
    const c = reduced ? { ventricles: 0.15, atria: 0, arteries: 0.1 } : updateCycle(t, HERO_BPM);
    for (const m of mats) {
      const k = m.drive === "v" ? c.ventricles : m.drive === "a" ? c.atria : c.arteries;
      m.u.value = k * AMPLITUDE[m.drive];
    }
    onBeat?.(c.ventricles);
    const g = group.current;
    if (g && !reduced) {
      // Anterior view (model is in anatomical orientation): slow sway, gentle response to the cursor.
      const targetY = Math.sin(t * 0.22) * 0.3 + pointer.current.x * 0.3;
      const targetX = 0.05 + pointer.current.y * 0.1;
      g.rotation.y += (targetY - g.rotation.y) * Math.min(1, dt * 2.5);
      g.rotation.x += (targetX - g.rotation.x) * Math.min(1, dt * 2.5);
      // Tiny thrust on ejection.
      g.position.y = Math.sin(t * 0.7) * 0.03 + c.ventricles * 0.012;
    }
  });

  return (
    <group ref={group} rotation={[0.05, 0, 0]}>
      <primitive object={model} />
    </group>
  );
}

function FrameGate({ active, reduced }: { active: boolean; reduced: boolean }) {
  const { setFrameloop, invalidate } = useThree();
  useEffect(() => {
    if (reduced) {
      setFrameloop("demand");
      invalidate();
    } else setFrameloop(active ? "always" : "never");
  }, [active, reduced, setFrameloop, invalidate]);
  return null;
}

export function AnatomicalHeartCanvas({
  active,
  reduced,
  onBeat,
  onReady,
}: {
  active: boolean;
  reduced: boolean;
  onBeat?: (b: number) => void;
  onReady?: () => void;
}) {
  return (
    <Canvas
      dpr={[1, 2]}
      camera={{ position: [0, 0, 4.4], fov: 32 }}
      gl={{ antialias: true, alpha: true, powerPreference: "high-performance" }}
      onCreated={({ gl }) => {
        gl.toneMapping = THREE.ACESFilmicToneMapping;
        gl.toneMappingExposure = 1.05;
        onReady?.();
      }}
      className="!absolute inset-0"
    >
      <FrameGate active={active} reduced={reduced} />
      <ambientLight intensity={0.25} />
      {/* Warm key from upper left, cool teal rim from behind-right to tie into the site palette. */}
      <directionalLight position={[-3, 4, 3]} intensity={2.4} color="#fff1e6" />
      <directionalLight position={[3.5, 1, -3]} intensity={2.2} color="#4ff0d2" />
      <pointLight position={[0, -2.5, 2.5]} intensity={6} color="#ff8a7a" distance={8} />
      <Environment resolution={256} frames={1}>
        <Lightformer intensity={2.4} position={[0, 4, 2]} scale={[8, 2, 1]} rotation-x={Math.PI / 2} />
        <Lightformer intensity={1.2} position={[-5, 1, 1]} scale={[3, 6, 1]} rotation-y={Math.PI / 2} color="#ffe0d6" />
        <Lightformer intensity={1.4} position={[5, 0.5, -1]} scale={[3, 6, 1]} rotation-y={-Math.PI / 2} color="#bff8ee" />
      </Environment>
      <Suspense fallback={null}>
        <HeartModel reduced={reduced} onBeat={onBeat} />
      </Suspense>
    </Canvas>
  );
}

useGLTF.preload(MODEL_URL, false, true);

export { cycle };
