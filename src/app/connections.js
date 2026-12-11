import { Edge } from '@antv/x6';
import { app } from './state.js';
import { ColorEnum, hexToRgb } from './enums.js';
import { SwitchShape, ChannelShape } from './shapes.js';
import {
    toggle_all_switch_ports, toggle_all_intel_ports,
    openCustomMenu,
} from './util.js';
import { CommandDelete } from './commands.js';

// Native X6 router/connector names are used directly (routers:
// normal/orthogonal/manhattan/metro/er/oneside, connectors:
// normal/smooth/rounded/jumpover). The default route for new edges is
// manhattan + normal (right-angle turns).
let defaultRouterName = 'manhattan';
let defaultConnectorName = 'normal';
export function setDefaultRouting(router, connector) {
    if (router) defaultRouterName = router;
    if (connector) defaultConnectorName = connector;
    if (app.view) app.view.defaultEdgeRoute = { router: { name: defaultRouterName }, connector: { name: defaultConnectorName } };
}
export function getDefaultRouterName() { return defaultRouterName; }
export function getDefaultConnectorName() { return defaultConnectorName; }

// Routers the optional parallel-link spread can reason about (it re-routes
// them with pinned vertices); everything else is rendered as-is by X6.
const SPREADABLE_ROUTERS = new Set(['manhattan', 'orthogonal']);

// Single setting: spread parallel links so they don't overlap. Off = pure
// native X6 rendering.
let spreadEnabled = true;
export function setSpreadEnabled(on) {
    const was = spreadEnabled;
    spreadEnabled = !!on;
    if (was && !spreadEnabled && app.view) {
        // undo the spread: edges it pinned go back to their native router
        // (kept in the 'spreadFrom' prop) with no pinned vertices
        for (const l of app.view.lines.data) {
            if (l.cell.getProp('spread') === true && !l.cell.getProp('manual')) {
                l.cell.setRouter({ name: l.cell.getProp('spreadFrom') || defaultRouterName });
                l.cell.setVertices([]);
            }
        }
    }
    scheduleSpread();
}
export function isSpreadEnabled() { return spreadEnabled; }

// straight line
export function applyDirectRouter(line) {
    line.setRouting('normal', 'normal');
}

// draw2d Connection facade over an X6 edge.
export class HoverConnection {
    // routing: { router, connector, keepVertices } — keepVertices is internal
    // (torus view drives the straight router through manual vertices)
    constructor(source, targetPort, routing, color) {
        this.isConnection = true;
        if (source instanceof Edge) {
            // wrap an existing X6 edge (created by interactive connecting):
            // tag it for the spread pass based on its current router, same
            // as the create branch below
            this.cell = source;
            this._color = null;
            const rn = (source.getRouter() || {}).name;
            if (SPREADABLE_ROUTERS.has(rn)) source.setProp('spread', true);
        } else {
            const r = routing || { router: defaultRouterName, connector: defaultConnectorName };
            this._color = color || ColorEnum.green;
            this.cell = Edge.create({
                shape: 'fpga-link',
                zIndex: 9999,
                source: { cell: source.owner.cell, port: source.id },
                target: { cell: targetPort.owner.cell, port: targetPort.id },
                router: { name: r.router },
                connector: { name: r.connector },
                attrs: { line: { stroke: this._color.startsWith('#') ? this._color : '#' + this._color } },
            });
            if (SPREADABLE_ROUTERS.has(r.router)) this.cell.setProp('spread', true);
            this._sourcePort = source;
            this._targetPort = targetPort;
        }
    }

