import { Graph, Edge } from '@antv/x6';
import { History } from '@antv/x6-plugin-history';
import { Export } from '@antv/x6-plugin-export';
import { app } from './state.js';

// Mimics the small part of draw2d's Set API that the app code relies on.
export class FigureSet {
    constructor(data = []) {
        this.data = data;
    }
    getSize() { return this.data.length; }
    get(i) { return this.data[i]; }
    each(cb) { this.data.forEach((f, i) => cb(i, f)); }
    clone() { return new FigureSet([...this.data]); }
    map(cb) { return new FigureSet(this.data.map((f, i) => cb(f, i))); }
    asArray() { return [...this.data]; }
}

// A port on a figure (draw2d Port facade over an X6 port).
export class Port {
    constructor(owner, portId, name) {
        this.owner = owner;          // figure wrapper
        this.id = portId;
        this.name = name;
        this.connections = new FigureSet();
        this.maxFanOut = Infinity;
        this.visible = true;
    }
    get parent() { return this.owner; }
    getParent() { return this.owner; }
    getConnections() { return this.connections; }
    setMaxFanOut(n) { this.maxFanOut = n; }
    setVisible(v, options) {
        this.visible = v;
        const cell = this.owner.cell;
        if (cell && cell.isNode() && (cell.portProp(this.id, 'attrs/portBody/display') !== 'none') !== v) {
            cell.portProp(this.id, 'attrs/portBody/display', v ? null : 'none', options);
        }
    }
    setBackgroundColor(color) {
        this.owner.cell.portProp(this.id, 'attrs/portBody/fill', color);
    }
    setColor(color) {
        this.owner.cell.portProp(this.id, 'attrs/portBody/stroke', color);
    }
}

export class View {
    constructor(container) {
        this.container = container;
        this.figures = new FigureSet();   // app.view.figures.data is used directly
        this.lines = new FigureSet();     // app.view.getLines()
        this.cellWrappers = new Map();    // X6 cell -> figure/connection wrapper
        this.portWrappers = new Map();    // `${cell.id}|${portId}` -> Port
        this.edgeWrappers = new Map();    // X6 edge cell -> HoverConnection wrapper
        this.wrappersById = new Map();    // cell id -> wrapper, survives undo/redo
        this.selected = [];
        this.gridEnabled = true;
        this.wrapEdge = (cell) => cell;   // set by connections.js
        this.onSelectListeners = [];

        this.graph = new Graph({
            container,
            width: 3000,
            height: 3000,
            // synchronous rendering keeps tests and export updates deterministic
            async: false,
            grid: { size: 10, visible: true, type: 'dot', args: { color: '#e0e0e0' } },
            interacting: (cellView) => (app.readOnly ? false : {
                nodeMovable: !cellView.cell.getParent(),
            }),
            connecting: {
                snap: false,
                allowBlank: false,
                allowLoop: false,
                allowNode: false,
                allowEdge: false,
                // 'anchor' makes edges end exactly at the port position (the box
                // edge); 'boundary' would leave a gap the size of the port circle.
                connectionPoint: 'anchor',
                // NOTE: X6 does not apply connecting.router to edges returned by
                // createEdge; the default route is injected via defaultEdgeRoute
                // (set by connections.js).
                createEdge: () => {
                    const meta = {
                        shape: 'fpga-link',
                        zIndex: 9999,
                        attrs: {
                            line: {
                                stroke: '#b9dd69',
                                strokeWidth: 3,
                                strokeLinejoin: 'round',
                                targetMarker: null,
                            },
                        },
                    };
                    if (this.defaultEdgeRoute) {
                        meta.router = this.defaultEdgeRoute.router;
                        meta.connector = this.defaultEdgeRoute.connector;
                    }
                    return Edge.create(meta);
                },
                validateMagnet: ({ cell, magnet }) => {
                    const portId = magnet.getAttribute('port');
                    const cellId = typeof cell === 'string' ? cell : cell.id;
                    const pw = this.portWrappers.get(`${cellId}|${portId}`);
                    return !!pw && pw.visible;
                },
                validateConnection: (args) => this.validateConnection(args),
            },
        });
        this.graph.use(new History({
            enabled: true,
            // port and channel visibility is derived from the edges, see syncPortVisibility
            beforeAddCommand: (event, args) => !args.options?.derived,
        }));
        this.graph.use(new Export());

        this.commandStack = new CommandStackFacade(this);

        this.graph.on('cell:added', ({ cell }) => this.onCellAdded(cell));
        this.graph.on('cell:changed', () => app.hooks?.cellChanged());
        this.graph.on('cell:removed', ({ cell }) => this.onCellRemoved(cell));
        this.graph.on('edge:connected', ({ edge }) => {
            const w = this.edgeWrappers.get(edge);
            if (w) app.hooks?.edgeConnected(w);
            // the temporary drag edge was already in the graph, so no
            // cell:added fires on drop — notify export updates explicitly
            app.hooks?.cellChanged();
        });
        this.graph.on('node:click', ({ cell, e }) => this.onCellClick(cell, e));
        this.graph.on('edge:click', ({ cell, e }) => this.onCellClick(cell, e));
        this.graph.on('blank:mousedown', ({ e }) => this.startRubberband(e));
        this.graph.on('node:mousedown', ({ node }) => this.startGroupDrag(node));
        this.graph.on('node:moving', ({ node }) => {
            if (this.gridEnabled) {
                const p = node.position();
                node.position(Math.round(p.x / 10) * 10, Math.round(p.y / 10) * 10);
            }
            this.moveGroup(node);
            app.overlay?.positionFor(this.cellWrappers.get(node));
        });
        this.graph.on('node:moved', ({ node }) => {
            this.groupDrag = null;
            app.overlay?.positionFor(this.cellWrappers.get(node));
        });
    }

