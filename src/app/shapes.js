import { Graph, Node } from '@antv/x6';
import { OrientationEnum, pad_node_name } from './enums.js';
import { nodeTypeId } from './nodetypes.js';
import { Port, FigureSet } from './view.js';
import { app } from './state.js';

// Layout metrics, taken from the exported example SVGs (east-oriented Intel node:
// node ~106x350, FPGA label 21.6, channel boxes 106.7x35.6).
export const NODE_LABEL_H = 24;
export const FPGA_LABEL_H = 22;
export const CH_W = 107;
export const CH_H = 36;

const PORT_MARKUP = [{ tagName: 'circle', selector: 'portBody', className: 'port-body' }];
const PORT_GROUP = {
    position: { name: 'absolute' },
    markup: PORT_MARKUP,
    attrs: {
        portBody: {
            r: 5,
            magnet: true,
            fill: '#9aa0a6',
            stroke: '#333333',
            strokeWidth: 1,
            style: { cursor: 'crosshair' },
        },
    },
};

Graph.registerNode('fpga-node', {
    inherit: 'rect',
    markup: [
        { tagName: 'rect', selector: 'body', className: 'node-body' },
        { tagName: 'rect', selector: 'labelBg' },
        { tagName: 'text', selector: 'label' },
    ],
    attrs: {
        body: { fill: '#dbddde', stroke: '#1b1b1b', strokeWidth: 2, rx: 3, ry: 3, refWidth: '100%', refHeight: '100%' },
        labelBg: { fill: '#1F96FF', stroke: '#1b1b1b', strokeWidth: 1, rx: 3, ry: 3, width: 0, height: NODE_LABEL_H, x: 0, y: 0 },
        // refX/refY null: the inherited standard-shape defaults would center the text via a transform.
        label: { x: 0, y: NODE_LABEL_H / 2, refX: null, refY: null, textAnchor: 'middle', dominantBaseline: 'central', fontSize: 12, fontWeight: 'bold', fill: '#000000', style: { cursor: 'text' } },
    },
    ports: { groups: { main: PORT_GROUP }, items: [] },
}, true);

Graph.registerNode('fpga', {
    inherit: 'rect',
    markup: [
        { tagName: 'rect', selector: 'body', className: 'fig-body' },
        { tagName: 'rect', selector: 'labelBg' },
        { tagName: 'text', selector: 'label' },
    ],
    attrs: {
        body: { fill: '#dbddde', stroke: '#303030', strokeWidth: 1, rx: 3, ry: 3, refWidth: '100%', refHeight: '100%' },
        labelBg: { fill: '#f7f7f7', stroke: 'none', width: 0, height: FPGA_LABEL_H, x: 0, y: 0 },
        label: { x: 0, y: FPGA_LABEL_H / 2, refX: null, refY: null, textAnchor: 'middle', dominantBaseline: 'central', fontSize: 12, fill: '#4a4a4a', style: { cursor: 'text' } },
    },
    ports: { groups: { main: PORT_GROUP }, items: [] },
}, true);

Graph.registerNode('channel', {
    inherit: 'rect',
    markup: [
        { tagName: 'rect', selector: 'body', className: 'channel-body' },
        { tagName: 'text', selector: 'text' },
    ],
    attrs: {
        body: { fill: 'transparent', stroke: '#1b1b1b', strokeWidth: 1, refWidth: '100%', refHeight: '100%' },
        text: { refX: '50%', refY: '50%', textAnchor: 'middle', dominantBaseline: 'central', fontSize: 12, fill: '#4a4a4a' },
    },
    ports: { groups: { main: PORT_GROUP }, items: [] },
}, true);

Graph.registerNode('switch', {
    inherit: 'rect',
    markup: [
        { tagName: 'rect', selector: 'body', className: 'fig-body' },
        { tagName: 'text', selector: 'text' },
    ],
    attrs: {
        body: { fill: '#dbddde', stroke: '#1b1b1b', strokeWidth: 1, rx: 3, ry: 3, refWidth: '100%', refHeight: '100%' },
        text: { refX: '50%', refY: '50%', textAnchor: 'middle', dominantBaseline: 'central', fontSize: 12, fill: '#000' },
    },
    ports: { groups: { main: PORT_GROUP }, items: [] },
}, true);

