import { driver } from 'driver.js';
import 'driver.js/dist/driver.css';

import { app } from './state.js';
import { createNodes, delete_connections, connectBasedOnConfig, showModal, closeModal } from './util.js';

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];
const rectOf = (el) => el.getBoundingClientRect();
const fireMousedown = (el) => el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));

const steps = {
    "basic": {
        "createNode": {
            title: 'Create an Element',
            description: 'You can create elements by drag and drop this label into the main grid.<br /><br />The highlighted element represents an FPGA node equiped with Intel Stratix 10 FPGAs.',
        },
        "nodeStructure": {
            title: 'Element Structure',
            description: 'This element represents an FPGA node. It is divided into two FPGA cards <code class="mycode">FPGA 0</code> and <code class="mycode">FPGA 1</code>.<br /><br /> Each FPGA card has four QSFP channels for direct FPGA-to-FPGA communication that can be setup with this tool. <br/><br/> You can find more information about the different FPGA nodes <a href="https://upb-pc2.atlassian.net/wiki/spaces/PC2DOK/pages/1901733/Hardware+Overview" target="_blank">here</a>.',
            side: "right",
            align: 'start',
        },
        "setConnection": {
            title: 'Setup a new Configuration',
            description: 'You can use these grey ports to set up connections by dragging the port to another port.',
            side: "right",
            align: 'start',
        },
        "selfConnections": {
            title: 'Example Connection',
            description: 'In this example <code class="mycode">Channel 0</code> and <code class="mycode">1</code> of <code class="mycode">FPGA 0</code> are connected.<br /><br />You can try out different connections. The tool tries to prevent unsupported connections.',
            side: "right",
            align: 'start',
        },
        "nodeOptions": {
            title: 'Options',
            description: 'Once you select an element, a list of options will appear. You can rotate, delete or configure elements.<br /><br />On many elements a right click offers additional functionalities.',
            side: "right",
            align: 'start',
        },
        "copyConfiguration": {
            title: 'Copy Configuration',
            description: 'Once you have setup your desired connections, you click this button to generate and copy the actual command to execute the actual configuration at the cluster. <br /><br />This is done with the help of the <code class="mycode">changeFPGALinks</code> utility tool. You can learn more about it <a href="https://upb-pc2.atlassian.net/wiki/spaces/PC2DOK/pages/1903821/changeFPGALinks" target="_blank">here</a>.',
            side: "bottom",
            align: 'center',
        }
    },
    "advanced": {
        "nodeConfigurations": {
            title: 'Node Configurations',
            description: 'When you select the 3 dots, you will find the following menu. <br/> There are a set of pre-defined connections which you choose from. </br> Lets try the Pair configuration.',
            side: "right",
            align: 'start',
        },
        "pairConfiguration": {
            title: 'Pair Configuration',
            description: 'You can see now that the node is configured as Pair connections, where each channel from the first FPGA is connceted to relative channel in the second FPGA.',
            side: "right",
            align: 'start',
        },
        "connection2Nodes": {
            title: 'Connection between 2 nodes',
            description: 'You can also connect the channels of 2 different nodes.',
            side: "bottom",
            align: "center",
        },
        "autoMapping": {
            title: 'Automatic 1:1 Mapping',
            description: 'Instead of wiring every channel by hand, both nodes can also be connected with an automatic 1:1 mapping: each channel of the first node is connected to its relative channel in the second node. </br> For example, lets connect the nodes like this.',
            side: "bottom",
            align: 'center',
        },
        "mapping1:1": {
            title: '1:1 Mapping',
            description: 'You can see now that each channel from the first node is connected to its relative channel in the second node.',
            side: "right",
            align: 'center',
        }
    },
    "switch": {
        "createSwitch": {
            title: 'Create a Switch',
            description: 'You can create a switch by drag and drop this label into the grid. Lets create one!',
        },
        "createNode": {
            title: 'Create a Node',
            description: 'Ethernet switches are only allowed to be connected to Xilinx nodes. Lets create one!',
        },
        "setConnections": {
            title: 'Set Connections',
            description: 'You can connect the nodes by drag&drop the grey ports. Lets create a 1:1 connection!',
            side: "right",
            align: "center"
        },
        "showConnections": {
            title: 'View Connections',
            description: "Now that we have successfully connected the nodes, it's time to copy the configuration!",
            side: "right",
            align: "center"
        }
    },
    "actions": {
        "undoRedo": {
            title: 'Undo / Redo',
            description: 'At any moment, you can undo/redo your actions.',
            side: "bottom",
            align: 'center',
        },
        "importConfiguration": {
            title: 'Import Configuration',
            description: 'If you already have a conifguration, you can use these buttons to import it. </br> You can find more information about the syntax of these configurations <a href="https://upb-pc2.atlassian.net/wiki/spaces/PC2DOK/pages/1903573/FPGA-to-FPGA+Networking" target="_blank">here</a>',
            side: "bottom",
            align: 'center',
        },
        "copyURL": {
            title: 'Copy URL',
            description: 'If you want to share the current design that you have implemented, you can copy the following link and share it with others!',
            side: "bottom",
            align: 'center',
        },
        "exportSVG": {
            title: 'Export SVG',
            description: 'You can export your design and download it as a SVG.',
            side: "bottom",
            align: 'center',
        }
    },
    "topologies": {
        "introduction": {
            title: "Custom Toplogies",
            description: "Using these buttons, you can create custom topologies such as 'Ring' or 'Torus'. </br> Note that these topologies only work for intel nodes. </br> You can learn more about the structure of these topologies <a href='https://upb-pc2.atlassian.net/wiki/spaces/PC2DOK/pages/395542529/Sample+Topologies+and+Legacy+fpgalink+Interface+to+Slurm' target='_blank'>here</a>"
        },
        "createRing": {
            title: "Open the Ring modal",
            description: "Let's try first to create a ring topology by clicking on this button."
        },
        "ringModal": {
            title: "Ring Modal",
            description: "This is the ring topology modal. </br> Let's go through the inputs one by one"
        },
        "ringType": {
            title: "Ring Type",
            description: "From this select input, you can select the ring type.</br>It can be either ringO, ringZ or ringN."
        },
        "nodesNb": {
            title: "Number of nodes",
            description: "Here you should specify an integer indicating how many intel nodes should be created with the selected topology."
        },
        "submit": {
            title: "Create the nodes",
            description: "Once you have filled in all the inputs, you can click on the submit button and the selected topology will be automatically created for you."
        },
        "createTorus": {
            title: "Open the Torus modal",
            description: "Now let's try to create a torus topology by clicking on this button."
        },
        "torusModal": {
            title: "Torus Modal",
            description: "This is the torus topology modal. </br> Let's go through the inputs one by one"
        },
        "torusType": {
            title: "Torus Type",
            description: "From this select input, you can select the torus type.</br>It can be anything from torus2 to torus6."
        },
        "viewMode": {
            title: "View Mode",
            description: "This checkbox allow you to select whether you want to view the selected topology in normal view (unchecked) or in FPGA view (checked). </br> Normal view is simply the same view that you see when you create a single node. On the other side, the FPGA view splits each intel node into 2 different figures, since each intel node has 2 FPGAs.</br> Here is an example that shows the differrence:</br><div style='text-align:center'><strong style='text-align:left;display:block'>Normal View:</strong><img src='./examples/torus2/normal-view.svg' style='max-width: 65%'></br><strong style='text-align:left;display:block'>FPGA View:</strong><img src='./examples/torus2/fpga-view.svg' style='max-width: 65%'></div>",
            align: 'bottom',
        },
    }
}