    // Undo/redo re-creates removed cells from JSON with their old id: point
    // the existing wrapper at the new cell object.
    rebindWrapper(cell, map) {
        let w = map.get(cell);
        if (!w) {
            w = this.wrappersById.get(cell.id);
            if (w) {
                w.cell = cell;
                map.set(cell, w);
            }
        }
        return w;
    }

    onCellAdded(cell) {
        if (cell.isEdge()) {
            let w = this.rebindWrapper(cell, this.edgeWrappers);
            if (!w) {
                w = this.wrapEdge(cell);
                this.edgeWrappers.set(cell, w);
            }
            this.wrappersById.set(cell.id, w);
            if (!this.lines.data.includes(w)) this.lines.data.push(w);
            this.graph.findView(cell)?.addClass('draw2d_connection');
            this.registerEdgePorts(cell, w, +1);
            // note: no edgeConnected hook here — the temporary edge created
            // during an interactive drag also lands here; the hook fires on
            // the real 'edge:connected' event (drop on a valid target)
        } else {
            const w = this.rebindWrapper(cell, this.cellWrappers);
            // only top-level figures are listed in getFigures(); children are
            // embedded after being added, so decide via the wrapper, not the
            // cell's parent prop
            if (w && !w.parentWrapper) {
                if (!this.figures.data.includes(w)) this.figures.data.push(w);
                const view = this.graph.findView(cell);
                view?.addClass(w.viewClass || 'figure');
            }
        }
        app.hooks?.cellChanged();
    }

    onCellRemoved(cell) {
        if (cell.isEdge()) {
            const w = this.edgeWrappers.get(cell);
            if (w) {
                this.lines.data = this.lines.data.filter((l) => l !== w);
                this.registerEdgePorts(cell, w, -1);
                app.hooks?.edgeDisconnected(w);
            }
        } else {
            const w = this.cellWrappers.get(cell);
            if (w && !w.parentWrapper) {
                this.figures.data = this.figures.data.filter((f) => f !== w);
                this.selected = this.selected.filter((s) => s !== w);
                if (this.selected.length === 0) app.overlay?.hide();
            }
        }
        app.hooks?.cellChanged();
    }

    registerEdgePorts(edge, wrapper, dir) {
        for (const end of ['source', 'target']) {
            const point = edge[end === 'source' ? 'getSource' : 'getTarget']();
            const cellId = point && point.cell ? (typeof point.cell === 'string' ? point.cell : point.cell.id) : null;
            if (cellId && point.port) {
                const pw = this.portWrappers.get(`${cellId}|${point.port}`);
                if (pw) {
                    if (dir > 0) pw.connections.data.push(wrapper);
                    else pw.connections.data = pw.connections.data.filter((c) => c !== wrapper);
                }
                if (dir > 0) {
                    if (end === 'source') wrapper._sourcePort = pw; else wrapper._targetPort = pw;
                }
            }
        }
    }

