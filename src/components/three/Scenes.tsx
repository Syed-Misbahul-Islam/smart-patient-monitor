import { useEffect, useMemo, useRef } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { ContactShadows, Environment, Lightformer, RoundedBox } from "@react-three/drei";
import * as THREE from "three";

interface SceneProps {
  active: boolean;
  reduced: boolean;
  bpm?: number;
  tone?: "dark" | "light";
}

/* ------------------------------------------------------------------ */
/* Shared                                                              */
/* ------------------------------------------------------------------ */

function Studio({ intensity = 1 }: { intensity?: number }) {
  // Lightformers only: no HDR download, consistent soft studio reflections across scenes.
  return (
    <Environment resolution={256} frames={1}>
      <Lightformer intensity={2.2 * intensity} position={[0, 4, 2]} scale={[8, 2, 1]} rotation-x={Math.PI / 2} />
      <Lightformer intensity={1.4 * intensity} position={[-5, 1, 1]} scale={[3, 6, 1]} rotation-y={Math.PI / 2} />
      <Lightformer intensity={1.1 * intensity} position={[5, 0.5, -1]} scale={[3, 6, 1]} rotation-y={-Math.PI / 2} color="#cfe9ff" />
      <Lightformer intensity={0.6 * intensity} position={[0, -3, 3]} scale={[8, 2, 1]} color="#bff3ec" />
    </Environment>
  );
}

/** Keeps the canvas idle when off-screen, renders a single still frame under reduced motion. */
function FrameGate({ active, reduced }: { active: boolean; reduced: boolean }) {
  const { invalidate, setFrameloop } = useThree();
  useEffect(() => {
    if (reduced) {
      setFrameloop("demand");
      invalidate();
    } else setFrameloop(active ? "always" : "never");
  }, [active, reduced, setFrameloop, invalidate]);
  return null;
}

/** Heartbeat envelope: a lub-dub pulse in [0,1]. */
function beat(t: number, bpm: number) {
  const ph = (t * bpm) / 60;
  const f = ph - Math.floor(ph);
  const lub = Math.exp(-Math.pow((f - 0.05) / 0.035, 2));
  const dub = 0.55 * Math.exp(-Math.pow((f - 0.26) / 0.04, 2));
  return lub + dub;
}

/* ------------------------------------------------------------------ */
/* Upper body with sensor markers                                      */
/* ------------------------------------------------------------------ */

