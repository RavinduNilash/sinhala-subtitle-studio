/**
 * Zero-dependency streaming ISO-BMFF (MP4 / MOV / M4V) demuxer for WebCodecs VideoDecoder.
 *
 * Reads only top-level box headers and the `moov` metadata atom (never loads multi-GB `mdat`
 * payloads into RAM), then provides coalesced streaming sample reads for sequential hardware
 * decoding via `VideoDecoder`. Supports H.264 (avc1/avc3), HEVC (hvc1/hev1), VP9 (vp09),
 * AV1 (av01), VFR timestamps, edit-list offsets, 64-bit co64 offsets, and phone rotation matrices.
 */

export interface DemuxedSample {
  /** Byte offset in the source File/Blob */
  offset: number;
  /** Sample payload byte length */
  size: number;
  /** Decode timestamp in microseconds */
  dtsUs: number;
  /** Presentation timestamp in microseconds (shifted so first frame starts near 0) */
  ptsUs: number;
  /** Sample duration in microseconds */
  durationUs: number;
  /** Whether this sample is a random-access keyframe */
  isKey: boolean;
}

export interface DemuxedVideoTrack {
  codec: string;
  description?: Uint8Array;
  codedWidth: number;
  codedHeight: number;
  displayWidth: number;
  displayHeight: number;
  /** Clockwise display rotation in degrees (0, 90, 180, 270) from tkhd matrix */
  rotationDeg: 0 | 90 | 180 | 270;
  durationSec: number;
  estimatedFps: number;
  samples: DemuxedSample[];
}

interface BoxRange {
  type: string;
  start: number;
  dataStart: number;
  end: number;
}

function readFourCC(view: DataView, offset: number): string {
  return String.fromCharCode(
    view.getUint8(offset),
    view.getUint8(offset + 1),
    view.getUint8(offset + 2),
    view.getUint8(offset + 3)
  );
}

function readU64(view: DataView, offset: number): number {
  const hi = view.getUint32(offset);
  const lo = view.getUint32(offset + 4);
  return hi * 4294967296 + lo;
}

function readI64(view: DataView, offset: number): number {
  const hi = view.getInt32(offset);
  const lo = view.getUint32(offset + 4);
  return hi * 4294967296 + lo;
}

function iterateChildBoxes(
  view: DataView,
  start: number,
  end: number
): BoxRange[] {
  const boxes: BoxRange[] = [];
  let pos = start;
  while (pos + 8 <= end) {
    let size = view.getUint32(pos);
    const type = readFourCC(view, pos + 4);
    let headerSize = 8;
    if (size === 1) {
      if (pos + 16 > end) break;
      size = readU64(view, pos + 8);
      headerSize = 16;
    } else if (size === 0) {
      size = end - pos;
    }
    if (size < headerSize || pos + size > end) break;
    boxes.push({
      type,
      start: pos,
      dataStart: pos + headerSize,
      end: pos + size,
    });
    pos += size;
  }
  return boxes;
}

function findChildBox(
  view: DataView,
  start: number,
  end: number,
  type: string
): BoxRange | null {
  for (const box of iterateChildBoxes(view, start, end)) {
    if (box.type === type) return box;
  }
  return null;
}

function toHex2(n: number): string {
  return n.toString(16).padStart(2, '0');
}

/**
 * Build RFC 6381 HEVC codec string from hvcC box payload (ISO/IEC 14496-15).
 */
