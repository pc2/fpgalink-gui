import { app } from './state.js';
import { NodeShape, SwitchShape, Label } from './shapes.js';
import { CommandAdd, CommandDelete, CommandCollection } from './commands.js';
import { parseNodeType, PRESET_NODE_TYPE } from './nodetypes.js';

export function generate_fpgalink_output(channel) {
    let fpgalink = "";
    // channel is either a ChannelShape (connected to an FPGA node)
    //   or a SwitchShape ("Ethernet Switch")
    if (channel.getText().includes("Ethernet Switch")) {
        const num = channel.getText().split(" ")[2];
        fpgalink = "eth" + num;
    } else {
        const parent_fpga = channel.getFPGA();
        const parent_node = parent_fpga.getNode();
        const channelName = "ch" + channel.getText().substring(8);
        fpgalink = parent_node.getName() + ":" + parent_fpga.getName() + ":" + channelName;
    }
    return fpgalink;
}

export function get_number_of_fpga_nodes(figures) {
    return figures.data.filter((f) => f.NAME == "NodeShape").length;
}

export function get_number_of_switch_nodes(figures) {
    return figures.data.filter((f) => f.NAME == "SwitchShape").length;
}

export function delete_connections(connections, canvas, addToStack = true) {
    for (const conn of connections) {
        if (addToStack) {
            const cmd = new CommandDelete(conn);
            canvas.getCommandStack().execute(cmd);
        } else {
            canvas.removeLine(conn);
        }
    }
}

// Deletes figures/connections as one undo step and closes the gaps in the
// node and switch numbering.
export function deleteFigures(figures) {
    const command = new CommandCollection();
    for (const f of figures) command.add(new CommandDelete(f));
    command.add({ execute: renumberFigures });
    app.view.getCommandStack().execute(command);
}

function renumberFigures() {
    const figures = app.view.figures.data;
    figures.filter((f) => f instanceof NodeShape)
        .sort((a, b) => a.getIndex() - b.getIndex())
        .forEach((node, i) => {
            if (node.getIndex() !== i) node.setIndex(i);
        });
    const switchNumber = (s) => parseInt(s.getText().split(" ")[2]);
    figures.filter((f) => f instanceof SwitchShape)
        .sort((a, b) => switchNumber(a) - switchNumber(b))
        .forEach((s, i) => {
            if (switchNumber(s) !== i) s.setText("Ethernet Switch " + String(i).padStart(2, '0'));
        });
}

export function connectBasedOnConfig(nodes, config, eth_switch) {
    const nbOfFPGAs = Math.min(...nodes.map((n) => n.getCardCount()));
    const nbOfChannels = Math.min(...nodes.map((n) => n.getPortCount()));

    for (let i = 0; i < nbOfFPGAs; i++) {
        for (let j = 0; j < nbOfChannels; j++) {
            if (config == "one-by-one") {
                if (eth_switch) {
                    const fpgalink_cmd = `${nodes[0].getName()}:acl${i}:ch${j}-${eth_switch.getName()}`;
                    app.toolbar.createNodesAndConnections(fpgalink_cmd, 2, nodes, [eth_switch]);
                } else {
                    const fpgalink_cmd = `${nodes[0].getName()}:acl${i}:ch${j}-${nodes[1].getName()}:acl${i}:ch${j}`;
                    app.toolbar.createNodesAndConnections(fpgalink_cmd, 2, nodes, []);
                }
            } else if (config == "loopback") {
                const fpgalink_cmd = `${nodes[0].getName()}:acl${i}:ch${j}-${nodes[0].getName()}:acl${i}:ch${j}`;
                app.toolbar.createNodesAndConnections(fpgalink_cmd, 2, nodes, []);
            } else if (config == "channel") {
                if (j % 2 == 0 && j + 1 < nbOfChannels) {
                    const fpgalink_cmd = `${nodes[0].getName()}:acl${i}:ch${j}-${nodes[0].getName()}:acl${i}:ch${j + 1}`;
                    app.toolbar.createNodesAndConnections(fpgalink_cmd, 1, nodes, []);
                }
            }
        }
    }
}

export function createNodes(type, shape, x, y) {
    const view = app.view;
    let figure = null;

    // "node-2x4", or a template alias like "node-intel"
    const nodeType = type.startsWith("node-") ? parseNodeType(type.substring(5)) : null;
    if (nodeType) {
        const node = new NodeShape({ ...nodeType, orientation: shape, index: view.getNextNodeIndex() });
        view.getCommandStack().execute(new CommandAdd(view, node, x, y));
        return node;
    }

    switch (type) {
        case "label": {
            const label = new Label({ orientation: "north" });
            view.getCommandStack().execute(new CommandAdd(view, label, x, y));
            figure = label;
            break;
        }
        case "node-ethernet-switch": {
            const eth_switch = new SwitchShape({ orientation: shape });
            eth_switch.setText(view.getSwitchNameNew());
            view.getCommandStack().execute(new CommandAdd(view, eth_switch, x, y));
            figure = eth_switch;
            break;
        }
        default:
            console.log("unknown type: \"" + type + "\".");
    }

    return figure;
}