Graph.registerNode('label', {
    inherit: 'rect',
    markup: [
        { tagName: 'rect', selector: 'body', className: 'fig-body' },
        { tagName: 'text', selector: 'text' },
    ],
    attrs: {
        body: { fill: '#5b5b5b', stroke: '#5b5b5b', strokeWidth: 1, rx: 4, ry: 4, refWidth: '100%', refHeight: '100%' },
        text: { refX: '50%', refY: '50%', textAnchor: 'middle', dominantBaseline: 'central', fontSize: 12, fill: '#ffffff' },
    },
    ports: { groups: { main: PORT_GROUP }, items: [] },
}, true);

Graph.registerNode('torus-square', {
    inherit: 'rect',
    markup: [
        { tagName: 'rect', selector: 'body', className: 'torus-body' },
        { tagName: 'text', selector: 'mainLabel' },
        { tagName: 'text', selector: 't0' },
        { tagName: 'text', selector: 't1' },
        { tagName: 'text', selector: 't2' },
        { tagName: 'text', selector: 't3' },
    ],
    attrs: {
        body: { fill: '#ffffff', stroke: '#000', strokeWidth: 3, refWidth: '100%', refHeight: '100%', rx: 60, ry: 60 },
        mainLabel: { refX: '50%', refY: '50%', textAnchor: 'middle', dominantBaseline: 'central', fontSize: 12, fill: '#000' },
        t0: { x: 60, y: 10, textAnchor: 'middle', fontSize: 10, fill: '#000' },
        t1: { x: 60, y: 114, textAnchor: 'middle', fontSize: 10, fill: '#000' },
        t2: { x: 10, y: 64, textAnchor: 'middle', fontSize: 10, fill: '#000' },
        t3: { x: 110, y: 64, textAnchor: 'middle', fontSize: 10, fill: '#000' },
    },
    ports: { groups: { main: PORT_GROUP }, items: [] },
}, true);

Graph.registerEdge('fpga-link', {
    inherit: 'edge',
    markup: [
        { tagName: 'path', selector: 'wrap', groupSelector: 'lines', attrs: { fill: 'none', cursor: 'pointer', stroke: 'transparent', strokeLinecap: 'round' } },
        { tagName: 'path', selector: 'outline', groupSelector: 'lines', attrs: { fill: 'none', pointerEvents: 'none' } },
        { tagName: 'path', selector: 'line', groupSelector: 'lines', attrs: { fill: 'none', pointerEvents: 'none' } },
    ],
    attrs: {
        outline: {
            stroke: '#303030',
            strokeWidth: 5,
        },
        line: {
            stroke: '#b9dd69',
            strokeWidth: 3,
            strokeLinejoin: 'round',
            targetMarker: null,
        },
    },
}, true);

// ---------------------------------------------------------------------------
// Figure wrappers (draw2d figure facade)
// ---------------------------------------------------------------------------

export class FigureBase {
    constructor(cell, name, viewClass) {
        this.cell = cell;
        this.NAME = name;
        this.viewClass = viewClass;
        this.hybridPorts = new FigureSet();
        this.childWrappers = new Map(); // descendant X6 cell -> wrapper
        this.parentWrapper = null;
    }

    attach(view) {
        view.cellWrappers.set(this.cell, this);
        view.wrappersById.set(this.cell.id, this);
        for (const cw of this.childWrappers.values()) cw.attach(view);
        for (const p of this.allPorts()) {
            view.portWrappers.set(`${p.owner.cell.id}|${p.id}`, p);
        }
    }

    allChildCells() {
        const cells = [];
        const walk = (w) => {
            for (const cw of w.childWrappers.values()) {
                cells.push(cw.cell);
                walk(cw);
            }
        };
        walk(this);
        return cells;
    }

    allPorts() {
        const ports = [...this.hybridPorts.data];
        for (const cw of this.childWrappers.values()) ports.push(...cw.allPorts());
        return ports;
    }