function buildHevcCodecString(
  fourcc: string,
  hvcc: Uint8Array
): string {
  if (hvcc.length < 13) return `${fourcc}.1.6.L93.B0`;
  const profileSpace = (hvcc[1] >> 6) & 0x03;
  const tierFlag = (hvcc[1] >> 5) & 0x01;
  const profileIdc = hvcc[1] & 0x1f;

  const spacePrefix = ['', 'A', 'B', 'C'][profileSpace] ?? '';

  // Reverse bit order of 32-bit general_profile_compatibility_flags per RFC 6381
  let compat =
    ((hvcc[2] << 24) | (hvcc[3] << 16) | (hvcc[4] << 8) | hvcc[5]) >>> 0;
  let revCompat = 0;
  for (let i = 0; i < 32; i++) {
    revCompat = ((revCompat << 1) | (compat & 1)) >>> 0;
    compat >>>= 1;
  }

  const tierChar = tierFlag ? 'H' : 'L';
  const levelIdc = hvcc[12];

  // Trailing constraint bytes (up to 6 bytes, strip trailing zero bytes)
  const constraintBytes = [
    hvcc[6],
    hvcc[7],
    hvcc[8],
    hvcc[9],
    hvcc[10],
    hvcc[11],
  ];
  while (
    constraintBytes.length > 1 &&
    constraintBytes[constraintBytes.length - 1] === 0
  ) {
    constraintBytes.pop();
  }
  const constraintStr = constraintBytes
    .map((b) => b.toString(16).toUpperCase())
    .join('.');

  return `${fourcc}.${spacePrefix}${profileIdc}.${revCompat.toString(16).toUpperCase()}.${tierChar}${levelIdc}.${constraintStr}`;
}

/**
 * Extract rotation (0, 90, 180, 270) from a `tkhd` 3×3 matrix (16.16 fixed point).
 */
function parseTkhdRotation(
  view: DataView,
  box: BoxRange
): 0 | 90 | 180 | 270 {
  const version = view.getUint8(box.dataStart);
  // FullBox(4) + creation+mod+trackId+reserved+duration (v0:20, v1:32) + reserved(8)+layer(2)+altGroup(2)+vol(2)+reserved(2) (16)
  const matrixOffset = box.dataStart + (version === 1 ? 52 : 40);
  if (matrixOffset + 20 > box.end) return 0;

  const a = view.getInt32(matrixOffset) / 65536;
  const b = view.getInt32(matrixOffset + 4) / 65536;
  const angle = Math.round((Math.atan2(b, a) * 180) / Math.PI);
  const normalized = ((angle % 360) + 360) % 360;
  if (normalized >= 45 && normalized < 135) return 90;
  if (normalized >= 135 && normalized < 225) return 180;
  if (normalized >= 225 && normalized < 315) return 270;
  return 0;
}

/**
 * Locate the `moov` box by scanning only top-level MP4/MOV box headers from the Blob.
 */
async function readMoovBuffer(blob: Blob): Promise<ArrayBuffer | null> {
  const fileSize = blob.size;
  let pos = 0;
  let sawFtypOrMoov = false;

  while (pos + 8 <= fileSize) {
    const headerBuf = await blob
      .slice(pos, Math.min(pos + 16, fileSize))
      .arrayBuffer();
    if (headerBuf.byteLength < 8) break;
    const view = new DataView(headerBuf);
    let size = view.getUint32(0);
    const type = readFourCC(view, 4);
    let headerSize = 8;

    if (size === 1) {
      if (headerBuf.byteLength < 16) break;
      size = readU64(view, 8);
      headerSize = 16;
    } else if (size === 0) {
      size = fileSize - pos;
    }

    if (size < headerSize || pos + size > fileSize) break;

    if (type === 'ftyp') {
      sawFtypOrMoov = true;
    } else if (type === 'moov') {
      sawFtypOrMoov = true;
      // Guard against absurdly huge malformed headers (> 128 MB)
      if (size > 128 * 1024 * 1024) return null;
      return blob.slice(pos, pos + size).arrayBuffer();
    } else if (!sawFtypOrMoov && pos === 0) {
      // Not an ISO-BMFF file (e.g., WebM / MKV / AVI)
      if (type !== 'mdat' && type !== 'free' && type !== 'wide' && type !== 'skip') {
        return null;
      }
    }

    pos += size;
  }

  return null;
}

/**
 * Parses the video track metadata & sample index from an MP4/MOV Blob/File.
 * Returns `null` if the file is not an MP4/MOV or has an unsupported layout (e.g. fragmented-only).
 */
