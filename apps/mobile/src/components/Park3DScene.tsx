// Scène three.js de la vue 3D (bonus #58 et #154, D013). Ce fichier est chargé à la demande par
// Park3D : il importe expo-gl, module natif absent des versions de l'app construites avant #58.
// Toute la logique de calcul (soleil, caméra, flux, teintes) est dans src/utils : ici on affiche.
import { BATTERY_LOW_PCT } from "@solar/contracts";
import { Canvas, useFrame } from "@react-three/fiber/native";
import { useEffect, useMemo, useRef, useState } from "react";
import { PanResponder, StyleSheet, View, type GestureResponderEvent } from "react-native";
import * as THREE from "three";

import type { ColorTokens } from "../theme/tokens";
import {
  CAMERA_TARGET,
  cameraLimits,
  cameraPosition,
  clampView,
  dampView,
  homeView,
  introView,
  orbit,
  zoom,
  type CameraView,
} from "../utils/park-camera";
import { batteryFill, productionRatio, sceneNodes, type EnergyFlow } from "../utils/park-flows";
import type { ParkScene, ScenePanel } from "../utils/park-layout";
import { simulatedShadow, sunState, type SunState } from "../utils/park-sun";

/** Panneau : 1,7 m × 1 m, incliné de 30° vers le sud, posé à 0,8 m du sol. */
const PANEL_TILT = Math.PI / 6;
const PANEL_HEIGHT = 0.8;
/** Glissement (px) à partir duquel un doigt devient un geste d'orbite et non un appui. */
const MOVE_SLOP = 6;
/** Durée (ms) et distance (px) maximales d'un appui, et délai maximal entre deux appuis. */
const TAP_MAX_MS = 250;
const TAP_MAX_MOVE = 10;
const DOUBLE_TAP_MS = 320;
const DOUBLE_TAP_DISTANCE = 40;
/** Particules de flux : trois flux au plus, chacun dans son InstancedMesh. */
const FLOW_SLOTS = ["panelsToBattery", "batteryToGrid", "panelsToGrid"] as const;
const PARTICLES_PER_SLOT = 20;

export interface Park3DSceneProps {
  scene: ParkScene;
  colors: ColorTokens;
  selectedId: string | null;
  /** Angle du suiveur (°) : négatif vers l'est, positif vers l'ouest (bonus #59). */
  trackerAngle: number;
  onSelect: (panelId: string) => void;
  /** Flux de la dernière mesure (bonus #154) ; absents, aucune particule. */
  flows?: EnergyFlow[];
  /** Niveau de la batterie (%) de la dernière mesure ; absent, conteneur vide. */
  batteryLevel?: number | null;
  /** Ensoleillement mesuré (W/m²) : règle l'intensité du soleil ; absent, ciel dégagé. */
  irradiance?: number;
}

interface CameraControls {
  current: CameraView;
  target: CameraView;
}

/** Date courante, rafraîchie chaque minute (position du soleil). */
function useNow(periodMs: number): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), periodMs);
    return () => clearInterval(id);
  }, [periodMs]);
  return now;
}

/** Place la caméra à chaque image : la cible suit les gestes, la vue courante la rattrape. */
function CameraRig({
  controls,
  extent,
}: {
  controls: { current: CameraControls };
  extent: number;
}) {
  useFrame(({ camera, clock }, delta) => {
    const c = controls.current;
    const limits = cameraLimits(extent);
    c.target = clampView(c.target, limits);
    // Arrivée lente à l'ouverture, puis suivi plus nerveux des gestes.
    const rate = clock.elapsedTime < 1.8 ? 2.4 : 10;
    c.current = dampView(c.current, c.target, delta, rate);
    const [x, y, z] = cameraPosition(c.current);
    camera.position.set(x, y, z);
    camera.lookAt(CAMERA_TARGET[0], CAMERA_TARGET[1], CAMERA_TARGET[2]);
  });
  return null;
}

interface PanelResources {
  poleGeometry: THREE.CylinderGeometry;
  baseGeometry: THREE.BoxGeometry;
  frameGeometry: THREE.BoxGeometry;
  cellsGeometry: THREE.BoxGeometry;
  gridGeometry: THREE.BufferGeometry;
  shadowGeometry: THREE.PlaneGeometry;
  poleMaterial: THREE.MeshStandardMaterial;
  gridMaterial: THREE.LineBasicMaterial;
  shadowMaterials: Map<string, THREE.MeshBasicMaterial>;
}

