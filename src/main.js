import 'font-awesome/css/font-awesome.min.css';
import './styles/layout.css';
import './styles/application.css';

import { app } from './app/state.js';
import { Application } from './app/application.js';
import { NodeTypeEnum } from './app/enums.js';
import { initConnections, setSpreadEnabled } from './app/connections.js';
import { CommandAttr, CommandCollection, CommandDelete } from './app/commands.js';
import {
    createNodes, generate_fpgalink_output, checkIfTorusView,
    checkCorrectTorusConfig, createCustomTopology, showModal, closeModal,
} from './app/util.js';

document.addEventListener("DOMContentLoaded", function () {
    app.application = new Application();
    window.app = app; // the original code used a global `app`; keep it for debugging
    initConnections(app.view);

    // Grid (snap) enabled by default.
    app.view.setGridEnabled(true);

    // Produce export text into the input fields whenever the canvas changes.
    function updateExports() {
        // workaround to stop this for the torus view
        if (checkIfTorusView()) return;

        let srun_export = "";
        const connections = app.view.getLines();
        for (let i = 0; i < connections.getSize(); i++) {
            const connection = connections.get(i);
            // skip the temporary edge while a connection is being dragged
            if (!connection.sourcePort || !connection.targetPort) continue;
            const source_channel = connection.getSource().getParent();
            const target_channel = connection.getTarget().getParent();
            srun_export += " --fpgalink=" + generate_fpgalink_output(source_channel)
                + "-" + generate_fpgalink_output(target_channel);
        }

        app.toolbar.srunExportInput.value = srun_export;

        const importURL = "https://pc2.github.io/fpgalink-gui/index.html?import="
            + encodeURIComponent(srun_export);
        app.toolbar.urlExportInput.value = importURL;
    }
    let exportTimer = null;
    app.hooks.cellChanged = () => {
        clearTimeout(exportTimer);
        exportTimer = setTimeout(updateExports, 30);
    };
    updateExports();

    // Read srun command from the URL ?import= parameter.
    let srun_cmd = "";
    try {
        const get_decoded = decodeURI(window.location.search);
        const urlParams = new URLSearchParams(get_decoded);

        if (urlParams.has('import')) {
            srun_cmd = urlParams.get('import');
            // special case: replace eth with eth00
            srun_cmd = srun_cmd.replace(/eth(?!\d{2})/g, 'eth00');

            let get_node_type = "";
            if (urlParams.has('node-type') &&
                (urlParams.get('node-type') == NodeTypeEnum.intel ||
                    urlParams.get('node-type') == NodeTypeEnum.xilinx)) {
                get_node_type = urlParams.get('node-type');
            } else {
                // heuristic: acl2 -> Xilinx, ch2/ch3 -> Intel
                if (srun_cmd.indexOf("acl2") > -1) get_node_type = NodeTypeEnum.xilinx;
                if (srun_cmd.indexOf("ch2") > -1 || srun_cmd.indexOf("ch3") > -1) get_node_type = NodeTypeEnum.intel;
                if (get_node_type == "") {
                    document.getElementById("prompt-node-type").showModal();
                }
            }

            if (get_node_type != "") {
                app.toolbar.srunApply(srun_cmd, get_node_type);
            }
        }
    } catch (e) {
        console.log(e);
        alert("error parsing srun command from GET request.");
    }

    document.getElementById("prompt-node-type-intel").addEventListener("click", () => {
        document.getElementById("prompt-node-type").close();
        app.toolbar.srunApply(srun_cmd, NodeTypeEnum.intel);
    });
    document.getElementById("prompt-node-type-xilinx").addEventListener("click", () => {
        document.getElementById("prompt-node-type").close();
        app.toolbar.srunApply(srun_cmd, NodeTypeEnum.xilinx);
    });

    // Tutorial buttons open the same page with ?tutorial=<type>
    document.querySelectorAll(".tutorial-btn").forEach((btn) => {
        btn.addEventListener("click", (ev) => {
            const type = ev.target.closest(".tutorial-btn").dataset.type;
            const currentUrl = new URL(window.location.href);
            currentUrl.searchParams.set('tutorial', type);
            window.open(currentUrl.toString(), '_blank');
        });
    });

    // Grid toggle
    document.getElementById('toggleGridButton').addEventListener('click', () => {
        app.view.setGridEnabled(!app.view.gridEnabled);
    });

    // Change router/connector for all connections (native X6 names)
    const routerSelect = document.getElementById("connection_router");
    const connectorSelect = document.getElementById("connection_connector");
    const applyRouting = () => {
        const router = routerSelect.value, connector = connectorSelect.value;
        app.application.setDefaultRouting(router, connector);
        const command = new CommandCollection();
        app.view.getLines().each((i, line) => {
            command.add(new CommandAttr(line, { router, connector }));
        });
        app.view.getCommandStack().execute(command);
    };
    routerSelect.addEventListener('change', applyRouting);
    connectorSelect.addEventListener('change', applyRouting);

    // Single setting: spread parallel links so they don't overlap (off = pure
    // native X6 rendering)
    document.getElementById('spread_links').addEventListener('change', function () {
        setSpreadEnabled(this.checked);
    });

    // Custom topology buttons + modals
    document.querySelectorAll(".topology-btn").forEach((btn) => {
        btn.addEventListener("click", (ev) => {
            const type = ev.target.closest(".topology-btn").dataset.type;
            showModal(document.getElementById(type + "-topology-modal"));
        });
    });

    document.querySelectorAll(".topology-modal").forEach((modal) => {
        modal.querySelectorAll("i").forEach((i) =>
            i.addEventListener("click", () => closeModal(modal)));
        modal.querySelectorAll(".button.cancel").forEach((b) =>
            b.addEventListener("click", () => closeModal(modal)));

        const form = modal.querySelector("form");
        if (form) {
            form.addEventListener("submit", (ev) => {
                ev.preventDefault();
                createCustomTopology(ev, modal.id.startsWith("ring") ? "ring" : "torus");
            });
        }
    });

    const torusModal = document.getElementById("torus-topology-modal");
    torusModal.querySelector("select").addEventListener("change", checkCorrectTorusConfig);
    torusModal.querySelector("input[name='nodesNb']").addEventListener("keyup", checkCorrectTorusConfig);

    // Escape closes an open topology modal
    document.addEventListener('keydown', (event) => {
        if (event.key === "Escape") {
            const modal = document.querySelector(".topology-modal:not(.hide)");
            if (modal) closeModal(modal);
        }
    });

    // Delete/Backspace removes the selected figures/connections (one undo step)
    document.addEventListener('keydown', (event) => {
        if (event.key !== "Delete" && event.key !== "Backspace") return;
        const t = event.target;
        if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
        if (document.querySelector("dialog[open]")) return;
        const selected = app.view.selected;
        if (!selected.length) return;
        event.preventDefault();
        const command = new CommandCollection();
        for (const w of [...selected]) command.add(new CommandDelete(w));
        app.view.getCommandStack().execute(command);
    });

    // Drag & drop from the palette onto the canvas
    document.querySelectorAll(".palette_node_element").forEach((el) => {
        el.draggable = true;
        el.addEventListener('dragstart', (ev) => {
            ev.dataTransfer.setData('text/plain', el.dataset.type);
            ev.dataTransfer.effectAllowed = 'copy';
        });
    });
    const canvasWrap = document.getElementById('canvas-wrap');
    canvasWrap.addEventListener('dragover', (ev) => {
        ev.preventDefault();
        ev.dataTransfer.dropEffect = 'copy';
    });
    canvasWrap.addEventListener('drop', (ev) => {
        ev.preventDefault();
        const type = ev.dataTransfer.getData('text/plain');
        if (!type) return;
        const paletteEl = document.querySelector(`.palette_node_element[data-type="${type}"]`);
        const p = app.view.graph.clientToLocal(ev.clientX, ev.clientY);
        createNodes(type, paletteEl?.dataset.shape, p.x, p.y);
    });

    // Inplace editing of labels on double click
    app.view.graph.on('node:dblclick', ({ cell }) => {
        const wrapper = app.view.cellWrappers.get(cell);
        if (!wrapper || wrapper.NAME !== 'Label') return;
        const graph = app.view.graph;
        const bbox = cell.getBBox();
        const tl = graph.localToClient(bbox.x, bbox.y);
        const input = document.createElement('input');
        input.type = 'text';
        input.className = 'label-editor';
        input.value = wrapper.getText();
        input.style.left = tl.x + 'px';
        input.style.top = tl.y + 'px';
        input.style.width = Math.max(60, bbox.width) + 'px';
        input.style.height = bbox.height + 'px';
        document.body.appendChild(input);
        input.focus();
        input.select();
        const commit = () => {
            wrapper.setText(input.value);
            input.remove();
        };
        input.addEventListener('blur', commit);
        input.addEventListener('keydown', (ev) => {
            if (ev.key === 'Enter') commit();
            if (ev.key === 'Escape') input.remove();
        });
    });

    // If ?tutorial= is set, load the tutorial
    const params = new URLSearchParams(window.location.search);
    if (params.has('tutorial')) {
        import('./app/tutorial.js');
    }
});
