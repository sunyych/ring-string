import type { ManifoldToplevel } from 'manifold-3d';

let manifoldPromise: Promise<ManifoldToplevel> | null = null;

/**
 * Lazy singleton loader for Manifold WASM that works in Vite browser builds
 * as well as Node/Vitest tests.
 */
export async function getManifold(): Promise<ManifoldToplevel> {
  if (!manifoldPromise) {
    manifoldPromise = (async () => {
      const mod = await import('manifold-3d');
      const ModuleFactory = mod.default;
      const isBrowser = typeof window !== 'undefined';

      let locateFile: (() => string) | undefined;
      if (isBrowser) {
        // Let Vite bundle/serve manifold.wasm cleanly via ?url import
        const wasmAsset = await import('manifold-3d/manifold.wasm?url');
        const wasmHref = wasmAsset.default;
        locateFile = () => wasmHref;
      }

      const instance = await ModuleFactory(locateFile ? { locateFile } : undefined);
      instance.setup();
      return instance;
    })();
  }
  return manifoldPromise;
}
