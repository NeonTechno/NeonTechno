declare module "gifenc" {
  export interface QuantizeOptions {
    format?: string;
    oneBitAlpha?: boolean;
    clearAlpha?: boolean;
  }
  export interface WriteFrameOptions {
    palette?: number[][];
    delay?: number;
    repeat?: number;
    dispose?: number;
    transparent?: boolean;
    transparentIndex?: number;
    first?: boolean;
  }
  export interface GifEncoderInstance {
    writeFrame(
      index: Uint8Array,
      width: number,
      height: number,
      options?: WriteFrameOptions,
    ): void;
    finish(): void;
    bytes(): Uint8Array;
    bytesView(): Uint8Array;
    reset(): void;
  }
  export interface GifEncModule {
    quantize(
      data: Uint8Array | Uint8ClampedArray,
      maxColors: number,
      options?: QuantizeOptions,
    ): number[][];
    applyPalette(
      data: Uint8Array | Uint8ClampedArray,
      palette: number[][],
      format?: string,
    ): Uint8Array;
    GIFEncoder(): GifEncoderInstance;
    nearestColorIndex(palette: number[][], pixel: number[]): number;
  }
  const gifenc: GifEncModule;
  export default gifenc;
}
