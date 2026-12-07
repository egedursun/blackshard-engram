import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";

export function createBodyView(container, url, { onLoad, onError } = {}) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputEncoding = THREE.sRGBEncoding;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.domElement.style.display = "block";
  renderer.domElement.style.width = "100%";
  renderer.domElement.style.height = "100%";
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, 0.05, 50);
  scene.add(new THREE.HemisphereLight(0xe8e6ff, 0x1a1530, 0.9));
  const key = new THREE.DirectionalLight(0xffffff, 1.25);
  key.position.set(1.6, 3.2, 2.4);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.radius = 6;
  key.shadow.camera.left = -1.2;
  key.shadow.camera.right = 1.2;
  key.shadow.camera.top = 2.4;
  key.shadow.camera.bottom = -0.2;
  scene.add(key);
  const rim = new THREE.DirectionalLight(0x9f8cff, 0.55);
  rim.position.set(-2.2, 2.0, -2.6);
  scene.add(rim);

  const floor = new THREE.Mesh(new THREE.CircleGeometry(0.75, 64), new THREE.ShadowMaterial({ opacity: 0.35 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.enablePan = false;
  controls.autoRotate = true;
  controls.autoRotateSpeed = 0.9;
  controls.minPolarAngle = 0.35;
  controls.maxPolarAngle = Math.PI / 2 + 0.05;
  const stopSpin = () => {
    controls.autoRotate = false;
  };
  renderer.domElement.addEventListener("pointerdown", stopSpin);
  renderer.domElement.addEventListener("wheel", stopSpin, { passive: true });

  let disposed = false;
  let model = null;
  let frame = 0;

  function resize() {
    const width = container.clientWidth || 1;
    const height = container.clientHeight || 1;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  }

  function frameModel(object) {
    const box = new THREE.Box3().setFromObject(object);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const fit = Math.max(size.y, size.x / camera.aspect) * 1.18;
    const distance = fit / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
    controls.target.set(center.x, center.y, center.z);
    camera.position.set(center.x, center.y + size.y * 0.04, center.z + distance);
    controls.minDistance = distance * 0.45;
    controls.maxDistance = distance * 1.8;
    controls.update();
  }

  new GLTFLoader().load(
    url,
    (gltf) => {
      if (disposed) return;
      model = gltf.scene;
      model.traverse((node) => {
        if (node.isMesh) {
          node.castShadow = true;
          node.frustumCulled = false;
        }
      });
      scene.add(model);
      resize();
      frameModel(model);
      onLoad?.();
    },
    undefined,
    (err) => {
      if (!disposed) onError?.(err);
    },
  );

  function loop() {
    if (disposed) return;
    frame = requestAnimationFrame(loop);
    controls.update();
    renderer.render(scene, camera);
  }

  const observer = new ResizeObserver(() => {
    resize();
    if (model) frameModel(model);
  });
  observer.observe(container);
  resize();
  loop();

  return {
    reset() {
      if (model) frameModel(model);
      controls.autoRotate = true;
    },
    dispose() {
      disposed = true;
      cancelAnimationFrame(frame);
      observer.disconnect();
      controls.dispose();
      renderer.domElement.removeEventListener("pointerdown", stopSpin);
      renderer.domElement.removeEventListener("wheel", stopSpin);
      scene.traverse((node) => {
        if (node.isMesh) {
          node.geometry?.dispose();
          const materials = Array.isArray(node.material) ? node.material : [node.material];
          for (const material of materials) {
            material?.map?.dispose();
            material?.dispose();
          }
        }
      });
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