    addPortToCell(portId, name, args, opts = {}) {
        this.cell.addPort({
            id: portId,
            group: 'main',
            args,
            attrs: opts.attrs || undefined,
        });
        const p = new Port(this, portId, name);
        if (opts.maxFanOut !== undefined) p.setMaxFanOut(opts.maxFanOut);
        if (opts.bgColor) p.setBackgroundColor(opts.bgColor);
        if (opts.color) p.setColor(opts.color);
        this.hybridPorts.data.push(p);
        return p;
    }

    // kept in cell data so undo/redo restores it
    get orientation() { return this.cell.getData()?.orientation; }
    set orientation(o) { this.cell.setData({ orientation: o }); }

    getHybridPort(i) { return this.hybridPorts.data[i]; }
    getPorts() { return this.hybridPorts; }
    getCanvas() { return app.view; }

    getConnections() {
        const conns = [];
        for (const p of this.allPorts()) conns.push(...p.connections.data);
        return new FigureSet(conns);
    }

    select() { app.view.select(this); }
    unselect() { app.view.unselect(this); }
    isSelected() { return app.view.selected.includes(this); }

    toFront() { this.cell.toFront(); }
    toBack() { this.cell.toBack(); }

    setPosition(x, y) { this.cell.position(x, y); app.overlay?.positionFor(this); }
    setX(x) { const p = this.cell.position(); this.cell.position(x, p.y); }
    setY(y) { const p = this.cell.position(); this.cell.position(p.x, y); }
    get x() { return this.cell.position().x; }
    get y() { return this.cell.position().y; }
    getAbsoluteX() { return this.cell.getBBox().x; }
    getAbsoluteY() { return this.cell.getBBox().y; }
    getWidth() { return this.cell.getSize().width; }
    getHeight() { return this.cell.getSize().height; }

    setVisible(v, options) {
        if (this.cell.isVisible() !== v) this.cell.setVisible(v, options);
    }

    applyAttr(attr) {
        if (attr.text !== undefined && this.setText) this.setText(attr.text);
        if (attr.color !== undefined && this.setColor) this.setColor(attr.color);
        if ((attr.router !== undefined || attr.connector !== undefined) && this.setRouting) this.setRouting(attr.router, attr.connector, attr.keepVertices);
    }
}

// Grey rectangle with one port; two instances are stacked per channel
// (primary hidden + visible sibling), mirroring the original structure that
// the topology code indexes via `channelIndex * 2 (+1)`.
export class ChannelShape extends FigureBase {
    constructor({ text, orientation, parentFPGA, siblingChannel = null, visible = true, stroke = 1 }) {
        const cell = Node.create({
            shape: 'channel',
            width: CH_W,
            height: CH_H,
            attrs: { body: { strokeWidth: stroke } },
        });
        super(cell, 'ChannelShape', 'ChannelShape');
        this.parentFPGA = parentFPGA;
        this.siblingChannel = siblingChannel;
        this.linksToChannel = undefined;
        this.connector = undefined;
        this.isDrawn = false;
        this.orientation = orientation;

        cell.attr('text/text', text);
        this.port = this.addPortToCell('inout', 'inout_' + cell.id, channelPortArgs(orientation), { maxFanOut: 1 });

        if (parentFPGA) {
            this.parentWrapper = parentFPGA;
            parentFPGA.childWrappers.set(cell, this);
            // NOTE: the actual embed happens in View.addFigure, after the cells
            // are added to the graph (X6's Cell.embed needs cell.model set to
            // maintain the parent's children list).
        }
        if (!visible) cell.hide();
    }

    getFPGA() { return this.parentFPGA; }
    getText() { return this.cell.attr('text/text'); }
    getName() { return this.getText(); }
    getOrientation() { return this.orientation; }
    setOrientation(o) {
        this.orientation = o;
        this.cell.portProp('inout', 'args', channelPortArgs(o));
    }
    setLinksToChannel(p) { this.linksToChannel = p; }
    getLinksToChannel() { return this.linksToChannel; }
    setConnector(c) { this.connector = c; }
    getConnector() { return this.connector; }
    setIsDrawn(v) { this.isDrawn = v; }
    getIsDrawn() { return this.isDrawn; }
}