/** Lignes séparant les cellules d'un module (6 colonnes × 10 rangées), en un seul objet. */
function cellLines(width: number, depth: number, columns: number, rows: number) {
  const points: number[] = [];
  for (let i = 0; i <= columns; i++) {
    const x = -width / 2 + (width * i) / columns;
    points.push(x, 0, -depth / 2, x, 0, depth / 2);
  }
  for (let j = 0; j <= rows; j++) {
    const z = -depth / 2 + (depth * j) / rows;
    points.push(-width / 2, 0, z, width / 2, 0, z);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(points, 3));
  return geometry;
}

/** Géométries et matériaux partagés par les 20 panneaux (jamais recréés à chaque image). */
function usePanelResources(colors: ColorTokens): PanelResources {
  const geometries = useMemo(
    () => ({
      poleGeometry: new THREE.CylinderGeometry(0.05, 0.06, PANEL_HEIGHT, 8),
      baseGeometry: new THREE.BoxGeometry(0.5, 0.08, 0.5),
      frameGeometry: new THREE.BoxGeometry(1.7, 0.06, 1),
      cellsGeometry: new THREE.BoxGeometry(1.6, 0.02, 0.9),
      gridGeometry: cellLines(1.6, 0.9, 6, 10),
      shadowGeometry: new THREE.PlaneGeometry(1.7, 1),
    }),
    [],
  );
  const poleMaterial = useMemo(
    () => new THREE.MeshStandardMaterial({ color: colors.lineStrong }),
    [colors.lineStrong],
  );
  const gridMaterial = useMemo(
    () => new THREE.LineBasicMaterial({ color: colors.line }),
    [colors.line],
  );
  const shadowMaterials = useMemo(() => new Map<string, THREE.MeshBasicMaterial>(), []);
  useEffect(
    () => () => {
      Object.values(geometries).forEach((g) => g.dispose());
      shadowMaterials.forEach((m) => m.dispose());
    },
    [geometries, shadowMaterials],
  );
  useEffect(() => () => poleMaterial.dispose(), [poleMaterial]);
  useEffect(() => () => gridMaterial.dispose(), [gridMaterial]);
  return { ...geometries, poleMaterial, gridMaterial, shadowMaterials };
}

interface PanelModelProps {
  panel: ScenePanel;
  colors: ColorTokens;
  resources: PanelResources;
  selected: boolean;
  trackerRotation: number;
  shadowColor: THREE.Color;
  shadow: ReturnType<typeof simulatedShadow>;
  onSelect: (panelId: string) => void;
}

/** Un module sur son poteau : cadre, cellules, support, suiveur et ombre simulée. */
function PanelModel({
  panel,
  colors,
  resources,
  selected,
  trackerRotation,
  shadowColor,
  shadow,
  onSelect,
}: PanelModelProps) {
  const tracker = useRef<THREE.Group>(null);
  const cells = useRef<THREE.MeshStandardMaterial>(null);
  const { status } = panel;
  const noData = status === "no_data";
  const alert = status === "alert";
  // Teinte des cellules : du gris (rien) au vert (pleine production) ; alerte et sans données
  // gardent leur couleur de statut.
  const cellColor = useMemo(() => {
    if (alert) return new THREE.Color(colors.statusWarning);
    if (noData) return new THREE.Color(colors.statusNodata);
    return new THREE.Color(colors.statusNodata).lerp(
      new THREE.Color(colors.statusNormal),
      productionRatio(panel.production),
    );
  }, [
    alert,
    noData,
    panel.production,
    colors.statusWarning,
    colors.statusNodata,
    colors.statusNormal,
  ]);
  const glow = !selected && alert ? colors.statusWarning : colors.focus;
  const baseLift = selected ? 0.3 : 0;
  const shadowMaterial = useMemo(() => {
    const key = `${shadowColor.getHexString()}-${Math.round(shadow.opacity * 100)}`;
    let material = resources.shadowMaterials.get(key);
    if (!material) {
      material = new THREE.MeshBasicMaterial({
        color: shadowColor,
        transparent: true,
        opacity: shadow.opacity,
        depthWrite: false,
      });
      resources.shadowMaterials.set(key, material);
    }
    return material;
  }, [resources.shadowMaterials, shadow.opacity, shadowColor]);

  // Un panneau en alerte se soulève et pulse : un indice par le mouvement, pas seulement la couleur.
  useFrame(({ clock }) => {
    const group = tracker.current;
    if (!group) return;
    if (alert) {
      const pulse = (Math.sin(clock.elapsedTime * 4) + 1) / 2;
      group.position.y = PANEL_HEIGHT + 0.25 + pulse * 0.18 + baseLift;
      if (cells.current) cells.current.emissiveIntensity = 0.15 + pulse * 0.6;
    } else if (group.position.y !== PANEL_HEIGHT + baseLift) {
      group.position.y = PANEL_HEIGHT + baseLift;
    }
  });

  return (
    <group
      position={[panel.x, 0, panel.z]}
      onClick={(event) => {
        event.stopPropagation();
        onSelect(panel.id);
      }}
    >
      {shadow.opacity > 0 ? (
        <mesh
          geometry={resources.shadowGeometry}
          material={shadowMaterial}
          position={[shadow.dx, 0.03, shadow.dz]}
          rotation={[-Math.PI / 2, 0, shadow.rotation]}
          scale={[shadow.stretch, 1, 1]}
        />
      ) : null}
      <mesh
        geometry={resources.baseGeometry}
        material={resources.poleMaterial}
        position={[0, 0.04, 0]}
      />
      <mesh
        geometry={resources.poleGeometry}
        material={resources.poleMaterial}
        position={[0, PANEL_HEIGHT / 2, 0]}
      />
      <group
        ref={tracker}
        position={[0, PANEL_HEIGHT + baseLift, 0]}
        rotation={[PANEL_TILT, 0, trackerRotation]}
        scale={selected ? 1.12 : 1}
      >
        <mesh geometry={resources.frameGeometry}>
          <meshStandardMaterial
            color={colors.lineStrong}
            transparent={noData}
            opacity={noData ? 0.35 : 1}
          />
        </mesh>
        <mesh geometry={resources.cellsGeometry} position={[0, 0.04, 0]}>
          <meshStandardMaterial
            ref={cells}
            color={cellColor}
            emissive={glow}
            // Sans couleur écrite en dur : l'intensité est nulle hors sélection et hors alerte.
            emissiveIntensity={selected ? 0.4 : alert ? 0.15 : 0}
            transparent={noData}
            opacity={noData ? 0.35 : 1}
          />
        </mesh>
        <lineSegments
          geometry={resources.gridGeometry}
          material={resources.gridMaterial}
          position={[0, 0.052, 0]}
          visible={!noData}
        />
      </group>
    </group>
  );
}

