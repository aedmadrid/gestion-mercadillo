/**
 * Cliente del selector de mesas.
 *
 * La página llega sin datos privados: aquí se lee el token (OAuth o puente de
 * ASO.app), se pide `/api/state` y se pinta el plano con Leaflet.
 */
import L from "leaflet";
import "leaflet/dist/leaflet.css";

import {
  PERIODS,
  PERIOD_ORDER,
  PLAN_CONTENT,
  PLAN_HEIGHT,
  PLAN_WIDTH,
  SPOTS,
  STATUS_COLOR,
  STATUS_LABEL,
  TABLES,
  spotView,
  type Booking,
  type Me,
  type Period,
  type SpotDef,
} from "../lib/mercado";
import {
  consumeAppToken,
  isAppEnvironment,
  logout,
  startLogin,
  storedToken,
} from "../lib/session";

/* ── Tipos ──────────────────────────────────────────────────────────────── */

interface AppMe extends Me {
  perchero: boolean;
}

interface State {
  me: AppMe;
  bookings: Booking[];
}

interface SpotLayer {
  hit: L.Path;
  marker: L.Marker;
}

type Selection = Map<string, Set<Period>>;

/* ── Estado ─────────────────────────────────────────────────────────────── */

let token = "";
let me: AppMe | null = null;
let bookings: Booking[] = [];
let selected: Selection = new Map();
let saved: Selection = new Map();
let perchero = false;
let savedPerchero = false;
let activeMesa = 1;
let saving = false;
let firstLoad = true;
let map: L.Map | null = null;
let layers = new Map<string, SpotLayer>();
let sheetState: "peek" | "half" | "full" = "peek";
let pollTimer = 0;
let toastTimer = 0;

const $ = <T extends HTMLElement>(selector: string): T | null =>
  document.querySelector<T>(selector);

/* ── Utilidades ─────────────────────────────────────────────────────────── */

