/* Copies MapLibre's worker into public/, before every build and dev start (npm's prebuild and predev). The bundler can't find the worker
   from inside maplibre-gl, so components/bus-map.tsx points MapLibre at this copy. public/maplibre is left out of git. */
import { copyFileSync, mkdirSync } from "node:fs";
import path from "node:path";
const root = path.resolve(import.meta.dirname ?? ".", "..");
mkdirSync(path.join(root, "public", "maplibre"), { recursive: true });
copyFileSync(path.join(root, "node_modules", "maplibre-gl", "dist", "maplibre-gl-worker.mjs"), path.join(root, "public", "maplibre", "maplibre-gl-worker.mjs"));