function channelPortArgs(orientation) {
    switch (orientation) {
        case OrientationEnum.north: return { x: CH_W / 2, y: CH_H };
        case OrientationEnum.east: return { x: CH_W, y: CH_H / 2 };
        case OrientationEnum.south: return { x: CH_W / 2, y: 0 };
        case OrientationEnum.west: return { x: 0, y: CH_H / 2 };
    }
}

// White rectangle: FPGA label + row/column of channel pairs.
export class FPGAShape extends FigureBase {
    constructor({ index, orientation, channelsCount, parentNode }) {
        const cell = Node.create({ shape: 'fpga', width: CH_W, height: FPGA_LABEL_H + channelsCount * CH_H });
        super(cell, 'FPGAShape', 'FPGAShape');
        this.parentNode = parentNode;
        this.orientation = orientation;
        this.channels = [];

        cell.setData({ index, bdf: '' });
        this.updateLabel();
        for (let i = 0; i < channelsCount; i++) this.addChannel(i);
        this.layout();

        if (parentNode) {
            this.parentWrapper = parentNode;
            parentNode.childWrappers.set(cell, this);
            // NOTE: embedded in View.addFigure (see ChannelShape).
        }
    }

    addChannel(i) {
        const primary = new ChannelShape({
            text: "Channel " + i, orientation: this.orientation,
            parentFPGA: this, visible: false, stroke: 0,
        });
        const sibling = new ChannelShape({
            text: "Channel " + i, orientation: this.orientation,
            parentFPGA: this, siblingChannel: primary, visible: true, stroke: 1,
        });
        primary.siblingChannel = sibling;
        primary.isPrimary = true;
        this.channels.push(primary, sibling);
        this.positionChannel(i);
        return primary;
    }

    positionChannel(i) {
        const [primary, sibling] = [this.channels[i * 2], this.channels[i * 2 + 1]];
        let x, y;
        if (this.orientation == OrientationEnum.north || this.orientation == OrientationEnum.south) {
            x = i * CH_W;
            y = this.orientation == OrientationEnum.south ? 0 : FPGA_LABEL_H;
        } else {
            x = 0;
            y = FPGA_LABEL_H + i * CH_H;
        }
        // X6 v2 keeps embedded cells in absolute graph coordinates
        const fp = this.cell.position();
        primary.cell.position(fp.x + x, fp.y + y);
        sibling.cell.position(fp.x + x, fp.y + y);
    }

    layout() {
        const n = this.channels.length / 2;
        let w, h;
        if (this.orientation == OrientationEnum.north || this.orientation == OrientationEnum.south) {
            w = n * CH_W;
            h = FPGA_LABEL_H + CH_H;
        } else {
            w = CH_W;
            h = FPGA_LABEL_H + n * CH_H;
        }
        this.cell.resize(w, h);
        const labelAtBottom = this.orientation == OrientationEnum.south;
        this.cell.attr('labelBg', { x: 0, y: labelAtBottom ? h - FPGA_LABEL_H : 0, width: w, height: FPGA_LABEL_H });
        this.cell.attr('label', { x: w / 2, y: (labelAtBottom ? h - FPGA_LABEL_H : 0) + FPGA_LABEL_H / 2 });
        this.cell.attr('label/textWrap', { width: w - 6, height: FPGA_LABEL_H, ellipsis: true });
        for (let i = 0; i < n; i++) this.positionChannel(i);
    }

    getChannels() { return new FigureSet(this.channels); }

    getChannelFromFpgalink(string_channel, isSibling) {
        const num = parseInt(string_channel.substring(2)) * 2 + (isSibling ? 0 : 1);
        return this.channels[num];
    }

    getIndex() { return this.cell.getData().index; }
    getName() { return "acl" + this.getIndex(); }
    getBdf() { return this.cell.getData().bdf || ''; }
    setBdf(bdf) {
        this.cell.setData({ bdf });
        this.updateLabel();
    }
    // hostname:BDF of the physical FPGA, or '' while unmapped
    getPhysicalName() {
        const host = this.parentNode?.getHostname();
        const bdf = this.getBdf();
        return host && bdf ? `${host}:${bdf}` : '';
    }
    updateLabel() {
        this.cell.attr('label/text', this.getBdf() || "FPGA " + this.getIndex());
    }
    getNode() { return this.parentNode; }
    getOrientation() { return this.orientation; }
    setOrientation(o) {
        this.orientation = o;
        this.layout();
        for (const ch of this.channels) ch.setOrientation(o);
    }
}

