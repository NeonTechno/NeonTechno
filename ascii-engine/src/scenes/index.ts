import { createNatureScene } from "./nature.js";
import { createSpaceScene } from "./space.js";
import { createWorldScene } from "./world.js";
import { createPeacockScene } from "./peacock.js";
import type { SceneDefinition } from "../core/types.js";

export type { SceneDefinition };

export function createScenes(): SceneDefinition[] {
  return [
    createNatureScene(),
    createSpaceScene(),
    createWorldScene(),
    createPeacockScene(),
  ];
}

export function getScene(id: string): SceneDefinition {
  if (id === "space") return createSpaceScene();
  if (id === "world") return createWorldScene();
  if (id === "peacock") return createPeacockScene();
  return createNatureScene();
}
