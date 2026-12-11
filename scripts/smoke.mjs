// Headless smoke test for the built app: serves dist/ and drives it with Playwright.
// Usage: npm run build && npm run smoke   (or just: npm run smoke)
import { createRequire } from 'module';
import { fileURLToPath } from 'url';
import http from 'http';
import fs from 'fs';
import path from 'path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(path.join(ROOT, 'package.json'));
const { chromium } = require('playwright');

const DIST = path.join(ROOT, 'dist');
const PORT = 4173;
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.png': 'image/png', '.txt': 'text/plain', '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.eot': 'application/vnd.ms-fontobject', '.graffle': 'application/octet-stream', '.pdf': 'application/pdf' };

const server = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p === '/') p = '/index.html';
    const file = path.join(DIST, p);
    if (!file.startsWith(DIST) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
        res.writeHead(404); res.end('nf'); return;
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(PORT, r));

const browser = await chromium.launch();
let failures = 0;
const check = (name, cond, extra = '') => {
    console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? '  (' + extra + ')' : ''}`);
    if (!cond) failures++;
};

async function newPage(url) {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
    await page.goto(url, { waitUntil: 'networkidle' });
    await page.waitForTimeout(300);
    return { page, errors };
}

// Rendered polyline of every edge + count of collinear overlaps (>4px) between
// distinct edges, plus the histogram of single-jog turn positions.
async function edgeGeometry(page) {
    return page.evaluate(() => {
        const g = window.app.view.graph;
        const lines = window.app.view.getLines().data;
        const routes = lines.map((l) => {
            const v = g.findView(l.cell);
            const p = v && v.container.querySelector('path');
            const d = p ? p.getAttribute('d') || '' : '';
            const nums = (d.match(/-?\d+(?:\.\d+)?/g) || []).map(Number);
            const pts = [];
            for (let i = 0; i + 1 < nums.length; i += 2) pts.push({ x: nums[i], y: nums[i + 1] });
            return pts;
        }).filter((r) => r.length >= 2);
        const ov = (p1, p2, p3, p4) => {
            const h1 = Math.abs(p1.y - p2.y) < 0.5, h2 = Math.abs(p3.y - p4.y) < 0.5;
            if (h1 !== h2) return 0;
            if (h1) {
                if (Math.abs(p1.y - p3.y) > 1) return 0;
                return Math.min(Math.max(p1.x, p2.x), Math.max(p3.x, p4.x)) - Math.max(Math.min(p1.x, p2.x), Math.min(p3.x, p4.x));
            }
            if (Math.abs(p1.x - p3.x) > 1) return 0;
            return Math.min(Math.max(p1.y, p2.y), Math.max(p3.y, p4.y)) - Math.max(Math.min(p1.y, p2.y), Math.min(p3.y, p4.y));
        };
        let overlaps = 0;
        for (let i = 0; i < routes.length; i++) {
            for (let j = i + 1; j < routes.length; j++) {
                for (let a = 0; a + 1 < routes[i].length; a++) {
                    for (let b = 0; b + 1 < routes[j].length; b++) {
                        if (ov(routes[i][a], routes[i][a + 1], routes[j][b], routes[j][b + 1]) > 4) overlaps++;
                    }
                }
            }
        }
        const jogs = {};
        for (const l of lines) {
            const v = l.cell.getVertices();
            if (v.length === 2 && Math.abs(v[0].x - v[1].x) < 0.5) jogs[v[0].x] = (jogs[v[0].x] || 0) + 1;
        }
        return { edges: routes.length, overlaps, jogs };
    });
}

// --- 1. plain load ---
{
    const { page, errors } = await newPage('http://localhost:' + PORT + '/index.html');
    check('page loads without errors', errors.length === 0, errors.join(' | '));
    check('X6 svg canvas exists', await page.locator('#canvas svg').count() === 1);
    check('toolbar buttons rendered', await page.locator('#toolbar button').count() >= 5);
    check('palette elements present', await page.locator('.palette_node_element').count() === 4);

    // drag & drop an intel node from the palette
    const dropped = await page.evaluate(() => {
        const palette = document.querySelector('#intel-node');
        const wrap = document.getElementById('canvas-wrap');
        const dt = new DataTransfer();
        palette.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt }));
        const rect = wrap.getBoundingClientRect();
        wrap.dispatchEvent(new DragEvent('drop', {
            bubbles: true, cancelable: true, dataTransfer: dt,
            clientX: rect.left + 300, clientY: rect.top + 200,
        }));
        return window.app.view.figures.data.length;
    });
    await page.waitForTimeout(200);
    check('drag&drop creates a node', dropped === 1 && await page.locator('.x6-node.NodeShape').count() === 1);
    check('node has 16 channel ports and no config port', await page.evaluate(() => {
        const n = window.app.view.figures.data[0];
        const ports = [...window.app.view.portWrappers.values()];
        return n.getChannelPorts().length === 16 &&
            !ports.some((p) => p.name.includes('config_port'));
    }));
    check('no errors after drop', errors.length === 0, errors.join(' | '));

    // drag the node: its FPGAs and channels must follow (embedding)
    const dragFrom = await page.evaluate(() => {
        const g = window.app.view.graph;
        const node = window.app.view.figures.data[0].cell;
        const fpga = window.app.view.figures.data[0].fpgas[0].cell;
        return {
            tl: g.localToClient(node.position().x, node.position().y),
            nodeBefore: { ...node.position() },
            fpgaBefore: { ...fpga.position() },
        };
    });
    await page.mouse.move(dragFrom.tl.x + 53, dragFrom.tl.y + 12);
    await page.mouse.down();
    await page.mouse.move(dragFrom.tl.x + 113, dragFrom.tl.y + 52, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(200);
    const fpgaDelta = await page.evaluate((b) => {
        const fpga = window.app.view.figures.data[0].fpgas[0].cell;
        const p = fpga.position();
        return { dx: p.x - b.x, dy: p.y - b.y };
    }, dragFrom.fpgaBefore);
    const nodeDelta = await page.evaluate((b) => {
        const node = window.app.view.figures.data[0].cell;
        const p = node.position();
        return { dx: p.x - b.x, dy: p.y - b.y };
    }, dragFrom.nodeBefore);
    check('dragging a node moves its FPGAs along (embedding)',
        Math.abs(fpgaDelta.dx - nodeDelta.dx) < 1 && Math.abs(fpgaDelta.dy - nodeDelta.dy) < 1,
        `node=${JSON.stringify(nodeDelta)} fpga=${JSON.stringify(fpgaDelta)}`);
    await page.close();
}

// --- 2. import pair topology via URL ---
{
    const { page, errors } = await newPage('http://localhost:' + PORT + '/index.html?import=' + encodeURIComponent('-N 2 --fpgalink=pair') + '&node-type=intel');
    await page.waitForTimeout(400);
    const nodeCount = await page.locator('.x6-node.NodeShape').count();
    const edgeCount = await page.evaluate(() => window.app.view.getLines().data.length);
    check('pair: 2 nodes created', nodeCount === 2, `nodes=${nodeCount}`);
    check('pair: 8 connections created', edgeCount === 8, `edges=${edgeCount}`);

    // every connection renders a path with the default (manhattan) router
    const rendered = await page.evaluate(() => window.app.view.getLines().data
        .filter((l) => { const v = window.app.view.graph.findView(l.cell); const p = v && v.container.querySelector('path'); return p && (p.getAttribute('d') || '').length > 4; }).length);
    check('pair: all 8 connections rendered as paths', rendered === 8, `rendered=${rendered}`);

    // edges attach at the box edge (no white gap)
    const gap = await page.evaluate(() => {
        const edge = window.app.view.graph.getEdges()[0];
        const b = edge.getSourceCell().getBBox();
        const p = edge.getSourcePoint();
        return Math.abs(p.x - (b.x + b.width));
    });
    check('pair: edge starts at the box edge (no gap)', gap < 1, `gap=${gap.toFixed(2)}`);

    const exportVal = await page.evaluate(() => document.getElementById('srunExportInput').value);
    check('pair: fpgalink export generated', exportVal.includes('--fpgalink=n00:acl0:ch0-n00:acl1:ch0'), exportVal.slice(0, 80));
    const urlVal = await page.evaluate(() => document.getElementById('urlExportInput').value);
    check('pair: URL export generated', urlVal.includes('import='), urlVal.slice(0, 60));

    // undo / redo
    await page.click('text=Undo');
    await page.waitForTimeout(150);
    const afterUndo = await page.evaluate(() => window.app.view.getLines().data.length);
    check('undo removes one connection', afterUndo === 7, `edges=${afterUndo}`);
    await page.click('text=Redo');
    await page.waitForTimeout(150);
    const afterRedo = await page.evaluate(() => window.app.view.getLines().data.length);
    check('redo restores connection', afterRedo === 8, `edges=${afterRedo}`);
    check('pair: no errors', errors.length === 0, errors.join(' | '));
    await page.close();
}

// --- 3. custom link import (intel, 2 nodes) ---
{
    const cmd = '-N 2 --fpgalink=n00:acl0:ch0-n01:acl0:ch0 --fpgalink=n00:acl1:ch3-n00:acl1:ch2';
    const { page, errors } = await newPage('http://localhost:' + PORT + '/index.html?import=' + encodeURIComponent(cmd) + '&node-type=intel');
    await page.waitForTimeout(400);
    const edgeCount = await page.evaluate(() => window.app.view.getLines().data.length);
    check('custom links: 2 connections (incl. loopback-style ch3-ch2)', edgeCount === 2, `edges=${edgeCount}`);
    const exportVal = await page.evaluate(() => document.getElementById('srunExportInput').value);
    check('custom links: export round-trips', exportVal.includes('n00:acl0:ch0-n01:acl0:ch0') && exportVal.includes('n00:acl1:ch3-n00:acl1:ch2'), exportVal);
    check('custom links: no errors', errors.length === 0, errors.join(' | '));
    await page.close();
}

// --- 4. ringO topology ---
{
    const { page, errors } = await newPage('http://localhost:' + PORT + '/index.html?import=' + encodeURIComponent('-N 3 --fpgalink=ringO') + '&node-type=intel');
    await page.waitForTimeout(400);
    const nodeCount = await page.locator('.x6-node.NodeShape').count();
    const edgeCount = await page.evaluate(() => window.app.view.getLines().data.length);
    check('ringO: 3 nodes', nodeCount === 3, `nodes=${nodeCount}`);
    check('ringO: 12 connections', edgeCount === 12, `edges=${edgeCount}`);
    const exportVal = await page.evaluate(() => document.getElementById('srunExportInput').value);
    check('ringO: export has 12 fpgalinks', (exportVal.match(/--fpgalink=/g) || []).length === 12, exportVal.slice(0, 100));
    check('ringO: no errors', errors.length === 0, errors.join(' | '));
    await page.close();
}

// --- 5. torus2 normal view ---
{
    const { page, errors } = await newPage('http://localhost:' + PORT + '/index.html?import=' + encodeURIComponent('-N 4 --fpgalink=torus2') + '&node-type=intel');
    await page.waitForTimeout(400);
    const edgeCount = await page.evaluate(() => window.app.view.getLines().data.length);
    check('torus2: 16 connections', edgeCount === 16, `edges=${edgeCount}`);

    const geom = await edgeGeometry(page);
    check('torus2: all connections rendered', geom.edges === 16, `edges=${geom.edges}`);
    check('torus2: no errors', errors.length === 0, errors.join(' | '));
    await page.close();
}

// --- 5b. native router/connector switching renders as-is ---
{
    const cmd = '-N 2 --fpgalink=n00:acl0:ch0-n01:acl0:ch1 --fpgalink=n00:acl0:ch2-n01:acl0:ch3';
    const { page, errors } = await newPage('http://localhost:' + PORT + '/index.html?import=' + encodeURIComponent(cmd) + '&node-type=intel');
    await page.waitForTimeout(300);
    const pathSig = () => page.evaluate(() => window.app.view.getLines().data.map((l) => {
        const v = window.app.view.graph.findView(l.cell);
        const p = v && v.container.querySelector('path');
        return (p && p.getAttribute('d')) || '';
    }).join('|'));
    const before = await pathSig();
    await page.evaluate(() => { const s = document.getElementById('connection_connector'); s.value = 'smooth'; s.dispatchEvent(new Event('change')); });
    await page.waitForTimeout(300);
    const smooth = await pathSig();
    check('connector smooth renders curves', smooth.includes('C') && smooth !== before);
    await page.evaluate(() => { const s = document.getElementById('connection_connector'); s.value = 'normal'; s.dispatchEvent(new Event('change')); });
    await page.waitForTimeout(300);
    check('connector back to normal renders polylines', (await pathSig()) === before);
    await page.evaluate(() => { const s = document.getElementById('connection_router'); s.value = 'er'; s.dispatchEvent(new Event('change')); });
    await page.waitForTimeout(300);
    const er = await page.evaluate(() => window.app.view.getLines().data[0].cell.getRouter().name);
    check('router er applies', er === 'er', `router=${er}`);
    await page.evaluate(() => { const s = document.getElementById('connection_router'); s.value = 'manhattan'; s.dispatchEvent(new Event('change')); });
    await page.waitForTimeout(300);
    check('router/connector switching: no errors', errors.length === 0, errors.join(' | '));
    await page.close();
}
// --- 6. torus2 FPGA view (sessionStorage flag) ---
{
    const { page, errors } = await newPage('http://localhost:' + PORT + '/index.html?import=' + encodeURIComponent('-N 4 --fpgalink=torus2') + '&node-type=intel&torus=1');
    await page.waitForTimeout(500);
    const squares = await page.locator('.x6-node.TorusSquare').count();
    const nodes = await page.locator('.x6-node.NodeShape').count();
    const edges = await page.evaluate(() => window.app.view.getLines().data.length);
    check('torus view: 8 FPGA squares, 0 nodes', squares === 8 && nodes === 0, `squares=${squares} nodes=${nodes}`);
    check('torus view: 16 connections redrawn', edges === 16, `edges=${edges}`);
    check('torus view: no errors', errors.length === 0, errors.join(' | '));
    await page.close();
}

// --- 7. xilinx + switch (eth) import ---
{
    const cmd = '--fpgalink=n00:acl0:ch0-eth00 --fpgalink=n00:acl1:ch1-eth00';
    const { page, errors } = await newPage('http://localhost:' + PORT + '/index.html?import=' + encodeURIComponent(cmd) + '&node-type=xilinx');
    await page.waitForTimeout(400);
    const switches = await page.locator('.x6-node.SwitchShape').count();
    const nodes = await page.locator('.x6-node.NodeShape').count();
    const edges = await page.evaluate(() => window.app.view.getLines().data.length);
    check('switch import: 1 switch + 1 xilinx node (3 fpgas)', switches === 1 && nodes === 1, `sw=${switches} n=${nodes}`);
    check('switch import: 2 connections', edges === 2, `edges=${edges}`);
    const exportVal = await page.evaluate(() => document.getElementById('srunExportInput').value);
    check('switch import: eth export', exportVal.includes('n00:acl0:ch0-eth00'), exportVal);
    check('switch import: no errors', errors.length === 0, errors.join(' | '));
    await page.close();
}

// --- 8. programmatic channel connect + port hiding + selection overlay ---
{
    const { page, errors } = await newPage('http://localhost:' + PORT + '/index.html?import=' + encodeURIComponent('-N 1 --fpgalink=pair') + '&node-type=intel');
    await page.waitForTimeout(400);
    const r = await page.evaluate(() => {
        const app = window.app;
        const node = app.view.figures.data[0];
        // clear pair connections, then connect ch0<->ch1 manually
        const { } = {};
        const conns = node.getAllConnections();
        for (const c of conns) app.view.getCommandStack().execute({ execute: () => app.view.removeLine(c) });
        const channels = node.getFPGAs().data[0].getChannels().data;
        app.toolbar.connectChannels(channels[1], channels[3]);
        const port = channels[1].getHybridPort(0);
        return {
            edges: app.view.getLines().data.length,
            portHidden: !port.visible,
            siblingHidden: !channels[0].cell.isVisible(),
        };
    });
    check('manual connect: 1 edge, port hidden after connect', r.edges === 1 && r.portHidden, JSON.stringify(r));

    // click the node -> overlay menu appears
    const bb = await page.locator('.x6-node.NodeShape .node-body').boundingBox();
    await page.mouse.click(bb.x + 30, bb.y + 10);
    await page.waitForTimeout(150);
    check('selection overlay appears', await page.locator('.overlayMenu').isVisible());
    // delete via overlay
    await page.locator('.overlayMenuDeleteItem').click();
    await page.waitForTimeout(150);
    check('overlay delete removes node', await page.evaluate(() => window.app.view.figures.data.length) === 0);
    check('programmatic: no errors', errors.length === 0, errors.join(' | '));
    await page.close();
}

// --- 9. SVG export ---
{
    const { page, errors } = await newPage('http://localhost:' + PORT + '/index.html?import=' + encodeURIComponent('-N 2 --fpgalink=clique') + '&node-type=intel');
    await page.waitForTimeout(400);
    const edges = await page.evaluate(() => window.app.view.getLines().data.length);
    check('clique: 8 connections', edges === 8, `edges=${edges}`);
    const svg = await page.evaluate(() => new Promise((resolve) => {
        const app = window.app;
        const bbox = app.view.graph.getCellsBBox(app.view.graph.getCells());
        app.view.graph.toSVG((s) => resolve(s), {
            preserveDimensions: { width: bbox.width + 100, height: bbox.height + 100 },
            viewBox: { x: bbox.x - 50, y: bbox.y - 50, width: bbox.width + 100, height: bbox.height + 100 },
            copyStyles: true,
        });
    }));
    check('SVG export produces svg with content', svg.startsWith('<svg') && svg.includes('</svg>') && svg.length > 2000, `len=${svg.length}`);
    check('clique/svg: no errors', errors.length === 0, errors.join(' | '));
    await page.close();
}

// --- 10. tutorial page loads ---
{
    const { page, errors } = await newPage('http://localhost:' + PORT + '/index.html?tutorial=basic');
    await page.waitForTimeout(800);
    check('tutorial: driver popover appears', await page.locator('.driver-popover').count() >= 1, '');
    check('tutorial: no errors', errors.length === 0, errors.join(' | '));
    await page.close();
}

// --- 11. default router, edge selection overlay and keyboard delete ---
{
    const { page, errors } = await newPage('http://localhost:' + PORT + '/index.html?import=' + encodeURIComponent('-N 2 --fpgalink=pair') + '&node-type=intel');
    await page.waitForTimeout(400);

    const routeInfo = await page.evaluate(() => {
        const l = window.app.view.getLines().data[0];
        return { router: l.cell.getRouter().name, vertices: l.cell.getVertices().length };
    });
    check('default routing produces turns',
        routeInfo.router === 'manhattan' || routeInfo.vertices >= 2,
        JSON.stringify(routeInfo));

    // click on an edge (on a route vertex) selects it and shows the delete overlay
    const edgeClick = async () => {
        const clickPt = await page.evaluate(() => {
            const edge = window.app.view.graph.getEdges()[0];
            const view = window.app.view.graph.findView(edge);
            const d = view.container.querySelector('path').getAttribute('d');
            const nums = (d.match(/-?\d+(\.\d+)?/g) || []).map(Number);
            const pts = [];
            for (let i = 0; i + 1 < nums.length; i += 2) pts.push({ x: nums[i], y: nums[i + 1] });
            // second vertex of the route (clear of the node boxes), else midpoint
            const p = pts.length >= 2 ? pts[1] : { x: (pts[0].x + pts[pts.length - 1].x) / 2, y: (pts[0].y + pts[pts.length - 1].y) / 2 };
            return window.app.view.graph.localToClient(p.x, p.y);
        });
        await page.mouse.click(clickPt.x, clickPt.y);
        await page.waitForTimeout(150);
    };

    await edgeClick();
    check('edge click shows delete overlay', await page.locator('.overlayMenu').isVisible());

    // overlay delete button removes the connection; undo restores it
    await page.locator('.overlayMenuDeleteItem').click();
    await page.waitForTimeout(150);
    let edges = await page.evaluate(() => window.app.view.getLines().data.length);
    check('overlay delete button removes connection', edges === 7, `edges=${edges}`);
    await page.click('text=Undo');
    await page.waitForTimeout(150);

    // Delete key removes the selected connection; undo restores it
    await edgeClick();
    await page.keyboard.press('Delete');
    await page.waitForTimeout(150);
    edges = await page.evaluate(() => window.app.view.getLines().data.length);
    check('Delete key removes selected connection', edges === 7, `edges=${edges}`);
    await page.click('text=Undo');
    await page.waitForTimeout(150);
    edges = await page.evaluate(() => window.app.view.getLines().data.length);
    check('undo restores deleted connection', edges === 8, `edges=${edges}`);
    check('router/delete: no errors', errors.length === 0, errors.join(' | '));
    await page.close();
}

// --- 12. straight parallel edges render without pinned vertices ---
{
    const cmd = '-N 2 --fpgalink=n00:acl0:ch0-n01:acl0:ch0 --fpgalink=n00:acl0:ch2-n01:acl0:ch2 --fpgalink=n00:acl1:ch1-n01:acl1:ch1';
    const { page, errors } = await newPage('http://localhost:' + PORT + '/index.html?import=' + encodeURIComponent(cmd) + '&node-type=intel');
    await page.waitForTimeout(400);
    const pinned = await page.evaluate(() => window.app.view.getLines().data
        .filter((l) => l.cell.getVertices().length > 0).length);
    check('parallel edges render natively (no pinned vertices)', pinned === 0, `pinned=${pinned}`);
    check('parallel lines: no errors', errors.length === 0, errors.join(' | '));
    await page.close();
}

await browser.close();
server.close();
console.log(failures === 0 ? '\nALL CHECKS PASSED' : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