    resolvePort(end) {
        if (!end || !end.cell || !end.port) return undefined;
        const cellId = typeof end.cell === 'string' ? end.cell : end.cell.id;
        return app.view.portWrappers.get(`${cellId}|${end.port}`);
    }
    get sourcePort() {
        if (!this._sourcePort) this._sourcePort = this.resolvePort(this.cell.getSource());
        return this._sourcePort;
    }
    get targetPort() {
        if (!this._targetPort) this._targetPort = this.resolvePort(this.cell.getTarget());
        return this._targetPort;
    }
    getSource() { return this.sourcePort; }
    getTarget() { return this.targetPort; }
    get start() { const p = this.cell.getSourcePoint(); return { x: p.x, y: p.y }; }
    get end() { const p = this.cell.getTargetPoint(); return { x: p.x, y: p.y }; }

    setColor(hex) {
        this._color = hex;
        this.cell.attr('line/stroke', hex.startsWith('#') ? hex : '#' + hex);
    }
    getColor() { return hexToRgb(this._color || ColorEnum.green); }

    // Set router/connector by their native X6 names. keepVertices is internal
    // (torus view drives the straight router through manual vertices).
    setRouting(routerName, connectorName, keepVertices) {
        if (!routerName) routerName = (this.cell.getRouter() || {}).name || defaultRouterName;
        if (!connectorName) connectorName = (this.cell.getConnector() || {}).name || defaultConnectorName;
        this.cell.setRouter({ name: routerName });
        this.cell.setConnector({ name: connectorName });
        this.cell.setProp('spread', SPREADABLE_ROUTERS.has(routerName) && !keepVertices);
        if (!keepVertices) this.cell.setVertices([]);
    }

    setVertices(pts) {
        this.cell.setVertices(pts.map((p) => ({ x: p.x, y: p.y })));
    }

    isSelected() { return app.view.selected.includes(this); }
    select() { app.view.select(this); }
    unselect() { app.view.unselect(this); }
    getCanvas() { return app.view; }
    remove() { app.view.removeLine(this); }

    applyAttr(attr) {
        if (attr.color !== undefined) this.setColor(attr.color);
        if (attr.router !== undefined || attr.connector !== undefined) {
            this.setRouting(attr.router, attr.connector, attr.keepVertices);
        }
    }
}

// ---------------------------------------------------------------------------
// Interaction wiring
// ---------------------------------------------------------------------------

const dragState = { active: false, port: null };

export function initConnections(view) {
    view.wrapEdge = (cell) => new HoverConnection(cell);
    view.defaultEdgeRoute = { router: { name: defaultRouterName }, connector: { name: defaultConnectorName } };

    app.hooks = {
        validateConnection: (sp, tp) => validatePortPair(sp, tp),
        edgeConnected: (conn) => onEdgeConnected(conn),
        edgeDisconnected: (conn) => onEdgeDisconnected(conn),
        cellChanged: () => {},
    };

    const graph = view.graph;

    graph.on('node:port:mousedown', ({ cell, port }) => onPortDragStart(cell, port));
    window.addEventListener('mouseup', () => onPortDragEnd());

    graph.on('edge:contextmenu', ({ e, edge }) => {
        e.preventDefault?.();
        const conn = view.edgeWrappers.get(edge);
        if (conn) showEdgeMenu(e, conn);
    });

    graph.on('cell:added', scheduleSpread);
    graph.on('cell:removed', scheduleSpread);
    graph.on('cell:change:router', scheduleSpread);
    graph.on('cell:change:connector', scheduleSpread);
    graph.on('cell:change:vertices', scheduleSpread);
}


// ---------------------------------------------------------------------------
// Optional parallel-link spread (the "Spread parallel links" setting).
// Manhattan routes choose their turn position per edge, so parallel links
// between the same figures would turn at scattered positions and hide each
// other on shared rows. When enabled, the turn ("jog") of every orthogonal
// link is pinned to a shared level between its ports, and only links whose
// final route really overlaps another link step out by SPREAD_STEP per level.
// ---------------------------------------------------------------------------

const SPREAD_STEP = 12;     // distance between nesting levels
const BRACKET_MIN_GAP = 40; // below this span a route is a U-bracket hugging the boxes
const OVERLAP_MIN = 4;      // collinear overlaps up to this length are point touches
const MAX_SPREAD = 20;      // highest level/offset tried before giving up on a pin
const HUG_MIN = 6;          // a segment running along a box edge longer than this blocks

