// Trajectory log (spec §3.1): frames of `stride` floats appended in step order. Unbounded in Phase 2 (A; ring buffer is UI-side, §3.2).
export class FrameLog {
  readonly stride: number;
  count = 0;
  private buf: Float32Array;

  constructor(stride: number, capacityFrames = 1024) { this.stride = stride; this.buf = new Float32Array(stride * capacityFrames); }

  push(frame: Float32Array) {
    if ((this.count + 1) * this.stride > this.buf.length) {
      const next = new Float32Array(this.buf.length * 2);
      next.set(this.buf);
      this.buf = next;
    }
    this.buf.set(frame, this.count * this.stride);
    this.count++;
  }

  /** View over the recorded frames (not a copy). */
  get frames(): Float32Array { return this.buf.subarray(0, this.count * this.stride); }

  frame(i: number): Float32Array { return this.buf.subarray(i * this.stride, (i + 1) * this.stride); }

  truncate(count: number) { this.count = Math.min(this.count, count); }

  /** Byte copy of the frames, for byte-identity comparisons. */
  bytes(): Uint8Array { return new Uint8Array(this.frames.slice().buffer); }
}
