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
  CAMERA_FOV_DEG,
  homeAzimuth,
  cameraLimits,
  cameraPosition,
  clampView,
  dampView,
  homeFocus,
  homeView,
  type Vec3,
  introView,
  orbit,
  zoom,
  type CameraView,
} from "../utils/park-camera";
import {
  batteryFill,
  flowEndpoints,
  MAX_PARTICLES_PER_FLOW,
  productionRatio,
  sceneNodes,
  type EnergyFlow,
  type EnergyNode,
} from "../utils/park-flows";
import type { ParkScene, ScenePanel } from "../utils/park-layout";
import {
  simulatedShadow,
  skyDiscDirection,
  skyMix,
  sunState,
  type SunState,
} from "../utils/park-sun";
import { TABLE_AXIS_HEIGHT, TABLE_DEPTH, TABLE_WIDTH } from "../utils/park-tracker";

/** Panneau : table de deux modules sur un suiveur mono-axe nord-sud, sans autre inclinaison. */
/** Hauteur de l'axe du suiveur : table à plat le long de l'axe nord-sud, seule la rotation compte. */
const PANEL_HEIGHT = TABLE_AXIS_HEIGHT;
/** Glissement (px) à partir duquel un doigt devient un geste d'orbite et non un appui. */
const MOVE_SLOP = 6;
/** Durée (ms) et distance (px) maximales d'un appui, et délai maximal entre deux appuis. */
const TAP_MAX_MS = 250;
const TAP_MAX_MOVE = 10;
const DOUBLE_TAP_MS = 320;
const DOUBLE_TAP_DISTANCE = 40;
/** Particules de flux : trois flux au plus, chacun dans son InstancedMesh. */
const PARTICLES_PER_SLOT = MAX_PARTICLES_PER_FLOW;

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
  /** Élément d'énergie sélectionné (batterie ou poste réseau), ou `null`. */
  selectedNode?: EnergyNode | null;
  onSelectNode?: (node: EnergyNode) => void;
  /** Ensoleillement mesuré (W/m²) : règle l'intensité du soleil ; absent, ciel dégagé. */
  irradiance?: number;
}

interface CameraControls {
  current: CameraView;
  target: CameraView;
  /** Point visé, et celui vers lequel il glisse (vue de départ recentrée sur la scène). */
  focus: Vec3;
  focusTarget: Vec3;
}

/** Retour à la vue de départ (vue et point visé). */
function goHome(c: CameraControls, extent: number, trackerAngle: number) {
  c.target = homeView(extent, trackerAngle);
  c.focusTarget = homeFocus(extent, trackerAngle);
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
    const k = 1 - Math.exp(-rate * Math.max(delta, 0));
    c.focus = [
      c.focus[0] + (c.focusTarget[0] - c.focus[0]) * k,
      c.focus[1] + (c.focusTarget[1] - c.focus[1]) * k,
      c.focus[2] + (c.focusTarget[2] - c.focus[2]) * k,
    ];
    const [x, y, z] = cameraPosition(c.current, c.focus);
    camera.position.set(x, y, z);
    camera.lookAt(c.focus[0], c.focus[1], c.focus[2]);
  });
  return null;
}

interface PanelResources {
  poleGeometry: THREE.CylinderGeometry;
  tubeGeometry: THREE.CylinderGeometry;
  frameGeometry: THREE.BoxGeometry;
  cellsGeometry: THREE.BoxGeometry;
  gridGeometry: THREE.BufferGeometry;
  shadowGeometry: THREE.PlaneGeometry;
  poleMaterial: THREE.MeshStandardMaterial;
  gridMaterial: THREE.LineBasicMaterial;
  shadowMaterials: Map<string, THREE.MeshBasicMaterial>;
}

