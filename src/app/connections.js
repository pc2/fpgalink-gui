import { Edge, Graph, Path } from '@antv/x6';
import { app } from './state.js';
import { ColorEnum, hexToRgb } from './enums.js';
import { SwitchShape, ChannelShape } from './shapes.js';
import {
    openCustomMenu, pickColor,
} from './util.js';
import { CommandDelete, undoStep } from './commands.js';

const UP = 0, RIGHT = 1, DOWN = 2, LEFT = 3;
const MINDIST = 50;
const TOL = 0.1;

// Side of the node box the point p sits on (ports lie on their node's edge).
function sideOf(box, p) {
    const d = [p.y - box.y, box.x + box.width - p.x, box.y + box.height - p.y, p.x - box.x];
    let dir = UP;
    for (let i = 1; i < 4; i++) if (d[i] < d[dir]) dir = i;
    return dir;
}

// Direction a free end (edge being dragged) faces: towards the other end.
function facing(p, other) {
    const dx = other.x - p.x, dy = other.y - p.y;
    if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? RIGHT : LEFT;
    return dy >= 0 ? DOWN : UP;
}

// Orthogonal bend points between two points that each leave in a fixed
// direction (draw2d ManhattanConnectionRouter). Ignores obstacles, so equal
// port constellations always give equal shapes. Returns the points in order
// to -> from, both ends included.
function manhattan(fromPt, fromDir, toPt, toDir, out = []) {
    const xDiff = fromPt.x - toPt.x;
    const yDiff = fromPt.y - toPt.y;
    if (xDiff * xDiff < TOL * TOL && yDiff * yDiff < TOL * TOL) {
        out.push({ x: toPt.x, y: toPt.y });
        return out;
    }
    let point, dir;
    const horizontal = fromDir === LEFT || fromDir === RIGHT;
    // s: sign of the leaving direction along its axis
    const s = fromDir === RIGHT || fromDir === DOWN ? 1 : -1;
    // along/across: offsets from -> to, along the leaving axis and across it
    const along = horizontal ? -xDiff : -yDiff;
    const across = horizontal ? -yDiff : -xDiff;
    const opposite = (fromDir + 2) % 4;
    const at = (a) => (horizontal ? { x: a, y: fromPt.y } : { x: fromPt.x, y: a });
    const fromA = horizontal ? fromPt.x : fromPt.y;
    const toA = horizontal ? toPt.x : toPt.y;
    if (along * s > 0 && across * across < TOL && toDir === opposite) {
        point = toPt;
        dir = toDir;
    } else {
        // direction the target is entered from when coming across
        const entering = horizontal ? (across > 0 ? UP : DOWN) : (across > 0 ? LEFT : RIGHT);
        if (along * s < 0) {
            point = at(fromA + s * MINDIST);
        } else if (across !== 0 && toDir === entering) {
            point = at(toA);
        } else if (fromDir === toDir) {
            point = at((s > 0 ? Math.max(fromA, toA) : Math.min(fromA, toA)) + s * MINDIST);
        } else {
            point = at(fromA + along / 2);
        }
        dir = horizontal ? (across < 0 ? UP : DOWN) : (across < 0 ? LEFT : RIGHT);
    }
    manhattan(point, dir, toPt, toDir, out);
    out.push(fromPt);
    return out;
}

function endDirection(view, anchor, other) {
    return view && view.cell.isNode() ? sideOf(view.cell.getBBox(), anchor) : facing(anchor, other);
}

// Router 'draw2d': the bend points draw2d's Manhattan/Spline routers use.
// Explicit vertices (torus view, loopbacks) are passed through unchanged.
Graph.registerRouter('draw2d', (vertices, options, edgeView) => {
    if (vertices.length > 0) return vertices;
    const from = edgeView.sourceAnchor, to = edgeView.targetAnchor;
    const pts = manhattan(
        to, endDirection(edgeView.targetView, to, from),
        from, endDirection(edgeView.sourceView, from, to),
    );
    return pts.slice(1, -1);
}, true);

// Connector 'spline': uniform cubic B-spline with the route points as control
// points (draw2d CubicSpline), emitted as exact Bezier segments. The curve
// approximates the bend points instead of passing through them; a route
// without bends is a straight line.
Graph.registerConnector('spline', (sourcePoint, targetPoint, routePoints, options = {}) => {
    const pts = [sourcePoint, ...routePoints, targetPoint];
    const f = (v) => Math.round(v * 100) / 100;
    let d = `M ${f(sourcePoint.x)} ${f(sourcePoint.y)}`;
    if (pts.length > 2) {
        const cp = [pts[0], ...pts, pts[pts.length - 1]];
        const mix = (a, wa, b, wb, c, wc) => `${f((a.x * wa + b.x * wb + c.x * wc) / 6)} ${f((a.y * wa + b.y * wb + c.y * wc) / 6)}`;
        d += ` L ${mix(cp[0], 1, cp[1], 4, cp[2], 1)}`;
        for (let i = 1; i < cp.length - 2; i++) {
            const [, p1, p2, p3] = cp.slice(i - 1, i + 3);
            d += ` C ${mix(p1, 4, p2, 2, p3, 0)} ${mix(p1, 2, p2, 4, p3, 0)} ${mix(p1, 1, p2, 4, p3, 1)}`;
        }
    }
    d += ` L ${f(targetPoint.x)} ${f(targetPoint.y)}`;
    return options.raw ? Path.parse(d) : d;
}, true);

