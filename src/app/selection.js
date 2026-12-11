import { app } from './state.js';
import { NodeShape, SwitchShape, Label } from './shapes.js';
import { OrientationEnum } from './enums.js';
import { CommandDelete, CommandCollection } from './commands.js';
import { delete_connections, connectBasedOnConfig, openCustomMenu } from './util.js';

// Floating toolbar shown on the selected figure (delete / rotate / options),
// replacing draw2d's SelectionMenuPolicy overlay.
export class OverlayMenu {
    constructor() {
        this.figure = null;
        this.el = document.createElement('div');
        this.el.className = 'overlayMenu';
        this.el.style.display = 'none';

        this.deleteBtn = document.createElement('div');
        this.deleteBtn.className = 'overlayMenuItem overlayMenuDeleteItem';
        this.deleteBtn.innerHTML = '&#10006;';

        this.rotateLeftBtn = document.createElement('div');
        this.rotateLeftBtn.className = 'overlayMenuItem overlayMenuRotateLeft';
        this.rotateLeftBtn.innerHTML = '&#10226;';

        this.rotateRightBtn = document.createElement('div');
        this.rotateRightBtn.className = 'overlayMenuItem overlayMenuRotateRight';
        this.rotateRightBtn.innerHTML = '&#10227;';

        this.optionsBtn = document.createElement('div');
        this.optionsBtn.className = 'overlayMenuItem options';
        this.optionsBtn.style.paddingRight = '10px';
        this.optionsBtn.innerHTML = '&#8942;';

        this.el.append(this.deleteBtn, this.rotateLeftBtn, this.rotateRightBtn);
        document.body.appendChild(this.el);

        this.deleteBtn.addEventListener('click', () => this.deleteFigure());
        this.rotateLeftBtn.addEventListener('click', () => {
            if (this.figure?.setOrientation) {
                this.figure.setOrientation(OrientationEnum.next(this.figure.getOrientation()));
                this.positionFor(this.figure);
            }
        });
        this.rotateRightBtn.addEventListener('click', () => {
            if (this.figure?.setOrientation) {
                this.figure.setOrientation(OrientationEnum.prev(this.figure.getOrientation()));
                this.positionFor(this.figure);
            }
        });
        this.optionsBtn.addEventListener('click', (ev) => this.openOptions(ev));
    }

    showFor(w) {
        if (!w) { this.hide(); return; }
        this.figure = w;
        if (w.isConnection) {
            // connections only get the delete button
            this.rotateLeftBtn.style.display = 'none';
            this.rotateRightBtn.style.display = 'none';
            if (this.optionsBtn.parentNode) this.el.removeChild(this.optionsBtn);
        } else {
            this.rotateLeftBtn.style.display = '';
            this.rotateRightBtn.style.display = '';
            // options button only for nodes and labels
            if (w instanceof NodeShape || w instanceof Label) {
                if (!this.optionsBtn.parentNode) this.el.appendChild(this.optionsBtn);
            } else if (this.optionsBtn.parentNode) {
                this.el.removeChild(this.optionsBtn);
            }
        }
        this.el.style.display = 'flex';
        this.positionFor(w);
    }

    positionFor(w) {
        if (!w || !this.el || this.el.style.display === 'none') return;
        const graph = app.view.graph;
        if (w.isConnection) {
            const b = w.cell.getBBox();
            const mid = graph.localToClient(b.x + b.width / 2, b.y + b.height / 2);
            this.el.style.top = (mid.y - this.el.offsetHeight - 12) + 'px';
            this.el.style.left = (mid.x - this.el.offsetWidth / 2) + 'px';
            return;
        }
        const topLeft = graph.localToClient(w.getAbsoluteX(), w.getAbsoluteY());
        const topRight = graph.localToClient(w.getAbsoluteX() + w.getWidth(), w.getAbsoluteY());
        this.el.style.top = (topLeft.y + 10) + 'px';
        this.el.style.left = (topRight.x - this.el.offsetWidth + 205) + 'px';
    }

    hide() {
        this.el.style.display = 'none';
        this.figure = null;
    }

    deleteFigure() {
        const figure = this.figure;
        if (!figure) return;
        const view = app.view;

        const command = new CommandCollection();
        command.add(new CommandDelete(figure));

        // renumber remaining nodes / switches
        if (figure instanceof NodeShape) {
            const num_to_delete = parseInt(figure.getName().substring(1));
            for (const node of view.getFigures().data) {
                if (node.NAME != "NodeShape") continue;
                const nodeNum = parseInt(node.getName().substring(1));
                if (num_to_delete < nodeNum) {
                    const newnum = nodeNum - 1;
                    const newname = "Node " + (newnum < 10 ? "0" : "") + newnum;
                    command.add({ execute: () => node.setName(newname) });
                }
            }
        } else if (figure instanceof SwitchShape) {
            const num_to_delete = parseInt(figure.getText().split(" ")[2]);
            for (const ethSwitch of view.getFigures().data) {
                if (ethSwitch.NAME != "SwitchShape") continue;
                const ethSwitchNum = parseInt(ethSwitch.getText().split(" ")[2]);
                if (num_to_delete < ethSwitchNum) {
                    const newnum = ethSwitchNum - 1;
                    const newname = "Ethernet Switch " + (newnum < 10 ? "0" : "") + newnum;
                    command.add({ execute: () => ethSwitch.setText(newname) });
                }
            }
        }

        view.getCommandStack().execute(command);
    }

    openOptions(ev) {
        const figure = this.figure;
        if (!figure) return;
        const rect = ev.target.getBoundingClientRect();
        const x = rect.x, y = rect.y + 30;

        if (figure instanceof NodeShape) {
            openCustomMenu('.custom-menu.single', x, y, (action) => {
                const node_connections = figure.getAllConnections();
                let continueAction = true;
                if (node_connections.length) {
                    continueAction = confirm("The current connections will be deleted, do you want to continue?");
                }
                if (!continueAction) return;

                delete_connections(node_connections, app.view);

                switch (action) {
                    case "loopback":
                        connectBasedOnConfig([figure], "loopback");
                        break;
                    case "channel":
                        connectBasedOnConfig([figure], "channel");
                        break;
                    case "clear":
                        break;
                    case "front":
                        figure.toFront();
                        break;
                    case "back":
                        figure.toBack();
                        break;
                    default:
                        app.toolbar.createNodesAndConnections(action, 1, [figure], []);
                        break;
                }
            }, { intelHidden: figure.getType() == "Xilinx" });
        } else if (figure instanceof Label) {
            openCustomMenu('.custom-menu.label', x, y, (action) => {
                const color = action.split("-")[1];
                if (action.startsWith("bg")) {
                    figure.setBackgroundColor(color);
                    figure.setColor(color);
                } else {
                    figure.setFontColor(color);
                }
            }, { intelOnly: false });
        }
    }
}
