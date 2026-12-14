import { NextResponse } from "next/server";
import { getCapacity } from "@/lib/capacity";

export const dynamic = "force-dynamic";

export async function GET() {
  const cap = await getCapacity();
  return NextResponse.json({
    maxSlots: cap.global.maxSlots,
    maxRamGb: cap.global.maxRamGb,
    remainingSlots: cap.remainingSlots,
    remainingRamGb: cap.remainingRamGb,
    outOfStock: cap.outOfStock,
    spotsMax: cap.spots.max,
    spotsUsed: cap.spots.used,
    spotsRemaining: cap.spots.remaining,
  });
}