export async function demuxMp4VideoTrack(
  blob: Blob
): Promise<DemuxedVideoTrack | null> {
  const moovBuf = await readMoovBuffer(blob);
  if (!moovBuf) return null;

  const bytes = new Uint8Array(moovBuf);
  const view = new DataView(moovBuf);
  const moovBox = findChildBox(view, 0, moovBuf.byteLength, 'moov');
  if (!moovBox) return null;

  // Read movie timescale from mvhd (used for elst if needed)
  let movieTimescale = 1000;
  const mvhdBox = findChildBox(view, moovBox.dataStart, moovBox.end, 'mvhd');
  if (mvhdBox) {
    const v = view.getUint8(mvhdBox.dataStart);
    const tsOffset = mvhdBox.dataStart + (v === 1 ? 20 : 12);
    if (tsOffset + 4 <= mvhdBox.end) {
      movieTimescale = view.getUint32(tsOffset) || 1000;
    }
  }

  const trakBoxes = iterateChildBoxes(view, moovBox.dataStart, moovBox.end).filter(
    (b) => b.type === 'trak'
  );

  for (const trak of trakBoxes) {
    const mdia = findChildBox(view, trak.dataStart, trak.end, 'mdia');
    if (!mdia) continue;

    const hdlr = findChildBox(view, mdia.dataStart, mdia.end, 'hdlr');
    if (!hdlr || hdlr.dataStart + 12 > hdlr.end) continue;
    const handlerType = readFourCC(view, hdlr.dataStart + 8);
    if (handlerType !== 'vide') continue;

    const mdhd = findChildBox(view, mdia.dataStart, mdia.end, 'mdhd');
    if (!mdhd) continue;
    const mdhdVer = view.getUint8(mdhd.dataStart);
    const timescale =
      mdhdVer === 1
        ? view.getUint32(mdhd.dataStart + 20)
        : view.getUint32(mdhd.dataStart + 12);
    const trackDurationUnits =
      mdhdVer === 1
        ? readU64(view, mdhd.dataStart + 24)
        : view.getUint32(mdhd.dataStart + 16);
    if (!timescale) continue;

    const tkhd = findChildBox(view, trak.dataStart, trak.end, 'tkhd');
    const rotationDeg = tkhd ? parseTkhdRotation(view, tkhd) : 0;

    // Optional edit list (elst) start shift (e.g. iPhone QuickTime B-frame delay)
    let editStartMediaUnits = 0;
    let editDelaySec = 0;
    const edts = findChildBox(view, trak.dataStart, trak.end, 'edts');
    if (edts) {
      const elst = findChildBox(view, edts.dataStart, edts.end, 'elst');
      if (elst && elst.dataStart + 8 <= elst.end) {
        const elstVer = view.getUint8(elst.dataStart);
        const entryCount = view.getUint32(elst.dataStart + 4);
        let ePos = elst.dataStart + 8;
        for (let i = 0; i < entryCount; i++) {
          const segDur =
            elstVer === 1 ? readU64(view, ePos) : view.getUint32(ePos);
          const mediaTime =
            elstVer === 1
              ? readI64(view, ePos + 8)
              : view.getInt32(ePos + 4);
          ePos += elstVer === 1 ? 20 : 12;
          if (mediaTime === -1) {
            editDelaySec += segDur / movieTimescale;
          } else {
            editStartMediaUnits = mediaTime;
            break;
          }
        }
      }
    }

    const minf = findChildBox(view, mdia.dataStart, mdia.end, 'minf');
    if (!minf) continue;
    const stbl = findChildBox(view, minf.dataStart, minf.end, 'stbl');
    if (!stbl) continue;

    // ── Parse stsd (codec + coded dimensions + config description) ───
    const stsd = findChildBox(view, stbl.dataStart, stbl.end, 'stsd');
    if (!stsd || stsd.dataStart + 8 > stsd.end) continue;
    const entryBoxes = iterateChildBoxes(view, stsd.dataStart + 8, stsd.end);
    const entry = entryBoxes[0];
    if (!entry || entry.dataStart + 78 > entry.end) continue;

    const sampleFourCC = entry.type;
    const codedWidth = view.getUint16(entry.dataStart + 24);
    const codedHeight = view.getUint16(entry.dataStart + 26);

    let codec = '';
    let description: Uint8Array | undefined;
    const configBoxes = iterateChildBoxes(view, entry.dataStart + 78, entry.end);

    if (sampleFourCC === 'avc1' || sampleFourCC === 'avc3') {
      const avcC = configBoxes.find((b) => b.type === 'avcC');
      if (avcC && avcC.end - avcC.dataStart >= 4) {
        description = bytes.slice(avcC.dataStart, avcC.end);
        codec = `${sampleFourCC}.${toHex2(description[1])}${toHex2(description[2])}${toHex2(description[3])}`;
      }
    } else if (sampleFourCC === 'hvc1' || sampleFourCC === 'hev1') {
      const hvcC = configBoxes.find((b) => b.type === 'hvcC');
      if (hvcC && hvcC.end - hvcC.dataStart >= 13) {
        description = bytes.slice(hvcC.dataStart, hvcC.end);
        codec = buildHevcCodecString(sampleFourCC, description);
      }
    } else if (sampleFourCC === 'vp09') {
      const vpcC = configBoxes.find((b) => b.type === 'vpcC');
      if (vpcC && vpcC.end - vpcC.dataStart >= 8) {
        // vpcC is a full box (version + flags = 4 bytes)
        const payload = bytes.slice(vpcC.dataStart + 4, vpcC.end);
        if (payload.length >= 4) {
          const profile = String(payload[0]).padStart(2, '0');
          const level = String(payload[1]).padStart(2, '0');
          const bitDepth = String((payload[2] >> 4) & 0x0f).padStart(2, '0');
          codec = `vp09.${profile}.${level}.${bitDepth}`;
        }
      }
    } else if (sampleFourCC === 'av01') {
      const av1C = configBoxes.find((b) => b.type === 'av1C');
      if (av1C && av1C.end - av1C.dataStart >= 4) {
        description = bytes.slice(av1C.dataStart, av1C.end);
        const seqProfile = (description[1] >> 5) & 0x07;
        const seqLevelIdx0 = String(description[1] & 0x1f).padStart(2, '0');
        const seqTier0 = (description[2] >> 7) & 0x01 ? 'H' : 'M';
        const highBitdepth = (description[2] >> 6) & 0x01;
        const twelveBit = (description[2] >> 5) & 0x01;
        const bitDepth = highBitdepth ? (twelveBit ? '12' : '10') : '08';
        codec = `av01.${seqProfile}.${seqLevelIdx0}${seqTier0}.${bitDepth}`;
      }
    }

    if (!codec || codedWidth === 0 || codedHeight === 0) continue;

    // ── Parse stsz (sample sizes) ────────────────────────────────────
    const stsz = findChildBox(view, stbl.dataStart, stbl.end, 'stsz');
    if (!stsz || stsz.dataStart + 12 > stsz.end) continue;
    const fixedSampleSize = view.getUint32(stsz.dataStart + 4);
    const sampleCount = view.getUint32(stsz.dataStart + 8);
    if (sampleCount === 0) continue; // Fragmented MP4 with empty moov — fallback to <video>

    const sampleSizes = new Uint32Array(sampleCount);
    if (fixedSampleSize > 0) {
      sampleSizes.fill(fixedSampleSize);
    } else {
      for (let i = 0; i < sampleCount; i++) {
        sampleSizes[i] = view.getUint32(stsz.dataStart + 12 + i * 4);
      }
    }

    // ── Parse stco / co64 (chunk byte offsets) ───────────────────────
    const stco = findChildBox(view, stbl.dataStart, stbl.end, 'stco');
    const co64 = findChildBox(view, stbl.dataStart, stbl.end, 'co64');
    if (!stco && !co64) continue;

    let chunkOffsets: Float64Array;
    if (stco) {
      const count = view.getUint32(stco.dataStart + 4);
      chunkOffsets = new Float64Array(count);
      for (let i = 0; i < count; i++) {
        chunkOffsets[i] = view.getUint32(stco.dataStart + 8 + i * 4);
      }
    } else {
      const count = view.getUint32(co64!.dataStart + 4);
      chunkOffsets = new Float64Array(count);
      for (let i = 0; i < count; i++) {
        chunkOffsets[i] = readU64(view, co64!.dataStart + 8 + i * 8);
      }
    }

    // ── Parse stsc (sample-to-chunk mapping) ─────────────────────────
    const stsc = findChildBox(view, stbl.dataStart, stbl.end, 'stsc');
    if (!stsc) continue;
    const stscCount = view.getUint32(stsc.dataStart + 4);
    const stscEntries: Array<{ firstChunk: number; samplesPerChunk: number }> = [];
    for (let i = 0; i < stscCount; i++) {
      const base = stsc.dataStart + 8 + i * 12;
      stscEntries.push({
        firstChunk: view.getUint32(base),
        samplesPerChunk: view.getUint32(base + 4),
      });
    }

    const sampleOffsets = new Float64Array(sampleCount);
    let sampleIdx = 0;
    for (let entryIdx = 0; entryIdx < stscEntries.length && sampleIdx < sampleCount; entryIdx++) {
      const firstChunk1 = stscEntries[entryIdx].firstChunk;
      const spc = stscEntries[entryIdx].samplesPerChunk;
      const nextFirstChunk1 =
        entryIdx + 1 < stscEntries.length
          ? stscEntries[entryIdx + 1].firstChunk
          : chunkOffsets.length + 1;

      for (
        let chunkIdx = firstChunk1 - 1;
        chunkIdx < nextFirstChunk1 - 1 &&
        chunkIdx < chunkOffsets.length &&
        sampleIdx < sampleCount;
        chunkIdx++
      ) {
        let bytePos = chunkOffsets[chunkIdx];
        for (let s = 0; s < spc && sampleIdx < sampleCount; s++) {
          sampleOffsets[sampleIdx] = bytePos;
          bytePos += sampleSizes[sampleIdx];
          sampleIdx++;
        }
      }
    }

    // ── Parse stts (decoding time-to-sample) ─────────────────────────
    const stts = findChildBox(view, stbl.dataStart, stbl.end, 'stts');
    if (!stts) continue;
    const sttsCount = view.getUint32(stts.dataStart + 4);
    const sampleDtsUnits = new Float64Array(sampleCount);
    const sampleDurUnits = new Uint32Array(sampleCount);
    let dtsAcc = 0;
    let tIdx = 0;
    for (let i = 0; i < sttsCount && tIdx < sampleCount; i++) {
      const count = view.getUint32(stts.dataStart + 8 + i * 8);
      const delta = view.getUint32(stts.dataStart + 12 + i * 8);
      for (let c = 0; c < count && tIdx < sampleCount; c++) {
        sampleDtsUnits[tIdx] = dtsAcc;
        sampleDurUnits[tIdx] = delta;
        dtsAcc += delta;
        tIdx++;
      }
    }

    // ── Parse ctts (optional composition time offsets for B-frames) ──
    const ctts = findChildBox(view, stbl.dataStart, stbl.end, 'ctts');
    const sampleCtoUnits = new Int32Array(sampleCount);
    if (ctts) {
      const cttsVer = view.getUint8(ctts.dataStart);
      const cttsCount = view.getUint32(ctts.dataStart + 4);
      let cIdx = 0;
      for (let i = 0; i < cttsCount && cIdx < sampleCount; i++) {
        const count = view.getUint32(ctts.dataStart + 8 + i * 8);
        const offsetVal =
          cttsVer === 1
            ? view.getInt32(ctts.dataStart + 12 + i * 8)
            : view.getUint32(ctts.dataStart + 12 + i * 8);
        for (let c = 0; c < count && cIdx < sampleCount; c++) {
          sampleCtoUnits[cIdx++] = offsetVal;
        }
      }
    }

    // ── Parse stss (keyframe sample indices; 1-based) ────────────────
    const stss = findChildBox(view, stbl.dataStart, stbl.end, 'stss');
    const keyframeSet = new Set<number>();
    if (stss) {
      const stssCount = view.getUint32(stss.dataStart + 4);
      for (let i = 0; i < stssCount; i++) {
        keyframeSet.add(view.getUint32(stss.dataStart + 8 + i * 4) - 1);
      }
    }

    // Determine earliest presentation timestamp so frame timeline starts cleanly at 0
    let minPtsUnits = Infinity;
    const scanFirst = Math.min(sampleCount, 32);
    for (let i = 0; i < scanFirst; i++) {
      const pts = sampleDtsUnits[i] + sampleCtoUnits[i];
      if (pts < minPtsUnits) minPtsUnits = pts;
    }
    if (!Number.isFinite(minPtsUnits)) minPtsUnits = 0;
    const ptsBaseUnits =
      editStartMediaUnits > 0 ? editStartMediaUnits : minPtsUnits;
    const editDelayUs = Math.round(editDelaySec * 1_000_000);

    const samples: DemuxedSample[] = new Array(sampleCount);
    for (let i = 0; i < sampleCount; i++) {
      const dtsUs = Math.round((sampleDtsUnits[i] / timescale) * 1_000_000);
      const rawPtsUnits = sampleDtsUnits[i] + sampleCtoUnits[i] - ptsBaseUnits;
      const ptsUs =
        Math.round((rawPtsUnits / timescale) * 1_000_000) + editDelayUs;
      const durationUs = Math.max(
        1,
        Math.round((sampleDurUnits[i] / timescale) * 1_000_000)
      );
      samples[i] = {
        offset: sampleOffsets[i],
        size: sampleSizes[i],
        dtsUs,
        ptsUs,
        durationUs,
        isKey: stss ? keyframeSet.has(i) : true,
      };
    }

    const totalTrackDurSec =
      trackDurationUnits > 0
        ? trackDurationUnits / timescale
        : dtsAcc / timescale;
    const estimatedFps =
      totalTrackDurSec > 0 ? sampleCount / totalTrackDurSec : 30;

    const isRotated90 = rotationDeg === 90 || rotationDeg === 270;
    const displayWidth = isRotated90 ? codedHeight : codedWidth;
    const displayHeight = isRotated90 ? codedWidth : codedHeight;

    return {
      codec,
      description,
      codedWidth,
      codedHeight,
      displayWidth,
      displayHeight,
      rotationDeg,
      durationSec: totalTrackDurSec,
      estimatedFps,
      samples,
    };
  }

  return null;
}

