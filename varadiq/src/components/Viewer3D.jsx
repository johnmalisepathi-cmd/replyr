import { useEffect, useRef } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { edgePoints, holeEdges } from "../lib/develop/geometry.js";

// 3D view of the part being developed: drag to rotate, scroll or pinch to zoom.

/** Lathe profile (a closed rectangle of plate thickness) for cones and shells. */
function shellGeometry(rBottom, rTop, height, t) {
  const pts = [new THREE.Vector2(rBottom - t / 2, 0), new THREE.Vector2(rBottom + t / 2, 0), new THREE.Vector2(rTop + t / 2, height), new THREE.Vector2(rTop - t / 2, height), new THREE.Vector2(rBottom - t / 2, 0)];
  const g = new THREE.LatheGeometry(pts, 96);
  g.translate(0, -height / 2, 0);
  return g;
}

/** Cross-section of a bent plate (legs joined by bend arcs), extruded along its length. */
function bentGeometry(dims, length) {
  const { flats, bends, T, R } = dims;
  const rc = R + T / 2; // centreline radius of each bend
  let x = 0;
  let y = 0;
  let dir = 0;
  const mid = [[0, 0]];
  flats.forEach((f, i) => {
    x += Math.cos(dir) * f;
    y += Math.sin(dir) * f;
    mid.push([x, y]);
    if (i >= bends.length) return;
    const sgn = bends[i].up ? 1 : -1; // +1 turns left (counter-clockwise)
    const cx = x - Math.sin(dir) * rc * sgn;
    const cy = y + Math.cos(dir) * rc * sgn;
    const a0 = dir - (sgn * Math.PI) / 2;
    const steps = 12;
    for (let k = 1; k <= steps; k++) {
      const a = a0 + (sgn * bends[i].beta * k) / steps;
      mid.push([cx + Math.cos(a) * rc, cy + Math.sin(a) * rc]);
    }
    dir += sgn * bends[i].beta;
    [x, y] = mid[mid.length - 1];
  });
  // Offset the centreline half the thickness each side to make a closed section.
  const side = (k) =>
    mid.map((p, i) => {
      const a = mid[Math.max(0, i - 1)];
      const b = mid[Math.min(mid.length - 1, i + 1)];
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const l = Math.hypot(dx, dy) || 1;
      return [p[0] - (dy / l) * k, p[1] + (dx / l) * k];
    });
  const left = side(T / 2);
  const right = side(-T / 2).reverse();
  const shape = new THREE.Shape();
  shape.moveTo(...left[0]);
  left.slice(1).forEach((p) => shape.lineTo(...p));
  right.forEach((p) => shape.lineTo(...p));
  shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, { depth: length, bevelEnabled: false });
  g.center();
  return g;
}

/** Transition / eccentric cone: the ring of generators as a triangle mesh (both faces shown). */
function transitionGeometry(dims) {
  const g = dims.gens;
  const pos = [];
  const tri = (a, b, c) => pos.push(...a, ...b, ...c);
  for (let i = 0; i < g.length; i++) {
    const h = g[(i + 1) % g.length];
    if (g[i][0] !== h[0]) tri(g[i][0], h[0], g[i][1]);
    if (g[i][1] !== h[1]) tri(h[0], h[1], g[i][1]);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  geo.center();
  return geo;
}

export function geometryFor(part, dev) {
  const t = Number(part.thickness) || 1;
  if (dev.kind === "transition") return transitionGeometry(dev.dims);
  if (dev.kind === "cone") return shellGeometry(dev.dims.r1, dev.dims.r2, dev.dims.H, t);
  if (dev.kind === "cylinder") return shellGeometry(dev.dims.D / 2, dev.dims.D / 2, dev.dims.H, t);
  if (dev.kind === "bent") return bentGeometry(dev.dims, dev.dims.width);
  // flat plate: its outline (rectangle, trapezoid or any polygon) with holes and openings, extruded by the thickness
  const ol = dev.dims.outline || [[0, 0], [dev.dims.L, 0], [dev.dims.L, dev.dims.W], [0, dev.dims.W]];
  const shape = new THREE.Shape(ol.map(([x, y]) => new THREE.Vector2(x, y)));
  (part.holes || [])
    .filter((h) => Number(h.d) > 0)
    .forEach((h) => {
      const pts = holeEdges(h, Number(h.x), Number(h.y)).flatMap((e) => edgePoints(e, 4));
      if (pts.length > 2) shape.holes.push(new THREE.Path(pts.map(([x, y]) => new THREE.Vector2(x, y))));
    });
  const g = new THREE.ExtrudeGeometry(shape, { depth: t, bevelEnabled: false });
  g.rotateX(-Math.PI / 2);
  g.center();
  return g;
}

export default function Viewer3D({ part, dev, height = 320 }) {
  const box = useRef(null);
  const state = useRef(null);

  useEffect(() => {
    const el = box.current;
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    el.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(35, 1, 1, 100000);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    scene.add(new THREE.HemisphereLight(0xffffff, 0x334155, 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, 1.4);
    sun.position.set(1, 2, 1.5);
    scene.add(sun);
    const material = new THREE.MeshStandardMaterial({ color: 0x9aa7b8, metalness: 0.55, roughness: 0.42, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(new THREE.BufferGeometry(), material);
    const edges = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0x334155 }));
    scene.add(mesh, edges);
    const resize = () => {
      const w = el.clientWidth;
      renderer.setSize(w, height);
      camera.aspect = w / height;
      camera.updateProjectionMatrix();
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(el);
    let raf;
    const loop = () => {
      controls.update();
      renderer.render(scene, camera);
      raf = requestAnimationFrame(loop);
    };
    loop();
    state.current = { mesh, edges, camera, controls };
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      controls.dispose();
      renderer.dispose();
      el.removeChild(renderer.domElement);
    };
  }, [height]);

  useEffect(() => {
    const s = state.current;
    if (!s || !dev) return;
    let g;
    try {
      g = geometryFor(part, dev);
    } catch {
      return;
    }
    s.mesh.geometry.dispose();
    s.mesh.geometry = g;
    s.edges.geometry.dispose();
    s.edges.geometry = new THREE.EdgesGeometry(g, 25);
    g.computeBoundingSphere();
    const r = g.boundingSphere.radius || 100;
    s.camera.position.set(r * 1.9, r * 1.3, r * 2.2);
    s.camera.near = r / 100;
    s.camera.far = r * 100;
    s.camera.updateProjectionMatrix();
    s.controls.target.set(0, 0, 0);
  }, [part, dev]);

  return <div ref={box} className="w-full overflow-hidden rounded-2xl bg-gradient-to-b from-slate-100 to-slate-200" style={{ height }} aria-label="3D view: drag to rotate, scroll to zoom" />;
}