// Blue-headed node containing `cards` FPGAs with `ports` channels each.
export class NodeShape extends FigureBase {
    constructor({ cards, ports, orientation = OrientationEnum.east, index = 0 }) {
        const cell = Node.create({ shape: 'fpga-node', width: CH_W, height: NODE_LABEL_H });
        super(cell, 'NodeShape', 'NodeShape');
        this.orientation = orientation;
        this.fpgas = [];
        cell.setData({ index, hostname: '' });
        this.updateLabel();
        for (let f = 0; f < cards; f++) this.addFPGA("acl" + f, ports);
        this.layout();
    }

    addFPGA(string_acl, channelsCount) {
        const fpga = new FPGAShape({
            index: parseInt(string_acl.substring(3)),
            orientation: this.orientation,
            channelsCount,
            parentNode: this,
        });
        this.fpgas.push(fpga);
        this.layout();
        return fpga;
    }

    layout() {
        const vertical = this.orientation == OrientationEnum.east || this.orientation == OrientationEnum.west;
        let w = 0, h = NODE_LABEL_H;
        const positions = [];
        if (vertical) {
            w = CH_W;
            for (const fpga of this.fpgas) {
                const fh = FPGA_LABEL_H + (fpga.channels.length / 2) * CH_H;
                positions.push([0, h]);
                h += fh;
            }
        } else {
            let x = 0;
            for (const fpga of this.fpgas) {
                const n = fpga.channels.length / 2;
                const fw = n * CH_W;
                positions.push([x, NODE_LABEL_H]);
                x += fw;
                w = Math.max(w, x);
            }
            h += FPGA_LABEL_H + CH_H;
            if (this.orientation == OrientationEnum.south) {
                // FPGAs on top, label at the bottom.
                for (const pos of positions) pos[1] = 0;
                h = FPGA_LABEL_H + CH_H + NODE_LABEL_H;
            }
        }
        this.cell.resize(w, h);
        const labelAtBottom = this.orientation == OrientationEnum.south;
        this.cell.attr('labelBg', { x: 0, y: labelAtBottom ? h - NODE_LABEL_H : 0, width: w, height: NODE_LABEL_H });
        this.cell.attr('label', { x: w / 2, y: (labelAtBottom ? h - NODE_LABEL_H : 0) + NODE_LABEL_H / 2 });
        this.cell.attr('label/textWrap', { width: w - 6, height: NODE_LABEL_H, ellipsis: true });
        const np = this.cell.position();
        this.fpgas.forEach((fpga, i) => {
            fpga.cell.position(np.x + positions[i][0], np.y + positions[i][1]);
            fpga.layout();
        });
    }

    setOrientation(orientation) {
        this.orientation = orientation;
        this.layout();
        for (const fpga of this.fpgas) fpga.setOrientation(orientation);
    }
    getOrientation() { return this.orientation; }

    getFPGAs() { return new FigureSet(this.fpgas); }

    getCardCount() { return this.fpgas.length; }
    getPortCount() { return this.fpgas[0].channels.length / 2; }
    getType() { return nodeTypeId({ cards: this.getCardCount(), ports: this.getPortCount() }); }

    getChannelPorts() {
        const ports = [];
        for (const fpga of this.fpgas) {
            for (const ch of fpga.channels) ports.push(...ch.hybridPorts.data);
        }
        return ports;
    }

    getAllConnections() {
        const connections = [];
        for (const p of this.getChannelPorts()) connections.push(...p.connections.data);
        return connections;
    }

    getFPGAFromFpgalink(string_acl) {
        return this.fpgas[parseInt(string_acl.substring(3))];
    }

    getIndex() { return this.cell.getData().index; }
    setIndex(index) {
        this.cell.setData({ index });
        this.updateLabel();
        return this;
    }
    getName() { return pad_node_name(this.getIndex()); }
    getHostname() { return this.cell.getData().hostname || ''; }
    setHostname(hostname) {
        this.cell.setData({ hostname });
        this.updateLabel();
    }
    updateLabel() {
        this.cell.attr('label/text', this.getHostname() || "Node " + this.getName().substring(1));
    }
}

