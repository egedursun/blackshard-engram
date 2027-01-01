import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { loadLateItems, pieces, placements } from "../src/items/catalog";
import { bodyPoints } from "../src/scene/occlusion";
import { buildBatches } from "../src/scene/instancer";
import { mergeSafe, setGeometry } from "../src/scene/geometry";
import { RenderGuard, quarantine } from "../src/scene/render-guard";
import { loadStation } from "../src/station";
import { station } from "../src/station/layout";
import { EXEMPT, posixRelative } from "./posix-path";

// three.js culls every visible mesh by its bounds before it draws (Frustum.intersectsObject). One mesh with no geometry,
// or bounds that cannot be computed, throws there and stops the frame loop for good: #632 left the beach's stock mesh
// with a null geometry after its first rest rebuild, and the installed app drew two frames and then nothing.
function cullAll(scene: THREE.Object3D, camera: THREE.OrthographicCamera): string[] {
  scene.updateMatrixWorld(true);
  camera.updateMatrixWorld();
  camera.updateProjectionMatrix();
  const frustum = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  const problems: string[] = [];
  scene.traverseVisible((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const name = `${mesh.name || mesh.type} (${mesh.parent?.name ?? ""})`;
    if (!mesh.geometry) return void problems.push(`${name}: no geometry`);
    try {
      frustum.intersectsObject(mesh);
    } catch (e) {
      return void problems.push(`${name}: culling threw ${String(e)}`);
    }
    const bounded = mesh as THREE.Mesh & { boundingSphere?: THREE.Sphere | null };
    const sphere = bounded.boundingSphere !== undefined ? bounded.boundingSphere : mesh.geometry.boundingSphere;
    if (mesh.geometry.attributes.position?.count && (!sphere || !Number.isFinite(sphere.radius))) problems.push(`${name}: bounds ${sphere ? sphere.radius : "null"}`);
  });
  return problems;
}

function camera(box: readonly number[]): THREE.OrthographicCamera {
  const cx = (box[0] + box[2]) / 2;
  const cz = (box[1] + box[3]) / 2;
  const half = Math.max(box[2] - box[0], box[3] - box[1]);
  const c = new THREE.OrthographicCamera(-half, half, half, -half, 0.1, 600);
  c.position.set(cx + 80, 90, cz + 80);
  c.lookAt(cx, 0, cz);
  return c;
}

describe("every drawn mesh survives three.js's own culling", () => {
  it("culls the built station, its venues, their stock, the house's batches and both kinds of ghost without an error or a null bound", async () => {
    await loadLateItems();
    const scene = new THREE.Scene();
    const layer = loadStation();
    scene.add(layer.group);
    const items = buildBatches(pieces(placements()));
    items.extend(layer.pieces);
    scene.add(items.group);
    const [x0, z0, x1, z1] = station.hull;
    // A few frames of the station's own life: stock settles, doors, venue robots; the engram walks across it.
    for (let i = 0; i < 12; i++) {
      const x = x0 + ((x1 - x0) * (i + 0.5)) / 12;
      const z = (z0 + z1) / 2;
      layer.update(i * 0.5, 0.5, [{ x, y: z }]);
      layer.walls.update(bodyPoints(x, z), { x, z }, i * 0.5);
    }
    for (const owner of items.owners().slice(0, 40)) scene.add(items.ghost(owner));
    expect(cullAll(scene, camera(station.hull))).toEqual([]);
    // The render guard's own check finds nothing to set aside: any render_error here would be a bug, not a safety net.
    expect(quarantine(scene)).toEqual([]);
  });

  it("never leaves a mesh without geometry or bounds when its geometry is replaced or merged", () => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
    setGeometry(mesh, null);
    expect(mesh.geometry).toBeInstanceOf(THREE.BufferGeometry);
    const stamped = new THREE.BoxGeometry().toNonIndexed();
    stamped.setAttribute("pieceId", new THREE.BufferAttribute(new Float32Array(stamped.attributes.position.count), 1));
    const instanced = new THREE.BoxGeometry();
    instanced.setAttribute("pieceId", new THREE.InstancedBufferAttribute(new Float32Array(3), 1));
    const merged = mergeSafe([stamped, instanced, new THREE.SphereGeometry(0.5)]);
    expect(merged.attributes.position.count).toBeGreaterThan(0);
    expect(merged.attributes.pieceId).toBeUndefined();
    expect(merged.boundingSphere?.radius).toBeGreaterThan(0);
    const inst = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 2);
    inst.computeBoundingSphere();
    setGeometry(inst, new THREE.SphereGeometry(3));
    expect(inst.boundingSphere).toBeNull();
    expect(mergeSafe([]).attributes.position).toBeUndefined();
  });

  it("replaces a drawn mesh's geometry only through scene/geometry.ts", () => {
    const root = join(__dirname, "..", "src");
    const files: string[] = [];
    const walk = (d: string) => {
      for (const f of readdirSync(d)) {
        const p = join(d, f);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.tsx?$/.test(f)) files.push(p);
      }
    };
    walk(root);
    const raw = files
      .filter((f) => posixRelative(join(root, ".."), f) !== EXEMPT.geometry)
      .flatMap((f) => readFileSync(f, "utf8").split("\n").map((l, i) => [`${posixRelative(root, f)}:${i + 1}`, l] as const))
      .filter(([, l]) => /\.geometry\s*=[^=]/.test(l) && !/^\s*\/\//.test(l))
      .map(([at]) => at);
    expect(raw).toEqual([]);
  });
});

