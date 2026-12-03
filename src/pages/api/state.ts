import type { APIRoute } from "astro";
import { authFromRequest, unauthorized } from "../../lib/server/auth";
import {
  listBookings,
  percheroOf,
  rememberUser,
} from "../../lib/server/db";
import { json } from "../../lib/server/json";

export const GET: APIRoute = async ({ request }) => {
  const auth = await authFromRequest(request);
  if (!auth) return unauthorized();

  rememberUser(auth.profile);

  return json({
    ok: true,
    me: {
      ...auth.profile,
      perchero: percheroOf(auth.profile.sub),
    },
    bookings: listBookings(),
    serverNow: new Date().toISOString(),
  });
};
