import type { RawSegment } from './types.ts';

/**
 * Assigns a speaker to each line of the other participants' track.
 * This version treats the track as one person ("s1"). It is the seam where
 * real voice separation plugs in for calls with several remote people.
 */
export async function diarize(_file: string, segments: RawSegment[]): Promise<{ speaker: string; seg: RawSegment }[]> {
  return segments.map((seg) => ({ speaker: 's1', seg }));
}