// Add createNode and nodeOptions steps from the basic to the advanced
steps["advanced"]["createNode"] = steps["basic"]["createNode"];
steps["advanced"]["nodeOptions"] = steps["basic"]["nodeOptions"];

// Add copy --fpgalink step to the actions tutorial and to the switch tutorial
steps["actions"]["copyConfiguration"] = steps["basic"]["copyConfiguration"];
steps["switch"]["copyConfiguration"] = steps["basic"]["copyConfiguration"];


// Get tutorial type from the URL
const url = new URL(window.location.href);
const tutorialType = url.searchParams.get("tutorial");
const activeSteps = steps[tutorialType];


// Prepare driver steps
let driverSteps = [];

// helper: invisible highlight div over the current node
function highlightNode(cls, widthFn, heightFn) {
    const nodeElement = $(".NodeShape");
    if (!nodeElement) return;
    const { left, top } = rectOf(nodeElement);
    const outerHeight = rectOf(nodeElement).height;
    const outerWidth = rectOf(nodeElement).width;

    const div = document.createElement("div");
    div.style.width = (widthFn ? widthFn(outerWidth, outerHeight) : 20) + "px";
    div.style.height = (heightFn ? heightFn(outerWidth, outerHeight) : outerHeight - 45) + "px";
    div.style.top = (heightFn ? top : top + 45) + "px";
    div.style.left = (widthFn ? left : left + outerWidth - 10) + "px";
    div.style.position = "absolute";
    div.classList.add("to-be-deleted", cls);
    document.body.appendChild(div);
}

