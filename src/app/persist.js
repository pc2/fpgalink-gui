import { app } from './state.js';
import { NodeShape, SwitchShape, Label, ChannelShape } from './shapes.js';
import { OrientationEnum, ColorEnum, pad_node_name } from './enums.js';
import { ROUTINGS, setDefaultRouting } from './connections.js';
import { CommandAdd } from './commands.js';
import { parseNodeType } from './nodetypes.js';

// Share-link query parameters. Records are separated by ";", fields by ",";
// trailing empty fields are omitted, "," ";" "&" "%" etc. in text are
// percent-encoded.
//   routing=manhattan                         global routing (default spline)
//   nodes=type,x,y,orientation,hostname,bdf0,bdf1,...
//                                             in index order (n00, n01, ...);
//                                             type <cards>x<ports>, e.g. 2x4;
//                                             empty x/y and orientation get a
//                                             default layout
//   switches=x,y,orientation                  in number order (eth00, ...)
//   labels=x,y,text,background,fontcolor
//   links=n00:acl0:ch0-eth00,color,routing     color red|yellow|green|blue|hex,
//                                             routing as in the settings menu
// Example: ?nodes=2x4,20,20,east,host1,:91,:92;1x3,620,20,west
//          &links=n00:acl0:ch0-n01:acl0:ch0,red

const PARAMS = ['routing', 'nodes', 'switches', 'labels', 'links'];
const ORIENTATIONS = [OrientationEnum.north, OrientationEnum.east, OrientationEnum.south, OrientationEnum.west];
const DEFAULT_EDGE_COLOR = ColorEnum.green.toLowerCase();
const DEFAULT_LABEL_BG = '#5b5b5b';
const DEFAULT_LABEL_FC = '#ffffff';
const COLOR_NAMES = Object.fromEntries(Object.entries(ColorEnum).map(([name, hex]) => [hex.toLowerCase(), name]));

