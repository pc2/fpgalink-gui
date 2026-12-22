import { app } from './state.js';
import { ColorEnum, ColorRGBToName, OrientationEnum, pad_node_name } from './enums.js';
import { guessNodeType, pickNodeType, PRESET_NODE_TYPE, nodeTypeId } from './nodetypes.js';
import { NodeShape, SwitchShape, TorusSquare, ChannelShape } from './shapes.js';
import { HoverConnection, applyDirectRouter } from './connections.js';
import { CommandAdd, CommandDelete, CommandCollection, undoStep } from './commands.js';
import { checkIfTorusView } from './util.js';

export class Toolbar {
    constructor(elementId, application, view) {
        this.html = document.getElementById(elementId);
        this.view = view;

        view.getCommandStack().addEventListener(this);

        // Undo / Redo
        const undoRedoContainer = document.createElement('span');
        undoRedoContainer.className = 'undo-redo-container';
        this.html.appendChild(undoRedoContainer);

        this.undoButton = document.createElement('button');
        this.undoButton.textContent = 'Undo';
        this.undoButton.disabled = true;
        this.undoButton.addEventListener('click', () => this.view.getCommandStack().undo());
        undoRedoContainer.appendChild(this.undoButton);

        this.redoButton = document.createElement('button');
        this.redoButton.textContent = 'Redo';
        this.redoButton.disabled = true;
        this.redoButton.addEventListener('click', () => this.view.getCommandStack().redo());
        undoRedoContainer.appendChild(this.redoButton);

        this.html.appendChild(this.delimiter());

        // Import
        const importContainer = document.createElement('span');
        importContainer.className = 'import-container';
        this.html.appendChild(importContainer);

        this.srunImportButton = document.createElement('button');
        this.srunImportButton.textContent = 'IMPORT';
        this.srunImportButton.addEventListener('click', () => {
            const srun_raw = prompt("Enter command, f.e. srun", "FPGALINK0=n2fpga03:acl1:ch0-n2fpga03:acl1:ch1  FPGALINK1=n2fpga02:acl0:ch0-n2fpga02:acl0:ch1  FPGALINK2=n2fpga02:acl0:ch2-n2fpga02:acl0:ch3  FPGALINK3=n2fpga03:acl1:ch2-n2fpga03:acl1:ch3");
            if (srun_raw) this.srunImport(srun_raw);
        });
        importContainer.appendChild(this.srunImportButton);

        this.html.appendChild(this.delimiter());

        // Export --fpgalink
        this.srunExportInput = document.createElement('input');
        this.srunExportInput.type = 'text';
        this.srunExportInput.id = 'srunExportInput';
        this.srunExportInput.hidden = true;
        this.html.appendChild(this.srunExportInput);

        this.srunExportButton = document.createElement('button');
        this.srunExportButton.className = 'copy-fpgalink';
        this.srunExportButton.textContent = 'Copy --fpgalink';
        this.srunExportButton.addEventListener('click', () => {
            navigator.clipboard.writeText(this.srunExportInput.value);
        });
        this.html.appendChild(this.srunExportButton);

        this.html.appendChild(this.delimiter());

        // Export URL
        this.urlExportInput = document.createElement('input');
        this.urlExportInput.type = 'text';
        this.urlExportInput.id = 'urlExportInput';
        this.urlExportInput.hidden = true;
        this.html.appendChild(this.urlExportInput);

        this.urlExportButton = document.createElement('button');
        this.urlExportButton.className = 'copy-url';
        this.urlExportButton.textContent = 'Copy URL';
        this.urlExportButton.addEventListener('click', () => {
            navigator.clipboard.writeText(this.urlExportInput.value);
        });
        this.html.appendChild(this.urlExportButton);

        this.html.appendChild(this.delimiter());

        // Export iframe snippet (read-only view)
        this.embedExportInput = document.createElement('input');
        this.embedExportInput.type = 'text';
        this.embedExportInput.id = 'embedExportInput';
        this.embedExportInput.hidden = true;
        this.html.appendChild(this.embedExportInput);

        this.embedExportButton = document.createElement('button');
        this.embedExportButton.className = 'copy-embed';
        this.embedExportButton.textContent = 'Copy Embed';
        this.embedExportButton.addEventListener('click', () => {
            navigator.clipboard.writeText(this.embedExportInput.value);
        });
        this.html.appendChild(this.embedExportButton);

        this.html.appendChild(this.delimiter());

        // Export SVG
        this.svgExportButton = document.createElement('button');
        this.svgExportButton.className = 'export-svg';
        this.svgExportButton.textContent = 'Export SVG';
        this.svgExportButton.addEventListener('click', () => this.exportSvg());
        this.html.appendChild(this.svgExportButton);
    }

