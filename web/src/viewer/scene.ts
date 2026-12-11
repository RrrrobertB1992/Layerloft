import {
  AmbientLight,
  Box3,
  DirectionalLight,
  PerspectiveCamera,
  Scene,
  Vector3,
  WebGLRenderer,
  type Object3D,
} from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

export interface ViewerScene {
  /** Goes back to the starting view. */
  reset(): void;
  /** Draws again, after something about the object changed. */
  redraw(): void;
  /** Stops listening and frees the graphics memory. */
  dispose(): void;
}

/**
 * Shows `object` in `container`, with orbit, zoom and pan. It only draws when
 * something changes, so an open viewer costs nothing while it is left alone.
 * Throws if the browser can't draw 3D.
 */
export function createViewerScene(container: HTMLElement, object: Object3D): ViewerScene {
  const renderer = new WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  container.appendChild(renderer.domElement);
  renderer.domElement.style.display = 'block';

  // Files for 3D printing are Z-up, which is how slicers read STL and OBJ too.
  const up = new Vector3(0, 0, 1);
  const camera = new PerspectiveCamera(40, 1, 0.1, 1000);
  camera.up.copy(up);

  const scene = new Scene();
  scene.add(object);
  scene.add(new AmbientLight(0xffffff, 0.9));
  const light = new DirectionalLight(0xffffff, 2.2);
  light.position.set(1, 1.5, 2);
  camera.add(light);
  scene.add(camera);

  // Center the model on the origin and place the camera to fit it.
  const box = new Box3().setFromObject(object);
  const size = box.getSize(new Vector3());
  const center = box.getCenter(new Vector3());
  object.position.sub(center);
  const radius = Math.max(size.length() / 2, 0.001);
  const distance = radius / Math.sin((camera.fov * Math.PI) / 360);
  const side = new Vector3(1, -1.3, 0.8);
  camera.position.copy(side.normalize().multiplyScalar(distance));
  camera.near = distance / 100;
  camera.far = distance * 20;
  camera.lookAt(0, 0, 0);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = false;
  controls.listenToKeyEvents(container);
  controls.saveState();

  const render = () => renderer.render(scene, camera);
  const resize = () => {
    const width = Math.max(container.clientWidth, 1);
    const height = Math.max(container.clientHeight, 1);
    renderer.setSize(width, height, false);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    render();
  };

  controls.addEventListener('change', render);
  const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(resize);
  observer?.observe(container);
  resize();

  return {
    reset() {
      controls.reset();
    },
    redraw: render,
    dispose() {
      observer?.disconnect();
      controls.dispose();
      object.traverse((child) => {
        const mesh = child as Partial<{
          geometry: { dispose(): void };
          material: { dispose(): void } | { dispose(): void }[];
        }>;
        mesh.geometry?.dispose();
        for (const material of [mesh.material ?? []].flat()) {
          material.dispose();
        }
      });
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