function Body({ reduced, bpm }: { reduced: boolean; bpm: number }) {
  const group = useRef<THREE.Group>(null);
  const chest = useRef<THREE.Mesh>(null);
  const ring = useRef<THREE.Mesh>(null);
  const wristLed = useRef<THREE.MeshStandardMaterial>(null);
  const torso = useMemo(() => {
    const prof: [number, number][] = [
      [0.001, -0.95], [0.4, -0.93], [0.47, -0.75], [0.44, -0.35], [0.42, -0.1], [0.48, 0.25],
      [0.56, 0.55], [0.6, 0.75], [0.52, 0.9], [0.3, 1.0], [0.14, 1.04], [0.001, 1.05],
    ];
    const g = new THREE.LatheGeometry(prof.map(([x, y]) => new THREE.Vector2(x, y)), 64);
    g.computeVertexNormals();
    return g;
  }, []);
  const skin = useMemo(
    () => new THREE.MeshPhysicalMaterial({ color: "#dfe6ef", roughness: 0.75, clearcoat: 0.15, sheen: 0.5, sheenColor: new THREE.Color("#ffffff") }),
    [],
  );

  useFrame((state) => {
    const t = state.clock.elapsedTime;
    const b = beat(t, bpm);
    if (group.current && !reduced) group.current.rotation.y = -0.35 + Math.sin(t * 0.22) * 0.22;
    if (chest.current) chest.current.scale.setScalar(1 + 0.25 * b);
    if (ring.current) {
      const f = ((t * bpm) / 60) % 1;
      ring.current.scale.setScalar(1 + f * 2.2);
      (ring.current.material as THREE.MeshBasicMaterial).opacity = (1 - f) * 0.55;
    }
    if (wristLed.current) wristLed.current.emissiveIntensity = 0.8 + 2 * b;
  });

  return (
    <group ref={group} rotation-y={-0.35}>
      {/* head + neck */}
      <mesh position={[0, 1.62, 0]} scale={[0.86, 1, 0.92]} material={skin}>
        <sphereGeometry args={[0.3, 48, 48]} />
      </mesh>
      <mesh position={[0, 1.22, 0]} material={skin}>
        <cylinderGeometry args={[0.12, 0.15, 0.3, 32]} />
      </mesh>
      {/* torso: lathe profile, flattened front-to-back */}
      <mesh geometry={torso} position={[0, 0.1, 0]} scale={[1, 1, 0.56]} material={skin} />
      {/* shoulders and arms */}
      {[-1, 1].map((s) => (
        <group key={s}>
          <mesh position={[0.6 * s, 0.86, 0]} scale={[1, 0.9, 0.9]} material={skin}>
            <sphereGeometry args={[0.2, 32, 32]} />
          </mesh>
          <mesh position={[0.74 * s, 0.38, 0]} rotation-z={0.1 * s} material={skin}>
            <capsuleGeometry args={[0.13, 0.7, 8, 32]} />
          </mesh>
          <mesh position={[0.84 * s, -0.36, 0.1]} rotation={[-0.3, 0, 0.05 * s]} material={skin}>
            <capsuleGeometry args={[0.11, 0.66, 8, 32]} />
          </mesh>
          <mesh position={[0.88 * s, -0.86, 0.26]} scale={[0.8, 1.2, 0.5]} material={skin}>
            <sphereGeometry args={[0.11, 24, 24]} />
          </mesh>
        </group>
      ))}
      {/* wristband on left wrist */}
      <mesh position={[-0.865, -0.66, 0.21]} rotation={[Math.PI / 2 - 0.3, 0, 0.05]}>
        <torusGeometry args={[0.13, 0.04, 16, 48]} />
        <meshStandardMaterial color="#16a6a1" roughness={0.4} />
      </mesh>
      <mesh position={[-0.865, -0.6, 0.36]}>
        <sphereGeometry args={[0.035, 16, 16]} />
        <meshStandardMaterial ref={wristLed} color="#16a6a1" emissive="#4ff0d2" emissiveIntensity={1} toneMapped={false} />
      </mesh>
      {/* chest marker (heart rate) */}
      <mesh ref={chest} position={[-0.16, 0.6, 0.34]}>
        <sphereGeometry args={[0.055, 24, 24]} />
        <meshStandardMaterial color="#d94b55" emissive="#ff5d6c" emissiveIntensity={1.4} toneMapped={false} />
      </mesh>
      <mesh ref={ring} position={[-0.16, 0.6, 0.35]}>
        <ringGeometry args={[0.07, 0.085, 48]} />
        <meshBasicMaterial color="#d94b55" transparent opacity={0.5} side={THREE.DoubleSide} depthWrite={false} />
      </mesh>
    </group>
  );
}

export function BodyScene({ active, reduced, bpm = 72 }: SceneProps) {
  return (
    <Canvas dpr={[1, 2]} camera={{ position: [0, 0.5, 6.4], fov: 34 }} gl={{ antialias: true, alpha: true }} className="!absolute inset-0">
      <FrameGate active={active} reduced={reduced} />
      <ambientLight intensity={0.5} />
      <directionalLight position={[2, 4, 5]} intensity={1.3} />
      <Studio intensity={0.8} />
      <group position={[0, 0.05, 0]} scale={0.95}>
        <Body reduced={reduced} bpm={bpm} />
      </group>
      <ContactShadows position={[0, -1.0, 0]} opacity={0.3} scale={5} blur={2.8} far={2} frames={reduced ? 1 : Infinity} />
    </Canvas>
  );
}

/* ------------------------------------------------------------------ */
/* Sensor module (PCB stack)                                           */
/* ------------------------------------------------------------------ */