    // Port connection rules (replaces the per-port dragstart/dragend hiding
    // plus draw2d's maxFanOut / type checks).
    validateConnection({ edge, sourceCell, targetCell, sourcePort, targetPort }) {
        const sid = typeof sourceCell === 'string' ? sourceCell : sourceCell.id;
        const tid = typeof targetCell === 'string' ? targetCell : targetCell.id;
        const sp = this.portWrappers.get(`${sid}|${sourcePort}`);
        const tp = this.portWrappers.get(`${tid}|${targetPort}`);
        if (!sp || !tp || !sp.visible || !tp.visible) return false;
        // the edge currently being dragged already sits on the source port
        const countFor = (pw) => pw.connections.data.filter((c) => c.cell !== edge).length;
        if (countFor(sp) >= sp.maxFanOut) return false;
        if (countFor(tp) >= tp.maxFanOut) return false;
        return app.hooks?.validateConnection(sp, tp) ?? true;
    }

    addFigure(wrapper, x, y) {
        wrapper.cell.position(x, y);
        if (typeof wrapper.layout === 'function') wrapper.layout(); // recompute child positions (absolute coords)
        wrapper.attach(this); // registers the wrapper, its child wrappers and all ports
        this.graph.addNode(wrapper.cell);
        for (const childCell of wrapper.allChildCells()) this.graph.addNode(childCell);
        // Embed only after all cells are in the model: Cell.embed needs
        // cell.model set to keep the parent's children list consistent.
        const embedAll = (w) => {
            for (const childWrapper of w.childWrappers.values()) {
                w.cell.embed(childWrapper.cell);
                embedAll(childWrapper);
            }
        };
        embedAll(wrapper);
    }

    removeFigure(wrapper) {
        // remove the figure, its embedded children and all connected edges
        const cells = [wrapper.cell, ...wrapper.allChildCells()];
        const edges = new Set();
        for (const c of cells) {
            for (const e of this.graph.getConnectedEdges(c)) edges.add(e);
        }
        this.graph.removeCells([...cells, ...edges], { deep: true });
    }

    addLine(wrapper) {
        this.edgeWrappers.set(wrapper.cell, wrapper);
        this.graph.addEdge(wrapper.cell);
        app.hooks?.edgeConnected(wrapper); // programmatic add: no edge:connected event
    }

    removeLine(wrapper) {
        this.graph.removeCell(wrapper.cell);
    }

    // Selection (replaces draw2d SelectionPolicy + the "select" event).
    onCellClick(cell, e) {
        if (app.readOnly) return;
        let w = this.cellWrappers.get(cell) || this.edgeWrappers.get(cell);
        if (!w) return;
        // clicks on embedded children (fpga/channel) select the top-level figure
        while (w.parentWrapper) w = w.parentWrapper;
        if (e.ctrlKey || e.metaKey || e.shiftKey) {
            if (this.selected.includes(w)) this.unselect(w);
            else this.select(w);
        } else {
            this.clearSelection();
            this.select(w);
        }
    }

    // Dragging a selected figure moves the whole selection along.
    startGroupDrag(cell) {
        const w = this.cellWrappers.get(cell);
        this.groupDrag = null;
        if (!w || w.parentWrapper || !this.selected.includes(w)) return;
        const others = this.selected.filter((s) => s !== w && !s.isConnection);
        if (!others.length) return;
        this.groupDrag = {
            lead: cell,
            start: { ...cell.position() },
            others: others.map((s) => ({ cell: s.cell, start: { ...s.cell.position() } })),
        };
    }

    moveGroup(cell) {
        const drag = this.groupDrag;
        if (!drag || drag.lead !== cell) return;
        const p = cell.position();
        const dx = p.x - drag.start.x, dy = p.y - drag.start.y;
        for (const o of drag.others) {
            const cur = o.cell.position();
            o.cell.translate(o.start.x + dx - cur.x, o.start.y + dy - cur.y);
        }
    }

