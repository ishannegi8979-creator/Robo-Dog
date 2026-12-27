import React, { useEffect, useState } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';

interface CustomCadModelProps {
  url: string;
  format: 'glb' | 'gltf' | 'obj' | 'stl';
  scale: number;
  onError?: (msg: string) => void;
}

/**
 * Loads user-supplied CAD exports (.glb/.gltf/.obj/.stl) cleanly in-browser,
 * normalizes bounding box height onto the studio floor (y = 0), and disposes memory.
 */
export const CustomCadModel: React.FC<CustomCadModelProps> = ({ url, format, scale, onError }) => {
  const [object, setObject] = useState<THREE.Object3D | null>(null);

  useEffect(() => {
    let cancelled = false;
    let loadedRoot: THREE.Object3D | null = null;

    const normalize = (root: THREE.Object3D) => {
      const box = new THREE.Box3().setFromObject(root);
      const size = new THREE.Vector3();
      const center = new THREE.Vector3();
      box.getSize(size);
      box.getCenter(center);

      const maxDim = Math.max(size.x, size.y, size.z, 0.001);
      const fitScale = 2.4 / maxDim;
      root.scale.setScalar(fitScale);
      root.position.set(-center.x * fitScale, -box.min.y * fitScale, -center.z * fitScale);

      root.traverse((child) => {
        if ((child as THREE.Mesh).isMesh) {
          const m = child as THREE.Mesh;
          m.castShadow = true;
          m.receiveShadow = true;
        }
      });
    };

    if (format === 'glb' || format === 'gltf') {
      const loader = new GLTFLoader();
      loader.load(
        url,
        (gltf) => {
          if (cancelled) return;
          loadedRoot = gltf.scene;
          normalize(loadedRoot);
          setObject(loadedRoot);
        },
        undefined,
        (err) => onError?.(`Failed to load ${format.toUpperCase()}: ${(err as Error)?.message ?? 'invalid file'}`),
      );
    } else if (format === 'obj') {
      const loader = new OBJLoader();
      loader.load(
        url,
        (obj) => {
          if (cancelled) return;
          obj.traverse((child) => {
            if ((child as THREE.Mesh).isMesh) {
              (child as THREE.Mesh).material = new THREE.MeshStandardMaterial({
                color: '#d9c5a2',
                roughness: 0.45,
                metalness: 0.2,
              });
            }
          });
          loadedRoot = obj;
          normalize(loadedRoot);
          setObject(loadedRoot);
        },
        undefined,
        (err) => onError?.(`Failed to load OBJ: ${(err as Error)?.message ?? 'invalid file'}`),
      );
    } else if (format === 'stl') {
      const loader = new STLLoader();
      loader.load(
        url,
        (geometry) => {
          if (cancelled) return;
          geometry.computeVertexNormals();
          const mesh = new THREE.Mesh(
            geometry,
            new THREE.MeshStandardMaterial({
              color: '#e0cda9',
              roughness: 0.48,
              metalness: 0.12,
            }),
          );
          const group = new THREE.Group();
          group.add(mesh);
          loadedRoot = group;
          normalize(loadedRoot);
          setObject(loadedRoot);
        },
        undefined,
        (err) => onError?.(`Failed to load STL: ${(err as Error)?.message ?? 'invalid file'}`),
      );
    }

    return () => {
      cancelled = true;
      if (loadedRoot) {
        loadedRoot.traverse((child) => {
          if ((child as THREE.Mesh).isMesh) {
            const mesh = child as THREE.Mesh;
            mesh.geometry?.dispose();
            const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
            mats.forEach((m) => m?.dispose?.());
          }
        });
      }
    };
  }, [url, format, onError]);

  if (!object) return null;
  return (
    <group scale={scale}>
      <primitive object={object} />
    </group>
  );
};
