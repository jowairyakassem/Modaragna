/** Shapes returned by the allocation, access and campus services for the operations screens. */
export type RoomInfo = { id: string; name: string; nameAr: string | null; buildingCode: string; buildingName?: string; capacity: number; kind: string; status: string; equipment: string[] };
export type Space = RoomInfo & { buildingId: string; floor: number; effectiveDepartmentId: string | null; buildingNameAr?: string | null };
export type RoomRequest = {
  id: string; requesterId: string; requesterRole: string; requesterName: string; departmentId: string | null; kind: string; purpose: string; roomType: string; scope: string;
  sessionId: string | null; currentSpaceId: string | null; requestedSpaceId: string | null; suggestedSpaceId: string | null; allocatedSpaceId: string | null; preferredBuildingId: string | null;
  students: number; expectedCapacity: number; startsAt: string; endsAt: string; emergency: boolean; reason: string; requirements: string[]; notes: string | null; status: string;
  priorityScore: number; liveScore?: number; submittedAt: string; decidedAt: string | null; decisionNote: string | null; attentionReason: string | null;
};
export type Factor = { factor: string; points: number; max: number; detail: Record<string, unknown> };
export type Reason = { code: string; params?: Record<string, string | number> };