export function checkIfTorusView() {
    const urlParams = new URLSearchParams(window.location.search);
    return urlParams.get('torus') || sessionStorage.hasOwnProperty("torus");
}

export function checkCorrectTorusConfig() {
    const modal = document.getElementById("torus-topology-modal");
    const torusType = modal.querySelector("select").value;
    const nodesNb = modal.querySelector("input[name='nodesNb']").value;

    let minimumNbOfNodes = 2;
    if (torusType == "torus5" || torusType == "torus6") {
        minimumNbOfNodes = 3;
    }

    const errorMsg = modal.querySelector(".error-msg");
    if (nodesNb < minimumNbOfNodes) {
        errorMsg.textContent = `Topology ${torusType} requires at lest ${minimumNbOfNodes} nodes.`;
        errorMsg.classList.remove("hide");
        return false;
    }
    errorMsg.classList.add("hide");
    return true;
}

export function createCustomTopology(ev, topo) {
    if (!checkCorrectTorusConfig()) {
        alert("Incorrect configuration!");
        return;
    }

    sessionStorage.removeItem("torus");

    const figuresLength = app.view.figures.data.length;
    if (figuresLength) {
        if (!confirm("The current nodes will be removed!")) {
            return;
        }
        while (app.view.figures.data.length) {
            const figure = app.view.figures.data[0];
            new CommandDelete(figure).execute();
        }
    }

    const form = ev.target;
    const select = form.elements[0];
    const input = form.elements[1];

    const topoType = select.value;
    const nbNodes = parseInt(input.value);

    const toolbar = app.toolbar;

    if (topo == "torus") {
        const fpgaView = form.elements[2];
        if (fpgaView.checked) {
            sessionStorage.setItem("torus", "1");
        }
    }

    const fpgalinkCmd = `-N ${nbNodes} --fpgalink=${topoType}`;
    toolbar.srunApply(fpgalinkCmd, PRESET_NODE_TYPE);

    closeModal(document.getElementById(topo + "-topology-modal"));
}

export function showModal(el) {
    el.closest(".topology-modal").classList.remove("hide");
}

export function closeModal(el) {
    el.closest(".topology-modal").classList.add("hide");
}

// Shared helper for the .custom-menu popups: opens the menu at (x, y) in client
// coordinates, calls onAction(data-action) for a clicked item, and closes when
// clicking anywhere else. Items whose data-action is in `hide` are hidden.
export function openCustomMenu(selector, x, y, onAction, { hide = [] } = {}) {
    const menu = document.querySelector(selector);
    if (!menu) return;
    menu.querySelectorAll('li[data-action]').forEach((el) => {
        el.style.display = hide.includes(el.dataset.action) ? 'none' : '';
    });
    menu.style.display = 'block';
    menu.style.top = y + "px";
    menu.style.left = x + "px";

    const closeSubmenus = () => menu.querySelectorAll('li.has-submenu.open').forEach((li) => li.classList.remove('open'));
    closeSubmenus();
    const close = () => {
        closeSubmenus();
        menu.style.display = 'none';
        document.removeEventListener('mousedown', docHandler);
        menu.removeEventListener('click', itemHandler);
    };
    const docHandler = (ev) => {
        if (!menu.contains(ev.target)) close();
    };
    const itemHandler = (ev) => {
        const li = ev.target.closest('li');
        if (!li || !menu.contains(li)) return;
        if (li.classList.contains('has-submenu')) {
            const open = !li.classList.contains('open');
            closeSubmenus();
            if (open) {
                li.classList.add('open');
                const sub = li.querySelector('.submenu');
                sub.classList.remove('flip');
                if (sub.getBoundingClientRect().right > window.innerWidth) sub.classList.add('flip');
            }
            return;
        }
        const action = li.dataset.action;
        close();
        onAction(action);
    };
    document.addEventListener('mousedown', docHandler);
    menu.addEventListener('click', itemHandler);
}

let colorInput;
const colorProbe = document.createElement('canvas').getContext('2d');

// Opens the native color picker at (x, y); resolves with '#rrggbb' once a
// color is chosen. A cancelled picker never resolves.
export function pickColor(initial, x, y) {
    if (!colorInput) {
        colorInput = document.createElement('input');
        colorInput.type = 'color';
        colorInput.className = 'color-picker';
        document.body.appendChild(colorInput);
    }
    colorProbe.fillStyle = '#000000';
    colorProbe.fillStyle = initial || '#000000';
    colorInput.value = colorProbe.fillStyle.startsWith('#') ? colorProbe.fillStyle : '#000000';
    Object.assign(colorInput.style, { left: x + 'px', top: y + 'px' });
    return new Promise((resolve) => {
        colorInput.onchange = () => resolve(colorInput.value);
        colorInput.click();
    });
}