/** Lignes séparant les cellules d'un module (deux modules, 10 colonnes × 6 rangées), en un seul objet. */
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
      poleGeometry: new THREE.CylinderGeometry(0.08, 0.11, PANEL_HEIGHT, 8),
      frameGeometry: new THREE.BoxGeometry(TABLE_WIDTH, 0.08, TABLE_DEPTH),
      cellsGeometry: new THREE.BoxGeometry(TABLE_WIDTH - 0.3, 0.03, TABLE_DEPTH - 0.2),
      tubeGeometry: new THREE.CylinderGeometry(0.1, 0.1, TABLE_DEPTH + 1.1, 8),
      gridGeometry: cellLines(TABLE_WIDTH - 0.3, TABLE_DEPTH - 0.2, 10, 6),
      shadowGeometry: new THREE.PlaneGeometry(TABLE_WIDTH, TABLE_DEPTH),
    }),
    [],
  );
  const poleMaterial = useMemo(
    () => new THREE.MeshStandardMaterial({ color: colors.lineStrong }),
    [colors.lineStrong],
  );
  const gridMaterial = useMemo(
    () => new THREE.LineBasicMaterial({ color: colors.solarFrame }),
    [colors.solarFrame],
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
  // Cellules bleu nuit ; la production les fait briller (émission). Alerte et sans données
  // gardent leur couleur de statut.
  const cellColor = alert ? colors.statusWarning : noData ? colors.statusNodata : colors.solarCell;
  const glow = !selected && alert ? colors.statusWarning : colors.grid;
  const ratio = productionRatio(panel.production);
  const glowIntensity = selected ? 0.5 : alert ? 0.15 : 0.1 + 0.4 * ratio;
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
      group.position.y = PANEL_HEIGHT + 0.4 + pulse * 0.25 + baseLift;
      if (cells.current) cells.current.emissiveIntensity = 0.2 + pulse * 0.7;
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
      {/* Deux poteaux (au nord et au sud) portent le tube de torsion horizontal. */}
      {[-1, 1].map((side) => (
        <mesh
          key={side}
          geometry={resources.poleGeometry}
          material={resources.poleMaterial}
          position={[0, PANEL_HEIGHT / 2, (side * (TABLE_DEPTH + 0.7)) / 2]}
        />
      ))}
      <mesh
        geometry={resources.tubeGeometry}
        material={resources.poleMaterial}
        position={[0, PANEL_HEIGHT, 0]}
        rotation={[Math.PI / 2, 0, 0]}
      />
      <group
        ref={tracker}
        position={[0, PANEL_HEIGHT + baseLift, 0]}
        rotation={[0, 0, trackerRotation]}
        scale={selected ? 1.08 : 1}
      >
        <mesh geometry={resources.frameGeometry}>
          <meshStandardMaterial
            color={colors.solarFrame}
            transparent={noData}
            opacity={noData ? 0.35 : 1}
          />
        </mesh>
        <mesh geometry={resources.cellsGeometry} position={[0, 0.045, 0]}>
          <meshStandardMaterial
            ref={cells}
            color={cellColor}
            emissive={selected ? colors.focus : glow}
            emissiveIntensity={glowIntensity}
            metalness={0.55}
            roughness={0.25}
            transparent={noData}
            opacity={noData ? 0.35 : 1}
          />
        </mesh>
        <lineSegments
          geometry={resources.gridGeometry}
          material={resources.gridMaterial}
          position={[0, 0.065, 0]}
          visible={!noData}
        />
      </group>
    </group>
  );
}

/** Somme pondérée de couleurs. */
function blend(entries: [THREE.Color, number][]): THREE.Color {
  const out = new THREE.Color(0, 0, 0);
  for (const [color, weight] of entries) out.add(color.clone().multiplyScalar(weight));
  return out;
}

/** Couleurs du ciel (zénith et horizon) selon l'heure : jetons du thème mélangés. */
function skyColors(sun: SunState, colors: ColorTokens) {
  const mix = skyMix(sun);
  const day = new THREE.Color(colors.skyDay);
  const horizon = new THREE.Color(colors.skyHorizon);
  const dusk = new THREE.Color(colors.skyDusk);
  const night = new THREE.Color(colors.skyNight);
  return {
    top: blend([
      [day, mix.day],
      [day.clone().lerp(night, 0.55), mix.dusk],
      [night, mix.night],
    ]),
    horizon: blend([
      [horizon, mix.day],
      [dusk, mix.dusk],
      [night.clone().lerp(horizon, 0.12), mix.night],
    ]),
  };
}

const SKY_RADIUS = 800;