    delimiter() {
        const d = document.createElement('span');
        d.className = 'toolbar_delimiter';
        d.innerHTML = '&nbsp;';
        return d;
    }

    stackChanged(event) {
        this.undoButton.disabled = !event.getStack().canUndo();
        this.redoButton.disabled = !event.getStack().canRedo();
    }

    exportSvg() {
        const view = this.view;
        const graph = view.graph;

        const gridWasOn = view.gridEnabled;
        if (gridWasOn) view.setGridEnabled(false);
        view.clearSelection();

        const bbox = graph.getCellsBBox(graph.getCells());
        if (!bbox) {
            if (gridWasOn) view.setGridEnabled(true);
            return;
        }
        const margin = 50;
        const viewBox = {
            x: bbox.x - margin,
            y: bbox.y - margin,
            width: bbox.width + margin * 2,
            height: bbox.height + margin * 2,
        };

        graph.toSVG((svgText) => {
            if (gridWasOn) view.setGridEnabled(true);

            const blob = new Blob([svgText], { type: 'image/svg+xml' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = 'output.svg';
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);
        }, {
            preserveDimensions: { width: viewBox.width, height: viewBox.height },
            viewBox,
            copyStyles: true,
        });
    }

    getNodeIdFpgalink(string_n, fpganodes) {
        let found_node;
        for (const node of fpganodes) {
            if (node.getName() == string_n) {
                found_node = node;
                break;
            }
        }
        if (!found_node) {
            const fpga_index = parseInt(string_n.substring(1));
            found_node = fpganodes[fpga_index];
        }
        return found_node;
    }

    getSwitchFromName(name, switches) {
        const switch_number = name.substring(3);
        for (const s of switches) {
            if (s.getText().split(" ")[2] == switch_number) {
                return s;
            }
        }
    }

    // Imports with the given node type, guessed from the command or picked by the user.
    srunImport(srun_raw, nodeType = guessNodeType(srun_raw)) {
        if (nodeType) {
            this.srunApply(srun_raw, nodeType);
            return Promise.resolve();
        }
        return pickNodeType().then((picked) => picked && this.srunApply(srun_raw, picked));
    }

    srunApply(srun_raw, nodeType) {
        undoStep(() => this.srunBuild(srun_raw, nodeType));
    }

    srunBuild(srun_raw, nodeType) {
        if (!srun_raw) return;
        // Slurm environment form: FPGALINK0=n2fpga03:acl1:ch0-...
        srun_raw = srun_raw.replace(/FPGALINK\d+=/g, '--fpgalink=');
        if (/--fpgalink="?(clique|ring[ONZ]|torus\d)/.test(srun_raw) && nodeTypeId(nodeType) !== nodeTypeId(PRESET_NODE_TYPE)) {
            alert(`The ring, torus and clique topologies require ${PRESET_NODE_TYPE.label}s.`);
            return;
        }
        if (/--fpgalink="?pair/.test(srun_raw) && nodeType.cards !== 2) {
            alert("The pair topology requires nodes with 2 FPGAs.");
            return;
        }

        const srun_N_needle = "-N ";
        let srun_N = -1;
        let srun_S = -1;
        const fpgalinks = [];
        let hostnames = [];

        let i = 0;
        if ((i = srun_raw.indexOf(srun_N_needle)) > -1) {
            let next_space = srun_raw.indexOf(" ", i + srun_N_needle.length);
            next_space = next_space > -1 ? next_space : srun_raw.length;
            srun_N = parseInt(srun_raw.substring(i + srun_N_needle.length, next_space));
        } else {
            // Pre-process "n2fpga.." node ids into "n.." names.
            const regFPGA = /((n2fpga\d{2}):(acl\d+):(ch\d+)|eth\d{2})-((n2fpga\d{2}):(acl\d+):(ch\d+)|eth\d{2})/g;
            let resultFPGA;
            const mapFPGA = new Map();

            while ((resultFPGA = regFPGA.exec(srun_raw)) !== null) {
                if (!resultFPGA[1].includes("eth")) mapFPGA.set(resultFPGA[2], 1);
                if (!resultFPGA[5].includes("eth")) mapFPGA.set(resultFPGA[6], 1);
            }

            hostnames = [...mapFPGA.keys()];
            hostnames.forEach((host, index) => {
                srun_raw = srun_raw.replaceAll(host, pad_node_name(index));
            });

            const reg = /((n\d{2,}):(acl\d+):(ch\d+)|eth\d{2})-((n\d{2,}):(acl\d+):(ch\d+)|eth\d{2})/g;
            let result;
            const mapN = new Map();
            const mapS = new Map();

            while ((result = reg.exec(srun_raw)) !== null) {
                fpgalinks.push(result);
                if (!result[1].includes("eth")) mapN.set(result[2], 1);
                else mapS.set(result[1], 1);
                if (!result[5].includes("eth")) mapN.set(result[6], 1);
                else mapS.set(result[5], 1);
            }

            // nodes without links still occupy their index
            srun_N = Math.max(-1, ...[...mapN.keys()].map((n) => parseInt(n.substring(1)))) + 1;
            srun_S = mapS.size;
        }

        // Create Ethernet switches if required.
        const eth_switches = [];
        let pos_y = 20;
        let pos_x = 200;
        for (i = 0; i < srun_S; i++) {
            const eth_switch = new SwitchShape({ orientation: OrientationEnum.north });
            eth_switch.setText(this.view.getSwitchNameNew());
            eth_switches.push(eth_switch);
            this.view.getCommandStack().execute(new CommandAdd(this.view, eth_switch, pos_x, pos_y));
            if (i % 2 == 0) pos_x += 200;
            else { pos_x = 200; pos_y += 150; }
        }

        // Create fpga nodes.
        const fpganodes = [];
        pos_y = 20;
        pos_x = 20;
        for (i = 0; i < srun_N; i++) {
            let orientation = OrientationEnum.east;
            if (i % 2 == 1) orientation = OrientationEnum.west;
            const node = new NodeShape({ ...nodeType, orientation, index: this.view.getNextNodeIndex() });
            if (hostnames[i]) node.setHostname(hostnames[i]);

            fpganodes.push(node);
            this.view.getCommandStack().execute(new CommandAdd(this.view, node, pos_x, pos_y));
            if (i % 2 == 0) pos_x += 600;
            else { pos_x = 20; pos_y += 370; }
        }

        // Get pre-defined links: --fpgalink="pair" or ="clique" or ...
        const srun_fpgalinks_needle = "--fpgalink=";
        let srun_raw_copy = srun_raw;

        if (srun_raw_copy.indexOf(srun_fpgalinks_needle) == -1) {
            srun_raw_copy = srun_raw_copy.trim().split(" ").map((x) => "--fpgalink=" + x).join(" ");
        }

        let full_match = "";
        while ((i = srun_raw_copy.indexOf(srun_fpgalinks_needle)) > -1) {
            let next_space = srun_raw_copy.indexOf(" ", i + srun_fpgalinks_needle.length);
            next_space = next_space > -1 ? next_space : srun_raw_copy.length;

            full_match = srun_raw_copy.substring(i + srun_fpgalinks_needle.length, next_space);
            full_match = full_match.substring(0, 1) == "\"" ? full_match.substring(1) : full_match;
            full_match = full_match.substring(full_match.length - 1) == "\"" ? full_match.substring(0, full_match.length - 1) : full_match;

            this.createNodesAndConnections(full_match, srun_N, fpganodes, eth_switches);

            srun_raw_copy = srun_raw_copy.substring(next_space);
        }

        // Torus "FPGA view"?
        if (checkIfTorusView()) {
            const topology_name = full_match.startsWith("torus") ? full_match : checkIfTorusView();
            this.activateTorusView(parseInt(topology_name.slice(-1)));
        }
    }

    createNodesAndConnections(full_match, srun_N, fpganodes, eth_switches) {
        switch (full_match) {
            case "pair":
                for (let i = 0; i < srun_N; i++) {
                    const node = fpganodes[i];
                    const fpga0 = node.getFPGAFromFpgalink("acl0");
                    const fpga1 = node.getFPGAFromFpgalink("acl1");
                    for (let k = 0; k < node.getPortCount(); k++) {
                        this.connectChannels(fpga0.getChannelFromFpgalink("ch" + k), fpga1.getChannelFromFpgalink("ch" + k));
                    }
                }
                this.arrangeTopology("pair", fpganodes);
                break;
            case "clique": {
                if (srun_N != 2) {
                    alert("Only clique of 2 nodes is supported.");
                    break;
                }
                const n00 = fpganodes[0];
                const n01 = fpganodes[1];
                const fpga_n00_0 = n00.getFPGAFromFpgalink("acl0");
                const fpga_n00_1 = n00.getFPGAFromFpgalink("acl1");
                const fpga_n01_0 = n01.getFPGAFromFpgalink("acl0");
                const fpga_n01_1 = n01.getFPGAFromFpgalink("acl1");

                this.connectChannels(fpga_n00_0.getChannelFromFpgalink("ch0"), fpga_n01_0.getChannelFromFpgalink("ch0"));
                this.connectChannels(fpga_n00_0.getChannelFromFpgalink("ch1"), fpga_n00_1.getChannelFromFpgalink("ch1"));
                this.connectChannels(fpga_n00_0.getChannelFromFpgalink("ch2"), fpga_n01_1.getChannelFromFpgalink("ch2"));
                this.connectChannels(fpga_n00_0.getChannelFromFpgalink("ch3"), fpga_n01_1.getChannelFromFpgalink("ch3"));

                this.connectChannels(fpga_n00_1.getChannelFromFpgalink("ch0"), fpga_n01_1.getChannelFromFpgalink("ch0"));
                this.connectChannels(fpga_n00_1.getChannelFromFpgalink("ch2"), fpga_n01_0.getChannelFromFpgalink("ch2"));
                this.connectChannels(fpga_n00_1.getChannelFromFpgalink("ch3"), fpga_n01_0.getChannelFromFpgalink("ch3"));

                this.connectChannels(fpga_n01_0.getChannelFromFpgalink("ch1"), fpga_n01_1.getChannelFromFpgalink("ch1"));

                this.arrangeTopology("clique", fpganodes);
                break;
            }
            case "ringO":
            case "ringN":
            case "ringZ":
                this.ringTopo(full_match, srun_N, fpganodes);
                this.arrangeTopology(full_match, fpganodes);
                break;
            case "torus2":
                this.torusTopo(srun_N, 2, fpganodes);
                this.arrangeTopology("torus2", fpganodes);
                break;
            case "torus3":
                if (srun_N < 2) { alert("Topology torus3 requires at least 2 nodes."); break; }
                this.torusTopo(srun_N, 3, fpganodes);
                this.arrangeTopology("torus3", fpganodes);
                break;
            case "torus4":
                if (srun_N < 2) { alert("Topology torus4 requires at least 2 nodes."); break; }
                this.torusTopo(srun_N, 4, fpganodes);
                this.arrangeTopology("torus4", fpganodes);
                break;
            case "torus5":
                if (srun_N < 3) { alert("Topology torus5 requires at least 3 nodes."); break; }
                this.torusTopo(srun_N, 5, fpganodes);
                this.arrangeTopology("torus5", fpganodes);
                break;
            case "torus6":
                if (srun_N < 3) { alert("Topology torus6 requires at least 3 nodes."); break; }
                this.torusTopo(srun_N, 6, fpganodes);
                this.arrangeTopology("torus6", fpganodes);
                break;
            default: {
                // Custom link: n00:acl0:ch0-n00:acl1:ch0 or ...-eth00
                const links = full_match.split("-");
                const link_p1 = links[0].split(":");
                const link_p2 = links[1].split(":");

                let chan0, chan1;

                if (link_p1.length == 3) {
                    const tnode_p1 = this.getNodeIdFpgalink(link_p1[0], fpganodes);
                    const tfpga_p1 = tnode_p1.getFPGAFromFpgalink(link_p1[1]);
                    chan0 = tfpga_p1.getChannelFromFpgalink(link_p1[2]);
                } else {
                    chan0 = this.getSwitchFromName(link_p1[0], eth_switches);
                }

                if (link_p2.length == 3) {
                    const tnode_p2 = this.getNodeIdFpgalink(link_p2[0], fpganodes);
                    const tfpga_p2 = tnode_p2.getFPGAFromFpgalink(link_p2[1]);
                    const isSibling = link_p2[0] == link_p1[0] && link_p2[1] == link_p1[1] && link_p2[2] == link_p1[2];
                    chan1 = tfpga_p2.getChannelFromFpgalink(link_p2[2], isSibling);
                } else {
                    chan1 = this.getSwitchFromName(link_p2[0], eth_switches);
                }

                this.connectChannels(chan0, chan1);
                break;
            }
        }
    }

    // ringO / ringN / ringZ share the same connection pattern
    ringTopo(ringType, srun_N, fpganodes) {
        for (let j = 0; j < srun_N; j++) {
            const nFirst = fpganodes[0];
            const nPrev = j == 0 ? fpganodes[0] : fpganodes[j - 1];
            const nCurrent = fpganodes[j];
            const nNext = j == srun_N - 1 ? fpganodes[j] : fpganodes[j + 1];

            const fpga_nFirst_acl0 = nFirst.getFPGAFromFpgalink("acl0");
            const fpga_nFirst_acl1 = nFirst.getFPGAFromFpgalink("acl1");
            const fpga_nPrev_acl0 = nPrev.getFPGAFromFpgalink("acl0");
            const fpga_nPrev_acl1 = nPrev.getFPGAFromFpgalink("acl1");
            const fpga_nCurrent_acl0 = nCurrent.getFPGAFromFpgalink("acl0");
            const fpga_nCurrent_acl1 = nCurrent.getFPGAFromFpgalink("acl1");
            const fpga_nNext_acl0 = nNext.getFPGAFromFpgalink("acl0");
            const fpga_nNext_acl1 = nNext.getFPGAFromFpgalink("acl1");

            let A_dst, B_dst, C_dst, D_dst;

            const A_src = fpga_nCurrent_acl0.getChannelFromFpgalink("ch1");
            if (ringType == "ringO") {
                A_dst = j == srun_N - 1 ? fpga_nCurrent_acl1.getChannelFromFpgalink("ch0") : fpga_nNext_acl0.getChannelFromFpgalink("ch0");
            } else if (ringType == "ringN") {
                A_dst = j == srun_N - 1 ? fpga_nFirst_acl1.getChannelFromFpgalink("ch0") : fpga_nNext_acl0.getChannelFromFpgalink("ch0");
            } else {
                A_dst = fpga_nCurrent_acl1.getChannelFromFpgalink("ch0");
            }

            const B_src = fpga_nCurrent_acl1.getChannelFromFpgalink("ch1");
            if (ringType == "ringO") {
                B_dst = j == 0 ? fpga_nCurrent_acl0.getChannelFromFpgalink("ch0") : fpga_nPrev_acl1.getChannelFromFpgalink("ch0");
            } else if (ringType == "ringN") {
                B_dst = j == srun_N - 1 ? fpga_nFirst_acl0.getChannelFromFpgalink("ch0") : fpga_nNext_acl1.getChannelFromFpgalink("ch0");
            } else {
                B_dst = j == srun_N - 1 ? fpga_nFirst_acl0.getChannelFromFpgalink("ch0") : fpga_nNext_acl0.getChannelFromFpgalink("ch0");
            }

            const C_src = fpga_nCurrent_acl0.getChannelFromFpgalink("ch3");
            if (ringType == "ringO") {
                C_dst = j == srun_N - 1 ? fpga_nCurrent_acl1.getChannelFromFpgalink("ch2") : fpga_nNext_acl0.getChannelFromFpgalink("ch2");
            } else if (ringType == "ringN") {
                C_dst = j == srun_N - 1 ? fpga_nFirst_acl1.getChannelFromFpgalink("ch2") : fpga_nNext_acl0.getChannelFromFpgalink("ch2");
            } else {
                C_dst = fpga_nCurrent_acl1.getChannelFromFpgalink("ch2");
            }

            const D_src = fpga_nCurrent_acl1.getChannelFromFpgalink("ch3");
            if (ringType == "ringO") {
                D_dst = j == 0 ? fpga_nCurrent_acl0.getChannelFromFpgalink("ch2") : fpga_nPrev_acl1.getChannelFromFpgalink("ch2");
            } else if (ringType == "ringN") {
                D_dst = j == srun_N - 1 ? fpga_nFirst_acl0.getChannelFromFpgalink("ch2") : fpga_nNext_acl1.getChannelFromFpgalink("ch2");
            } else {
                D_dst = j == srun_N - 1 ? fpga_nFirst_acl0.getChannelFromFpgalink("ch2") : fpga_nNext_acl0.getChannelFromFpgalink("ch2");
            }

            this.connectChannels(A_src, A_dst);
            this.connectChannels(B_src, B_dst);
            this.connectChannels(C_src, C_dst);
            this.connectChannels(D_src, D_dst);
        }
    }

    makeGrid(N, width) {
        const grid = [];
        const height = parseInt(N * 2 / width);
        const fpgas = [];

        for (let i = 0; i < N; i++) {
            fpgas.push(pad_node_name(i) + ":acl0");
            fpgas.push(pad_node_name(i) + ":acl1");
        }

        let pos = 0;
        for (let rowindex = 0; rowindex < height; rowindex++) {
            const row = [];
            for (let colindex = 0; colindex < width; colindex++) {
                row.push(fpgas[pos]);
                pos = pos + 1;
            }
            grid.push(row);
        }

        return grid;
    }

    torusTopo(srun_N, width, fpganodes) {
        const grid = this.makeGrid(srun_N, width);

        for (let rowindex = 0; rowindex < grid.length; rowindex++) {
            const row = grid[rowindex];
            for (let i = 0; i < row.length; i++) {
                const link_p1 = row[i].split(":");
                const tnode_p1 = this.getNodeIdFpgalink(link_p1[0], fpganodes);
                const tfpga_p1 = tnode_p1.getFPGAFromFpgalink(link_p1[1]);

                const link_p2 = grid[(rowindex + 1) % grid.length][i].split(":");
                const tnode_p2 = this.getNodeIdFpgalink(link_p2[0], fpganodes);
                const tfpga_p2 = tnode_p2.getFPGAFromFpgalink(link_p2[1]);

                const link_p3 = row[(i + 1) % row.length].split(":");
                const tnode_p3 = this.getNodeIdFpgalink(link_p3[0], fpganodes);
                const tfpga_p3 = tnode_p3.getFPGAFromFpgalink(link_p3[1]);

                this.connectChannels(tfpga_p1.getChannelFromFpgalink("ch1"), tfpga_p2.getChannelFromFpgalink("ch0"));
                this.connectChannels(tfpga_p1.getChannelFromFpgalink("ch3"), tfpga_p3.getChannelFromFpgalink("ch2"));
            }
        }
    }

    connectChannels(tchannel_p1, tchannel_p2) {
        tchannel_p1.setLinksToChannel(tchannel_p2);
        tchannel_p2.setLinksToChannel(tchannel_p1);

        // For the ethernet switch, distribute connections over all data ports
        // (visual optimization): pick the port with the least connections.
        const getLeastPort = (ch) => {
            const ports = ch.getPorts().data;
            let port = ports[0];
            for (const p of ports) {
                if (p.connections.data.length < port.connections.data.length) port = p;
            }
            return port;
        };

        const sourcePort = getLeastPort(tchannel_p1);
        const targetPort = getLeastPort(tchannel_p2);

        const c = new HoverConnection(sourcePort, targetPort);
        tchannel_p1.setConnector(c);
        tchannel_p2.setConnector(c);

        const command = new CommandAdd(this.view, c, 0, 0);
        this.view.getCommandStack().execute(command);
        return c;
    }

    arrangeTopology(topology_name, fpganodes) {
        switch (topology_name) {
            case "pair":
                break;
            case "clique": {
                const node_left = fpganodes[0];
                const node_right = fpganodes[1];

                const node_left_fpgas = node_left.getFPGAs();
                const node_right_fpgas = node_right.getFPGAs();

                const node_left_fpga0_channels = node_left_fpgas.get(0).getChannels();
                const node_left_fpga1_channels = node_left_fpgas.get(1).getChannels();
                const node_right_fpga0_channels = node_right_fpgas.get(0).getChannels();

                // Colorize according to scheme (see pc2doc "Clique topology").
                // * 2 + 1 because of the hidden channels
                node_left_fpga0_channels.get(1 * 2 + 1).getHybridPort(0).getConnections().get(0).setColor(ColorEnum.red);
                node_left_fpga0_channels.get(2 * 2 + 1).getHybridPort(0).getConnections().get(0).setColor(ColorEnum.yellow);
                node_left_fpga0_channels.get(3 * 2 + 1).getHybridPort(0).getConnections().get(0).setColor(ColorEnum.blue);

                node_left_fpga1_channels.get(2 * 2 + 1).getHybridPort(0).getConnections().get(0).setColor(ColorEnum.yellow);
                node_left_fpga1_channels.get(3 * 2 + 1).getHybridPort(0).getConnections().get(0).setColor(ColorEnum.blue);

                node_right_fpga0_channels.get(1 * 2 + 1).getHybridPort(0).getConnections().get(0).setColor(ColorEnum.red);
                break;
            }
            case "ringO":
            case "ringN":
            case "ringZ": {
                for (let i = 0; i < fpganodes.length; i++) {
                    const node = fpganodes[i];
                    if (i == fpganodes.length - 1) node.setOrientation("south");
                    else node.setOrientation("north");
                    node.setPosition(100, 50 + (i * 250));
                    node.toBack();

                    const node_fpgas = node.getFPGAs();
                    const node_fpga0_channels = node_fpgas.get(0).getChannels();
                    const node_fpga1_channels = node_fpgas.get(1).getChannels();

                    // Colorize according to scheme (see pc2doc "Ring topology")
                    node_fpga0_channels.get(2 * 2 + 1).getHybridPort(0).getConnections().get(0).setColor(ColorEnum.red);
                    node_fpga0_channels.get(3 * 2 + 1).getHybridPort(0).getConnections().get(0).setColor(ColorEnum.red);
                    node_fpga1_channels.get(2 * 2 + 1).getHybridPort(0).getConnections().get(0).setColor(ColorEnum.red);
                    node_fpga1_channels.get(3 * 2 + 1).getHybridPort(0).getConnections().get(0).setColor(ColorEnum.red);
                }

                // ringO: connections to the next node become direct connections
                if (topology_name == "ringO") {
                    for (let i = 0; i < fpganodes.length - 2; i++) {
                        const node = fpganodes[i];
                        for (const connection of node.getConnections().data) {
                            if (!(connection.sourcePort.owner instanceof ChannelShape)) continue;
                            const sourceNode = connection.sourcePort.parent.getFPGA().getNode().getName();
                            const targetNode = connection.targetPort.parent.getFPGA().getNode().getName();
                            if (sourceNode != targetNode) {
                                applyDirectRouter(connection);
                            }
                        }
                    }
                }
                break;
            }
            case "torus2":
            case "torus3":
            case "torus4":
            case "torus5":
            case "torus6": {
                for (let i = 0; i < fpganodes.length; i++) {
                    const node = fpganodes[i];
                    const node_fpgas = node.getFPGAs();

                    if (topology_name == "torus4") {
                        let pad_end = 0;
                        if (fpganodes.length % 2 == 0) pad_end = 2;
                        else pad_end = 1;
                        if (i > 1 && i < (fpganodes.length - pad_end)) {
                            if (i % 2 == 0) node.setX(160);
                            else node.setX(480);
                        }
                    }

                    const colorConnection = (fpga_num, channel_num, connection) => {
                        if (!connection || connection.colorIsSet) return;

                        let color;
                        const node_num = i;
                        const torus_num = parseInt(topology_name.slice(-1));
                        const fpga_global_index = node_num * 2 + fpga_num;

                        // horizontal = green, vertical = blue
                        if (channel_num == 2 || channel_num == 3) color = ColorEnum.green;
                        else color = ColorEnum.blue;

                        // ring connections: horizontal = yellow, vertical = red
                        if (fpga_global_index % torus_num == 0 && channel_num == 2) color = ColorEnum.yellow;
                        if (fpga_global_index < torus_num && channel_num == 0) color = ColorEnum.red;

                        connection.setColor(color);
                        connection.colorIsSet = true;
                    };

                    const node_fpga0_channels = node_fpgas.get(0).getChannels();
                    const node_fpga1_channels = node_fpgas.get(1).getChannels();

                    colorConnection(0, 0, node_fpga0_channels.get(1).getHybridPort(0).getConnections().data[0]);
                    colorConnection(0, 1, node_fpga0_channels.get(3).getHybridPort(0).getConnections().data[0]);
                    colorConnection(0, 2, node_fpga0_channels.get(5).getHybridPort(0).getConnections().data[0]);
                    colorConnection(0, 3, node_fpga0_channels.get(7).getHybridPort(0).getConnections().data[0]);

                    colorConnection(1, 0, node_fpga1_channels.get(0 * 2 + 1).getHybridPort(0).getConnections().data[0]);
                    colorConnection(1, 1, node_fpga1_channels.get(3).getHybridPort(0).getConnections().data[0]);
                    colorConnection(1, 2, node_fpga1_channels.get(5).getHybridPort(0).getConnections().data[0]);
                    colorConnection(1, 3, node_fpga1_channels.get(7).getHybridPort(0).getConnections().data[0]);
                }
                break;
            }
            default:
                break;
        }
    }

    activateTorusView(torus) {
        const view = app.view;

        // one square per FPGA of each node
        const nodes = view.figures.data.filter((x) => x instanceof NodeShape);
        const firstNodeX = nodes[0].x + 100;
        const firstNodeY = nodes[0].y + 50;

        let columnCounter = -1;
        let rowCounter = 0;

        const randomColors = ["#f39c12", "#e74c3c", "#2ecc71", "#9b59b6", "3498db", "#34495e", "#f1c40f", "#1abc9c", "#8e44ad", "#16a085"];
        for (let i = 0; i < nodes.length; i++) {
            for (let j = 0; j < 2; j++) {
                columnCounter++;

                let nodeId = i;
                if (i < 10) nodeId = "0" + i;
                const square = new TorusSquare({
                    label: `Node ${nodeId} \n FPGA ${j} \n (${i * 2 + j})`,
                    bgColor: "white",
                    color: randomColors[i % randomColors.length],
                    fontColor: "000",
                });

                view.getCommandStack().execute(new CommandAdd(view, square, firstNodeX + columnCounter * 200, firstNodeY + rowCounter * 150));

                if (columnCounter == torus - 1) {
                    columnCounter = -1;
                    rowCounter++;
                }
            }
        }

        // unique connections of all nodes
        const connectionsObj = {};
        for (const node of nodes) {
            for (const connection of node.getAllConnections()) {
                connectionsObj[connection.cell.id] = connection;
            }
        }
        const allConnections = Object.values(connectionsObj);

        const torusNodes = view.figures.data.filter((x) => x instanceof TorusSquare);

        view.graph.disableHistory();
        for (const c of allConnections) {
            const sourcePort = c.sourcePort;
            const targetPort = c.targetPort;

            const sourceChannel = sourcePort.parent;
            const targetChannel = targetPort.parent;
            const sourceChannelNum = parseInt(sourceChannel.getName().slice(-1));
            const targetChannelNum = parseInt(targetChannel.getName().slice(-1));

            const sourceFPGA = sourceChannel.parentFPGA;
            const targetFPGA = targetChannel.parentFPGA;
            const sourceFPGANum = parseInt(sourceFPGA.getName().slice(-1));
            const targetFPGANum = parseInt(targetFPGA.getName().slice(-1));

            const sourceNode = sourceFPGA.getNode();
            const targetNode = targetFPGA.getNode();
            const sourceNodeNum = parseInt(sourceNode.getName().slice(-2));
            const targetNodeNum = parseInt(targetNode.getName().slice(-2));

            const sourceFPGATorusIndex = sourceNodeNum * 2 + sourceFPGANum;
            const targetFPGATorusIndex = targetNodeNum * 2 + targetFPGANum;

            const sourceFPGATorus = torusNodes[sourceFPGATorusIndex];
            const targetFPGATorus = torusNodes[targetFPGATorusIndex];

            const sourcePortTorus = sourceFPGATorus.getHybridPort(sourceChannelNum);
            const targetPortTorus = targetFPGATorus.getHybridPort(targetChannelNum);

            const color = c.getColor();
            const colorRGB = `${color.red}-${color.green}-${color.blue}`;
            const hex = '#' + [color.red, color.green, color.blue]
                .map((v) => v.toString(16).padStart(2, '0')).join('');

            const newConnection = new HoverConnection(sourcePortTorus, targetPortTorus, { router: 'normal', connector: 'normal', keepVertices: true }, hex);

            // ring connections get explicit vertices so the wrap-around is visible
            if (ColorRGBToName[colorRGB] == "yellow") {
                let vertixStart = newConnection.start;
                let vertixEnd = newConnection.end;
                if (vertixStart.y > vertixEnd.y) {
                    [vertixStart, vertixEnd] = [vertixEnd, vertixStart];
                }
                newConnection.setVertices([
                    vertixStart,
                    { x: vertixStart.x + 50, y: vertixStart.y },
                    { x: vertixStart.x + 50, y: vertixStart.y - 70 },
                    { x: vertixEnd.x - 50, y: vertixStart.y - 70 },
                    { x: vertixEnd.x - 50, y: vertixStart.y },
                    vertixEnd,
                ]);
            }
            if (ColorRGBToName[colorRGB] == "red") {
                let vertixStart = newConnection.start;
                let vertixEnd = newConnection.end;
                if (vertixStart.x > vertixEnd.x) {
                    [vertixStart, vertixEnd] = [vertixEnd, vertixStart];
                }
                newConnection.setVertices([
                    vertixStart,
                    { x: vertixStart.x, y: vertixStart.y + 50 },
                    { x: vertixStart.x - 120, y: vertixStart.y + 50 },
                    { x: vertixStart.x - 120, y: vertixEnd.y - 50 },
                    { x: vertixStart.x, y: vertixEnd.y - 50 },
                    vertixEnd,
                ]);
            }

            view.addLine(newConnection);
        }
        view.graph.enableHistory();

        // finally, remove the original nodes
        const cmd = new CommandCollection();
        for (const node of nodes) cmd.add(new CommandDelete(node));
        view.getCommandStack().execute(cmd);
    }
}
