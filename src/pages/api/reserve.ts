import type { APIRoute } from "astro";
import { authFromRequest, unauthorized } from "../../lib/server/auth";
import {
  listBookings,
  percheroOf,
  rememberUser,
  saveReservation,
  type Slot,
} from "../../lib/server/db";
import { json } from "../../lib/server/json";
import { PERIOD_ORDER, SPOT_IDS, type Period } from "../../lib/mercado";

interface Body {
  slots?: unknown;
  perchero?: unknown;
}

function parseSlots(raw: unknown): Slot[] | null {
  if (!Array.isArray(raw)) return null;
  if (raw.length > 60) return null;

  const seen = new Set<string>();
  const slots: Slot[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") return null;
    const candidate = item as { spotId?: unknown; period?: unknown };
    const spotId = typeof candidate.spotId === "string" ? candidate.spotId.trim() : "";
    const period = typeof candidate.period === "string" ? candidate.period.trim() : "";
    if (!SPOT_IDS.has(spotId)) return null;
    if (!PERIOD_ORDER.includes(period as Period)) return null;
    const key = `${spotId}|${period}`;
    if (seen.has(key)) continue;
    seen.add(key);
    slots.push({ spotId, period: period as Period });
  }
  return slots;
}

export const POST: APIRoute = async ({ request }) => {
  const auth = await authFromRequest(request);
  if (!auth) return unauthorized();

  let body: Body;
  try {
    body = (await request.json()) as Body;
  } catch {
    return json({ ok: false, error: "peticion_invalida" }, 400);
  }

  const slots = parseSlots(body.slots);
  if (!slots) return json({ ok: false, error: "slots_invalidos" }, 400);
  if (new Set(slots.map((slot) => slot.spotId)).size > 2) {
    return json({ ok: false, error: "maximo_dos" }, 400);
  }
  const perchero = body.perchero === true;

  rememberUser(auth.profile);
  const result = saveReservation({
    userId: auth.profile.sub,
    slots,
    perchero,
  });

  if (result === "ocupado") {
    return json(
      {
        ok: false,
        error: "ocupado",
        me: {
          ...auth.profile,
          perchero: percheroOf(auth.profile.sub),
        },
        bookings: listBookings(),
      },
      409,
    );
  }

  return json({
    ok: true,
    me: { ...auth.profile, perchero: percheroOf(auth.profile.sub) },
    bookings: listBookings(),
    serverNow: new Date().toISOString(),
  });
};