    // Box selection on the blank canvas; shift/ctrl/cmd adds to the selection.
    startRubberband(e) {
        if (!(e.shiftKey || e.ctrlKey || e.metaKey)) this.clearSelection();
        if (app.readOnly) return;
        const x0 = e.clientX, y0 = e.clientY;
        const box = document.createElement('div');
        box.className = 'rubberband';
        document.body.appendChild(box);
        const rect = (ev) => ({
            left: Math.min(x0, ev.clientX), top: Math.min(y0, ev.clientY),
            right: Math.max(x0, ev.clientX), bottom: Math.max(y0, ev.clientY),
        });
        const onMove = (ev) => {
            const r = rect(ev);
            Object.assign(box.style, {
                left: r.left + 'px', top: r.top + 'px',
                width: (r.right - r.left) + 'px', height: (r.bottom - r.top) + 'px',
            });
        };
        const onUp = (ev) => {
            window.removeEventListener('mousemove', onMove, true);
            window.removeEventListener('mouseup', onUp, true);
            box.remove();
            const r = rect(ev);
            if (r.right - r.left < 3 && r.bottom - r.top < 3) return;
            const a = this.graph.clientToLocal(r.left, r.top);
            const b = this.graph.clientToLocal(r.right, r.bottom);
            for (const w of this.figures.data) {
                const bb = w.cell.getBBox();
                const hit = bb.x < b.x && bb.x + bb.width > a.x && bb.y < b.y && bb.y + bb.height > a.y;
                if (hit && !this.selected.includes(w)) this.select(w);
            }
        };
        // capture phase: X6 stops mouseup from bubbling
        window.addEventListener('mousemove', onMove, true);
        window.addEventListener('mouseup', onUp, true);
    }

    select(w) {
        if (!this.selected.includes(w)) this.selected.push(w);
        const view = this.graph.findView(w.cell);
        view?.addClass('selected');
        app.overlay?.showFor(w);
        this.onSelectListeners.forEach((cb) => cb(this, { figure: w }));
    }

    unselect(w) {
        this.selected = this.selected.filter((s) => s !== w);
        const view = this.graph.findView(w.cell);
        view?.removeClass('selected');
        if (this.selected.length === 0) app.overlay?.hide();
        else app.overlay?.showFor(this.selected[this.selected.length - 1]);
    }

    clearSelection() {
        for (const w of [...this.selected]) {
            const view = this.graph.findView(w.cell);
            view?.removeClass('selected');
        }
        this.selected = [];
        app.overlay?.hide();
        this.onSelectListeners.forEach((cb) => cb(this, { figure: null }));
    }

    on(evt, cb) {
        if (evt === 'select') this.onSelectListeners.push(cb);
        else this.graph.on(evt, cb);
    }

    getFigures() { return this.figures; }
    getLines() { return this.lines; }
    getCommandStack() { return this.commandStack; }

    getNextNodeIndex() {
        return this.figures.data.filter((f) => f.NAME === 'NodeShape').length;
    }

    getSwitchNameNew() {
        const numnodes = this.figures.data.filter((f) => f.NAME === 'SwitchShape').length;
        return "Ethernet Switch " + (numnodes < 10 ? "0" : "") + numnodes;
    }

    setGridEnabled(on) {
        this.gridEnabled = on;
        if (on) this.graph.grid.show();
        else this.graph.grid.hide();
    }

    getWidth() { return 3000; }
    getHeight() { return 3000; }
}

// draw2d command stack facade over the X6 history plugin.
export class CommandStackFacade {
    constructor(view) {
        this.view = view;
        this.listeners = [];
        view.graph.on('history:change', () => {
            const event = { isPostChangeEvent: () => true, getStack: () => this };
            for (const cb of this.listeners) {
                if (typeof cb === 'function') cb(event);
                else if (cb && typeof cb.stackChanged === 'function') cb.stackChanged(event);
            }
        });
    }
    execute(cmd) { cmd.execute(); }
    undo() { this.view.graph.undo(); }
    redo() { this.view.graph.redo(); }
    canUndo() { return this.view.graph.canUndo(); }
    canRedo() { return this.view.graph.canRedo(); }
    addEventListener(cb) { this.listeners.push(cb); }
    get undostack() { return this.view.graph.getPlugin('history')?.undoStack; }
    get redostack() { return this.view.graph.getPlugin('history')?.redoStack; }
}