function topLevelFigure(w) {
    while (w && w.parentWrapper) w = w.parentWrapper;
    return w;
}

// Route polyline of a rendered edge: the on-path endpoints of every path
// command (for curves the last coordinate pair is the on-path end point, so
// this works for every connector — normal, smooth, rounded, jumpover).
function edgeRoute(graph, line) {
    const edgeView = graph.findView(line.cell);
    const path = edgeView ? edgeView.container.querySelector('path') : null;
    const d = path ? path.getAttribute('d') || '' : '';
    const re = /([MLCQTAHVZ])([^MLCQTAHVZ]*)/gi;
    const pts = [];
    let m;
    while ((m = re.exec(d))) {
        if (m[1].toUpperCase() === 'Z') continue;
        const nums = (m[2].match(/-?\d+(?:\.\d+)?/g) || []).map(Number);
        if (nums.length < 2) continue;
        const p = { x: nums[nums.length - 2], y: nums[nums.length - 1] };
        const q = pts[pts.length - 1];
        if (!q || Math.abs(q.x - p.x) > 0.01 || Math.abs(q.y - p.y) > 0.01) pts.push(p);
    }
    return pts.length >= 2 ? pts : null;
}

// Length of the collinear overlap of two segments; 0 when they can touch in at
// most a single point (crossings are fine). Only axis-aligned segments can
// overlap collinearly.
function overlapLength(p1, p2, p3, p4) {
    const h1 = Math.abs(p1.y - p2.y) < 0.5;
    const h2 = Math.abs(p3.y - p4.y) < 0.5;
    if (h1 !== h2) return 0;
    if (h1) {
        if (Math.abs(p1.y - p3.y) > 1) return 0;
        return Math.min(Math.max(p1.x, p2.x), Math.max(p3.x, p4.x))
            - Math.max(Math.min(p1.x, p2.x), Math.min(p3.x, p4.x));
    }
    const v1 = Math.abs(p1.x - p2.x) < 0.5;
    const v2 = Math.abs(p3.x - p4.x) < 0.5;
    if (v1 !== v2 || !v1) return 0;
    if (Math.abs(p1.x - p3.x) > 1) return 0;
    return Math.min(Math.max(p1.y, p2.y), Math.max(p3.y, p4.y))
        - Math.max(Math.min(p1.y, p2.y), Math.min(p3.y, p4.y));
}

function routesOverlap(a, b) {
    for (let i = 0; i + 1 < a.length; i++) {
        for (let j = 0; j + 1 < b.length; j++) {
            if (overlapLength(a[i], a[i + 1], b[j], b[j + 1]) > OVERLAP_MIN) return true;
        }
    }
    return false;
}

function segmentIntersectsRect(p, q, r) {
    const sx1 = Math.min(p.x, q.x), sx2 = Math.max(p.x, q.x);
    const sy1 = Math.min(p.y, q.y), sy2 = Math.max(p.y, q.y);
    return sx1 < r.x + r.width && sx2 > r.x && sy1 < r.y + r.height && sy2 > r.y;
}

// true if any route segment runs along one of the box's edges (within 1px)
function hugsEdge(route, b) {
    for (let i = 0; i + 1 < route.length; i++) {
        const p = route[i], q = route[i + 1];
        const len = Math.max(Math.abs(q.x - p.x), Math.abs(q.y - p.y));
        if (len <= HUG_MIN) continue;
        if (Math.abs(p.x - q.x) < 0.5) {
            if ((Math.abs(p.x - b.x) < 1 || Math.abs(p.x - (b.x + b.width)) < 1)
                && Math.min(p.y, q.y) < b.y + b.height && Math.max(p.y, q.y) > b.y) return true;
        } else if (Math.abs(p.y - q.y) < 0.5) {
            if ((Math.abs(p.y - b.y) < 1 || Math.abs(p.y - (b.y + b.height)) < 1)
                && Math.min(p.x, q.x) < b.x + b.width && Math.max(p.x, q.x) > b.x) return true;
        }
    }
    return false;
}

