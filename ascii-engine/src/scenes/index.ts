import { createNatureScene } from "./nature.js";
import { createPeacockScene } from "./peacock.js";
import { createSpaceScene } from "./space.js";
import type { SceneDefinition } from "../core/types.js";

export type { SceneDefinition };

export function createScenes(): SceneDefinition[] {
  return [
    createNatureScene(),
    createPeacockScene(),
    createSpaceScene(),
  ];
}

export function getScene(id: string): SceneDefinition {
  if (id === "space") return createSpaceScene();
  if (id === "peacock") return createPeacockScene();
  return createNatureScene();
}