function Module({ reduced }: { reduced: boolean }) {
  const group = useRef<THREE.Group>(null);
  const led = useRef<THREE.MeshStandardMaterial>(null);
  const tx = useRef<THREE.MeshStandardMaterial>(null);
  const traces = useMemo(() => {
    const out: { p: [number, number, number]; s: [number, number, number] }[] = [];
    for (let i = 0; i < 9; i++) {
      const z = -0.38 + i * 0.09;
      out.push({ p: [-0.15 + (i % 3) * 0.05, 0.046, z], s: [0.9 - (i % 4) * 0.12, 0.004, 0.012] });
    }
    return out;
  }, []);

  useFrame((state) => {
    const t = state.clock.elapsedTime;
    if (group.current && !reduced) {
      group.current.rotation.y = t * 0.18;
      group.current.position.y = Math.sin(t * 0.7) * 0.03;
    }
    if (led.current) led.current.emissiveIntensity = 0.6 + 2.2 * beat(t, 70);
    if (tx.current) tx.current.emissiveIntensity = (Math.sin(t * 9) > 0.6 ? 2.4 : 0.2);
  });

  return (
    <group ref={group} rotation={[0.42, 0.6, 0]}>
      {/* board */}
      <RoundedBox args={[1.8, 0.08, 1.1]} radius={0.04} smoothness={4}>
        <meshPhysicalMaterial color="#172b4d" roughness={0.45} clearcoat={0.6} />
      </RoundedBox>
      {traces.map((tr, i) => (
        <mesh key={i} position={tr.p}>
          <boxGeometry args={tr.s} />
          <meshStandardMaterial color="#c9a85a" metalness={1} roughness={0.35} />
        </mesh>
      ))}
      {/* ESP32 module with shield can */}
      <group position={[0.42, 0.1, -0.05]}>
        <RoundedBox args={[0.72, 0.06, 0.6]} radius={0.02}>
          <meshStandardMaterial color="#20324f" roughness={0.6} />
        </RoundedBox>
        <RoundedBox args={[0.5, 0.08, 0.46]} radius={0.015} position={[-0.06, 0.06, 0]}>
          <meshStandardMaterial color="#d6dde6" metalness={1} roughness={0.25} />
        </RoundedBox>
        <mesh position={[0.29, 0.04, 0]}>
          <boxGeometry args={[0.1, 0.01, 0.5]} />
          <meshStandardMaterial ref={tx} color="#3977d5" emissive="#6fb1ff" emissiveIntensity={0.3} toneMapped={false} />
        </mesh>
      </group>
      {/* STM32 MCU */}
      <mesh position={[-0.38, 0.075, 0.12]}>
        <boxGeometry args={[0.34, 0.05, 0.34]} />
        <meshStandardMaterial color="#111a2a" roughness={0.4} />
      </mesh>
      {Array.from({ length: 8 }).map((_, i) => (
        <mesh key={i} position={[-0.38 - 0.14 + i * 0.04, 0.052, 0.12 + 0.19]}>
          <boxGeometry args={[0.012, 0.01, 0.05]} />
          <meshStandardMaterial color="#c9d3df" metalness={1} roughness={0.3} />
        </mesh>
      ))}
      {/* optical sensor */}
      <group position={[-0.62, 0.07, -0.3]}>
        <RoundedBox args={[0.22, 0.04, 0.22]} radius={0.02}>
          <meshStandardMaterial color="#0b1413" roughness={0.3} />
        </RoundedBox>
        <mesh position={[0, 0.025, 0]}>
          <cylinderGeometry args={[0.05, 0.05, 0.01, 24]} />
          <meshStandardMaterial ref={led} color="#d94b55" emissive="#ff5d6c" emissiveIntensity={1} toneMapped={false} />
        </mesh>
      </group>
      {/* connector */}
      <RoundedBox args={[0.18, 0.08, 0.26]} radius={0.02} position={[-0.92, 0.07, 0.2]}>
        <meshStandardMaterial color="#c9d3df" metalness={1} roughness={0.25} />
      </RoundedBox>
    </group>
  );
}

export function ModuleScene({ active, reduced }: SceneProps) {
  return (
    <Canvas dpr={[1, 2]} camera={{ position: [0, 1.4, 3.4], fov: 34 }} gl={{ antialias: true, alpha: true }} className="!absolute inset-0">
      <FrameGate active={active} reduced={reduced} />
      <ambientLight intensity={0.45} />
      <directionalLight position={[2, 5, 3]} intensity={1.4} />
      <Studio />
      <Module reduced={reduced} />
      <ContactShadows position={[0, -0.6, 0]} opacity={0.35} scale={4} blur={2.4} far={1.6} frames={reduced ? 1 : Infinity} />
    </Canvas>
  );
}
