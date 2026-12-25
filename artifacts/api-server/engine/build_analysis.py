"""Build CPU ONNX graphs from the two pinned weight files during setup.

Only tensor storage is read. No pickle execution, network, torch or model code
is needed in the request handler. See reports/neutral-rig.md for provenance.
"""

import json
import sys
import zipfile
from pathlib import Path
import numpy as np
from onnx import helper as h, numpy_helper, TensorProto, save, checker


class Graph:
    def __init__(self):
        self.nodes = []
        self.params = []

    def const(self, a):
        name = "w" + str(len(self.params))
        self.params.append(numpy_helper.from_array(np.asarray(a, np.float32), name))
        return name

    def op(self, kind, *inputs, **attrs):
        out = "n" + str(len(self.nodes))
        self.nodes.append(h.make_node(kind, list(inputs), [out], **attrs))
        return out

    def conv(self, x, w, b=None, stride=1, groups=1):
        p = w.shape[2] // 2
        return self.op(
            "Conv",
            x,
            self.const(w),
            *([self.const(b)] if b is not None else []),
            pads=[p] * 4,
            strides=[stride] * 2,
            group=groups,
        )

    def up(self, x, k, linear=True):
        return self.op(
            "Resize",
            x,
            "",
            self.const([1, 1, k, k]),
            mode="linear" if linear else "nearest",
            coordinate_transformation_mode="half_pixel" if linear else "asymmetric",
            nearest_mode="floor",
        )

    def write(self, out, size, channels, side, path):
        def spec(name, c, s):
            return h.make_tensor_value_info(name, TensorProto.FLOAT, [1, c, s, s])

        graph = h.make_graph(
            self.nodes,
            path.stem,
            [spec("image", 3, size)],
            [spec(out, channels, side)],
            self.params,
        )
        model = h.make_model(
            graph, opset_imports=[h.make_opsetid("", 17)], ir_version=9
        )
        checker.check_model(model)
        tmp = path.with_suffix(".tmp")
        save(model, tmp)
        tmp.replace(path)


def landmarks(root):
    g = Graph()
    blob = (root / "hr.safetensors").read_bytes()
    off = 8 + int.from_bytes(blob[:8], "little")
    weights = {}
    for name, entry in json.loads(blob[8:off]).items():
        if name == "__metadata__" or entry["dtype"] != "F32":
            continue
        a, b = entry["data_offsets"]
        weights[name.removeprefix("backbone.")] = np.frombuffer(
            blob, "<f4", (b - a) // 4, offset=off + a
        ).reshape(entry["shape"])

    def block(x, c, bn, stride=1, relu=True):
        y = g.conv(x, weights[c + ".weight"], weights.get(c + ".bias"), stride)
        if bn:
            y = g.op(
                "BatchNormalization",
                y,
                *[
                    g.const(weights[bn + "." + k])
                    for k in ("weight", "bias", "running_mean", "running_var")
                ],
            )
        return g.op("Relu", y) if relu else y

    def seq(x, p, s=1, active=True):
        return block(x, p + ".0", p + ".1", s, active)

    def residual(x, p, bottleneck=False):
        depth = 3 if bottleneck else 2
        for i in range(4):
            branch = x
            key = f"{p}.{i}."
            for j in range(1, depth + 1):
                branch = block(
                    branch, key + "conv" + str(j), key + "bn" + str(j), relu=j < depth
                )
            if bottleneck and i == 0:
                x = seq(x, key + "downsample", 1, False)
            x = g.op("Relu", g.op("Add", x, branch))
        return x

    x = block(block("image", "conv1", "bn1", 2), "conv2", "bn2", 2)
    x = residual(x, "layer1", True)
    branches = [seq(x, "transition1.0"), seq(x, "transition1.1.0", 2)]
    for stage, modules in ((2, 1), (3, 4), (4, 3)):
        if stage > 2:
            branches.append(
                seq(branches[-1], f"transition{stage - 1}.{stage - 1}.0", 2)
            )
        for m in range(modules):
            prefix = f"stage{stage}.{m}"
            src = [
                residual(t, f"{prefix}.branches.{i}") for i, t in enumerate(branches)
            ]
            branches = []
            for i in range(stage):
                add = []
                for j, t in enumerate(src):
                    key = f"{prefix}.fuse_layers.{i}.{j}"
                    if j > i:
                        t = g.up(seq(t, key, 1, False), 2 ** (j - i))
                    for k in range(i - j):
                        t = seq(t, key + "." + str(k), 2, k < i - j - 1)
                    add.append(t)
                branches.append(g.op("Relu", g.op("Sum", *add)))
    x = g.op(
        "Concat",
        branches[0],
        *[g.up(t, 2**i) for i, t in enumerate(branches) if i],
        axis=1,
    )
    x = seq(x, "keypoint_head.final_layer")
    x = block(x, "keypoint_head.final_layer.3", None, relu=False)
    g.write(x, 256, 28, 64, root / "landmarks.onnx")


def parsing(root):
    g = Graph()
    archive = zipfile.ZipFile(root / "UNet.pth")
    # The SHA-checked MobileNetV2 U-Net stores tensors in module order.
    index = 0

    def take(*shape):
        nonlocal index
        raw = archive.read(f"UNet_ep17/data/{index}")
        index += 1
        return np.frombuffer(raw, "<f4").reshape(shape)

    def layer(x, cin, cout, kernel, stride=1, depth=False, active=True):
        nonlocal index
        x = g.conv(
            x,
            take(cout, 1 if depth else cin, kernel, kernel),
            stride=stride,
            groups=cin if depth else 1,
        )
        x = g.op("BatchNormalization", x, *[g.const(take(cout)) for _ in range(4)])
        index += 1  # num_batches_tracked
        if active:
            x = g.op("Clip", x, g.const(0), g.const(6))
        return x

    x = layer("image", 3, 32, 3, 2)
    cin = 32
    skip = []
    for cout, repeat, stride in (
        (16, 1, 1),
        (24, 2, 2),
        (32, 3, 2),
        (64, 4, 2),
        (96, 3, 1),
        (160, 3, 2),
    ):
        for i in range(repeat):
            start = x
            mid = cin if cout == 16 else cin * 6
            if mid != cin:
                x = layer(x, cin, mid, 1)
            x = layer(x, mid, mid, 3, stride if i == 0 else 1, True)
            x = layer(x, mid, cout, 1, active=False)
            if i:
                x = g.op("Add", start, x)
            cin = cout
        if cout not in (64, 160):
            skip.append(x)
    for cout in (96, 32, 24, 16, 7):
        x = g.conv(g.up(x, 2, False), take(cout, cin, 3, 3), take(cout))
        if cout != 7:
            x = g.op(
                "InstanceNormalization",
                x,
                g.const(np.ones(cout)),
                g.const(np.zeros(cout)),
            )
            x = g.op("Concat", g.op("LeakyRelu", x, alpha=0.1), skip.pop(), axis=1)
            cin = cout * 2
    archive.close()
    g.write(x, 512, 7, 512, root / "parsing.onnx")


if __name__ == "__main__":
    root = Path(sys.argv[1])
    landmarks(root)
    parsing(root)