function routeBlocked(view, line, route) {
    const src = topLevelFigure(line.sourcePort.owner);
    const tgt = topLevelFigure(line.targetPort.owner);
    for (const f of view.figures.data) {
        if (!f.cell) continue;
        const b = f.cell.getBBox();
        const isEnd = f === src || f === tgt;
        if (isEnd) {
            // container node with the port inside the box (embedded FPGAs):
            // exempt from the interior test — every route starts inside it —
            // but still not allowed to hug its edges
            const port = f === src ? route[0] : route[route.length - 1];
            if (port.x > b.x && port.x < b.x + b.width && port.y > b.y && port.y < b.y + b.height) {
                if (hugsEdge(route, b)) return true;
                continue;
            }
        }
        for (let i = 0; i + 1 < route.length; i++) {
            // terminal segments leave from a port on the box edge — exempt
            // both ends; only middle segments may not enter the own box
            if (isEnd && route.length > 2 && (i === 0 || i === route.length - 2)) continue;
            if (segmentIntersectsRect(route[i], route[i + 1], b)) return true;
        }
        if (hugsEdge(route, b)) return true;
    }
    return false;
}

// Pinned route candidates for one edge: a single-jog route on the axis the
// base route uses first, plus the same shape on the other axis. The jog sits
// on the shared corridor midline between the ports; ports that are nearly
// aligned form a U-bracket instead.
function pinCandidates(view, line, base) {
    const first = base[0];
    const last = base[base.length - 1];
    if (base.length < 3) {
        if (Math.abs(first.y - last.y) < 0.5) return [straightPin(first, last, 'y')];
        if (Math.abs(first.x - last.x) < 0.5) return [straightPin(first, last, 'x')];
        return [];
    }
    const hStart = Math.abs(base[1].y - first.y) < 0.5;
    const axes = hStart ? ['x', 'y'] : ['y', 'x'];
    const cands = [];
    for (const axis of axes) {
        const c = pinForAxis(view, line, base, first, last, axis);
        if (c) cands.push(c);
    }
    return cands;
}

function straightPin(first, last, axis) {
    const jog = axis === 'y' ? first.y : first.x;
    const route = axis === 'y'
        ? [first, { x: first.x, y: jog }, { x: last.x, y: jog }, last]
        : [first, { x: jog, y: first.y }, { x: jog, y: last.y }, last];
    return { route, jog, axis, sign: 1, straight: true };
}

function pinForAxis(view, line, base, first, last, axis) {
    let route, jog, sign;
    if (axis === 'x') {
        if (Math.abs(first.x - last.x) >= BRACKET_MIN_GAP) {
            jog = (first.x + last.x) / 2;
            sign = 1;
        } else {
            jog = baseJog(base, 'x');
            if (jog == null) return null;
            sign = jog >= Math.max(first.x, last.x) ? 1 : -1;
        }
        route = [first, { x: jog, y: first.y }, { x: jog, y: last.y }, last];
    } else {
        if (Math.abs(first.y - last.y) >= BRACKET_MIN_GAP) {
            jog = (first.y + last.y) / 2;
            sign = 1;
        } else {
            jog = baseJog(base, 'y');
            if (jog == null) return null;
            sign = jog >= Math.max(first.y, last.y) ? 1 : -1;
        }
        route = [first, { x: first.x, y: jog }, { x: last.x, y: jog }, last];
    }
    if (routeBlocked(view, line, route)) return null;
    return { route, jog, axis, sign };
}

function baseJog(base, axis) {
    for (let i = 0; i + 1 < base.length; i++) {
        if (axis === 'x' && Math.abs(base[i].x - base[i + 1].x) < 0.5) return base[i].x;
        if (axis === 'y' && Math.abs(base[i].y - base[i + 1].y) < 0.5) return base[i].y;
    }
    return null;
}

