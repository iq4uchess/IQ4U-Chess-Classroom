import { ref, get, update, set, runTransaction, serverTimestamp } from "firebase/database";
import { db } from "./firebase.js";

const seatColors = new Set(["white", "black"]);

/**
 * Join one Admin-generated match seat. Kept separate from ordinary Play invites so
 * match seat/status handling cannot change challenge-room join behavior.
 */
export async function joinAdminMatchSeat({ roomId, seat, user }) {
  if (!roomId || (seat && !seatColors.has(seat)) || !user?.uid) {
    throw new Error("The match link or signed-in player is invalid.");
  }

  const roomRef = ref(db, `rooms/${roomId}`);
  const roomSnap = await get(roomRef);
  if (!roomSnap.exists()) throw new Error("This match room no longer exists.");
  const room = roomSnap.val() || {};
  const expiresAt = Number(room.meta?.expiresAt || 0);
  const requestedSeat = seat || "";
  const hasPreviouslyClaimedSeat = requestedSeat && room.meta?.matchSeats?.[requestedSeat]?.uid;
  if (room.meta?.closedAt || (expiresAt && Date.now() > expiresAt && !hasPreviouslyClaimedSeat)) {
    throw new Error("This match link has expired or was closed.");
  }

  const metaRef = ref(db, `rooms/${roomId}/meta`);
  const claim = await runTransaction(metaRef, (current) => {
    if (!current || typeof current !== "object" || current.closedAt) return;
    const meta = { ...current };
    const legacySeats = room.seats && typeof room.seats === "object" ? room.seats : {};
    const seats = {
      ...legacySeats,
      ...(meta.matchSeats && typeof meta.matchSeats === "object" ? meta.matchSeats : {})
    };
    const assignedSeat = requestedSeat || (
      seats.white?.uid === user.uid ? "white"
        : seats.black?.uid === user.uid ? "black"
          : !seats.white?.uid ? "white"
            : !seats.black?.uid ? "black"
              : ""
    );
    if (!assignedSeat) return;
    const opposite = assignedSeat === "white" ? "black" : "white";
    if (seats[opposite]?.uid === user.uid) return;
    seats[assignedSeat] = {
      uid: user.uid,
      email: user.email || null,
      claimedAt: Date.now()
    };
    meta.matchSeats = seats;
    return meta;
  }, { applyLocally: false });

  if (!claim.committed) {
    throw new Error(`${seat ? `The ${seat} seat` : "Both match seats"} is already occupied, or this account has the other seat.`);
  }

  const claimedSeats = claim.snapshot?.val()?.matchSeats || {};
  const assignedSeat = claimedSeats.white?.uid === user.uid
    ? "white"
    : (claimedSeats.black?.uid === user.uid ? "black" : "");
  if (!assignedSeat) throw new Error("Could not confirm the claimed match seat.");

  const previousSeatUid = room.meta?.matchSeats?.[assignedSeat]?.uid;
  const participantUpdates = { [user.uid]: user.email || null };
  if (previousSeatUid && previousSeatUid !== user.uid) participantUpdates[previousSeatUid] = null;
  if (room.meta?.createdBy && room.meta.createdBy !== user.uid) {
    participantUpdates[room.meta.createdBy] = null;
  }
  await update(ref(db, `rooms/${roomId}/participants`), {
    ...participantUpdates
  });
  await set(ref(db, `userRooms/${user.uid}`), {
    roomId,
    updatedAt: serverTimestamp()
  });
  if (previousSeatUid && previousSeatUid !== user.uid) {
    await set(ref(db, `userRooms/${previousSeatUid}`), null).catch(() => {});
  }

  let paired = false;
  if (claimedSeats.white?.uid && claimedSeats.black?.uid && claimedSeats.white.uid !== claimedSeats.black.uid) {
    await set(ref(db, `rooms/${roomId}/status`), "active");
    paired = true;
  } else {
    await set(ref(db, `rooms/${roomId}/status`), "pending");
  }

  return { roomId, seat: assignedSeat, paired };
}