/** Soleil : lumière directionnelle, ambiante et disque visible au-dessus de l'horizon. */
function Sun({ sun, colors, extent }: { sun: SunState; colors: ColorTokens; extent: number }) {
  const distance = extent * 3 + 20;
  const [dx, dy, dz] = sun.direction;
  return (
    <>
      <ambientLight intensity={sun.ambient} />
      <directionalLight
        position={[dx * 30, Math.max(dy, 0.05) * 30, dz * 30]}
        intensity={sun.intensity}
      />
      {sun.elevation > 0.02 ? (
        <mesh position={[dx * distance, dy * distance, dz * distance]}>
          <sphereGeometry args={[extent * 0.12 + 1, 12, 12]} />
          <meshBasicMaterial color={colors.sun} toneMapped={false} />
        </mesh>
      ) : null}
    </>
  );
}

/** Conteneur de batterie : coque translucide, repères à 25, 50 et 75 % et remplissage au niveau. */
function BatteryContainer({
  position,
  level,
  colors,
}: {
  position: [number, number, number];
  level: number | null;
  colors: ColorTokens;
}) {
  const WIDTH = 2.6;
  const HEIGHT = 1.9;
  const DEPTH = 1.4;
  const inner = HEIGHT - 0.1;
  const fill = level === null ? 0 : batteryFill(level);
  const low = level !== null && level < BATTERY_LOW_PCT;
  const shell = useMemo(() => new THREE.BoxGeometry(WIDTH, HEIGHT, DEPTH), []);
  const edges = useMemo(() => new THREE.EdgesGeometry(shell), [shell]);
  const marks = useMemo(() => {
    const points: number[] = [];
    for (const share of [0.25, 0.5, 0.75]) {
      const y = 0.05 + inner * share;
      points.push(-WIDTH * 0.45, y, DEPTH / 2 + 0.02, WIDTH * 0.45, y, DEPTH / 2 + 0.02);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(points, 3));
    return geometry;
  }, [inner]);
  useEffect(
    () => () => {
      shell.dispose();
      edges.dispose();
      marks.dispose();
    },
    [shell, edges, marks],
  );
  return (
    <group position={position}>
      <mesh geometry={shell} position={[0, HEIGHT / 2, 0]}>
        <meshStandardMaterial color={colors.surfaceRaised} transparent opacity={0.3} />
      </mesh>
      <lineSegments geometry={edges} position={[0, HEIGHT / 2, 0]}>
        <lineBasicMaterial color={colors.lineStrong} />
      </lineSegments>
      <lineSegments geometry={marks}>
        <lineBasicMaterial color={colors.lineStrong} />
      </lineSegments>
      {fill > 0.005 ? (
        <mesh position={[0, 0.05 + (inner * fill) / 2, 0]} scale={[1, fill, 1]}>
          <boxGeometry args={[WIDTH * 0.86, inner, DEPTH * 0.7]} />
          <meshStandardMaterial color={low ? colors.statusWarning : colors.primary} />
        </mesh>
      ) : null}
    </group>
  );
}

