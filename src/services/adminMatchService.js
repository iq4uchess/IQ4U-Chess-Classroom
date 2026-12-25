import { joinAdminMatchSeat as callJoinAdminMatchSeat } from "./authorizationClient.js";

const seatColors = new Set(["white", "black"]);

/**
 * Join an Admin-generated match through the trusted room operation. Seat
 * ownership, participant membership, room status, and the user-room index are
 * committed by the backend as one recoverable operation.
 */
export async function joinAdminMatchSeat({ roomId, seat, user }) {
  if (!roomId || !seatColors.has(seat) || !user?.uid) {
    throw new Error("The match link or signed-in player is invalid.");
  }
  try {
    return await callJoinAdminMatchSeat({ roomId, seat });
  } catch (error) {
    console.error("[Admin match join]", error?.code || "failed", error?.message || error);
    throw error;
  }
}