/** Grande sphère inversée au dégradé simple par couleurs de sommets (horizon vers zénith). */
function SkyDome({ top, horizon }: { top: THREE.Color; horizon: THREE.Color }) {
  const geometry = useMemo(() => {
    const sphere = new THREE.SphereGeometry(SKY_RADIUS, 16, 12);
    const position = sphere.getAttribute("position");
    const values: number[] = [];
    const color = new THREE.Color();
    for (let i = 0; i < position.count; i++) {
      const height = Math.max(position.getY(i) / SKY_RADIUS, 0);
      color.copy(horizon).lerp(top, Math.pow(height, 0.6));
      values.push(color.r, color.g, color.b);
    }
    sphere.setAttribute("color", new THREE.Float32BufferAttribute(values, 3));
    return sphere;
  }, [top, horizon]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return (
    <mesh geometry={geometry} renderOrder={-10}>
      <meshBasicMaterial vertexColors side={THREE.BackSide} depthWrite={false} fog={false} />
    </mesh>
  );
}

/** Éclairage (base toujours lisible), ciel et disque solaire. */
function SkyAndSun({
  sun,
  now,
  colors,
  trackerAngle,
}: {
  sun: SunState;
  now: Date;
  colors: ColorTokens;
  trackerAngle: number;
}) {
  const sky = useMemo(() => skyColors(sun, colors), [sun, colors]);
  const hemisphereSky = useMemo(
    () => sky.top.clone().lerp(new THREE.Color(colors.skyHorizon), 0.6),
    [sky, colors.skyHorizon],
  );
  const grass = useMemo(() => new THREE.Color(colors.grass), [colors.grass]);
  const [dx, dy, dz] = sun.direction;
  const disc = skyDiscDirection(now, homeAzimuth(trackerAngle) + Math.PI);
  const distance = SKY_RADIUS * 0.85;
  return (
    <>
      <SkyDome top={sky.top} horizon={sky.horizon} />
      <ambientLight intensity={sun.ambient} />
      <hemisphereLight args={[hemisphereSky, grass, sun.hemisphere]} />
      <directionalLight
        position={[dx * 30, Math.max(dy, 0.05) * 30, dz * 30]}
        intensity={sun.intensity}
      />
      {disc ? (
        <group position={[disc[0] * distance, disc[1] * distance, disc[2] * distance]}>
          <mesh>
            <sphereGeometry args={[distance * 0.05, 16, 16]} />
            <meshBasicMaterial color={colors.sun} toneMapped={false} fog={false} />
          </mesh>
          <mesh>
            <sphereGeometry args={[distance * 0.075, 16, 16]} />
            <meshBasicMaterial
              color={colors.sun}
              transparent
              opacity={0.16}
              blending={THREE.AdditiveBlending}
              depthWrite={false}
              toneMapped={false}
              fog={false}
            />
          </mesh>
        </group>
      ) : null}
    </>
  );
}

/** Anneau de sélection posé au sol autour d'un élément. */
function SelectionRing({ radius, colors }: { radius: number; colors: ColorTokens }) {
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.06, 0]}>
      <ringGeometry args={[radius, radius + 0.35, 40]} />
      <meshBasicMaterial color={colors.focus} side={THREE.DoubleSide} />
    </mesh>
  );
}

