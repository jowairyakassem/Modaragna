/** A frame as delivered by ICameraFeed.readFrame. It is held in memory only. */
export type Frame = {
  cameraId: string;
  capturedAt: string;
  detections: { label: string; confidence: number }[];
};

export const MIN_CONFIDENCE = 0.5;

/**
 * Counts the people in a frame. Only the number leaves this function: no box,
 * face, image or identifier is kept (FR 4.2–4.4).
 */
export function countPeople(frame: Frame): number {
  let n = 0;
  for (const d of frame.detections) if (d.label === 'person' && d.confidence >= MIN_CONFIDENCE) n++;
  return n;
}
