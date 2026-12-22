import { app } from './state.js';

// draw2d-style commands. Undo/redo is handled by the X6 history plugin, so
// these only perform the action; the history stack records it.

export class CommandAdd {
    constructor(view, figure, x, y) {
        this.view = view;
        this.figure = figure;
        this.x = x;
        this.y = y;
        this.label = "Add Shape";
    }
    execute() {
        // one command = one undo step (a figure add also adds its child cells)
        const graph = this.view.graph;
        graph.startBatch('command');
        if (this.figure.isConnection) {
            this.view.addLine(this.figure);
        } else {
            this.view.addFigure(this.figure, this.x, this.y);
        }
        graph.stopBatch('command');
    }
}

export class CommandDelete {
    constructor(figure) {
        this.figure = figure;
        this.label = "Delete Shape";
    }
    execute() {
        const view = app.view;
        view.graph.startBatch('command');
        if (this.figure.isConnection) view.removeLine(this.figure);
        else view.removeFigure(this.figure);
        view.graph.stopBatch('command');
    }
}

export class CommandAttr {
    constructor(target, attr) {
        this.target = target;
        this.attr = attr;
    }
    execute() {
        this.target.applyAttr(this.attr);
    }
}

export class CommandCollection {
    constructor() {
        this.commands = [];
    }
    add(cmd) { this.commands.push(cmd); }
    execute() {
        const graph = app.view.graph;
        graph.startBatch('command');
        for (const c of this.commands) c.execute();
        graph.stopBatch('command');
    }
}

// Runs fn as a single undo step; nested steps merge into the outer one.
export function undoStep(fn) {
    const graph = app.view.graph;
    graph.startBatch('command');
    try {
        return fn();
    } finally {
        graph.stopBatch('command');
    }
}