// Shift the jog line of a single-jog route by d along its axis. Only the
// interior jog points move — the endpoints stay on their ports.
function offsetRoute(route, axis, jog, d) {
    return route.map((p, i) => {
        if (i === 0 || i === route.length - 1) return p;
        return axis === 'x'
            ? { x: p.x === jog ? jog + d : p.x, y: p.y }
            : { x: p.x, y: p.y === jog ? jog + d : p.y };
    });
}

// Two-jog variant of a pin: the jog is split into two corners around a short
// middle segment at mOff from the ports' midline. This is the only shape that
// separates crossing pairs without a collinear overlap.
function twoJogRoute(pin, j0, mOff) {
    const p0 = pin.route[0];
    const p1 = pin.route[pin.route.length - 1];
    const a = j0 - SPREAD_STEP;
    const b = j0 + SPREAD_STEP;
    if (pin.axis === 'x') {
        const m = (p0.y + p1.y) / 2 + mOff;
        return [p0, { x: a, y: p0.y }, { x: a, y: m }, { x: b, y: m }, { x: b, y: p1.y }, p1];
    }
    const m = (p0.x + p1.x) / 2 + mOff;
    return [p0, { x: p0.x, y: a }, { x: m, y: a }, { x: m, y: b }, { x: p1.x, y: b }, p1];
}

function portPoints(line) {
    const pts = [];
    const s = line.cell.getSourcePoint(), t = line.cell.getTargetPoint();
    if (s) pts.push(s);
    if (t) pts.push(t);
    return pts;
}

function sharedPort(a, b) {
    for (const p of portPoints(a)) for (const q of portPoints(b)) {
        if (Math.abs(p.x - q.x) < 1 && Math.abs(p.y - q.y) < 1) return p;
    }
    return null;
}

function touchesPoint(p, q, P) {
    return (Math.abs(p.x - P.x) < 1 && Math.abs(p.y - P.y) < 1)
        || (Math.abs(q.x - P.x) < 1 && Math.abs(q.y - P.y) < 1);
}

// Total collinear overlap length of a route against everything placed.
function conflictCost(route, line, placed) {
    let cost = 0;
    for (const p of placed) {
        // two links attached to the same port necessarily share a short stub
        // there — that is a fork at the port, not a hidden overlap
        const shared = line && p.line ? sharedPort(line, p.line) : null;
        for (let i = 0; i + 1 < route.length; i++) {
            for (let j = 0; j + 1 < p.route.length; j++) {
                const L = overlapLength(route[i], route[i + 1], p.route[j], p.route[j + 1]);
                if (L <= 0) continue;
                if (shared && touchesPoint(route[i], route[i + 1], shared)
                    && touchesPoint(p.route[j], p.route[j + 1], shared)) continue;
                cost += L;
            }
        }
    }
    return cost;
}

// Candidate routes for one pin shape, cheapest-position first: the shared
// midline, then stepping out level by level on the pin's own side, then the
// far side, then two-jog variants. Each carries its nesting level.
function* pinRoutes(view, line, pin) {
    const offs = [0];
    for (let k = 1; k <= MAX_SPREAD; k++) offs.push(k * SPREAD_STEP * pin.sign);
    for (let k = 1; k <= MAX_SPREAD; k++) offs.push(-k * SPREAD_STEP * pin.sign);
    for (const d of offs) yield { route: offsetRoute(pin.route, pin.axis, pin.jog, d), level: Math.round(Math.abs(d) / SPREAD_STEP) };
    for (let k = 0; k <= MAX_SPREAD; k++) {
        const jofs = k === 0 ? [0] : [k * SPREAD_STEP, -k * SPREAD_STEP];
        for (const jd of jofs) {
            for (let m = 0; m + k <= MAX_SPREAD; m++) {
                const mofs = m === 0 ? [0] : [m * SPREAD_STEP, -m * SPREAD_STEP];
                for (const md of mofs) yield { route: twoJogRoute(pin, pin.jog + jd, md), level: Math.round((Math.abs(jd) + Math.abs(md)) / SPREAD_STEP) };
            }
        }
    }
}