if (tutorialType == "basic") {
    driverSteps = [
        {
            element: '#intel-node',
            popover: {
                ...activeSteps["createNode"],
                onNextClick: () => {
                    createNodes("node-intel", "east", 90, 60);
                    driverObj.moveNext();
                },
            }
        },
        {
            element: '.NodeShape',
            popover: {
                ...activeSteps["nodeStructure"],
                onNextClick: () => {
                    highlightNode("tutorial-step3");
                    driverObj.moveNext();
                },
                onPrevClick: () => {
                    app.view.figures.data[0].select();
                    $(".overlayMenuDeleteItem").click();
                    driverObj.movePrevious();
                },
            }
        },
        {
            element: '.tutorial-step3',
            popover: {
                ...activeSteps["setConnection"],
                onNextClick: () => {
                    const node = app.view.figures.data[0];
                    const nodeChannels = node.getFPGAs().data[0].getChannels().data;
                    app.toolbar.connectChannels(nodeChannels[1], nodeChannels[3]);
                    driverObj.moveNext();
                },
            },
        },
        {
            element: '.draw2d_connection',
            popover: {
                ...activeSteps["selfConnections"],
                onNextClick: () => {
                    app.view.figures.data[0].select();
                    driverObj.moveNext();
                },
                onPrevClick: () => {
                    const nodeConnections = app.view.figures.data[0].getAllConnections();
                    delete_connections(nodeConnections, app.view);
                    driverObj.movePrevious();
                }
            }
        },
        {
            element: '.overlayMenu',
            popover: {
                ...activeSteps["nodeOptions"],
                onPrevClick: () => {
                    app.view.figures.data[0].unselect();
                    driverObj.movePrevious();
                }
            }
        },
        {
            element: '.copy-fpgalink',
            popover: {
                ...activeSteps["copyConfiguration"]
            }
        },
    ];


} else if (tutorialType == "advanced") {

    driverSteps = [
        {
            element: '#intel-node',
            popover: {
                ...activeSteps["createNode"],
                onNextClick: () => {
                    const node = createNodes("node-intel", "east", 90, 60);
                    node.select();
                    driverObj.moveNext();
                },
            }
        },
        {
            element: '.overlayMenu',
            popover: {
                ...activeSteps["nodeOptions"],
                onNextClick: () => {
                    $(".overlayMenuItem.options").click();
                    $(".custom-menu.single").classList.add("pointer-none");
                    driverObj.moveNext();
                },
                onPrevClick: () => {
                    app.view.figures.data[0].select();
                    $(".overlayMenuDeleteItem").click();
                    driverObj.movePrevious();
                }
            }
        },
        {
            element: '.custom-menu.single',
            popover: {
                ...activeSteps["nodeConfigurations"],
                onNextClick: () => {
                    const node = app.view.figures.data[0];
                    app.toolbar.createNodesAndConnections("pair", 1, [node], []);
                    node.unselect();
                    fireMousedown(document.body);

                    const nodeElement = $(".NodeShape");
                    const r = rectOf(nodeElement);
                    const div = document.createElement("div");
                    div.style.width = r.width + 50 + "px";
                    div.style.height = r.height + "px";
                    div.style.top = r.top + "px";
                    div.style.left = r.left + "px";
                    div.style.position = "absolute";
                    div.classList.add("to-be-deleted", "tutorial-step7");
                    document.body.appendChild(div);

                    driverObj.moveNext();
                },
                onPrevClick: () => {
                    fireMousedown(document.body);
                    app.view.figures.data[0].select();
                    driverObj.movePrevious();
                }
            }
        },
        {
            element: '.tutorial-step7',
            popover: {
                ...activeSteps["pairConfiguration"],
                onNextClick: () => {
                    let nodeConnections = app.view.figures.data[0].getAllConnections();
                    delete_connections(nodeConnections, app.view);

                    createNodes("node-intel", "west", 400, 60);

                    const node1 = app.view.figures.data[0];
                    const node2 = app.view.figures.data[1];
                    const node1Channels = node1.getFPGAs().data[0].getChannels().data;
                    const node2Channels = node2.getFPGAs().data[0].getChannels().data;
                    app.toolbar.connectChannels(node1Channels[1], node2Channels[1]);
                    driverObj.moveNext();
                },
                onPrevClick: () => {
                    const node = app.view.figures.data[0];
                    delete_connections(node.getAllConnections(), app.view);
                    node.select();
                    $(".overlayMenuItem.options").click();
                    $(".custom-menu.single").classList.add("pointer-none");
                    driverObj.movePrevious();
                }
            }
        },
        {
            element: '.draw2d_connection',
            popover: {
                ...activeSteps["connection2Nodes"],
                onNextClick: () => {
                    let nodeConnections = app.view.figures.data[0].getAllConnections();
                    delete_connections(nodeConnections, app.view);

                    const node1Channels = app.view.figures.data[0].getFPGAs().data[0].getChannels().data;
                    const node2Channels = app.view.figures.data[1].getFPGAs().data[0].getChannels().data;
                    app.toolbar.connectChannels(node1Channels[1], node2Channels[1]);

                    const nodeElement = $(".NodeShape");
                    const { left, top } = rectOf(nodeElement);
                    const outerWidth = rectOf(nodeElement).width;

                    const div = document.createElement("div");
                    div.style.width = 400 - 90 - outerWidth + 20 + "px";
                    div.style.height = "45px";
                    div.style.top = top + "px";
                    div.style.left = left + outerWidth - 10 + "px";
                    div.style.position = "absolute";
                    div.classList.add("to-be-deleted", "tutorial-step9");
                    document.body.appendChild(div);

                    driverObj.moveNext();
                },
                onPrevClick: () => {
                    const node2 = app.view.figures.data[1];
                    delete_connections(node2.getAllConnections(), app.view);

                    node2.select();
                    $(".overlayMenuDeleteItem").click();

                    const node1 = app.view.figures.data[0];
                    app.toolbar.createNodesAndConnections("pair", 1, [node1], []);
                    driverObj.movePrevious();
                }
            }
        },
        {
            element: '.tutorial-step9',
            popover: {
                ...activeSteps["autoMapping"],
                onNextClick: () => {
                    fireMousedown($(".tutorial-step9"));

                    const node1 = app.view.figures.data[0];
                    const node2 = app.view.figures.data[1];
                    delete_connections(node1.getAllConnections(), app.view);
                    connectBasedOnConfig([node1, node2], "one-by-one");

                    const nodeElement = $(".NodeShape");
                    const { left, top } = rectOf(nodeElement);
                    const outerWidth = rectOf(nodeElement).width;
                    const outerHeight = rectOf(nodeElement).height;

                    const div = document.createElement("div");
                    div.style.width = 400 - 90 + outerWidth + "px";
                    div.style.height = outerHeight + "px";
                    div.style.top = top + "px";
                    div.style.left = left + "px";
                    div.style.position = "absolute";
                    div.classList.add("to-be-deleted", "tutorial-step10");
                    document.body.appendChild(div);

                    driverObj.moveNext();
                },
                onPrevClick: () => {
                    fireMousedown($(".tutorial-step9"));

                    const node1 = app.view.figures.data[0];
                    const node2 = app.view.figures.data[1];
                    const node1Channels = node1.getFPGAs().data[0].getChannels().data;
                    const node2Channels = node2.getFPGAs().data[0].getChannels().data;
                    app.toolbar.connectChannels(node1Channels[1], node2Channels[1]);
                    driverObj.movePrevious();
                }
            }
        },
        {
            element: '.tutorial-step10',
            popover: {
                ...activeSteps["mapping1:1"],
                onPrevClick: () => {
                    const node1 = app.view.figures.data[0];
                    const node2 = app.view.figures.data[1];
                    delete_connections(node1.getAllConnections(), app.view);

                    const node1Channels = node1.getFPGAs().data[0].getChannels().data;
                    const node2Channels = node2.getFPGAs().data[0].getChannels().data;
                    app.toolbar.connectChannels(node1Channels[1], node2Channels[1]);
                    driverObj.movePrevious();
                }
            }
        },
    ];
} else if (tutorialType == "actions") {
    driverSteps = [
        {
            element: '.undo-redo-container',
            popover: {
                ...activeSteps["undoRedo"]
            }
        },
        {
            element: '.import-container',
            popover: {
                ...activeSteps["importConfiguration"]
            }
        },
        {
            element: '.copy-fpgalink',
            popover: {
                ...activeSteps["copyConfiguration"]
            }
        },
        {
            element: '.copy-url',
            popover: {
                ...activeSteps["copyURL"]
            }
        },
        {
            element: '.export-svg',
            popover: {
                ...activeSteps["exportSVG"]
            }
        }
    ]
} else if (tutorialType == "switch") {
    driverSteps = [
        {
            element: '#ethernet-switch',
            popover: {
                ...activeSteps["createSwitch"],
                onNextClick: () => {
                    createNodes("node-ethernet-switch", "north", 400, 60);
                    driverObj.moveNext();
                },
            }
        },
        {
            element: '#xilinx-node',
            popover: {
                ...activeSteps["createNode"],
                onNextClick: () => {
                    createNodes("node-xilinx", "east", 90, 60);

                    const nodeElement = $(".NodeShape");
                    const { left, top } = rectOf(nodeElement);
                    const nodeOuterHeight = rectOf(nodeElement).height;
                    const nodeOuterWidth = rectOf(nodeElement).width;

                    const switchElement = $(".SwitchShape");
                    const switchOuterWidth = rectOf(switchElement).width;

                    const div = document.createElement("div");
                    div.style.width = (400 - 90) + switchOuterWidth + "px";
                    div.style.height = nodeOuterHeight + "px";
                    div.style.top = top + "px";
                    div.style.left = left + "px";
                    div.style.position = "absolute";
                    div.classList.add("to-be-deleted", "tutorial-step2");
                    document.body.appendChild(div);

                    driverObj.moveNext();
                },
                onPrevClick: () => {
                    app.view.figures.data[0].select();
                    $(".overlayMenuDeleteItem").click();
                    driverObj.movePrevious();
                },
            }
        },
        {
            element: '.tutorial-step2',
            popover: {
                ...activeSteps["setConnections"],
                onNextClick: () => {
                    const eth_switch = app.view.figures.data[0];
                    const node = app.view.figures.data[1];
                    connectBasedOnConfig([node], "one-by-one", eth_switch);
                    driverObj.moveNext();
                },
                onPrevClick: () => {
                    app.view.figures.data[1].select();
                    $(".overlayMenuDeleteItem").click();
                    driverObj.movePrevious();
                },
            }
        },
        {
            element: '.tutorial-step2',
            popover: {
                ...activeSteps["showConnections"],
                onPrevClick: () => {
                    const nodeConnections = app.view.figures.data[0].getAllConnections();
                    delete_connections(nodeConnections, app.view);
                    driverObj.movePrevious();
                }
            },
        },
        {
            element: '.copy-fpgalink',
            popover: {
                ...activeSteps["copyConfiguration"]
            }
        },
    ]
} else if (tutorialType == "topologies") {
    // Open the drop down for custom topologies
    $(".menu.topologies .menu-header").click();
    $(".menu.topologies .elements").classList.add("pointer-none");

    driverSteps = [
        {
            element: '.menu.topologies .elements button:last-child',
            popover: {
                ...activeSteps["createTorus"],
                onNextClick: () => {
                    showModal(document.getElementById("torus-topology-modal"));
                    $("#torus-topology-modal .main").classList.add("pointer-none");
                    driverObj.moveNext();
                },
                onPrevClick: () => {
                    showModal(document.getElementById("ring-topology-modal"));
                    $("#ring-topology-modal .main").classList.add("pointer-none");
                    driverObj.movePrevious();
                }
            }
        },
        {
            element: '#torus-topology-modal .main',
            popover: {
                ...activeSteps["torusModal"],
                onPrevClick: () => {
                    closeModal(document.getElementById("torus-topology-modal"));
                    driverObj.movePrevious();
                }
            }
        },
        {
            element: '#torus-topology-modal label[for="torusType"]',
            popover: {
                ...activeSteps["torusType"],
            }
        },
        {
            element: '#torus-topology-modal label[for="nodesNb"]',
            popover: {
                ...activeSteps["nodesNb"],
                onNextClick: () => {
                    document.body.classList.add("wide-driver-popup");
                    driverObj.moveNext();
                }
            }
        },
        {
            element: '#torus-topology-modal label[for="viewMode"]',
            popover: {
                ...activeSteps["viewMode"],
                onNextClick: () => {
                    document.body.classList.remove("wide-driver-popup");
                    driverObj.moveNext();
                },
                onPrevClick: () => {
                    document.body.classList.remove("wide-driver-popup");
                    driverObj.movePrevious();
                }
            }
        },
        {
            element: '#torus-topology-modal button[type="submit"]',
            popover: {
                ...activeSteps["submit"],
                onNextClick: () => {
                    closeModal(document.getElementById("torus-topology-modal"));
                    driverObj.moveNext();
                },
                onPrevClick: () => {
                    document.body.classList.add("wide-driver-popup");
                    driverObj.movePrevious();
                }
            }
        },
    ]
}

const driverObj = driver({
    showProgress: true,
    steps: driverSteps,
    onDestroyStarted: () => {
        $$(".to-be-deleted").forEach((el) => el.remove());
        $$(".pointer-none").forEach((el) => el.classList.remove("pointer-none"));

        driverObj.destroy();
    }
});

driverObj.drive();