function esc(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function isMobile(): boolean {
  return window.matchMedia("(max-width: 920px)").matches;
}

function cloneSelection(source: Selection): Selection {
  return new Map(
    [...source].map(([spotId, periods]) => [spotId, new Set(periods)]),
  );
}

function selectionFromBookings(userId: string): Selection {
  const next: Selection = new Map();
  for (const booking of bookings) {
    if (booking.userId !== userId) continue;
    let set = next.get(booking.spotId);
    if (!set) {
      set = new Set();
      next.set(booking.spotId, set);
    }
    set.add(booking.period);
  }
  return next;
}

function slotsKey(selection: Selection, withPerchero: boolean): string {
  const slots = [...selection]
    .flatMap(([spotId, periods]) => [...periods].map((p) => `${spotId}|${p}`))
    .sort()
    .join(",");
  return `${slots}|${withPerchero ? "perchero" : "no-perchero"}`;
}

function selectedSlots(): Array<{ spotId: string; period: Period }> {
  return [...selected]
    .flatMap(([spotId, periods]) =>
      [...periods].map((period) => ({ spotId, period })),
    )
    .sort((a, b) => a.spotId.localeCompare(b.spotId, "es", { numeric: true }));
}

function hasSaved(): boolean {
  return saved.size > 0;
}

function isDirty(): boolean {
  return slotsKey(selected, perchero) !== slotsKey(saved, savedPerchero);
}

function spotState(spotId: string) {
  return spotView(spotId, bookings, me?.sub ?? "");
}

/* ── API ────────────────────────────────────────────────────────────────── */

class Unauthorized extends Error {}

async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set("Accept", "application/json");
  if (init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  if (token) headers.set("Authorization", `Bearer ${token}`);

  const response = await fetch(path, { ...init, headers });
  if (response.status === 401) throw new Unauthorized();
  const data = (await response.json().catch(() => null)) as T | null;
  if (!response.ok) {
    const error = new Error("request_failed") as Error & { status?: number; data?: unknown };
    error.status = response.status;
    error.data = data;
    throw error;
  }
  if (!data) throw new Error("respuesta_invalida");
  return data;
}

/* ── Gate / carga ───────────────────────────────────────────────────────── */

let redirecting = false;

/** Móvil real, no el webview de ASO.app ni un portátil con ventana estrecha. */
function isMobileBrowser(): boolean {
  const ua = navigator.userAgent || "";
  if (/Android|iPhone|iPad|iPod/i.test(ua)) return true;
  // iPadOS 13+ se presenta como Macintosh.
  return /Macintosh/i.test(ua) && navigator.maxTouchPoints > 1;
}

/**
 * Intenta abrir ASO.app desde un navegador móvil. No hay botón: se lanza un
 * iframe oculto con el scheme `asoapp://` y, si el sistema lo ignora, la
 * página sigue su curso (login de VerificASO) al cabo de un instante.
 */
function tryOpenAsoApp(): boolean {
  if (isAppEnvironment() || !isMobileBrowser()) return false;
  try {
    if (sessionStorage.getItem("gm_open_app") === "1") return false;
    sessionStorage.setItem("gm_open_app", "1");
  } catch {
    /* almacenamiento bloqueado */
  }
  try {
    const target = `${window.location.origin}${window.location.pathname}`;
    const frame = document.createElement("iframe");
    frame.style.display = "none";
    frame.src = `asoapp://web?url=${encodeURIComponent(target)}`;
    document.body.appendChild(frame);
    window.setTimeout(() => frame.remove(), 900);
    return true;
  } catch {
    return false;
  }
}

function goToLogin(): void {
  if (redirecting) return;
  redirecting = true;
  showLoading();

  const key = "gm_login_attempt";
  let last = 0;
  try {
    last = Number(sessionStorage.getItem(key) || 0);
  } catch {
    /* almacenamiento bloqueado */
  }
  if (Date.now() - last < 12000) {
    showError("No se pudo iniciar sesión con VerificASO. Inténtalo de nuevo.");
    redirecting = false;
    return;
  }
  try {
    sessionStorage.setItem(key, String(Date.now()));
  } catch {
    /* noop */
  }

  // Dentro del webview de ASO.app no se lanza el OAuth: eso era lo que podía
  // acabar en un bucle de redirecciones. Si el puente no trajo token, se pide
  // volver a abrir la app (la OTA añade `app_token` a esta web).
  if (isAppEnvironment()) {
    showError(
      "No hemos podido recuperar tu sesión. Cierra esta pantalla y vuelve a abrir el mercadillo desde ASO.app.",
    );
    return;
  }

  if (tryOpenAsoApp()) {
    window.setTimeout(() => {
      if (!storedToken()) void startLogin(undefined, "/");
    }, 900);
    return;
  }
  void startLogin(undefined, "/");
}

function showLoading(): void {
  $("[data-loading]")?.removeAttribute("hidden");
  $("[data-mercado]")?.setAttribute("hidden", "");
  $("[data-error]")?.setAttribute("hidden", "");
}

function showError(message: string): void {
  $("[data-loading]")?.setAttribute("hidden", "");
  $("[data-mercado]")?.setAttribute("hidden", "");
  const box = $("[data-error]");
  const text = $("[data-error-text]");
  if (text) text.textContent = message;
  box?.removeAttribute("hidden");
  stopPolling();
}

function applyState(state: State, resetSelection: boolean): void {
  me = state.me;
  bookings = state.bookings;
  saved = selectionFromBookings(state.me.sub);
  savedPerchero = Boolean(state.me.perchero);
  if (resetSelection) {
    selected = cloneSelection(saved);
    perchero = savedPerchero;
  } else {
    // Si otra pestaña o el servidor han cambiado la reserva, `saved` se
    // actualiza pero no se pisa lo que el usuario está eligiendo.
    if (!isDirty()) {
      selected = cloneSelection(saved);
      perchero = savedPerchero;
    }
  }
}

async function loadState(resetSelection = true): Promise<void> {
  if (!token) {
    goToLogin();
    return;
  }
  if (firstLoad) showLoading();
  try {
    const state = await api<{ ok: true } & State>("/api/state");
    if (firstLoad) {
      $("[data-loading]")?.setAttribute("hidden", "");
      $("[data-error]")?.setAttribute("hidden", "");
      $("[data-mercado]")?.removeAttribute("hidden");
    }
    firstLoad = false;
    applyState(state, resetSelection);
    if (!map) createMap();
    renderAll();
    startPolling();
  } catch (error) {
    if (error instanceof Unauthorized) {
      logout();
      goToLogin();
      return;
    }
    if (firstLoad) {
      showError("No hemos podido cargar el mercadillo. Revisa tu conexión e inténtalo de nuevo.");
    }
  }
}

/* ── Mapa ───────────────────────────────────────────────────────────────── */

function toLatLng(x: number, y: number): L.LatLngExpression {
  return [PLAN_HEIGHT - y, x];
}

function dotIcon(spot: SpotDef): L.DivIcon {
  const state = spotState(spot.id);
  const isMine = state.mine.size > 0;
  const isSelected = (selected.get(spot.id)?.size ?? 0) > 0;
  const classes = [
    "spot-dot",
    `spot-dot--${state.status}`,
    isMine ? "is-mine" : "",
    isSelected ? "is-selected" : "",
  ]
    .filter(Boolean)
    .join(" ");
  return L.divIcon({
    className: "spot-marker",
    html: `<span class="${classes}">${spot.side}</span>`,
    iconSize: [28, 28],
    iconAnchor: [14, 14],
  });
}

function tooltipFor(spot: SpotDef): string {
  const state = spotState(spot.id);
  const parts = [`Mesa ${spot.id}`, state.label];
  if (state.mine.size > 0) {
    const mins = [...state.mine].map((p) => PERIODS[p].label.toLowerCase()).join(" y ");
    parts.push(`tu turno (${mins})`);
  }
  return parts.join(" · ");
}

function hitStyle(): L.PathOptions {
  return {
    color: "transparent",
    weight: 0,
    fill: true,
    fillColor: "#000000",
    fillOpacity: 0.001,
  };
}

function createMap(): void {
  const container = $("#map");
  if (!container) return;

  map = L.map(container, {
    crs: L.CRS.Simple,
    minZoom: -3,
    maxZoom: 2,
    zoomSnap: 0.25,
    zoomDelta: 0.5,
    wheelPxPerZoomLevel: 120,
    zoomControl: false,
    attributionControl: false,
    maxBoundsViscosity: 0.85,
    preferCanvas: false,
  });

  const imageBounds = L.latLngBounds(
    [0, 0],
    [PLAN_HEIGHT, PLAN_WIDTH],
  );
  L.imageOverlay("/plano-mercado.svg", imageBounds).addTo(map);
  map.setMaxBounds(imageBounds.pad(0.08));

  for (const spot of SPOTS) {
    const hit = spot.rect
      ? L.rectangle(
          L.latLngBounds(
            toLatLng(spot.rect[0], spot.rect[1] + spot.rect[3]),
            toLatLng(spot.rect[0] + spot.rect[2], spot.rect[1]),
          ),
          hitStyle(),
        )
      : L.polygon(
          (spot.polygon ?? []).map(([x, y]) => toLatLng(x, y)),
          hitStyle(),
        );
    hit.addTo(map);
    hit.on("click", () => openTable(spot.mesa));
    hit.on("mouseover", () => {
      if (activeMesa !== spot.mesa) {
        hit.setStyle({ fillOpacity: 0.08, fillColor: "#040406" });
      }
    });
    hit.on("mouseout", () => updateMapLayers());

    const marker = L.marker(toLatLng(spot.dot[0], spot.dot[1]), {
      icon: dotIcon(spot),
      keyboard: true,
      title: `Mesa ${spot.id}`,
      bubblingMouseEvents: false,
      zIndexOffset: 1000,
    }).addTo(map);
    if (!isMobile()) {
      marker.bindTooltip(tooltipFor(spot), {
        direction: "top",
        offset: [0, -10],
        className: "spot-tooltip",
        opacity: 1,
      });
    }
    marker.on("click", () => openTable(spot.mesa));

    layers.set(spot.id, { hit, marker });
  }

  const content = L.latLngBounds(
    toLatLng(PLAN_CONTENT[0], PLAN_CONTENT[1] + PLAN_CONTENT[3]),
    toLatLng(PLAN_CONTENT[0] + PLAN_CONTENT[2], PLAN_CONTENT[1]),
  );

  const fit = () => {
    if (!map) return;
    map.fitBounds(content, {
      padding: isMobile() ? [0, 0] : [8, 8],
      animate: false,
    });
  };
  fit();
  setTimeout(() => map?.invalidateSize(), 80);

  const observer = new ResizeObserver(() => map?.invalidateSize());
  observer.observe(container);
  window.addEventListener("resize", () => map?.invalidateSize());

  // La primera mesa con reserva propia (si la hay) o la mesa 1.
  const ownMesa = [...saved.keys()]
    .map((id) => Number.parseInt(id, 10))
    .find((mesa) => Number.isFinite(mesa));
  activeMesa = ownMesa ?? 1;

  map.on("click", () => closePanel());
  $("[data-zoom-in]")?.addEventListener("click", () => map?.zoomIn(0.5));
  $("[data-zoom-out]")?.addEventListener("click", () => map?.zoomOut(0.5));
}

function updateMapLayers(): void {
  for (const spot of SPOTS) {
    const entry = layers.get(spot.id);
    if (!entry) continue;
    const state = spotState(spot.id);
    const selectedHere = selected.get(spot.id)?.size ?? 0;
    const isActive = activeMesa === spot.mesa;

    entry.marker.setIcon(dotIcon(spot));
    entry.marker.setTooltipContent(tooltipFor(spot));

    const fillColor = selectedHere > 0 ? "#36e452" : STATUS_COLOR[state.status];
    const fillOpacity = selectedHere > 0 ? 0.55 : isActive ? 0.04 : 0.001;
    entry.hit.setStyle({
      color: "transparent",
      weight: 0,
      fill: true,
      fillColor,
      fillOpacity,
    });
  }
}

/* ── Panel de mesa ──────────────────────────────────────────────────────── */

function renderTablePanel(): void {
  const panel = $("[data-table-panel]");
  if (!panel) return;
  const table = TABLES.find((item) => item.mesa === activeMesa) ?? TABLES[0];

  const sideHtml = table.spots
    .map((spot) => {
      const state = spotState(spot.id);
      const blocked = selected.size >= 2 && !selected.has(spot.id);
      const checks = PERIOD_ORDER.map((period) => {
        const taken = state.taken.has(period);
        const mine = state.mine.has(period);
        const checked = selected.get(spot.id)?.has(period) ?? false;
        const disabled = taken || blocked;
        const hint = taken ? "Ocupado" : blocked ? "Máximo 2 medias mesas" : mine ? "Tu turno" : "";
        return `
          <label class="turno${disabled ? " is-disabled" : ""}" title="${esc(hint)}">
            <input type="checkbox"
              data-spot="${spot.id}"
              data-period="${period}"
              ${checked ? "checked" : ""}
              ${disabled ? "disabled" : ""}>
            <span>${esc(PERIODS[period].short)}</span>
          </label>`;
      }).join("");

      return `
        <div class="mesa-side">
          <div class="mesa-side-label">
            <span class="status-dot" style="background:${STATUS_COLOR[state.status]}"></span>
            <strong>${spot.side}</strong>
          </div>
          <div class="mesa-side-turnos">${checks}</div>
        </div>`;
    })
    .join("");

  panel.innerHTML = `
    <div class="panel-handle" aria-hidden="true"></div>
    <div class="table-panel-head">
      <h3 class="table-title">Mesa ${table.mesa}</h3>
      <button class="panel-close" type="button" data-close-panel aria-label="Cerrar">×</button>
    </div>
    <p class="table-help">Marca los turnos que quieras. Puedes compartir la mesa.</p>
    <div class="mesa-rows">${sideHtml}</div>
    <p class="table-note">Máximo dos medias mesas. La mañana termina a las 15:00.</p>
    <div class="panel-footer">
      <button class="btn btn-primary" type="button" data-close-panel>Listo</button>
    </div>
  `;
}

function setSheet(next: "peek" | "half" | "full"): void {
  const side = $("[data-sheet]");
  if (!side) return;
  sheetState = next;
  side.classList.remove("sheet-peek", "sheet-half", "sheet-full", "is-dragging");
  side.classList.add(`sheet-${next}`);
  side.style.transform = "";
  const expand = $("[data-sheet-expand]");
  if (expand) {
    expand.textContent =
      next === "full" ? "Cerrar" : next === "half" ? "Ver todo" : "Ver opciones";
  }
}

function openTable(mesa: number): void {
  for (const entry of layers.values()) entry.marker.closeTooltip();
  activeMesa = mesa;
  renderTablePanel();
  updateMapLayers();
  if (isMobile()) {
    if (sheetState === "peek") setSheet("half");
    window.setTimeout(() => {
      $("[data-table-panel]")?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    }, 90);
  } else {
    $("[data-table-panel]")?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }
}

function closePanel(): void {
  if (isMobile()) setSheet("peek");
}

/* ── Selección, usuario y reservas ──────────────────────────────────────── */

function renderSelection(): void {
  const block = $("[data-selection-block]");
  const list = $("[data-selection-list]");
  if (!block || !list) return;

  const byMesa = new Map<number, Array<{ spotId: string; period: Period }>>();
  for (const slot of selectedSlots()) {
    const mesa = Number.parseInt(slot.spotId, 10);
    const group = byMesa.get(mesa) ?? [];
    group.push(slot);
    byMesa.set(mesa, group);
  }

  if (byMesa.size === 0) {
    block.setAttribute("hidden", "");
    list.innerHTML = "";
    return;
  }

  block.removeAttribute("hidden");
  list.innerHTML = [...byMesa.entries()]
    .sort(([a], [b]) => a - b)
    .map(([mesa, slots]) => {
      const chips = slots
        .map(
          (slot) => `
            <button class="slot-chip" type="button"
              data-remove-spot="${slot.spotId}"
              data-remove-period="${slot.period}"
              title="Quitar ${slot.spotId} ${PERIODS[slot.period].label}">
              ${slot.spotId} · ${PERIODS[slot.period].short}
              <span aria-hidden="true">×</span>
            </button>`,
        )
        .join("");
      return `<div class="selection-group"><span class="selection-mesa">Mesa ${mesa}</span><div class="selection-chips">${chips}</div></div>`;
    })
    .join("");
}

function avatarHtml(profile: { name: string; picture?: string }, extra = ""): string {
  const initial = (profile.name || "?").trim().charAt(0).toUpperCase();
  const picture = profile.picture
    ? `<img src="${esc(profile.picture)}" alt="" loading="lazy" onerror="this.remove()">`
    : "";
  return `<span class="avatar ${extra}"><span class="avatar-initial">${esc(initial)}</span>${picture}</span>`;
}

function renderUser(): void {
  const block = $("[data-user-block]");
  if (!block || !me) return;
  block.removeAttribute("hidden");

  const slots = selectedSlots();
  const mesas = [...new Set(slots.map((slot) => slot.spotId))];
  const mesasText = mesas.length
    ? `Mesa${mesas.length > 1 ? "s" : ""} ${mesas.join(", ")}`
    : "Sin mesa seleccionada";
  const handle = `@${me.username}${me.nua && me.nua !== me.username ? ` · NUA ${me.nua}` : ""}`;

  block.innerHTML = `
    <div class="user-card">
      ${avatarHtml(me, "avatar--large")}
      <div class="user-info">
        <p class="user-name">${esc(me.name)}</p>
        <p class="user-handle">${esc(handle)}</p>
        <p class="user-mesas">${esc(mesasText)}</p>
      </div>
    </div>
    <label class="checkline perchero-line">
      <input type="checkbox" data-perchero ${perchero ? "checked" : ""}>
      <span class="checkline-text"><strong>Solicitar perchero</strong></span>
    </label>
  `;
}

function renderReservations(): void {
  const list = $("[data-reservations-list]");
  const count = $("[data-reservations-count]");
  if (!list) return;

  const groups = new Map<
    string,
    {
      name: string;
      username: string;
      picture: string;
      perchero: boolean;
      slots: Array<{ spotId: string; period: Period }>;
      mine: boolean;
    }
  >();

  for (const booking of bookings) {
    let group = groups.get(booking.userId);
    if (!group) {
      group = {
        name: booking.name || "Sin nombre",
        username: booking.username || "",
        picture: booking.picture || "",
        perchero: Boolean(booking.perchero),
        slots: [],
        mine: booking.userId === me?.sub,
      };
      groups.set(booking.userId, group);
    }
    group.perchero ||= Boolean(booking.perchero);
    group.slots.push({ spotId: booking.spotId, period: booking.period });
  }

  if (count) {
    count.textContent = groups.size === 0
      ? "Sin reservas"
      : `${groups.size} ${groups.size === 1 ? "persona" : "personas"}`;
  }

  if (groups.size === 0) {
    list.innerHTML = `
      <div class="reservations-empty">
        <p>Todavía no hay mesas reservadas.</p>
        <p>Elige una en el plano y sé la primera persona del mercadillo.</p>
      </div>`;
    return;
  }

  const rows = [...groups.values()]
    .sort((a, b) => a.name.localeCompare(b.name, "es"))
    .map((group) => {
      const slots = group.slots
        .sort(
          (a, b) =>
            a.spotId.localeCompare(b.spotId, "es", { numeric: true }) ||
            a.period.localeCompare(b.period),
        )
        .map(
          (slot) =>
            `<span class="slot-tag">${slot.spotId} · ${PERIODS[slot.period].short}</span>`,
        )
        .join("");
      return `
        <article class="reservation${group.mine ? " is-mine" : ""}">
          <div class="reservation-person">
            ${avatarHtml({ name: group.name, picture: group.picture })}
            <div>
              <p class="reservation-name">${esc(group.name)}${group.mine ? ' <span class="you">Tú</span>' : ""}</p>
              <p class="reservation-handle">${group.username ? `@${esc(group.username)}` : ""}</p>
            </div>
          </div>
          <div class="reservation-slots">${slots}</div>
          ${group.perchero ? '<span class="perchero-badge">Perchero</span>' : ""}
        </article>`;
    })
    .join("");

  list.innerHTML = rows;
}

function updateReserve(): void {
  const button = $<HTMLButtonElement>("[data-reserve]");
  const cancel = $<HTMLButtonElement>("[data-cancel]");
  const status = $("[data-reserve-status]");
  if (!button) return;

  const slots = selectedSlots();
  const dirty = isDirty();
  const has = slots.length > 0;

  button.disabled = saving || !has || (!dirty && hasSaved());
  if (saving) {
    button.textContent = "Guardando…";
  } else if (!has) {
    button.textContent = "Reservar";
  } else if (dirty) {
    button.textContent = hasSaved() ? "Guardar cambios" : "Reservar";
  } else {
    button.textContent = "Reserva guardada";
  }

  if (cancel) {
    cancel.hidden = !hasSaved();
    cancel.disabled = saving;
  }

  const sheetCount = $("[data-sheet-count]");
  if (sheetCount) {
    const halves = selected.size;
    const turns = slots.length;
    sheetCount.textContent =
      halves === 0
        ? "Elige una mesa en el plano"
        : `${halves} media${halves === 1 ? "" : "s"} mesa${halves === 1 ? "" : "s"} · ${turns} turno${turns === 1 ? "" : "s"}`;
  }

  if (!status) return;
  if (saving) status.textContent = "Guardando tu reserva…";
  else if (dirty && has) status.textContent = "Tienes cambios sin guardar.";
  else if (dirty && !has && hasSaved()) status.textContent = "Vas a liberar tu mesa.";
  else if (hasSaved()) status.textContent = "Tu reserva está guardada.";
  else status.textContent = "Elige una mesa y marca sus turnos.";
}

function renderAll(): void {
  renderTablePanel();
  renderSelection();
  renderUser();
  renderReservations();
  updateMapLayers();
  updateReserve();
}

/* ── Acciones ───────────────────────────────────────────────────────────── */

function updateSelection(spotId: string, period: Period, checked: boolean): void {
  if (checked && !selected.has(spotId) && selected.size >= 2) {
    toast("Como máximo puedes elegir dos medias mesas.");
    renderTablePanel();
    return;
  }
  let set = selected.get(spotId);
  if (checked) {
    if (!set) {
      set = new Set();
      selected.set(spotId, set);
    }
    set.add(period);
  } else if (set) {
    set.delete(period);
    if (set.size === 0) selected.delete(spotId);
  }
  renderSelection();
  renderUser();
  updateMapLayers();
  updateReserve();
}

function removeSlot(spotId: string, period: Period): void {
  updateSelection(spotId, period, false);
  renderTablePanel();
}

async function save(): Promise<void> {
  if (saving) return;
  const slots = selectedSlots();
  if (slots.length === 0) return;

  saving = true;
  updateReserve();
  try {
    const state = await api<{ ok: true } & State>("/api/reserve", {
      method: "POST",
      body: JSON.stringify({ slots, perchero }),
    });
    applyState(state, true);
    renderAll();
    toast("Reserva guardada. Ya apareces en la lista.");
  } catch (error) {
    if (error instanceof Unauthorized) {
      logout();
      goToLogin();
      return;
    }
    const typed = error as Error & { status?: number; data?: { bookings?: Booking[] } };
    if (typed.status === 409 && typed.data?.bookings) {
      bookings = typed.data.bookings;
      saved = selectionFromBookings(me?.sub ?? "");
      const conflicts = new Set(
        bookings
          .filter((booking) => booking.userId !== me?.sub)
          .map((booking) => `${booking.spotId}|${booking.period}`),
      );
      for (const [spotId, periods] of [...selected]) {
        for (const period of [...periods]) {
          if (conflicts.has(`${spotId}|${period}`)) {
            periods.delete(period);
            const group = selected.get(spotId);
            if (group && group.size === 0) selected.delete(spotId);
          }
        }
      }
      renderAll();
      toast("Alguien acaba de coger una de esas mesas. Hemos quitado los turnos ocupados.");
    } else if (typed.data && (typed.data as { error?: string }).error === "maximo_dos") {
      toast("Como máximo puedes elegir dos medias mesas.");
    } else {
      toast("No se pudo guardar la reserva. Inténtalo de nuevo.");
    }
  } finally {
    saving = false;
    updateReserve();
  }
}

async function cancelReservation(): Promise<void> {
  if (saving) return;
  if (!window.confirm("¿Liberar tu mesa? Los turnos quedarán disponibles para otras personas.")) {
    return;
  }
  saving = true;
  updateReserve();
  try {
    const state = await api<{ ok: true } & State>("/api/reserve", {
      method: "POST",
      body: JSON.stringify({ slots: [], perchero: false }),
    });
    applyState(state, true);
    renderAll();
    toast("Tu mesa está libre otra vez.");
  } catch (error) {
    if (error instanceof Unauthorized) {
      logout();
      goToLogin();
      return;
    }
    toast("No se pudo liberar la mesa. Inténtalo de nuevo.");
  } finally {
    saving = false;
    updateReserve();
  }
}

/* ── Toast ──────────────────────────────────────────────────────────────── */

function toast(message: string): void {
  const box = $("[data-toast]");
  if (!box) return;
  box.textContent = message;
  box.removeAttribute("hidden");
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => box.setAttribute("hidden", ""), 4200);
}

