import { app } from './state.js';
import { NodeShape, FPGAShape, Label } from './shapes.js';

const HOSTNAME_RE = /^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/i;

export function validateHostname(node, value) {
    if (!value) return null;
    if (!HOSTNAME_RE.test(value)) return 'Not a valid hostname';
    const other = app.view.figures.data.find((f) => f instanceof NodeShape && f !== node && f.getHostname() === value);
    if (other) return `Hostname already used by ${other.getName()}`;
    return null;
}

export function validateBdf(fpga, value) {
    if (!value) return null;
    const other = fpga.getNode().fpgas.find((f) => f !== fpga && f.getBdf() === value);
    if (other) return `BDF already used by ${other.getName()}`;
    return null;
}

// Text input over a rectangle in graph coordinates. commit(value) returns an
// error message to keep the editor open, or nothing to close it.
function openEditor(bbox, { value, placeholder = '', commit }) {
    const graph = app.view.graph;
    const tl = graph.localToClient(bbox.x, bbox.y);
    const br = graph.localToClient(bbox.x + bbox.width, bbox.y + bbox.height);
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'label-editor';
    input.value = value;
    input.placeholder = placeholder;
    input.style.left = tl.x + 'px';
    input.style.top = tl.y + 'px';
    input.style.width = Math.max(60, br.x - tl.x) + 'px';
    input.style.height = (br.y - tl.y) + 'px';
    document.body.appendChild(input);
    input.focus();
    input.select();

    let done = false;
    const close = () => {
        done = true;
        input.remove();
    };
    const tryCommit = () => {
        if (done) return;
        const error = commit(input.value.trim());
        if (error) {
            input.classList.add('invalid');
            input.title = error;
            return false;
        }
        close();
        return true;
    };
    input.addEventListener('input', () => {
        input.classList.remove('invalid');
        input.title = '';
    });
    input.addEventListener('blur', () => {
        if (!done && !tryCommit()) close();
    });
    input.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') tryCommit();
        if (ev.key === 'Escape') close();
    });
}

function headerBBox(cell) {
    const p = cell.position();
    const bg = cell.attr('labelBg');
    return { x: p.x + bg.x, y: p.y + bg.y, width: bg.width, height: bg.height };
}

function asUndoStep(fn) {
    const graph = app.view.graph;
    graph.startBatch('command');
    fn();
    graph.stopBatch('command');
}

export function initEditing(view) {
    view.graph.on('node:dblclick', ({ cell }) => {
        if (app.readOnly) return;
        const wrapper = view.cellWrappers.get(cell);
        if (wrapper instanceof Label) {
            openEditor(cell.getBBox(), {
                value: wrapper.getText(),
                commit: (value) => asUndoStep(() => wrapper.setText(value)),
            });
        } else if (wrapper instanceof NodeShape) {
            openEditor(headerBBox(cell), {
                value: wrapper.getHostname(),
                placeholder: 'hostname',
                commit: (value) => validateHostname(wrapper, value)
                    || asUndoStep(() => wrapper.setHostname(value)),
            });
        } else if (wrapper instanceof FPGAShape) {
            openEditor(headerBBox(cell), {
                value: wrapper.getBdf(),
                placeholder: '0000:3b:00.0',
                commit: (value) => validateBdf(wrapper, value)
                    || asUndoStep(() => wrapper.setBdf(value)),
            });
        }
    });
}