/**
 * Coalesced streaming reader over a File/Blob that fetches ~4 MB chunks at a time
 * so reading thousands of video samples stays fast with minimal memory footprint.
 */
export class StreamingSampleReader {
  private readonly blob: Blob;
  private readonly chunkSize: number;
  private cachedStart = -1;
  private cachedEnd = -1;
  private cachedBytes: Uint8Array | null = null;

  constructor(blob: Blob, chunkSize = 4 * 1024 * 1024) {
    this.blob = blob;
    this.chunkSize = chunkSize;
  }

  async readSample(offset: number, size: number): Promise<Uint8Array> {
    const end = offset + size;
    if (
      this.cachedBytes &&
      offset >= this.cachedStart &&
      end <= this.cachedEnd
    ) {
      const relStart = offset - this.cachedStart;
      return this.cachedBytes.subarray(relStart, relStart + size);
    }

    const readEnd = Math.min(
      this.blob.size,
      Math.max(end, offset + this.chunkSize)
    );
    const buf = await this.blob.slice(offset, readEnd).arrayBuffer();
    this.cachedStart = offset;
    this.cachedEnd = readEnd;
    this.cachedBytes = new Uint8Array(buf);

    return this.cachedBytes.subarray(0, size);
  }

  dispose(): void {
    this.cachedBytes = null;
    this.cachedStart = -1;
    this.cachedEnd = -1;
  }
}
