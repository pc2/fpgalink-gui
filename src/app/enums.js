export const ColorEnum = Object.freeze({
    "red": "f3546a",
    "yellow": "FFFF99",
    "green": "b9dd69",
    "blue": "00A8F0"
});

export const ColorRGBToName = Object.freeze({
    "243-84-106": "red",
    "255-255-153": "yellow",
    "185-221-105": "green",
    "0-168-240": "blue"
});

export const OrientationEnum = Object.freeze({
    "north": "north",
    "east": "east",
    "south": "south",
    "west": "west",
    "next": function (orientation) {
        return {
            [OrientationEnum.north]: OrientationEnum.east,
            [OrientationEnum.east]: OrientationEnum.south,
            [OrientationEnum.south]: OrientationEnum.west,
            [OrientationEnum.west]: OrientationEnum.north
        }[orientation]
    },
    "prev": function (orientation) {
        return {
            [OrientationEnum.north]: OrientationEnum.west,
            [OrientationEnum.west]: OrientationEnum.south,
            [OrientationEnum.south]: OrientationEnum.east,
            [OrientationEnum.east]: OrientationEnum.north
        }[orientation]
    }
});

export const NodeTypeEnum = Object.freeze({
    "intel": "intel",
    "xilinx": "xilinx"
});

// "0" -> "n00", "12" -> "n12"
export function pad_node_name(num) {
    var s = "0" + num;
    return "n" + s.substr(s.length - 2);
}

export function hexToRgb(hex) {
    const h = hex.replace('#', '');
    return {
        red: parseInt(h.substring(0, 2), 16),
        green: parseInt(h.substring(2, 4), 16),
        blue: parseInt(h.substring(4, 6), 16),
    };
}