// How many non-endpoint node boxes the route's bounding box fully encloses —
// a line that wraps all the way around a box.
function wrapsAround(view, line, route) {
    const src = topLevelFigure(line.sourcePort.owner);
    const tgt = topLevelFigure(line.targetPort.owner);
    const xs = route.map((p) => p.x), ys = route.map((p) => p.y);
    const rx = Math.min(...xs), ry = Math.min(...ys);
    const rx2 = Math.max(...xs), ry2 = Math.max(...ys);
    let n = 0;
    for (const f of view.figures.data) {
        if (!f.cell || f === src || f === tgt) continue;
        const b = f.cell.getBBox();
        if (rx < b.x - 5 && rx2 > b.x + b.width + 5 && ry < b.y - 5 && ry2 > b.y + b.height + 5) n++;
    }
    return n;
}

function placePin(view, line, pin, placed) {
    let best = null;
    let bestCost = Infinity;
    let bestWraps = Infinity;
    for (const { route, level } of pinRoutes(view, line, pin)) {
        if (routeBlocked(view, line, route)) continue;
        const cost = conflictCost(route, line, placed);
        // among conflict-free candidates, prefer routes that do not wrap
        // around other node boxes
        const wraps = cost === 0 ? wrapsAround(view, line, route) : Infinity;
        if (cost < bestCost || (cost === bestCost && wraps < bestWraps)) {
            bestCost = cost; bestWraps = wraps; best = { route, level };
        }
        if (cost === 0 && wraps === 0) break;
    }
    return best ? { route: best.route, cost: bestCost, level: best.level } : null;
}

// Place all items in the given order; each takes the lowest-offset route with
// the least collinear overlap against everything placed so far.
function placeAll(view, items, obstacles, ordered, span) {
    const placed = obstacles.slice();
    const finals = new Map();
    const costOf = new Map();
    let cost = 0;
    let outward = 0;
    for (const item of ordered) {
        let best = null;
        for (const pin of item.cands) {
            const r = placePin(view, item.line, pin, placed);
            if (r && (!best || r.cost < best.cost)) best = r;
        }
        if (best) {
            placed.push({ route: best.route, line: item.line });
            finals.set(item.line, best.route);
            costOf.set(item.line, best.cost);
            cost += best.cost;
            outward += span(item.cands[0]) * best.level;
        }
    }
    return { finals, cost, outward, costOf };
}

let spreading = false;

