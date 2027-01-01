import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { createR6Noob } from '../../game/noobRig';
import type { AvatarConfig } from '../../rubix/types';

interface AvatarViewer3DProps {
  avatar: AvatarConfig;
  className?: string;
}

/**
 * Interactive 3D R6 avatar viewer (drag to spin 360°, scroll to zoom)
 * with studio lighting, subtle circular pedestal, and graceful 2D fallback.
 */
export function AvatarViewer3D({ avatar, className = '' }: AvatarViewer3DProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [webglFailed, setWebglFailed] = useState(false);

  const avatarKey = [
    avatar.headShape,
    avatar.faceId,
    avatar.hatId,
    avatar.colors.head,
    avatar.colors.torso,
    avatar.colors.leftArm,
    avatar.colors.rightArm,
    avatar.colors.leftLeg,
    avatar.colors.rightLeg,
  ].join('|');

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: false,
        powerPreference: 'default',
      });
    } catch {
      setWebglFailed(true);
      return;
    }

    const width = container.clientWidth || 320;
    const height = container.clientHeight || 360;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.setSize(width, height);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.cursor = 'grab';
    renderer.domElement.style.touchAction = 'none';

    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#eaeef2');

    const camera = new THREE.PerspectiveCamera(38, width / height, 0.2, 60);

    const hemi = new THREE.HemisphereLight('#ffffff', '#8c949e', 1.25);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight('#fff8eb', 1.25);
    keyLight.position.set(5, 8, 6);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight('#b7d6f5', 0.65);
    rimLight.position.set(-5, 4, -5);
    scene.add(rimLight);

    // Subtle studio floor disc
    const baseGeo = new THREE.CylinderGeometry(2.6, 2.75, 0.22, 32);
    const baseMat = new THREE.MeshLambertMaterial({ color: '#d6dce2' });
    const pedestal = new THREE.Mesh(baseGeo, baseMat);
    pedestal.position.y = -0.11;
    scene.add(pedestal);

    const rig = createR6Noob(avatar);
    // Rig faces -Z by default, so rotate PI to face camera (+Z)
    rig.root.rotation.y = Math.PI;
    scene.add(rig.root);

    let yaw = 0.28;
    let pitch = 0.16;
    let distance = 11.2;
    let dragging = false;
    let lastX = 0;
    let lastY = 0;
    let dirty = true;
    let disposed = false;

    const target = new THREE.Vector3(0, 2.75, 0);

    const updateCam = () => {
      const cosP = Math.cos(pitch);
      camera.position.set(
        target.x + Math.sin(yaw) * cosP * distance,
        target.y + Math.sin(pitch) * distance,
        target.z + Math.cos(yaw) * cosP * distance,
      );
      camera.lookAt(target);
      dirty = true;
    };
    updateCam();

    const dom = renderer.domElement;

    const onPointerDown = (e: PointerEvent) => {
      dragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
      dom.style.cursor = 'grabbing';
      dom.setPointerCapture?.(e.pointerId);
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!dragging) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      yaw -= dx * 0.012;
      pitch = THREE.MathUtils.clamp(pitch + dy * 0.009, -0.35, 0.9);
      updateCam();
    };
    const onPointerUp = (e: PointerEvent) => {
      if (!dragging) return;
      dragging = false;
      dom.style.cursor = 'grab';
      dom.releasePointerCapture?.(e.pointerId);
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      distance = THREE.MathUtils.clamp(distance + e.deltaY * 0.008, 7.2, 16);
      updateCam();
    };
    const onContextLost = (e: Event) => {
      e.preventDefault();
      setWebglFailed(true);
    };

    const resizeObs = new ResizeObserver(() => {
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (w <= 0 || h <= 0) return;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      dirty = true;
    });
    resizeObs.observe(container);

    dom.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    dom.addEventListener('wheel', onWheel, { passive: false });
    dom.addEventListener('webglcontextlost', onContextLost);

    let rafId = 0;
    const renderLoop = () => {
      if (disposed) return;
      if (dirty) {
        renderer.render(scene, camera);
        dirty = false;
      }
      rafId = requestAnimationFrame(renderLoop);
    };
    rafId = requestAnimationFrame(renderLoop);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      resizeObs.disconnect();
      dom.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
      dom.removeEventListener('wheel', onWheel);
      dom.removeEventListener('webglcontextlost', onContextLost);
      rig.dispose();
      baseGeo.dispose();
      baseMat.dispose();
      renderer.dispose();
    };
  }, [avatarKey]);

  if (webglFailed) {
    return (
      <div
        className={`flex items-center justify-center bg-[#eaeef2] text-xs font-medium text-[#5c636b] ${className}`}
      >
        3D preview unavailable
      </div>
    );
  }

  return (
    <div className={`relative overflow-hidden bg-[#eaeef2] ${className}`}>
      <div ref={containerRef} className="w-full h-full" />
      <span className="pointer-events-none absolute bottom-2 right-2.5 text-[11px] font-medium text-[#5c636b]">
        Drag to rotate
      </span>
    </div>
  );
}