/** Conteneur de batterie : coque translucide, graduations et remplissage au niveau. */
function BatteryContainer({
  position,
  level,
  selected,
  onSelect,
  colors,
}: {
  position: [number, number, number];
  level: number | null;
  selected: boolean;
  onSelect: () => void;
  colors: ColorTokens;
}) {
  const WIDTH = 4.2;
  const HEIGHT = 2.8;
  const DEPTH = 2.2;
  const inner = HEIGHT - 0.2;
  const fill = level === null ? 0 : batteryFill(level);
  const low = level !== null && level < BATTERY_LOW_PCT;
  const shell = useMemo(() => new THREE.BoxGeometry(WIDTH, HEIGHT, DEPTH), []);
  const edges = useMemo(() => new THREE.EdgesGeometry(shell), [shell]);
  const marks = useMemo(() => {
    const points: number[] = [];
    for (const share of [0.25, 0.5, 0.75]) {
      const y = 0.1 + inner * share;
      points.push(-WIDTH * 0.45, y, DEPTH / 2 + 0.03, WIDTH * 0.45, y, DEPTH / 2 + 0.03);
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
    <group
      position={position}
      scale={selected ? 1.04 : 1}
      onClick={(event) => {
        event.stopPropagation();
        onSelect();
      }}
    >
      {selected ? <SelectionRing radius={3.4} colors={colors} /> : null}
      <mesh geometry={shell} position={[0, HEIGHT / 2, 0]}>
        <meshStandardMaterial color={colors.surfaceRaised} transparent opacity={0.4} />
      </mesh>
      <lineSegments geometry={edges} position={[0, HEIGHT / 2, 0]}>
        <lineBasicMaterial color={colors.lineStrong} />
      </lineSegments>
      <lineSegments geometry={marks}>
        <lineBasicMaterial color={colors.lineStrong} />
      </lineSegments>
      {/* Couvercle et bornes : on reconnaît une batterie. */}
      <mesh position={[0, HEIGHT + 0.08, 0]}>
        <boxGeometry args={[WIDTH + 0.1, 0.16, DEPTH + 0.1]} />
        <meshStandardMaterial color={colors.lineStrong} />
      </mesh>
      {[-1, 1].map((side) => (
        <mesh key={side} position={[side * 1.2, HEIGHT + 0.3, 0]}>
          <cylinderGeometry args={[0.22, 0.22, 0.3, 12]} />
          <meshStandardMaterial color={colors.sun} />
        </mesh>
      ))}
      {fill > 0.005 ? (
        <mesh position={[0, 0.1 + (inner * fill) / 2, 0]} scale={[1, fill, 1]}>
          <boxGeometry args={[WIDTH * 0.86, inner, DEPTH * 0.7]} />
          <meshStandardMaterial
            color={low ? colors.statusWarning : colors.primary}
            emissive={low ? colors.statusWarning : colors.primary}
            emissiveIntensity={0.35}
          />
        </mesh>
      ) : null}
    </group>
  );
}

/** Poste de raccordement au réseau : transformateur, pylône et isolateurs. */
function GridStation({
  position,
  selected,
  onSelect,
  colors,
}: {
  position: [number, number, number];
  selected: boolean;
  onSelect: () => void;
  colors: ColorTokens;
}) {
  return (
    <group
      position={position}
      scale={selected ? 1.04 : 1}
      onClick={(event) => {
        event.stopPropagation();
        onSelect();
      }}
    >
      {selected ? <SelectionRing radius={3.4} colors={colors} /> : null}
      <mesh position={[0, 1, 0]}>
        <boxGeometry args={[3.2, 2, 2.2]} />
        <meshStandardMaterial color={colors.grid} />
      </mesh>
      <mesh position={[0, 2.1, 0]}>
        <boxGeometry args={[3.5, 0.2, 2.5]} />
        <meshStandardMaterial color={colors.lineStrong} />
      </mesh>
      {/* Pylône : mât, traverse et trois isolateurs. */}
      <mesh position={[0.9, 4.1, 0]}>
        <boxGeometry args={[0.22, 4, 0.22]} />
        <meshStandardMaterial color={colors.lineStrong} />
      </mesh>
      <mesh position={[0.9, 6, 0]}>
        <boxGeometry args={[0.2, 0.2, 3]} />
        <meshStandardMaterial color={colors.lineStrong} />
      </mesh>
      {[-1.2, 0, 1.2].map((z) => (
        <mesh key={z} position={[0.9, 5.6, z]}>
          <cylinderGeometry args={[0.18, 0.18, 0.7, 10]} />
          <meshStandardMaterial color={colors.solarFrame} />
        </mesh>
      ))}
    </group>
  );
}

/** Câble au sol d'un flux (épaisseur proportionnelle à la puissance) et particules qui y avancent. */
function FlowLine({
  flow,
  extent,
  colors,
}: {
  flow: EnergyFlow;
  extent: number;
  colors: ColorTokens;
}) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const curve = useMemo(() => {
    const [from, to] = flowEndpoints(flow.id, extent);
    const middle = new THREE.Vector3((from[0] + to[0]) / 2, 0.7, (from[2] + to[2]) / 2);
    return new THREE.CatmullRomCurve3([
      new THREE.Vector3(...from),
      middle,
      new THREE.Vector3(...to),
    ]);
  }, [flow.id, extent]);
  // Géométrie du câble reconstruite seulement quand la proportion change d'un cran.
  const step = Math.round(flow.share * 5);
  const cable = useMemo(
    () => new THREE.TubeGeometry(curve, 32, 0.1 + step * 0.06, 6),
    [curve, step],
  );
  useEffect(() => () => cable.dispose(), [cable]);
  // Couleur par destination : batterie ou réseau.
  const color = flow.to === "battery" ? colors.primary : colors.grid;
  const point = useMemo(() => new THREE.Vector3(), []);
  useFrame(({ clock }) => {
    const instanced = mesh.current;
    if (!instanced) return;
    const count = Math.min(flow.particles, PARTICLES_PER_SLOT);
    instanced.count = count;
    for (let i = 0; i < count; i++) {
      const t = (i / count + clock.elapsedTime * flow.speed) % 1;
      curve.getPoint(t, point);
      dummy.position.copy(point);
      dummy.position.y += 0.35;
      // Grossit au départ, s'efface à l'arrivée : le sens se lit sans le mouvement.
      dummy.scale.setScalar(0.6 + 0.6 * Math.sin(Math.PI * t));
      dummy.updateMatrix();
      instanced.setMatrixAt(i, dummy.matrix);
    }
    instanced.instanceMatrix.needsUpdate = true;
  });
  return (
    <>
      <mesh geometry={cable}>
        <meshStandardMaterial color={color} transparent opacity={0.55} />
      </mesh>
      <instancedMesh
        ref={mesh}
        args={[undefined, undefined, PARTICLES_PER_SLOT]}
        frustumCulled={false}
      >
        <sphereGeometry args={[0.38, 8, 8]} />
        <meshBasicMaterial color={color} toneMapped={false} />
      </instancedMesh>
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
  selectedNode = null,
  onSelectNode,
}: Park3DSceneProps) {
  const { extent } = scene;
  // Le suiveur tourne autour de l'axe nord-sud (z) : un angle vers l'ouest (+x) penche la face vers +x.
  const trackerRotation = (-trackerAngle * Math.PI) / 180;
  const now = useNow(60_000);
  const sun = useMemo(() => sunState(now, irradiance), [now, irradiance]);
  const shadow = useMemo(() => simulatedShadow(sun), [sun]);
  const shadowColor = useMemo(
    () => new THREE.Color(colors.grass).multiplyScalar(0.35),
    [colors.grass],
  );
  const resources = usePanelResources(colors);
  const nodes = useMemo(() => sceneNodes(extent), [extent]);
  const groundSize = 1200;

  const controls = useRef<CameraControls>({
    current: introView(extent, trackerAngle),
    target: homeView(extent, trackerAngle),
    focus: homeFocus(extent, trackerAngle),
    focusTarget: homeFocus(extent, trackerAngle),
  });
  const extentRef = useRef(extent);
  extentRef.current = extent;
  const trackerRef = useRef(trackerAngle);
  trackerRef.current = trackerAngle;
  // Tant que personne n'a touché la caméra, la vue de départ suit l'angle du suiveur (qui arrive
  // après le premier affichage) et l'étendue du parc.
  const touched = useRef(false);
  useEffect(() => {
    if (!touched.current) goHome(controls.current, extent, trackerAngle);
  }, [extent, trackerAngle]);

  const gestures = useMemo(() => {
    // Dernier état des doigts : nombre, position (un doigt) ou écartement (deux doigts).
    const last = { count: 0, x: 0, y: 0, pinch: 0 };
    const follow = (event: GestureResponderEvent) => {
      touched.current = true;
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
      goHome(controls.current, extentRef.current, trackerRef.current);
      t.lastAt = 0;
    } else {
      t.lastAt = at;
      t.lastX = t.x;
      t.lastY = t.y;
    }
  };

  return (
    <View style={styles.fill} {...gestures} onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
      <Canvas
        camera={{
          position: cameraPosition(controls.current.current, controls.current.focus),
          fov: CAMERA_FOV_DEG,
          far: 2000,
        }}
      >
        <CameraRig controls={controls} extent={extent} />
        <SkyAndSun sun={sun} now={now} colors={colors} trackerAngle={trackerAngle} />
        <mesh rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[groundSize, groundSize]} />
          <meshStandardMaterial color={colors.grass} />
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
        <BatteryContainer
          position={nodes.battery}
          level={batteryLevel}
          selected={selectedNode === "battery"}
          onSelect={() => onSelectNode?.("battery")}
          colors={colors}
        />
        <GridStation
          position={nodes.grid}
          selected={selectedNode === "grid"}
          onSelect={() => onSelectNode?.("grid")}
          colors={colors}
        />
        {flows.map((flow) => (
          <FlowLine key={flow.id} flow={flow} extent={extent} colors={colors} />
        ))}
      </Canvas>
    </View>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
