# FPGA Link GUI Tool

The FPGA Link GUI Tool is a graphical interface that enables users to visualize and configure connections between FPGA nodes and Ethernet switches. This tool is particularly useful for managing FPGA-to-FPGA networks, providing an intuitive, drag-and-drop interface for setting up custom configurations.

For more detailed information about FPGA-to-FPGA networking, please refer to the [FPGA-to-FPGA Networking Documentation](https://upb-pc2.atlassian.net/wiki/spaces/PC2DOK/pages/1903573/FPGA-to-FPGA+Networking).

## Using the Tool

- On the left sidebar, you’ll find various components:
   - **Nodes**: Drag and drop to add FPGA nodes to the workspace. A node is defined only by its number of FPGA cards and ports per card; the palette offers these templates:
     - Intel Stratix 10 Node: 2 cards × 4 ports (`2x4`)
     - Xilinx Alveo U280 Node: 3 cards × 2 ports (`3x2`)
     - V80 Node: 1 card × 4 ports (`1x4`)
     - Agilex Node: 1 card × 3 ports (`1x3`)
   - **Ethernet Switches**: Drag and drop to add Ethernet switches to the network. Any node can be connected to a switch.
   - **Custom Labels**: Annotate your design with custom labels for easier identification of nodes and connections.
   - **Grid Toggle**: Enable or disable grid view to aid in node placement.
   - **Connection Types**: Select from different types of connections via the dropdown menu to tailor the     network design to your needs.


- **Connecting Nodes**:
   - Use the **grey ports** on each node to establish connections either within the same node or between different nodes.


- **Editing and Configuring**:
   - Utilize the **Undo** and **Redo** buttons at the top left corner, or **Ctrl/Cmd+Z** and **Ctrl/Cmd+Shift+Z** (**Ctrl+Y**), to adjust your design as needed. Every edit, including an import or a node option, is a single undo step.
   - Click a node to open its overlay menu (rotate, delete, predefined connection options); left- or right-click a connection to select it and open its menu: **Color** and **Router** open a submenu (any of the routings, or the default), **Delete** removes it; the **Delete** key also removes selected connections.
   - Drag a box on the empty canvas to select several nodes, switches and labels (hold **Shift**, **Ctrl** or **Cmd** to add to the selection). Dragging any selected element moves the whole selection; the rotate and **✕** buttons act on all selected elements, and a rotated group keeps its arrangement and its top-left corner.
   - The **Color** submenu offers preset colors and **Custom...** with a color picker; with several connections selected (Shift-click), the change applies to all of them. Labels offer the same custom colors in their options menu.
   - Hover a connection to highlight it, or hover a node, FPGA or channel to highlight all of its connections and draw them on top. This also works in the embedded view.
   - Once your configuration is complete, use the following options to save or share it:
     - **Copy --fpgalink**: Generates a command for use with the `changeFPGAlinks` bash command to configure your FPGA setup.
     - **Copy URL**: Copies a URL that restores the complete configuration (nodes, names, connections, colors, labels and layout), allowing you to share or revisit it later.
     - **Copy Embed**: Copies an `<iframe>` snippet showing the configuration read-only, with a link to open it in the editor.


- **Mapping to Physical FPGAs**:
   - Double-click a node header to set its hostname, and an FPGA header to set its BDF (free text, e.g. `0000:3b:00.0` or `:91`). Together they name each FPGA uniquely as `hostname:BDF`.
   - Hostnames must be unique, as must BDFs within a node. Clearing a field restores the default label (`Node 00`, `FPGA 0`).
   - The `--fpgalink` export keeps the logical names (`n00:acl0:ch0`); the mapping is stored in the shared URL.


- **Importing and Exporting Configurations**:
    - To visualize an existing configuration, use the **Import** button to import a command and render it within the GUI. The node type is derived from the FPGAs and channels the command uses; if several templates fit, you are asked to pick one.
    - The Ring, Torus and Clique topologies are defined for Stratix 10 nodes (`2x4`); Pair works for any node with 2 cards.

## Development

The GUI is a dependency-bundled ES-module app (no third-party CDN scripts); the diagram engine is [AntV X6](https://x6.antv.vision/), built with [Vite](https://vite.dev/).

```bash
npm install        # install dependencies
npm run dev        # start the dev server (default: http://localhost:5173)
npm run build      # production build into dist/
npm run preview    # serve the production build locally
npm test           # headless Playwright end-to-end tests against dist/ (requires npm run build first)
```

To deploy as a static site (e.g. GitHub Pages), build and publish the contents of `dist/`; the app uses relative paths (`base: './'`), so it works from any sub-path. Example configurations live in `public/examples/` and can be loaded via URL, e.g. `index.html?import=-N%202%20--fpgalink%3Dpair&node-type=intel`.

URL parameters:

- `nodes`, `switches`, `labels`, `links`, `routing`: a full configuration as produced by **Copy URL**, readable and editable by hand, e.g. `?nodes=2x4,,,,host1,:91,:92;1x3&links=n00:acl0:ch0-n01:acl0:ch2,red`. The format is documented in `src/app/persist.js`.
- `import`: an srun command or `--fpgalink` list, optionally with `node-type=<cards>x<ports>` (e.g. `2x4`; `intel` and `xilinx` are accepted as `2x4` and `3x2`).
- `embed=1`: read-only view without sidebar and toolbar, fitted to the window.