describe("one bad object never stops the frame loop", () => {
  it("reports an error once per message, sets the mesh three.js cannot cull aside when it repeats, and the rest still culls", () => {
    const scene = new THREE.Scene();
    const good = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
    const bad = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
    bad.name = "plaj.stock.rest";
    (bad as unknown as { geometry: null }).geometry = null;
    scene.add(good, bad);
    const sent: { message: string; mesh: string; quarantined: number }[] = [];
    const logged: string[] = [];
    let counted = 0;
    const guard = new RenderGuard(() => scene, (r) => sent.push(r), (l) => logged.push(l), () => counted++);
    const cam = camera([-5, -5, 5, 5]);
    const frame = () => {
      try {
        cullAll(scene, cam);
        new THREE.Frustum().intersectsObject(bad.layers.test(cam.layers) ? bad : good);
      } catch (e) {
        guard.failed(e);
      }
    };
    frame();
    frame();
    frame();
    expect(counted).toBe(2);
    expect(logged).toHaveLength(2);
    expect(sent[0].message).toMatch(/boundingSphere|null/);
    expect(sent[1].mesh).toBe("plaj.stock.rest");
    expect(bad.layers.test(cam.layers)).toBe(false);
    expect(good.layers.test(cam.layers)).toBe(true);
    expect(cullAll(scene, cam).filter((p) => !p.startsWith("plaj.stock.rest"))).toEqual([]);
  });

  it("asks for the next frame after a frame that throws, and reports the error", async () => {
    const { FrameLoop } = await import("../src/scene/loop");
    const asked: (() => void)[] = [];
    const errors: unknown[] = [];
    let n = 0;
    const loop = new FrameLoop(
      (f) => asked.push(f),
      () => {
        n++;
        if (n === 2) throw new Error("boom");
        loop.next();
      },
      () => {},
      undefined,
      undefined,
      (e) => errors.push(e),
    );
    loop.next();
    for (let i = 0; i < 5; i++) asked.shift()!();
    expect(n).toBe(5);
    expect(errors).toHaveLength(1);
    expect(asked).toHaveLength(1);
  });

  it("is wired into the live frame loop and frame_stats", () => {
    const main = readFileSync(join(__dirname, "..", "src", "main.ts"), "utf8");
    expect(main).toMatch(/\(error\) => renderGuard\.failed\(error\)/);
    expect(main).toMatch(/new RenderGuard\(\(\) => stage\.scene, postRenderError\(\), undefined, \(\) => frameStats\.errors\+\+\)/);
  });
});