export function spreadParallelEdges() {
    if (!spreadEnabled) return;
    const view = app.view;
    const graph = view.graph;
    const lines = view.lines.data;
    // managed edges: tagged 'spread' (orthogonal router), plus any other
    // non-manual straight edge whose current route actually overlaps another
    // line — those get aligned too, and only those
    const routes0 = new Map();
    for (const l of lines) {
        const r = edgeRoute(graph, l);
        if (r) routes0.set(l, r);
    }
    const overlapsAny = (l) => {
        const r = routes0.get(l);
        if (!r) return false;
        for (const o of lines) {
            if (o === l) continue;
            const r2 = routes0.get(o);
            if (r2 && routesOverlap(r, r2)) return true;
        }
        return false;
    };
    // connector-agnostic: the spread pins vertices on the router polyline and
    // leaves the connector alone (any connector renders the pinned route)
    const edges = lines.filter((l) => l.sourcePort && l.targetPort && !l.cell.getProp('manual')
        && (l.cell.getProp('spread') === true
            || (SPREADABLE_ROUTERS.has(l.cell.getRouter().name) && l.cell.getProp('spread') !== false)
            || (l.cell.getRouter().name === 'normal' && l.cell.getVertices().length === 0 && overlapsAny(l))));
    if (!edges.length) return;

    spreading = true;
    graph.disableHistory();
    try {
        // 1. reset pins so the base routes can be measured (remember the
        //    native router so the spread can be undone when the setting is off)
        for (const line of edges) {
            if (!line.cell.getProp('spreadFrom')) {
                line.cell.setProp('spreadFrom', (line.cell.getRouter() || {}).name || defaultRouterName);
            }
            line.cell.setRouter({ name: 'manhattan' });
            line.cell.setVertices([]);
        }
        // 2. measure base routes and build pin candidates for each edge
        const items = [];
        for (const line of edges) {
            const base = edgeRoute(graph, line);
            if (!base) continue;
            const cands = pinCandidates(view, line, base);
            if (cands.length) items.push({ line, cands });
        }
        // 3. fixed obstacles: routes of all lines that are not pinned
        const pinnedLines = new Set(items.map((it) => it.line));
        const placed = [];
        for (const l of lines) {
            if (pinnedLines.has(l)) continue;
            const r = edgeRoute(graph, l);
            if (r) placed.push({ route: r, line: l });
        }
        // 4. place every link on the lowest offset whose FINAL route overlaps
        //    nothing placed so far — non-colliding links stay on the shared
        //    midline (offset 0), colliding ones step out by SPREAD_STEP.
        //    Placement runs under two orderings (longest-span first and
        //    shortest-span first); least total overlap wins, ties prefer
        //    longer links on more outward levels. A repair pass places
        //    conflicted links first if anything still overlaps.
        const span = (c) => c.straight ? 0 : Math.abs(c.route[0][c.axis === 'x' ? 'y' : 'x']
            - c.route[c.route.length - 1][c.axis === 'x' ? 'y' : 'x']);
        const bySpanDesc = (a, b) => span(b.cands[0]) - span(a.cands[0]);
        const candidates = [
            placeAll(view, items, placed, [...items].sort(bySpanDesc), span),
            placeAll(view, items, placed, [...items].sort((a, b) => -bySpanDesc(a, b)), span),
        ];
        let best = candidates[0];
        for (const r of candidates) {
            if (r.cost < best.cost || (r.cost === best.cost && r.outward > best.outward)) best = r;
        }
        if (best.cost > 0) {
            const repair = [...items].sort((a, b) => (best.costOf.get(b.line) || 0) - (best.costOf.get(a.line) || 0));
            const r = placeAll(view, items, placed, repair, span);
            if (r.cost < best.cost || (r.cost === best.cost && r.outward > best.outward)) best = r;
        }
        for (const item of items) item.final = best.finals.get(item.line) || null;
        // 5. apply: everything renders through the pinned vertices with the
        //    straight router, so the rendered path is exactly the measured one
        for (const item of items) {
            if (!item.final) continue;
            const r = item.final;
            const collinear = r.every((p) => Math.abs(p.y - r[0].y) < 0.5)
                || r.every((p) => Math.abs(p.x - r[0].x) < 0.5);
            item.line.cell.setRouter({ name: 'normal' });
            item.line.cell.setVertices(collinear ? [] : r.slice(1, -1));
            item.line.cell.setProp('spread', true);
        }
    } finally {
        graph.enableHistory();
        spreading = false;
    }
}

let spreadQueued = false;
function scheduleSpread() {
    if (!spreadEnabled || spreadQueued || spreading) return;
    spreadQueued = true;
    requestAnimationFrame(() => {
        spreadQueued = false;
        spreadParallelEdges();
    });
}

function validatePortPair(sp, tp) {
    const sSwitch = sp.owner instanceof SwitchShape;
    const tSwitch = tp.owner instanceof SwitchShape;
    if (sSwitch && tSwitch) return false;
    if (sSwitch || tSwitch) {
        // switch data ports only connect to Xilinx nodes
        const other = sSwitch ? tp : sp;
        const node = other.owner instanceof ChannelShape ? other.owner.getFPGA().getNode() : null;
        return node ? node.getType() === 'Xilinx' : false;
    }
    return true; // channel to channel
}