/* ── Polling ────────────────────────────────────────────────────────────── */

function startPolling(): void {
  stopPolling();
  pollTimer = window.setInterval(() => {
    if (document.hidden || saving || !token) return;
    void refresh();
  }, 30000);
}

function stopPolling(): void {
  if (pollTimer) window.clearInterval(pollTimer);
  pollTimer = 0;
}

async function refresh(): Promise<void> {
  try {
    const state = await api<{ ok: true } & State>("/api/state");
    applyState(state, false);
    renderAll();
  } catch (error) {
    if (error instanceof Unauthorized) {
      logout();
      goToLogin();
    }
  }
}

/* ── Arranque ───────────────────────────────────────────────────────────── */


function layoutForViewport(): void {
  const reservations = $(".reservations");
  const home = $("[data-reservations-home]");
  const scroll = $("[data-sheet-scroll]");
  if (!reservations || !home || !scroll) return;

  if (isMobile()) {
    if (reservations.parentElement !== scroll) scroll.appendChild(reservations);
  } else if (reservations.parentElement !== home) {
    home.appendChild(reservations);
  }
}

function initSheet(): void {
  const side = $("[data-sheet]");
  const grabber = $("[data-sheet-grabber]");
  const expand = $("[data-sheet-expand]");
  if (!side || !grabber) return;

  let startY = 0;
  let startTop = 0;
  let dragging = false;
  let moved = false;

  const snapTops = () => {
    const h = window.innerHeight;
    return { peek: h - 150, half: h * 0.45, full: 8 };
  };

  const nearest = (top: number): "peek" | "half" | "full" => {
    const snaps = snapTops();
    return (Object.keys(snaps) as Array<"peek" | "half" | "full">).reduce(
      (best, key) =>
        Math.abs(snaps[key] - top) < Math.abs(snaps[best] - top) ? key : best,
      "peek",
    );
  };

  grabber.addEventListener("pointerdown", (event) => {
    if (!isMobile()) return;
    event.preventDefault();
    grabber.setPointerCapture(event.pointerId);
    dragging = true;
    moved = false;
    startY = event.clientY;
    startTop = side.getBoundingClientRect().top;
    side.classList.add("is-dragging");
  });

  grabber.addEventListener("pointermove", (event) => {
    if (!dragging) return;
    const dy = event.clientY - startY;
    if (Math.abs(dy) > 4) moved = true;
    const top = Math.max(8, Math.min(window.innerHeight - 150, startTop + dy));
    side.style.transform = `translateY(${top}px)`;
  });

  const finish = () => {
    if (!dragging) return;
    dragging = false;
    side.classList.remove("is-dragging");
    const top = side.getBoundingClientRect().top;
    side.style.transform = "";
    if (!moved) {
      setSheet(
        sheetState === "peek" ? "half" : sheetState === "half" ? "full" : "peek",
      );
      return;
    }
    setSheet(nearest(top));
  };

  grabber.addEventListener("pointerup", finish);
  grabber.addEventListener("pointercancel", finish);
  grabber.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    setSheet(
      sheetState === "peek" ? "half" : sheetState === "half" ? "full" : "peek",
    );
  });

  expand?.addEventListener("click", () => {
    setSheet(
      sheetState === "peek" ? "half" : sheetState === "half" ? "full" : "peek",
    );
  });

  window.addEventListener("resize", () => {
    if (!isMobile()) {
      side.classList.remove("sheet-peek", "sheet-half", "sheet-full", "is-dragging");
      side.style.transform = "";
    }
    layoutForViewport();
    map?.invalidateSize();
  });
}