/** Poste de raccordement au réseau : transformateur et pylône. */
function GridStation({
  position,
  colors,
}: {
  position: [number, number, number];
  colors: ColorTokens;
}) {
  return (
    <group position={position}>
      <mesh position={[0, 0.6, 0]}>
        <boxGeometry args={[2, 1.2, 1.4]} />
        <meshStandardMaterial color={colors.grid} />
      </mesh>
      <mesh position={[0, 1.3, 0]}>
        <boxGeometry args={[2.2, 0.16, 1.6]} />
        <meshStandardMaterial color={colors.lineStrong} />
      </mesh>
      <mesh position={[0.6, 2.2, 0]}>
        <boxGeometry args={[0.14, 3.4, 0.14]} />
        <meshStandardMaterial color={colors.lineStrong} />
      </mesh>
      <mesh position={[0.6, 3.6, 0]}>
        <boxGeometry args={[1.6, 0.1, 0.1]} />
        <meshStandardMaterial color={colors.lineStrong} />
      </mesh>
    </group>
  );
}

/** Particules de flux : un InstancedMesh par flux, animé sans état React. */
function FlowParticles({
  flows,
  extent,
  colors,
}: {
  flows: EnergyFlow[];
  extent: number;
  colors: ColorTokens;
}) {
  const flowsRef = useRef(flows);
  flowsRef.current = flows;
  const meshes = useRef<Record<string, THREE.InstancedMesh | null>>({});
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const nodes = useMemo(() => sceneNodes(extent), [extent]);
  useFrame(({ clock }) => {
    const point = (name: "panels" | "battery" | "grid"): [number, number, number] => {
      if (name === "panels") return nodes.panels;
      const base = name === "battery" ? nodes.battery : nodes.grid;
      return [base[0], base[1] + 2.4, base[2]];
    };
    for (const slot of FLOW_SLOTS) {
      const mesh = meshes.current[slot];
      if (!mesh) continue;
      const flow = flowsRef.current.find((f) => f.id === slot);
      if (!flow) {
        mesh.count = 0;
        continue;
      }
      const from = point(flow.from);
      const to = point(flow.to);
      const count = Math.min(flow.particles, PARTICLES_PER_SLOT);
      mesh.count = count;
      for (let i = 0; i < count; i++) {
        const t = (i / count + clock.elapsedTime * flow.speed) % 1;
        dummy.position.set(
          from[0] + (to[0] - from[0]) * t,
          from[1] + (to[1] - from[1]) * t + Math.sin(Math.PI * t) * 1.2,
          from[2] + (to[2] - from[2]) * t,
        );
        // Les particules grossissent en sortant et rétrécissent à l'arrivée : le sens se lit.
        dummy.scale.setScalar(0.6 + 0.8 * Math.sin(Math.PI * t));
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
    }
  });
  return (
    <>
      {FLOW_SLOTS.map((slot) => (
        <instancedMesh
          key={slot}
          ref={(mesh: THREE.InstancedMesh | null) => {
            if (mesh) mesh.count = 0;
            meshes.current[slot] = mesh;
          }}
          args={[undefined, undefined, PARTICLES_PER_SLOT]}
          frustumCulled={false}
        >
          <sphereGeometry args={[0.16, 6, 6]} />
          <meshBasicMaterial color={slot === "batteryToGrid" ? colors.primary : colors.sun} />
        </instancedMesh>
      ))}
    </>
  );
}

const touchPoint = (event: GestureResponderEvent) => event.nativeEvent.touches;

export default function Park3DScene({
  scene,
  colors,
  selectedId,
  trackerAngle,
  onSelect,
  flows = [],
  batteryLevel = null,
  irradiance,
}: Park3DSceneProps) {
  const { extent } = scene;
  // Le suiveur tourne autour de l'axe nord-sud (z) : un angle vers l'ouest (+x) penche la face vers +x.
  const trackerRotation = (-trackerAngle * Math.PI) / 180;
  const now = useNow(60_000);
  const sun = useMemo(() => sunState(now, irradiance), [now, irradiance]);
  const shadow = useMemo(() => simulatedShadow(sun), [sun]);
  const shadowColor = useMemo(
    () => new THREE.Color(colors.mapGround).multiplyScalar(0.4),
    [colors.mapGround],
  );
  const resources = usePanelResources(colors);
  const nodes = useMemo(() => sceneNodes(extent), [extent]);
  const groundSize = extent * 2 + 24;

  const controls = useRef<CameraControls>({
    current: introView(extent),
    target: homeView(extent),
  });
  const extentRef = useRef(extent);
  extentRef.current = extent;

  const gestures = useMemo(() => {
    // Dernier état des doigts : nombre, position (un doigt) ou écartement (deux doigts).
    const last = { count: 0, x: 0, y: 0, pinch: 0 };
    const follow = (event: GestureResponderEvent) => {
      const touches = touchPoint(event);
      const c = controls.current;
      const limits = cameraLimits(extentRef.current);
      if (touches.length >= 2) {
        const a = touches[0]!;
        const b = touches[1]!;
        const pinch = Math.hypot(a.pageX - b.pageX, a.pageY - b.pageY);
        if (last.count === 2 && last.pinch > 0 && pinch > 0) {
          c.target = zoom(c.target, pinch / last.pinch, limits);
        }
        last.count = 2;
        last.pinch = pinch;
      } else if (touches.length === 1) {
        const t = touches[0]!;
        if (last.count === 1)
          c.target = orbit(c.target, t.pageX - last.x, t.pageY - last.y, limits);
        last.count = 1;
        last.x = t.pageX;
        last.y = t.pageY;
      }
    };
    const responder = PanResponder.create({
      // Un appui court n'est jamais pris : il revient à r3f (sélection d'un panneau).
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponderCapture: (event, g) =>
        touchPoint(event).length >= 2 || Math.hypot(g.dx, g.dy) > MOVE_SLOP,
      onPanResponderGrant: (event) => {
        last.count = 0;
        follow(event);
      },
      onPanResponderMove: follow,
      onPanResponderTerminationRequest: () => false,
    });
    return responder.panHandlers;
  }, []);

  // Double appui : retour à la vue de départ. Suivi par les événements tactiles, qui remontent
  // sans prendre la main sur le geste.
  const taps = useRef({ startAt: 0, x: 0, y: 0, multi: false, lastAt: 0, lastX: 0, lastY: 0 });
  const onTouchStart = (event: GestureResponderEvent) => {
    const t = taps.current;
    const touches = event.nativeEvent.touches;
    if (touches.length > 1) t.multi = true;
    else {
      t.multi = false;
      t.startAt = Date.now();
      t.x = touches[0]!.pageX;
      t.y = touches[0]!.pageY;
    }
  };
  const onTouchEnd = (event: GestureResponderEvent) => {
    const t = taps.current;
    if (event.nativeEvent.touches.length > 0) return;
    const end = event.nativeEvent.changedTouches[0];
    const at = Date.now();
    const isTap =
      !t.multi &&
      end !== undefined &&
      at - t.startAt < TAP_MAX_MS &&
      Math.hypot(end.pageX - t.x, end.pageY - t.y) < TAP_MAX_MOVE;
    if (!isTap) {
      t.lastAt = 0;
      return;
    }
    if (
      at - t.lastAt < DOUBLE_TAP_MS &&
      Math.hypot(t.x - t.lastX, t.y - t.lastY) < DOUBLE_TAP_DISTANCE
    ) {
      controls.current.target = homeView(extentRef.current);
      t.lastAt = 0;
    } else {
      t.lastAt = at;
      t.lastX = t.x;
      t.lastY = t.y;
    }
  };

  return (
    <View style={styles.fill} {...gestures} onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
      <Canvas camera={{ position: cameraPosition(controls.current.current), fov: 45 }}>
        <CameraRig controls={controls} extent={extent} />
        <Sun sun={sun} colors={colors} extent={extent} />
        <mesh rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[groundSize, groundSize]} />
          <meshStandardMaterial color={colors.mapGround} />
        </mesh>
        {scene.panels.map((panel) => (
          <PanelModel
            key={panel.id}
            panel={panel}
            colors={colors}
            resources={resources}
            selected={panel.id === selectedId}
            trackerRotation={trackerRotation}
            shadowColor={shadowColor}
            shadow={shadow}
            onSelect={onSelect}
          />
        ))}
        <BatteryContainer position={nodes.battery} level={batteryLevel} colors={colors} />
        <GridStation position={nodes.grid} colors={colors} />
        <FlowParticles flows={flows} extent={extent} colors={colors} />
      </Canvas>
    </View>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
