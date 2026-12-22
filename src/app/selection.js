import { app } from './state.js';
import { NodeShape, Label } from './shapes.js';
import { OrientationEnum } from './enums.js';
import { delete_connections, connectBasedOnConfig, openCustomMenu, deleteFigures } from './util.js';
import { undoStep } from './commands.js';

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
        this.rotateLeftBtn.addEventListener('click', () => this.rotate(OrientationEnum.next));
        this.rotateRightBtn.addEventListener('click', () => this.rotate(OrientationEnum.prev));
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

    // the whole selection if the overlay's figure is part of it
    targets() {
        if (!this.figure) return [];
        return app.view.selected.includes(this.figure) ? [...app.view.selected] : [this.figure];
    }

    // A single figure turns in place; a group turns as a whole, keeping its
    // arrangement and its top-left corner. One undo step.
    rotate(step) {
        const view = app.view;
        const targets = this.targets().filter((f) => f.setOrientation);
        if (!targets.length) return;
        const centerOf = (f) => {
            const b = f.cell.getBBox();
            return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
        };
        const bounds = () => {
            const boxes = targets.map((f) => f.cell.getBBox());
            return {
                left: Math.min(...boxes.map((b) => b.x)), top: Math.min(...boxes.map((b) => b.y)),
                right: Math.max(...boxes.map((b) => b.x + b.width)), bottom: Math.max(...boxes.map((b) => b.y + b.height)),
            };
        };
        const before = bounds();
        const g = { x: (before.left + before.right) / 2, y: (before.top + before.bottom) / 2 };
        // "next" orientation turns counterclockwise on screen
        const ccw = step === OrientationEnum.next;
        const snap = (v) => (view.gridEnabled ? Math.round(v / 10) * 10 : v);

        view.graph.startBatch('command');
        for (const f of targets) {
            const c = centerOf(f);
            f.setOrientation(step(f.getOrientation()));
            if (targets.length < 2) continue;
            const dx = c.x - g.x, dy = c.y - g.y;
            const target = ccw ? { x: g.x + dy, y: g.y - dx } : { x: g.x - dy, y: g.y + dx };
            const now = centerOf(f);
            const pos = f.cell.position();
            f.cell.translate(snap(pos.x + target.x - now.x) - pos.x, snap(pos.y + target.y - now.y) - pos.y);
        }
        if (targets.length > 1) {
            const after = bounds();
            for (const f of targets) f.cell.translate(before.left - after.left, before.top - after.top);
        }
        view.graph.stopBatch('command');
        this.positionFor(this.figure);
    }

    deleteFigure() {
        const targets = this.targets();
        if (targets.length) deleteFigures(targets);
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
                undoStep(() => this.applyNodeOption(figure, action, node_connections));
            }, { hide: figure.getCardCount() === 2 ? [] : ['pair'] });
        } else if (figure instanceof Label) {
            openCustomMenu('.custom-menu.label', x, y, (action) => {
                const color = action.split("-")[1];
                undoStep(() => {
                    if (action.startsWith("bg")) {
                        figure.setBackgroundColor(color);
                        figure.setColor(color);
                    } else {
                        figure.setFontColor(color);
                    }
                });
            });
        }
    }

    applyNodeOption(figure, action, node_connections) {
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
    }
}