// Selectable routings, named like the draw2d routers on master.
export const ROUTINGS = {
    spline: { router: 'draw2d', connector: 'spline' },
    manhattan: { router: 'draw2d', connector: 'rounded' },
    bridged: { router: 'draw2d', connector: 'jumpover' },
    direct: { router: 'normal', connector: 'normal' },
};

let defaultRouterName = ROUTINGS.spline.router;
let defaultConnectorName = ROUTINGS.spline.connector;
// Select a named routing (key of ROUTINGS) as the default for new connections.
export function selectRouting(name) {
    const select = document.getElementById('connection_router');
    select.value = name;
    select.dataset.routing = name;
    setDefaultRouting(ROUTINGS[name].router, ROUTINGS[name].connector);
}

export function setDefaultRouting(router, connector) {
    if (router) defaultRouterName = router;
    if (connector) defaultConnectorName = connector;
    if (app.view) app.view.defaultEdgeRoute = { router: { name: defaultRouterName }, connector: { name: defaultConnectorName } };
}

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
            // wrap an existing X6 edge (created by interactive connecting)
            this.cell = source;
        } else {
            const r = routing || { router: defaultRouterName, connector: defaultConnectorName };
            const stroke = color || ColorEnum.green;
            this.cell = Edge.create({
                shape: 'fpga-link',
                zIndex: 9999,
                source: { cell: source.owner.cell, port: source.id },
                target: { cell: targetPort.owner.cell, port: targetPort.id },
                router: { name: r.router },
                connector: { name: r.connector },
                attrs: { line: { stroke: stroke.startsWith('#') ? stroke : '#' + stroke } },
            });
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
        this.cell.attr('line/stroke', hex.startsWith('#') ? hex : '#' + hex);
    }
    getColor() { return hexToRgb(this.cell.attr('line/stroke') || ColorEnum.green); }

    // Set router/connector by their native X6 names. keepVertices is internal
    // (torus view drives the straight router through manual vertices).
    setRouting(routerName, connectorName, keepVertices, options) {
        if (!routerName) routerName = (this.cell.getRouter() || {}).name || defaultRouterName;
        if (!connectorName) connectorName = (this.cell.getConnector() || {}).name || defaultConnectorName;
        this.cell.setRouter({ name: routerName }, options);
        this.cell.setConnector({ name: connectorName }, options);
        if (!keepVertices) this.cell.setVertices([], options);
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
            this.setRouting(attr.router, attr.connector, attr.keepVertices, attr.options);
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

    graph.on('node:port:mousedown', ({ cell, port }) => {
        if (!app.readOnly) onPortDragStart(cell, port);
    });
    window.addEventListener('mouseup', () => onPortDragEnd());

    // a global routing change tags its edge changes with { routing: { prev, next } }
    const afterHistory = (cmds, revert) => {
        const tag = cmds?.find((c) => c.options?.routing)?.options.routing;
        if (tag) selectRouting(revert ? tag.prev : tag.next);
        syncPortVisibility(view);
    };
    graph.on('history:undo', ({ cmds }) => afterHistory(cmds, true));
    graph.on('history:redo', ({ cmds }) => afterHistory(cmds, false));

    initHover(view);

    // left click selects (view.onCellClick runs first), right click selects
    // unless the link is already part of the selection; both open the link menu
    graph.on('edge:click', ({ e, edge }) => {
        const conn = view.edgeWrappers.get(edge);
        if (conn && conn.isSelected() && !app.readOnly) showEdgeMenu(e, conn);
    });
    graph.on('edge:contextmenu', ({ e, edge }) => {
        e.preventDefault?.();
        const conn = view.edgeWrappers.get(edge);
        if (!conn || app.readOnly) return;
        if (!conn.isSelected()) {
            if (!(e.shiftKey || e.ctrlKey || e.metaKey)) view.clearSelection();
            view.select(conn);
        }
        showEdgeMenu(e, conn);
    });
}