function bind(): void {
  consumeAppToken();
  token = storedToken();
  layoutForViewport();
  initSheet();

  $("[data-login]")?.addEventListener("click", () => {
    void startLogin(undefined, "/");
  });
  $("[data-retry]")?.addEventListener("click", () => {
    firstLoad = true;
    void loadState(true);
  });

  document.addEventListener("click", (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;

    const close = target.closest("[data-close-panel]");
    if (close) {
      closePanel();
      return;
    }
    const remover = target.closest<HTMLElement>("[data-remove-spot]");
    if (remover) {
      const spotId = remover.dataset.removeSpot;
      const period = remover.dataset.removePeriod as Period | undefined;
      if (spotId && period) removeSlot(spotId, period);
      return;
    }

    const reserve = target.closest("[data-reserve]");
    if (reserve) {
      void save();
      return;
    }
    const cancel = target.closest("[data-cancel]");
    if (cancel) {
      void cancelReservation();
    }
  });

  $("[data-table-panel]")?.addEventListener("change", (event) => {
    const input = event.target;
    if (!(input instanceof HTMLInputElement)) return;
    if (input.type !== "checkbox" || !input.dataset.spot) return;
    updateSelection(input.dataset.spot, input.dataset.period as Period, input.checked);
  });

  $("[data-user-block]")?.addEventListener("change", (event) => {
    const input = event.target;
    if (!(input instanceof HTMLInputElement) || !input.matches("[data-perchero]")) return;
    perchero = input.checked;
    updateReserve();
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && isMobile() && sheetState !== "peek") {
      setSheet("peek");
    }
  });

  window.addEventListener("aedm:session", () => {
    consumeAppToken();
    token = storedToken();
    if (!token) {
      goToLogin();
      return;
    }
    firstLoad = true;
    void loadState(true);
  });

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && token) void refresh();
  });

  if (!token) {
    goToLogin();
  } else {
    void loadState(true);
  }
}

if (typeof window !== "undefined") {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bind, { once: true });
  } else {
    bind();
  }
}