function onPortDragStart(cell, portId) {
    const pw = app.view.portWrappers.get(`${cell.id}|${portId}`);
    if (!pw) return;
    dragState.active = true;
    dragState.port = pw;
    const figures = app.view.figures.data;

    if (pw.owner instanceof ChannelShape) {
        if (pw.owner.getFPGA().getNode().getType() == 'Intel') {
            toggle_all_switch_ports(figures, false);
        }
        // show the sibling channel so a loopback can be drawn onto it
        const sib = pw.owner.siblingChannel;
        if (sib) {
            sib.setVisible(true);
            sib.hybridPorts.data[0].setVisible(true);
        }
    } else if (pw.owner instanceof SwitchShape) {
        toggle_all_intel_ports(figures, false);
    }
}

function onPortDragEnd() {
    if (!dragState.active) return;
    dragState.active = false;
    const pw = dragState.port;
    dragState.port = null;
    const figures = app.view.figures.data;

    if (pw.owner instanceof ChannelShape) {
        if (pw.owner.getFPGA().getNode().getType() == 'Intel') {
            toggle_all_switch_ports(figures, true);
        }
        const sib = pw.owner.siblingChannel;
        if (sib && sib.hybridPorts.data[0].connections.data.length === 0) {
            sib.setVisible(false);
            sib.hybridPorts.data[0].setVisible(false);
        }
    } else if (pw.owner instanceof SwitchShape) {
        toggle_all_intel_ports(figures, true);
    }
}

function onEdgeConnected(conn) {
    // cell:added fired when the temporary drag edge was created, before the
    // target was set — queue a spread pass explicitly so this edge is managed
    scheduleSpread();
    for (const pw of [conn.sourcePort, conn.targetPort]) {
        if (!pw) continue;
        pw.setVisible(false);
        const owner = pw.owner;
        if (owner instanceof ChannelShape && owner.siblingChannel) {
            owner.siblingChannel.setVisible(false);
        }
    }
    // loopback (both ends on the same channel position): draw a small loop so
    // the connection stays visible
    const s = conn.start, t = conn.end;
    if (s && t && Math.abs(s.x - t.x) < 1 && Math.abs(s.y - t.y) < 1) {
        conn.setVertices([
            { x: s.x + 25, y: s.y - 5 },
            { x: s.x + 25, y: s.y - 30 },
            { x: s.x - 25, y: s.y - 30 },
            { x: s.x - 25, y: s.y - 5 },
        ]);
        conn.cell.setProp('manual', true);
    }
}

function onEdgeDisconnected(conn) {
    for (const pw of [conn.sourcePort, conn.targetPort]) {
        if (!pw) continue;
        pw.setVisible(true);
        const owner = pw.owner;
        if (owner instanceof ChannelShape) {
            if (owner.siblingChannel) owner.siblingChannel.setVisible(false);
            else owner.setVisible(false);
        }
    }
}

// Right-click menu on connections: colors, router, delete.
function showEdgeMenu(e, conn) {
    const clientX = e.clientX ?? e.originalEvent?.clientX ?? 0;
    const clientY = e.clientY ?? e.originalEvent?.clientY ?? 0;
    openCustomMenu('.custom-menu.edge', clientX, clientY, (action) => {
        const targets = app.view.lines.data.filter((l) => l === conn || l.isSelected());
        for (const line of targets) {
            switch (action) {
                case 'red': case 'yellow': case 'green': case 'blue':
                    line.setColor(ColorEnum[action]);
                    break;
                case 'direct':
                    applyDirectRouter(line);
                    break;
                case 'default':
                    line.setRouting(defaultRouterName, defaultConnectorName);
                    break;
                case 'delete': {
                    const cmd = new CommandDelete(line);
                    app.view.getCommandStack().execute(cmd);
                    break;
                }
            }
        }
    }, { intelOnly: false });
}