// Ethernet switch: 8 grey ports along one edge.
export class SwitchShape extends FigureBase {
    constructor({ orientation = OrientationEnum.north } = {}) {
        const cell = Node.create({ shape: 'switch', width: 190, height: 36 });
        super(cell, 'SwitchShape', 'SwitchShape');
        this.linksToChannel = [];
        this.connector = undefined;
        this.isDrawn = false;
        for (let i = 0; i < 8; i++) {
            this.addPortToCell(`inout${i}`, `inout_${i}_${cell.id}`, { x: 0, y: 0 });
        }
        this.setOrientation(orientation);
    }

    setOrientation(orientation) {
        this.orientation = orientation;
        const horizontal = orientation == OrientationEnum.north || orientation == OrientationEnum.south;
        const w = horizontal ? 190 : 36;
        const h = horizontal ? 36 : 190;
        this.cell.resize(w, h);
        const edge = orientation == OrientationEnum.north || orientation == OrientationEnum.east ? 1 : 0;
        for (let i = 0; i < 8; i++) {
            const args = horizontal
                ? { x: 25 + 20 * i, y: orientation == OrientationEnum.north ? h : 0 }
                : { x: orientation == OrientationEnum.east ? w : 0, y: 25 + 20 * i };
            this.cell.portProp(`inout${i}`, 'args', args);
        }
    }
    getOrientation() { return this.orientation; }

    setText(t) { this.cell.attr('text/text', t); }
    getText() { return this.cell.attr('text/text'); }
    getName() { return "eth" + this.getText().substr(-2); }

    setLinksToChannel(p) { this.linksToChannel.push(p); }
    setConnector(c) { this.connector = c; }
    getConnector() { return this.connector; }
    setIsDrawn(v) { this.isDrawn = v; }
    getIsDrawn() { return this.isDrawn; }

    getAllConnections() {
        const connections = [];
        for (const port of this.hybridPorts.data) {
            connections.push(...port.connections.data);
        }
        return connections;
    }
}

// Editable annotation label.
export class Label extends FigureBase {
    constructor({ orientation = OrientationEnum.north } = {}) {
        const cell = Node.create({
            shape: 'label', width: 110, height: 30,
            attrs: { text: { text: 'Label text' } },
        });
        super(cell, 'Label', 'Label');
        this.orientation = orientation;
        this.linksToChannel = [];
    }

    setText(t) { this.cell.attr('text/text', t); this.fitSize(); }
    getText() { return this.cell.attr('text/text'); }
    fitSize() {
        const t = this.getText() || '';
        this.cell.resize(Math.max(40, t.length * 7.5 + 20), 30);
    }
    setBackgroundColor(c) { this.cell.attr('body/fill', c); }
    setColor(c) { this.cell.attr('body/stroke', c); }
    setFontColor(c) { this.cell.attr('text/fill', c); }
    setOrientation(o) { this.orientation = o; }
    getOrientation() { return this.orientation; }
    setLinksToChannel(p) { this.linksToChannel.push(p); }
}

// Square used in the torus "FPGA view": 4 ports + channel numbers on the edges.
export class TorusSquare extends FigureBase {
    constructor({ label, bgColor = 'white', color, fontColor = '000' }) {
        const cell = Node.create({
            shape: 'torus-square', width: 120, height: 120,
            attrs: {
                body: { fill: bgColor, stroke: color },
                mainLabel: { text: label, fill: '#' + fontColor },
                t0: { text: '0' }, t1: { text: '1' }, t2: { text: '2' }, t3: { text: '3' },
            },
        });
        super(cell, 'LabelRectangle', 'TorusSquare');
        this.addPortToCell('p0', 'inout_0_' + cell.id, { x: 60, y: 0 });
        this.addPortToCell('p1', 'inout_1_' + cell.id, { x: 60, y: 120 });
        this.addPortToCell('p2', 'inout_2_' + cell.id, { x: 0, y: 60 });
        this.addPortToCell('p3', 'inout_3_' + cell.id, { x: 120, y: 60 });
    }
}
