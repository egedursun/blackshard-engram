import * as THREE from "three";
import { describe, expect, it } from "vitest";

import { ISO } from "../../src/scene/camera";
import { eyesHidden } from "../../src/scene/face";

function stage(extra: THREE.Object3D) {
  const scene = new THREE.Scene();
  const head = new THREE.Object3D();
  head.lookAt(ISO);
  const eye = new THREE.Object3D();
  eye.name = "body.eye";
  head.add(eye);
  scene.add(head, extra);
  extra.position.copy(ISO).multiplyScalar(2);
  scene.updateMatrixWorld(true);
  return { scene, head, eye };
}

describe("the face gate looks through screen labels, not through walls", () => {
  it("a robot's title sprite between the eyes and the camera neither throws nor hides the face", () => {
    const title = new THREE.Sprite(new THREE.SpriteMaterial());
    title.name = "fx.title.Kaynak robotu";
    const { scene, head, eye } = stage(title);
    expect(() => eyesHidden(head, [eye], [scene])).not.toThrow();
    expect(eyesHidden(head, [eye], [scene])).toBe(false);
  });

  it("a solid mesh in the same place still hides the eyes", () => {
    const wall = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
    const { scene, head, eye } = stage(wall);
    expect(eyesHidden(head, [eye], [scene])).toBe(true);
  });
});
