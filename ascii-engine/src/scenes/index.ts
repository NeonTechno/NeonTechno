import { createNatureScene } from "./nature.js";
import { createPeacockScene } from "./peacock.js";
import { createSpaceScene } from "./space.js";
import { createWorldScene } from "./world.js";
import type { SceneDefinition } from "../core/types.js";

export type { SceneDefinition };

export function createScenes(): SceneDefinition[] {
  return [createWorldScene(), createNatureScene(), createPeacockScene(), createSpaceScene()];
}

export function getScene(id: string): SceneDefinition {
  switch (id) {
    case "nature": return createNatureScene();
    case "space": return createSpaceScene();
    case "peacock": return createPeacockScene();
    default: return createWorldScene();
  }
}
