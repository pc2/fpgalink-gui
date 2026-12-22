import 'font-awesome/css/font-awesome.min.css';
import './styles/layout.css';
import './styles/application.css';

import { app } from './app/state.js';
import { Application } from './app/application.js';
import { parseNodeType, guessNodeType, LEGACY_NODE_TEMPLATES } from './app/nodetypes.js';
import { initConnections, ROUTINGS, selectRouting } from './app/connections.js';
import { CommandAttr, CommandCollection } from './app/commands.js';
import {
    createNodes, generate_fpgalink_output, checkIfTorusView,
    checkCorrectTorusConfig, createCustomTopology, showModal, closeModal,
    deleteFigures,
} from './app/util.js';
import { serializeState, applyState, encodeState, decodeState, hasState, shareUrl } from './app/persist.js';
import { initEditing } from './app/editing.js';

document.addEventListener("DOMContentLoaded", function () {
    const params = new URLSearchParams(window.location.search);
    app.readOnly = params.get('embed') === '1';

    app.application = new Application();
    window.app = app; // the original code used a global `app`; keep it for debugging
    initConnections(app.view);
    initEditing(app.view);

    app.view.setGridEnabled(!app.readOnly);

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

        const query = encodeState(serializeState());
        app.toolbar.urlExportInput.value = shareUrl(query);
        const embedSrc = shareUrl(query, { embed: true }).replaceAll('&', '&amp;');
        app.toolbar.embedExportInput.value = `<iframe src="${embedSrc}" width="800" height="600" style="border: 0"></iframe>`;
    }
    let exportTimer = null;
    app.hooks.cellChanged = () => {
        clearTimeout(exportTimer);
        exportTimer = setTimeout(updateExports, 100);
    };
    app.hooks.cellChanged();

    // ?nodes=&links=... restores a shared layout, ?import= builds one from an srun command.
    if (hasState(window.location.search)) {
        try {
            applyState(decodeState(window.location.search));
        } catch (e) {
            console.error(e);
            alert("error loading the configuration from the link.");
        }
    } else {
        try {
            const get_decoded = decodeURI(window.location.search);
            const urlParams = new URLSearchParams(get_decoded);

            if (urlParams.has('import')) {
                // special case: replace eth with eth00
                const srun_cmd = urlParams.get('import').replace(/eth(?!\d{2})/g, 'eth00');
                const nodeType = parseNodeType(urlParams.get('node-type'))
                    || guessNodeType(srun_cmd, LEGACY_NODE_TEMPLATES) || undefined;
                app.toolbar.srunImport(srun_cmd, nodeType).catch((e) => {
                    console.log(e);
                    alert("error parsing srun command from GET request.");
                });
            }
        } catch (e) {
            console.log(e);
            alert("error parsing srun command from GET request.");
        }
    }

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

    // Change the routing of all connections
    const routerSelect = document.getElementById("connection_router");
    routerSelect.dataset.routing = routerSelect.value;
    routerSelect.addEventListener('change', function () {
        const routing = { prev: this.dataset.routing, next: this.value };
        selectRouting(this.value);
        const { router, connector } = ROUTINGS[this.value];
        const command = new CommandCollection();
        app.view.getLines().each((i, line) => {
            command.add(new CommandAttr(line, { router, connector, options: { routing } }));
        });
        app.view.getCommandStack().execute(command);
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

    const typingOrDialog = (event) => {
        const t = event.target;
        return (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable))
            || !!document.querySelector("dialog[open]");
    };

    // Ctrl/Cmd+Z undo, Ctrl/Cmd+Shift+Z or Ctrl+Y redo
    document.addEventListener('keydown', (event) => {
        if (app.readOnly || !(event.ctrlKey || event.metaKey) || event.altKey || typingOrDialog(event)) return;
        const key = event.key.toLowerCase();
        const stack = app.view.getCommandStack();
        if (key === 'z' && !event.shiftKey) stack.undo();
        else if ((key === 'z' && event.shiftKey) || (key === 'y' && event.ctrlKey && !event.shiftKey)) stack.redo();
        else return;
        event.preventDefault();
    });

    // Delete/Backspace removes the selected figures/connections (one undo step)
    document.addEventListener('keydown', (event) => {
        if (event.key !== "Delete" && event.key !== "Backspace") return;
        if (typingOrDialog(event)) return;
        const selected = app.view.selected;
        if (!selected.length) return;
        event.preventDefault();
        deleteFigures([...selected]);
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

    if (app.readOnly) initEmbedView();

    // If ?tutorial= is set, load the tutorial
    if (params.has('tutorial')) {
        import('./app/tutorial.js');
    }
});

// Read-only viewer for iframes: canvas only, fitted to the frame, with a link
// to the editable view.
function initEmbedView() {
    document.body.classList.add('embed');

    // rebuilt by hand: URLSearchParams would re-encode the share-link separators
    const query = window.location.search.substring(1).split('&').filter((p) => p !== 'embed=1').join('&');
    const link = document.createElement('a');
    link.className = 'open-editor';
    link.href = window.location.pathname + (query ? '?' + query : '');
    link.target = '_blank';
    link.rel = 'noopener';
    link.textContent = 'Open in editor';
    document.body.appendChild(link);

    const graph = app.view.graph;
    const wrap = document.getElementById('canvas-wrap');
    const fit = () => {
        graph.resize(wrap.clientWidth, wrap.clientHeight);
        graph.zoomToFit({ padding: 20, maxScale: 1 });
    };
    fit();
    window.addEventListener('resize', fit);
}