const switchNumber = (s) => parseInt(s.getText().split(" ")[2]);
const switchName = (i) => "eth" + String(i).padStart(2, '0');
const round = (v) => String(Math.round(v));
const stripHash = (c) => String(c ?? '').replace(/^#/, '');
const withHash = (c) => /^[0-9a-f]{6}$/i.test(c) ? '#' + c : c;

function routingName(cell) {
    const router = cell.getRouter()?.name, connector = cell.getConnector()?.name;
    return Object.keys(ROUTINGS).find((k) => ROUTINGS[k].router === router && ROUTINGS[k].connector === connector);
}

// Returns { param: [[field, ...], ...] }
export function serializeState() {
    const figures = app.view.figures.data;
    const nodes = figures.filter((f) => f instanceof NodeShape).sort((a, b) => a.getIndex() - b.getIndex());
    const switches = figures.filter((f) => f instanceof SwitchShape).sort((a, b) => switchNumber(a) - switchNumber(b));
    const labels = figures.filter((f) => f instanceof Label);
    const routing = document.getElementById('connection_router').value;

    const state = {};
    if (routing !== 'spline') state.routing = [[routing]];

    state.nodes = nodes.map((node) => [
        node.getType(), round(node.x), round(node.y), node.getOrientation(),
        node.getHostname(), ...node.fpgas.map((f) => f.getBdf()),
    ]);

    state.switches = switches.map((s) => [round(s.x), round(s.y), s.getOrientation()]);

    state.labels = labels.map((label) => {
        const bg = label.cell.attr('body/fill');
        const fc = label.cell.attr('text/fill');
        return [round(label.x), round(label.y), label.getText(),
            bg !== DEFAULT_LABEL_BG ? stripHash(bg) : '', fc !== DEFAULT_LABEL_FC ? stripHash(fc) : ''];
    });

    const endpoint = (port) => {
        const owner = port.owner;
        if (owner instanceof SwitchShape) return switchName(switches.indexOf(owner));
        const fpga = owner.getFPGA();
        return `${pad_node_name(nodes.indexOf(fpga.getNode()))}:${fpga.getName()}:ch${fpga.channels.indexOf(owner) >> 1}`;
    };
    const isEndpoint = (port) => port && (port.owner instanceof ChannelShape || port.owner instanceof SwitchShape);
    state.links = app.view.getLines().data
        .filter((line) => isEndpoint(line.sourcePort) && isEndpoint(line.targetPort))
        .map((line) => {
            const color = stripHash(line.cell.attr('line/stroke')).toLowerCase();
            const lineRouting = routingName(line.cell);
            return [
                endpoint(line.sourcePort) + '-' + endpoint(line.targetPort),
                color !== DEFAULT_EDGE_COLOR ? (COLOR_NAMES[color] || color) : '',
                lineRouting !== routing ? lineRouting || '' : '',
            ];
        });

    return state;
}

// Builds the state on an empty canvas; the result is not undoable.
export function applyState(state) {
    const view = app.view;
    const stack = view.getCommandStack();
    const orientation = (o, fallback) => ORIENTATIONS.includes(o) ? o : fallback;
    const coord = (v, fallback) => v === '' || v === undefined ? fallback : Number(v);

    const routing = state.routing?.[0]?.[0];
    if (ROUTINGS[routing]) {
        document.getElementById('connection_router').value = routing;
        setDefaultRouting(ROUTINGS[routing].router, ROUTINGS[routing].connector);
    }

    const nodes = (state.nodes || []).map(([type, x, y, o, hostname, ...bdfs], i) => {
        const nodeType = parseNodeType(type);
        if (!nodeType) throw new Error('invalid node type: ' + type);
        const node = new NodeShape({ ...nodeType, orientation: orientation(o, i % 2 ? OrientationEnum.west : OrientationEnum.east), index: i });
        if (hostname) node.setHostname(hostname);
        bdfs.forEach((bdf, f) => {
            if (bdf && node.fpgas[f]) node.fpgas[f].setBdf(bdf);
        });
        stack.execute(new CommandAdd(view, node, coord(x, 20 + (i % 2) * 600), coord(y, 20 + Math.floor(i / 2) * 370)));
        return node;
    });

    const switches = (state.switches || []).map(([x, y, o], i) => {
        const sw = new SwitchShape({ orientation: orientation(o, OrientationEnum.north) });
        sw.setText("Ethernet Switch " + String(i).padStart(2, '0'));
        stack.execute(new CommandAdd(view, sw, coord(x, 200 + (i % 2) * 200), coord(y, 20 + Math.floor(i / 2) * 150)));
        return sw;
    });

    for (const [x, y, text, bg, fc] of state.labels || []) {
        const label = new Label();
        label.setText(text ?? '');
        if (bg) {
            label.setBackgroundColor(withHash(bg));
            label.setColor(withHash(bg));
        }
        if (fc) label.setFontColor(withHash(fc));
        stack.execute(new CommandAdd(view, label, coord(x, 20), coord(y, 20)));
    }

    const resolve = (ref, loopbackTarget) => {
        let target, m;
        if ((m = /^eth(\d+)$/.exec(ref))) {
            target = switches[parseInt(m[1])];
        } else if ((m = /^n(\d+):acl(\d+):ch(\d+)$/.exec(ref))) {
            target = nodes[parseInt(m[1])]?.getFPGAFromFpgalink('acl' + m[2])?.getChannelFromFpgalink('ch' + m[3], loopbackTarget);
        }
        if (!target) throw new Error('invalid link endpoint: ' + ref);
        return target;
    };
    for (const [link, color, lineRouting] of state.links || []) {
        const [a, b] = link.split('-');
        const conn = app.toolbar.connectChannels(resolve(a), resolve(b, a === b));
        if (color) conn.setColor(ColorEnum[color] || color);
        if (ROUTINGS[lineRouting]) conn.setRouting(ROUTINGS[lineRouting].router, ROUTINGS[lineRouting].connector);
    }

    view.graph.cleanHistory();
}

const encodeField = (v) => encodeURIComponent(v).replace(/%3A/gi, ':').replace(/%40/gi, '@').replace(/%2F/gi, '/');

export function encodeState(state) {
    return PARAMS
        .filter((p) => state[p]?.length)
        .map((p) => p + '=' + state[p].map((record) => {
            const fields = record.map((v) => encodeField(v ?? ''));
            while (fields.length && fields[fields.length - 1] === '') fields.pop();
            return fields.join(',');
        }).join(';'))
        .join('&');
}

// Splits on the raw separators before decoding, so encoded "," and ";" stay
// inside their field.
export function decodeState(search) {
    const state = {};
    for (const part of search.replace(/^\?/, '').split('&')) {
        const i = part.indexOf('=');
        const key = i < 0 ? part : part.substring(0, i);
        if (!PARAMS.includes(key)) continue;
        state[key] = part.substring(i + 1).split(';').filter(Boolean)
            .map((record) => record.split(',').map(decodeURIComponent));
    }
    return state;
}

export function hasState(search) {
    return Object.keys(decodeState(search)).length > 0;
}

export function shareUrl(query, { embed = false } = {}) {
    const url = new URL(window.location.href);
    url.hash = '';
    url.search = '';
    const params = [query, embed ? 'embed=1' : ''].filter(Boolean).join('&');
    return url.toString() + (params ? '?' + params : '');
}