// Hovering a link, or a figure with links, highlights those links like a selection.
function initHover(view) {
    const graph = view.graph;
    let hovered = [];
    // hovered links are drawn on top; their DOM position is restored afterwards
    let raised = [];
    const highlight = (edges) => {
        for (const e of hovered) graph.findView(e)?.removeClass('hovered');
        for (const { el, parent, next } of raised.reverse()) {
            if (el.parentNode !== parent) continue;
            if (next && next.parentNode === parent) parent.insertBefore(el, next);
        }
        raised = [];
        hovered = edges;
        for (const e of hovered) {
            const v = graph.findView(e);
            if (!v) continue;
            v.addClass('hovered');
            const el = v.container, parent = el.parentNode;
            if (!parent) continue;
            raised.push({ el, parent, next: el.nextSibling });
            parent.appendChild(el);
        }
    };
    const edgesOf = (node) => {
        const w = view.cellWrappers.get(node);
        // a channel is drawn as two stacked boxes; links may end on either
        if (w instanceof ChannelShape && w.siblingChannel) {
            return [w, w.siblingChannel].flatMap((c) => graph.getConnectedEdges(c.cell));
        }
        return graph.getConnectedEdges(node, { deep: true });
    };
    // follows the cell under the pointer: raising a link under the pointer
    // breaks the browser's enter/leave events for it
    let source = null;
    const update = (target) => {
        const id = target?.closest?.('.x6-cell')?.getAttribute('data-cell-id') || null;
        if (id === source) return;
        source = id;
        const cell = id && graph.getCellById(id);
        highlight(!cell ? [] : cell.isEdge() ? [cell] : edgesOf(cell));
    };
    graph.container.addEventListener('mousemove', (e) => update(e.target), true);
    graph.container.addEventListener('mouseleave', () => update(null));
}

function validatePortPair(sp, tp) {
    return !(sp.owner instanceof SwitchShape && tp.owner instanceof SwitchShape);
}

function onPortDragStart(cell, portId) {
    const pw = app.view.portWrappers.get(`${cell.id}|${portId}`);
    if (!pw) return;
    dragState.active = true;
    dragState.port = pw;
    syncPortVisibility(app.view);
}

function onPortDragEnd() {
    if (!dragState.active) return;
    dragState.active = false;
    dragState.port = null;
    syncPortVisibility(app.view);
}

function onEdgeConnected(conn) {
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
    }
    syncPortVisibility(app.view);
}

function onEdgeDisconnected() {
    syncPortVisibility(app.view);
}

// Port and channel visibility follow from the edges alone: connected ports are
// hidden, a channel shows its sibling box unless its primary port is in use,
// and the primary box only appears while a loopback is being dragged from the
// sibling. Changes are tagged so the history skips them.
export function syncPortVisibility(view) {
    const graph = view.graph;
    const connected = new Set();
    for (const edge of graph.getEdges()) {
        const ends = [edge.getSource(), edge.getTarget()];
        if (!ends.every((e) => e && e.cell && e.port)) continue;
        for (const e of ends) connected.add(`${typeof e.cell === 'string' ? e.cell : e.cell.id}|${e.port}`);
    }
    const isConnected = (pw) => connected.has(`${pw.owner.cell.id}|${pw.id}`);
    const options = { derived: true };
    const visit = (w) => {
        if (!graph.hasCell(w.cell)) return;
        for (const pw of w.hybridPorts.data) pw.setVisible(!isConnected(pw), options);
        if (w instanceof ChannelShape && w.siblingChannel) {
            const primary = w.isPrimary ? w : w.siblingChannel;
            const sibling = primary.siblingChannel;
            const free = !isConnected(primary.port) && !isConnected(sibling.port);
            const dragging = dragState.active && dragState.port?.owner === sibling;
            if (w === primary) w.setVisible(free && dragging, options);
            else w.setVisible(!isConnected(primary.port), options);
        }
        for (const child of w.childWrappers.values()) visit(child);
    };
    for (const w of view.figures.data) visit(w);
}

// Right-click menu on connections: colors, router, delete.
function showEdgeMenu(e, conn) {
    const clientX = e.clientX ?? e.originalEvent?.clientX ?? 0;
    const clientY = e.clientY ?? e.originalEvent?.clientY ?? 0;
    openCustomMenu('.custom-menu.edge', clientX, clientY, (action) => {
        const targets = app.view.lines.data.filter((l) => l === conn || l.isSelected());
        if (action === 'custom') {
            pickColor(conn.cell.attr('line/stroke'), clientX, clientY)
                .then((hex) => undoStep(() => targets.forEach((line) => line.setColor(hex))));
            return;
        }
        undoStep(() => targets.forEach((line) => {
            switch (action) {
                case 'red': case 'yellow': case 'green': case 'blue':
                    line.setColor(ColorEnum[action]);
                    break;
                case 'spline': case 'manhattan': case 'bridged': case 'direct':
                    line.setRouting(ROUTINGS[action].router, ROUTINGS[action].connector);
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
        }));
    });
}
